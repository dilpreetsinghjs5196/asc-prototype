/**
 * Billing Agent (Authoritative Case Reimbursement, Pre-Bill Scrubbing & Contract Allowable Integration)
 */
import { db } from '../../lib/supabase.js';
import { calculateMedicareRevenue } from '../../utils/hospitalUtils.js';
import {
    extractSurgeryCptCodes,
    normalizeDateStr,
    resolvePayerAndContract
} from '../agentHelpers.js';

export const executeBillingTask = async (taskContext = {}, systemContext = {}) => {
    try {
        let claim = null;
        let scrubResult = null;
        let caseReimbursementRes = null;

        const surgeries = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];
        const cptCodes = Array.isArray(systemContext.cptCodes) ? systemContext.cptCodes : [];
        const payers = Array.isArray(systemContext.payers) ? systemContext.payers : [];
        const payerContracts = Array.isArray(systemContext.payerContracts) ? systemContext.payerContracts : [];

        const matchedSurgery = taskContext.surgeryId != null
            ? surgeries.find((s) => String(s.id) === String(taskContext.surgeryId)) || null
            : null;

        const warnings = [];
        const facilityId = taskContext.facilityId || systemContext?.facilityId || systemContext?.activeFacility?.id || matchedSurgery?.facility_id || null;
        const dos = normalizeDateStr(taskContext.date || taskContext.procedure?.date || matchedSurgery?.date || new Date());

        // 1. Live Claim Scrubbing when claimId is provided
        if (taskContext.claimId) {
            try {
                claim = await db.getClaimById(taskContext.claimId);
            } catch {
                claim = null;
            }
            try {
                scrubResult = await db.scrubClaim(taskContext.claimId);
            } catch {
                scrubResult = null;
            }
        } else if (taskContext.surgeryId) {
            // 2. Authoritative surgery case reimbursement via db.calculateCaseReimbursement
            if (typeof db.calculateCaseReimbursement === 'function') {
                try {
                    caseReimbursementRes = await db.calculateCaseReimbursement(taskContext.surgeryId);
                } catch {
                    caseReimbursementRes = null;
                }
            }
            if (typeof db.generateClaimFromEncounter === 'function') {
                try {
                    const genRes = await db.generateClaimFromEncounter(taskContext.surgeryId);
                    if (genRes?.claim_id) {
                        claim = await db.getClaimById(genRes.claim_id);
                        scrubResult = await db.scrubClaim(genRes.claim_id);
                    }
                } catch {
                    // Encounter claim RPC may be unavailable in pre-booking / offline mode; continue with deterministic pricing
                }
            }
        }

        // 3. Resolve Payer & Contract
        const payerSource = {
            payer_id: taskContext.payerId ?? taskContext.patient?.payer?.payerId ?? matchedSurgery?.payer_id ?? claim?.payer_id ?? null,
            payerName: taskContext.payerName ?? taskContext.patient?.payer?.payerName ?? matchedSurgery?.payers?.name ?? matchedSurgery?.insurance_provider ?? claim?.payers?.name ?? null,
            payer_type: taskContext.payerType ?? taskContext.patient?.payer?.payerCategory ?? matchedSurgery?.payer_type ?? null
        };
        const payerInfo = resolvePayerAndContract(payerSource, payers, payerContracts);

        // 4. Resolve CPT codes & live pricing (catalog -> db.resolveASCProcedurePricing / db.resolveCPTPricing fallback)
        const upstreamCodes = taskContext.cpt?.multiCptPricing?.codes
            || (taskContext.cpt?.primaryCpt?.code ? [taskContext.cpt.primaryCpt.code] : null)
            || taskContext.cptCodes
            || (taskContext.cptCode?.code ? [taskContext.cptCode.code] : null)
            || (matchedSurgery ? extractSurgeryCptCodes(matchedSurgery) : []);

        const resolvedCodeList = (Array.isArray(upstreamCodes) ? upstreamCodes : [])
            .map((c) => (typeof c === 'object' ? String(c.code || c.cpt_code || '').trim() : String(c || '').trim()))
            .filter(Boolean);

        const pricedItems = [];
        for (const code of resolvedCodeList) {
            const catalogCpt = cptCodes.find((c) => String(c.code) === code);
            if (catalogCpt) {
                pricedItems.push(catalogCpt);
                continue;
            }
            if (taskContext.cpt?.primaryCpt?.code === code) {
                pricedItems.push({
                    code,
                    reimbursement: taskContext.cpt.primaryCpt.reimbursement,
                    gross_charge: taskContext.cpt.primaryCpt.grossCharge
                });
                continue;
            }
            // Live DB fallback lookup if not in systemContext.cptCodes
            let dbPricing = null;
            if (typeof db.resolveASCProcedurePricing === 'function') {
                try {
                    const ascRes = await db.resolveASCProcedurePricing({ dos, code, facilityId, payerId: payerInfo.payerId });
                    if (ascRes?.success) {
                        dbPricing = {
                            code,
                            reimbursement: ascRes.resolved_reimbursement,
                            gross_charge: ascRes.gross_charge,
                            payment_indicator: ascRes.payment_indicator
                        };
                    }
                } catch {
                    dbPricing = null;
                }
            }
            if (!dbPricing && typeof db.resolveCPTPricing === 'function') {
                try {
                    const cptRes = await db.resolveCPTPricing(code, { facilityId, dos, payerId: payerInfo.payerId });
                    if (cptRes?.success) {
                        dbPricing = {
                            code,
                            reimbursement: cptRes.contracted_reimbursement,
                            gross_charge: cptRes.baseline_gross_charge
                        };
                    }
                } catch {
                    dbPricing = null;
                }
            }
            if (dbPricing) pricedItems.push(dbPricing);
        }

        // Compute contract-adjusted or Medicare allowable
        let simulatedAllowable = 0;
        let simulatedGross = 0;
        if (pricedItems.length > 0) {
            const payerType = payerInfo.payerCategory || 'Medicare';
            const applyMPPR = pricedItems.length > 1;
            const medicareTotal = calculateMedicareRevenue(pricedItems, cptCodes, applyMPPR, {
                payerType,
                strictPayerCheck: false
            });
            simulatedGross = pricedItems.reduce((sum, item) => {
                const reimb = parseFloat(item.reimbursement ?? item.contracted_reimbursement ?? 0);
                return sum + parseFloat(item.gross_charge || (reimb > 0 ? Math.round(reimb * 3.5) : 0));
            }, 0);

            const contract = payerInfo.contract;
            if (contract) {
                const methodology = String(contract.reimbursement_methodology || '').toUpperCase();
                const multRaw = parseFloat(contract.medicare_multiplier || 0);
                const mult = multRaw > 10 ? multRaw / 100 : multRaw;
                if (methodology.includes('MEDICARE') && mult > 0 && medicareTotal > 0) {
                    simulatedAllowable = Number((medicareTotal * mult).toFixed(2));
                } else if (methodology.includes('CHARGE') && mult > 0 && simulatedGross > 0) {
                    simulatedAllowable = Number((simulatedGross * mult).toFixed(2));
                } else if (methodology.includes('CASE') && parseFloat(contract.case_rate_amount || 0) > 0) {
                    simulatedAllowable = Number(parseFloat(contract.case_rate_amount).toFixed(2));
                } else {
                    simulatedAllowable = Number(medicareTotal.toFixed(2));
                }
            } else {
                simulatedAllowable = Number(medicareTotal.toFixed(2));
            }
        }

        const billedAmount = Number((
            claim ? parseFloat(claim.total_gross_charge || 0) :
            (caseReimbursementRes?.success && parseFloat(caseReimbursementRes.total_gross_charge || 0) > 0
                ? parseFloat(caseReimbursementRes.total_gross_charge)
                : (taskContext.billedAmount || matchedSurgery?.billed_amount || simulatedGross || taskContext.costs?.breakDown?.grossCharge || 0))
        ).toFixed(2));

        const resolvedExpected = Number((
            (caseReimbursementRes?.success && parseFloat(caseReimbursementRes.total_reimbursement || 0) > 0
                ? parseFloat(caseReimbursementRes.total_reimbursement)
                : null)
            ?? (claim && parseFloat(claim.total_expected_reimbursement || 0) > 0 ? parseFloat(claim.total_expected_reimbursement) : null)
            ?? (simulatedAllowable > 0 ? simulatedAllowable : null)
            ?? (taskContext.costs?.expectedRevenue > 0 ? taskContext.costs.expectedRevenue : null)
            ?? (matchedSurgery?.expected_reimbursement > 0 ? parseFloat(matchedSurgery.expected_reimbursement) : 0)
        ).toFixed(2));

        // 5. Payer vs Patient Responsibility estimation
        const payerCatLower = String(payerInfo.payerCategory || '').toLowerCase();
        let estimatedPatientResponsibility = 0;
        let estimatedPayerReimbursement = resolvedExpected;
        if (payerCatLower.includes('self') || payerCatLower.includes('cosmetic')) {
            estimatedPatientResponsibility = resolvedExpected;
            estimatedPayerReimbursement = 0;
        } else if (payerCatLower.includes('medicare') && !payerCatLower.includes('advantage')) {
            estimatedPatientResponsibility = Number((resolvedExpected * 0.20).toFixed(2));
            estimatedPayerReimbursement = Number((resolvedExpected - estimatedPatientResponsibility).toFixed(2));
        } else if (payerCatLower.includes('commercial')) {
            const coinsurancePct = parseFloat(payerInfo.contract?.patient_coinsurance_pct ?? 0.15);
            const pct = coinsurancePct > 1 ? coinsurancePct / 100 : coinsurancePct;
            estimatedPatientResponsibility = Number((resolvedExpected * pct).toFixed(2));
            estimatedPayerReimbursement = Number((resolvedExpected - estimatedPatientResponsibility).toFixed(2));
        }

        const recordedPrepayment = Math.max(0, Number(matchedSurgery?.patient_prepayment ?? taskContext.patient_prepayment ?? 0));
        const remainingEstimatedPatientResponsibility = Math.max(
            0,
            Number((estimatedPatientResponsibility - recordedPrepayment).toFixed(2))
        );

        // 6. Check Pre-Op Clearances & Scrub Gate
        const hpCleared = taskContext.hp_cleared ?? taskContext.patient?.hp_cleared ?? matchedSurgery?.hp_cleared ?? null;
        const labsCleared = taskContext.labs_cleared ?? taskContext.patient?.labs_cleared ?? matchedSurgery?.labs_cleared ?? null;
        const rawPriorAuth = taskContext.prior_auth_status ?? taskContext.patient?.prior_auth_status ?? matchedSurgery?.prior_auth_status ?? null;
        const priorAuthStatus = rawPriorAuth ? String(rawPriorAuth).trim().toUpperCase() : null;

        const hasFatalScrubErrors = Boolean(
            scrubResult && (scrubResult.fatal_errors_count > 0 || scrubResult.status === 'SCRUB_FAILED' || scrubResult.status === 'SCRUB_BLOCKED')
        );
        const missingClearance = hpCleared === false
            || labsCleared === false
            || ['DENIED', 'REJECTED'].includes(priorAuthStatus);
        const pendingAuth = ['PENDING', 'REQUIRED', 'MISSING'].includes(priorAuthStatus);
        const missingCpt = !claim && !taskContext.surgeryId && resolvedCodeList.length === 0 && billedAmount <= 0;

        if (hpCleared === false) warnings.push('Billing blocked: Pre-op History & Physical (H&P) is not cleared.');
        if (labsCleared === false) warnings.push('Billing blocked: Pre-op laboratory clearance is incomplete.');
        if (['DENIED', 'REJECTED'].includes(priorAuthStatus)) warnings.push(`Billing blocked: Prior authorization status is ${priorAuthStatus}.`);
        if (pendingAuth) warnings.push(`Prior authorization is ${priorAuthStatus}; submission requires authorization approval.`);
        if (missingCpt) warnings.push('Missing CPT coding and billed amount; cannot validate claim readiness.');
        if (scrubResult?.warnings_count > 0) warnings.push(`Claim has ${scrubResult.warnings_count} non-fatal billing warnings.`);
        if (hpCleared == null && labsCleared == null && !taskContext.claimId) {
            warnings.push('Pre-op H&P and lab clearance status not yet recorded.');
        }

        const isBlocked = hasFatalScrubErrors || missingClearance || missingCpt;
        const requiresHumanReview = isBlocked || pendingAuth || Boolean(scrubResult?.warnings_count > 0);
        const paymentStatus = isBlocked ? 'scrub_blocked' : 'ready_for_submission';

        return {
            agent: 'billing',
            status: 'completed',
            requestId: taskContext.requestId || null,
            result: {
                claimId: claim?.id || taskContext.claimId || null,
                surgeryId: taskContext.surgeryId || null,
                patientControlNumber: claim?.patient_control_number || null,
                cptCodes: resolvedCodeList,
                payer: payerInfo.payerName ? {
                    payerId: payerInfo.payerId,
                    payerName: payerInfo.payerName,
                    payerCategory: payerInfo.payerCategory,
                    contractId: payerInfo.contractId,
                    hasContract: payerInfo.hasContract
                } : null,
                clearances: {
                    hp_cleared: hpCleared,
                    labs_cleared: labsCleared,
                    prior_auth_status: priorAuthStatus
                },
                billedAmount,
                expectedReimbursement: resolvedExpected,
                estimatedPayerReimbursement,
                estimatedPatientResponsibility,
                patientPrepayment: recordedPrepayment,
                remainingEstimatedPatientResponsibility,
                calculationStatus: caseReimbursementRes?.success ? 'AUTHORITATIVE_CASE_RPC' : (claim ? 'CLAIM_RECORD' : 'ESTIMATED'),
                scrubStatus: scrubResult?.status || (isBlocked ? 'SCRUB_BLOCKED' : 'PRE_BILL_READY'),
                fatalErrorsCount: scrubResult?.fatal_errors_count || 0,
                warningsCount: scrubResult?.warnings_count || 0,
                paymentStatus
            },
            confidence: isBlocked ? 0.85 : 0.98,
            warnings,
            requiresHumanReview,
            nextRecommendedAgents: !isBlocked ? ['compliance'] : ['coder']
        };
    } catch (err) {
        console.warn('BillingAgent fallback execution:', err.message);
        return {
            agent: 'billing',
            status: 'failed',
            requestId: taskContext.requestId || null,
            error: err.message,
            result: {
                paymentStatus: 'error'
            },
            confidence: 0.5,
            warnings: [err.message],
            requiresHumanReview: true,
            nextRecommendedAgents: []
        };
    }
};
