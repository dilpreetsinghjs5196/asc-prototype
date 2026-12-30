import React, { useState, useMemo, useEffect } from 'react';
import {
  DollarSign,
  Receipt,
  Download,
  Search,
  X,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Eye,
  Layers,
  RefreshCw,
  Link,
  FileCode,
  FileCheck2,
  Upload
} from 'lucide-react';
import edi835RemittanceService, {
  REMITTANCE_BATCH_STATUSES,
  REMITTANCE_BATCH_CONFIG,
  CLAIM_STATUS_CODES,
  COMMON_CARC_CODES,
  REMITTANCE_MATCH_STATUSES,
  calculateRemittanceKpis
} from '../lib/edi835RemittanceService';
import { buildLiveRcmViewPayloads } from '../services/liveCaseLogAnalyticsService';
import { db } from '../lib/supabase';
import './Edi835RemittanceView.css';
import { secureLegacyCsvExport } from '../utils/secureExport';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const mapDbBatchToUi = (b) => ({
  id: b.id,
  facilityId: b.facility_id,
  batchNumber: b.batch_number || `ERA-${b.id}`,
  fileName: b.file_name || 'remittance_835.edi',
  fileHashSha256: b.file_hash_sha256 || '',
  checkEftTraceNumber: b.check_eft_trace_number || 'TRACE-N/A',
  paymentMethodCode: b.payment_method_code || 'ACH',
  totalPaymentAmount: Number(b.total_payment_amount || 0),
  paymentEffectiveDate: b.payment_effective_date || '',
  payerName: b.payer_name || 'PAYER',
  payerIdentifier: b.payer_identifier || '',
  payeeName: b.payee_name || '',
  payeeNpi: b.payee_npi || '',
  status: b.status || REMITTANCE_BATCH_STATUSES.BALANCED_POSTED,
  totalClaimsCount: Number(b.total_claims_count || 0),
  matchedClaimsCount: Number(b.matched_claims_count || 0),
  exceptionClaimsCount: Number(b.exception_claims_count || 0),
  rawPayloadPreview: b.raw_payload_preview || 'Persisted 835 Remittance Batch',
  ingestedAt: b.created_at || b.payment_effective_date || new Date().toISOString(),
  isPersisted: true
});

const mapDbClaimPaymentToUi = (cp) => ({
  id: cp.id,
  batchId: cp.batch_id,
  patientControlNumber: cp.patient_control_number || 'UNKNOWN',
  payerClaimControlNumber: cp.payer_claim_control_number || '',
  claimStatusCode: String(cp.claim_status_code || '1'),
  totalClaimChargeAmount: Number(cp.total_claim_charge_amount || 0),
  totalClaimPaidAmount: Number(cp.total_claim_paid_amount || 0),
  patientResponsibilityAmount: Number(cp.patient_responsibility_amount || 0),
  contractualAdjustmentAmount: Number(cp.contractual_adjustment_amount || 0),
  patientName: cp.patient_name || 'Patient',
  subscriberMemberId: cp.subscriber_member_id || 'N/A',
  primaryPayerName: cp.payer_name || '',
  matchStatus: cp.match_status || REMITTANCE_MATCH_STATUSES.UNMATCHED,
  matchScore: Number(cp.match_score || 0),
  matchedClaimId: cp.matched_claim_id || null,
  matchedSurgeryId: cp.matched_surgery_id || null,
  lines: Array.isArray(cp.lines) ? cp.lines : [],
  isPersisted: true
});

export default function Edi835RemittanceView({
  surgeries = null,
  patients = [],
  cptCodes = [],
  payerContracts = [],
  staffList = [],
  activeFacility = null,
  onBillingUpdated = null
}) {
  const isLiveMode = Array.isArray(surgeries);
  const initialData = useMemo(() => edi835RemittanceService.getBaselineSampleData(), []);
  const livePayloads = useMemo(() => (
    isLiveMode ? buildLiveRcmViewPayloads(surgeries, patients, cptCodes, payerContracts, staffList) : null
  ), [isLiveMode, surgeries, patients, cptCodes, payerContracts, staffList]);
  const liveClaims = useMemo(() => livePayloads?.claimsModel || [], [livePayloads]);
  const awaitingRemittanceCases = useMemo(() => (
    liveClaims.filter(c => !c.has835Feed && Number(c.insurancePendingBalance || 0) > 0)
  ), [liveClaims]);

  const [dbBatches, setDbBatches] = useState([]);
  const [dbClaimPayments, setDbClaimPayments] = useState([]);
  const [localBatches, setLocalBatches] = useState(() => (isLiveMode ? [] : initialData.batches));
  const [localClaimPayments, setLocalClaimPayments] = useState(() => (isLiveMode ? [] : initialData.claimPayments));
  const [exceptions, setExceptions] = useState(() => (isLiveMode ? [] : initialData.exceptions));
  const [activeClaims] = useState(() => (isLiveMode ? [] : initialData.activeClaims));
  const [syncError, setSyncError] = useState(null);
  const [syncNotice, setSyncNotice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importMode, setImportMode] = useState('structured'); // 'structured' | 'raw_x12'
  const [raw835Text, setRaw835Text] = useState('');
  const [structuredForm, setStructuredForm] = useState({
    surgeryId: '',
    patientControlNumber: '',
    patientName: '',
    payerName: '',
    checkEftTraceNumber: '',
    paymentMethodCode: 'ACH',
    paymentEffectiveDate: new Date().toISOString().slice(0, 10),
    claimStatusCode: '1',
    totalChargeAmount: '',
    insurancePaidAmount: '',
    patientResponsibilityAmount: '0',
    contractualAdjustmentAmount: '0',
    carcCodes: ''
  });

  const loadPersisted835Data = async (facId) => {
    try {
      const [bRows, cpRows] = await Promise.all([
        db.getEdi835Batches(facId || null),
        db.getEdi835ClaimPayments(facId || null)
      ]);
      setDbBatches(Array.isArray(bRows) ? bRows.map(mapDbBatchToUi) : []);
      setDbClaimPayments(Array.isArray(cpRows) ? cpRows.map(mapDbClaimPaymentToUi) : []);
    } catch {
      setDbBatches([]);
      setDbClaimPayments([]);
    }
  };

  useEffect(() => {
    if (!isLiveMode) return;
    loadPersisted835Data(activeFacility?.id);
  }, [isLiveMode, activeFacility?.id]);

  const batches = isLiveMode ? [...dbBatches, ...localBatches] : localBatches;
  const claimPayments = isLiveMode ? [...dbClaimPayments, ...localClaimPayments] : localClaimPayments;

  const [activeTab, setActiveTab] = useState(() => (isLiveMode ? 'awaiting' : 'batches')); // 'awaiting' | 'batches' | 'claims' | 'lines' | 'exceptions'
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');

  // Selected for Inspect Modals
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [selectedClaim, setSelectedClaim] = useState(null);
  const [selectedException, setSelectedException] = useState(null);

  // Compute live executive KPIs
  const kpis = useMemo(() => {
    return calculateRemittanceKpis(batches, claimPayments, exceptions);
  }, [batches, claimPayments, exceptions]);

  // Flattened all lines for Tab 3
  const allLines = useMemo(() => {
    const list = [];
    claimPayments.forEach(c => {
      (c.lines || []).forEach((l, idx) => {
        list.push({
          id: `${c.id}-line-${idx}`,
          claimControlNumber: c.patientControlNumber,
          patientName: c.patientName,
          primaryPayerName: c.primaryPayerName,
          ...l
        });
      });
    });
    return list;
  }, [claimPayments]);

  // Filtered Batches
  const filteredBatches = useMemo(() => {
    return batches.filter(b => {
      const matchSearch = searchTerm === '' ||
        b.batchNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.checkEftTraceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.payerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.fileName.toLowerCase().includes(searchTerm.toLowerCase());
      const matchStatus = statusFilter === 'ALL' || b.status === statusFilter;
      const matchMethod = methodFilter === 'ALL' || b.paymentMethodCode === methodFilter;
      return matchSearch && matchStatus && matchMethod;
    });
  }, [batches, searchTerm, statusFilter, methodFilter]);

  // Filtered Claims
  const filteredClaims = useMemo(() => {
    return claimPayments.filter(c => {
      const matchSearch = searchTerm === '' ||
        c.patientControlNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.patientName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.subscriberMemberId.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.primaryPayerName.toLowerCase().includes(searchTerm.toLowerCase());
      const matchStatus = statusFilter === 'ALL' || c.matchStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [claimPayments, searchTerm, statusFilter]);

  // Filtered Lines
  const filteredLines = useMemo(() => {
    return allLines.filter(l => {
      const matchSearch = searchTerm === '' ||
        l.claimControlNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        l.cptCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        l.carcCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        l.patientName.toLowerCase().includes(searchTerm.toLowerCase());
      return matchSearch;
    });
  }, [allLines, searchTerm]);

  // Filtered Exceptions
  const filteredExceptions = useMemo(() => {
    return exceptions.filter(e => {
      const matchSearch = searchTerm === '' ||
        e.patientControlNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        e.patientName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        e.checkEftTraceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        e.errorMessage.toLowerCase().includes(searchTerm.toLowerCase());
      const matchStatus = statusFilter === 'ALL' || e.resolutionStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [exceptions, searchTerm, statusFilter]);

  // Open Import / Post 835 Remittance modal pre-populated with a case if clicked
  const openImportForCase = (liveClaim = null) => {
    const target = liveClaim || awaitingRemittanceCases[0] || liveClaims[0] || null;
    if (target) {
      const pending = Number(target.insurancePendingBalance ?? target.totalAllowedAmount ?? 0);
      const contractual = Math.max(0, round2(Number(target.totalGrossCharge || 0) - Number(target.totalAllowedAmount || 0)));
      setStructuredForm({
        surgeryId: String(target.surgeryId || ''),
        patientControlNumber: target.patientControlNumber || '',
        patientName: target.patientName || '',
        payerName: target.primaryPayerName || '',
        checkEftTraceNumber: `EFT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(target.surgeryId || '001')}`,
        paymentMethodCode: 'ACH',
        paymentEffectiveDate: new Date().toISOString().slice(0, 10),
        claimStatusCode: '1',
        totalChargeAmount: Number(target.totalGrossCharge || 0).toFixed(2),
        insurancePaidAmount: pending > 0 ? pending.toFixed(2) : '0.00',
        patientResponsibilityAmount: Number(target.totalPatientBalance || 0).toFixed(2),
        contractualAdjustmentAmount: contractual.toFixed(2),
        carcCodes: ''
      });
      setImportMode('structured');
    } else {
      setImportMode('raw_x12');
    }
    setShowImportModal(true);
  };

  // Match a parsed 835 claim payment against live surgeries
  const findMatchingSurgeryForPayment = (cp) => {
    if (!isLiveMode || !Array.isArray(surgeries)) return null;
    if (cp.matchedSurgeryId) {
      const byId = surgeries.find(s => String(s.id) === String(cp.matchedSurgeryId));
      if (byId) return byId;
    }
    const ctrl = String(cp.patientControlNumber || '').trim().toUpperCase();
    const matchedLive = liveClaims.find(c =>
      c.patientControlNumber.toUpperCase() === ctrl ||
      `CLM-${c.surgeryId}`.toUpperCase() === ctrl ||
      String(c.surgeryId).toUpperCase() === ctrl
    );
    if (matchedLive) {
      return surgeries.find(s => String(s.id) === String(matchedLive.surgeryId)) || null;
    }
    if (cp.patientName) {
      const pName = cp.patientName.toLowerCase().trim();
      const byName = liveClaims.find(c => c.patientName.toLowerCase().trim() === pName);
      if (byName) return surgeries.find(s => String(s.id) === String(byName.surgeryId)) || null;
    }
    return null;
  };

  // Persist imported 835 batch + update matched surgical cases
  const persistImported835Batch = async ({
    fileName,
    checkEftTraceNumber,
    paymentMethodCode,
    paymentEffectiveDate,
    payerName,
    payerIdentifier = '',
    payeeName = activeFacility?.name || 'ASC Facility',
    payeeNpi = '',
    totalPaymentAmount,
    rawPayloadPreview,
    claimPaymentsList
  }) => {
    setSyncError(null);
    setSyncNotice(null);
    setIsSubmitting(true);

    try {
      const enrichedPayments = claimPaymentsList.map((cp) => {
        const matchedSurg = findMatchingSurgeryForPayment(cp);
        const matchedLive = matchedSurg
          ? liveClaims.find(c => String(c.surgeryId) === String(matchedSurg.id))
          : null;
        return {
          ...cp,
          matchedSurgeryId: matchedSurg?.id || cp.matchedSurgeryId || null,
          matchedClaimId: cp.matchedClaimId || null,
          matchScore: matchedSurg ? 100 : (cp.matchScore || 0),
          matchStatus: matchedSurg ? REMITTANCE_MATCH_STATUSES.MATCHED_EXACT : (cp.matchStatus || REMITTANCE_MATCH_STATUSES.UNMATCHED),
          patientName: cp.patientName || matchedLive?.patientName || 'Patient',
          primaryPayerName: cp.primaryPayerName || payerName
        };
      });

      const matchedCount = enrichedPayments.filter(c => c.matchScore >= 90).length;
      const exceptionCount = enrichedPayments.length - matchedCount;
      const batchStatus = exceptionCount > 0
        ? REMITTANCE_BATCH_STATUSES.BALANCED_EXCEPTIONS
        : REMITTANCE_BATCH_STATUSES.BALANCED_POSTED;

      const batchPayload = {
        facility_id: activeFacility?.id,
        batch_number: `ERA-${paymentEffectiveDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
        file_name: fileName,
        check_eft_trace_number: checkEftTraceNumber,
        payment_method_code: paymentMethodCode,
        total_payment_amount: round2(totalPaymentAmount),
        payment_effective_date: paymentEffectiveDate,
        payer_name: payerName,
        payer_identifier: payerIdentifier || null,
        payee_name: payeeName,
        payee_npi: payeeNpi || null,
        status: batchStatus,
        total_claims_count: enrichedPayments.length,
        matched_claims_count: matchedCount,
        exception_claims_count: exceptionCount,
        raw_payload_preview: rawPayloadPreview || null,
        claimPayments: enrichedPayments
      };

      let savedBatch = null;
      let eraTableMissing = false;
      try {
        savedBatch = await db.importEdi835Batch(batchPayload);
        if (!savedBatch) eraTableMissing = true;
      } catch (batchErr) {
        const msg = batchErr?.message || '';
        if (/does not exist|schema cache|42P01|PGRST/i.test(msg)) {
          eraTableMissing = true;
        } else {
          throw batchErr;
        }
      }

      // Sync each matched payment onto surgeries via db.updateSurgeryBillingAndPayment
      let syncedCases = 0;
      for (const cp of enrichedPayments) {
        if (!cp.matchedSurgeryId) continue;
        const surg = (surgeries || []).find(s => String(s.id) === String(cp.matchedSurgeryId));
        const liveClm = liveClaims.find(c => String(c.surgeryId) === String(cp.matchedSurgeryId));
        if (!surg) continue;

        const curInsPaid = Number(surg.insurance_paid ?? liveClm?.insurancePaidAmount ?? 0);
        const curInsPend = Number(surg.insurance_pending ?? liveClm?.insurancePendingBalance ?? 0);
        const curPtBal = Number(surg.patient_balance ?? liveClm?.totalPatientBalance ?? 0);
        const curPtPaid = Math.max(
          Number(surg.patient_paid ?? liveClm?.patientPaidAmount ?? 0),
          Number(surg.patient_prepayment ?? liveClm?.patientPrepaymentAmount ?? 0)
        );
        const curWriteOff = Number(surg.write_off ?? 0);

        const cpPaid = Number(cp.totalClaimPaidAmount || 0);
        const cpPtResp = Number(cp.patientResponsibilityAmount || 0);
        const cpCoAdj = Number(cp.contractualAdjustmentAmount || 0);
        const isDenied = String(cp.claimStatusCode) === '4' && cpPaid <= 0;

        const nextInsPaid = round2(curInsPaid + cpPaid);
        // Credit already-collected patient prepayments/payments before setting remaining ERA patient responsibility
        const nextPtBal = cpPtResp > 0 ? Math.max(0, round2(cpPtResp - curPtPaid)) : curPtBal;
        const nextInsPend = isDenied
          ? 0
          : Math.max(0, round2(curInsPend - cpPaid - cpCoAdj - (cpPtResp > 0 ? cpPtResp : 0)));
        const nextWriteOff = round2(curWriteOff + cpCoAdj);

        const lineCarcs = (cp.lines || []).map(l => l.carcCode).filter(Boolean);
        const existingCarcs = String(surg.carc_codes || '')
          .split(/[,;\s/|]+/)
          .map(c => c.trim().toUpperCase())
          .filter(Boolean);
        const explicitCarcs = String(cp.carcCodes || '')
          .split(/[,;\s/|]+/)
          .map(c => c.trim().toUpperCase())
          .filter(Boolean);
        const mergedCarcs = Array.from(new Set([...existingCarcs, ...lineCarcs.map(c => c.toUpperCase()), ...explicitCarcs]));

        const billingPatch = {
          facility_id: activeFacility?.id,
          insurance_paid: nextInsPaid,
          insurance_pending: nextInsPend,
          patient_balance: nextPtBal,
          write_off: nextWriteOff,
          remittance_date: paymentEffectiveDate,
          paid_at: cpPaid > 0 ? paymentEffectiveDate : (surg.paid_at || undefined),
          claim_status: isDenied ? 'DENIED' : (nextInsPend <= 0.01 ? 'PAID' : 'PARTIALLY_PAID'),
          payment_status: isDenied
            ? 'DENIED'
            : (nextInsPend <= 0.01 && nextPtBal <= 0.01 ? 'PAID' : (nextInsPaid > 0 || curPtPaid > 0 ? 'PARTIAL' : 'PENDING_INSURANCE')),
          ...(mergedCarcs.length > 0 ? { carc_codes: mergedCarcs.join(', ') } : {})
        };

        const updatedSurg = await db.updateSurgeryBillingAndPayment(surg.id, billingPatch);
        onBillingUpdated?.(surg.id, updatedSurg || billingPatch);
        syncedCases += 1;
      }

      if (!eraTableMissing) {
        await loadPersisted835Data(activeFacility?.id);
      } else {
        const localBatch = {
          id: `era-local-${Date.now()}`,
          facilityId: activeFacility?.id || 'local',
          batchNumber: batchPayload.batch_number,
          fileName,
          checkEftTraceNumber,
          paymentMethodCode,
          totalPaymentAmount: round2(totalPaymentAmount),
          paymentEffectiveDate,
          payerName,
          payerIdentifier,
          payeeName,
          payeeNpi,
          status: batchStatus,
          totalClaimsCount: enrichedPayments.length,
          matchedClaimsCount: matchedCount,
          exceptionClaimsCount: exceptionCount,
          rawPayloadPreview,
          ingestedAt: new Date().toISOString(),
          isPersisted: false
        };
        setLocalBatches(prev => [localBatch, ...prev]);
        setLocalClaimPayments(prev => [
          ...enrichedPayments.map((cp, idx) => ({ ...cp, id: `cp-local-${Date.now()}-${idx}`, isPersisted: false })),
          ...prev
        ]);
      }

      setSyncNotice(
        eraTableMissing
          ? `Synced remittance ($${round2(totalPaymentAmount).toFixed(2)}) directly onto ${syncedCases} surgical case(s) (Migration 056 835 tables not yet created).`
          : `Imported 835 batch ${batchPayload.batch_number} ($${round2(totalPaymentAmount).toFixed(2)}) and synced ${syncedCases} matched surgical case(s).`
      );
      setShowImportModal(false);
    } catch (err) {
      const msg = err?.message || 'Unable to import 835 remittance.';
      const isRls = /row-level security|permission|policy|42501|unauthorized|forbidden/i.test(msg);
      setSyncError(
        isRls
          ? `Supabase RLS blocked 835 remittance import (${msg}). Admin or billing authorization is required.`
          : `835 import failed: ${msg}`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (importMode === 'raw_x12') {
      const parsed = edi835RemittanceService.parseEdi835Content(raw835Text);
      if (!parsed.success) {
        setSyncError(`EDI 835 Parse Error: ${parsed.error}`);
        return;
      }
      const matched = edi835RemittanceService.matchPaymentsAgainstClaims(
        parsed.claimPayments,
        liveClaims,
        surgeries || []
      );
      await persistImported835Batch({
        fileName: `ERA835_${parsed.paymentEffectiveDate.replace(/-/g, '')}.x12`,
        checkEftTraceNumber: parsed.checkEftTraceNumber,
        paymentMethodCode: parsed.paymentMethodCode,
        paymentEffectiveDate: parsed.paymentEffectiveDate,
        payerName: parsed.payerName,
        payerIdentifier: parsed.payerIdentifier,
        payeeName: parsed.payeeName,
        payeeNpi: parsed.payeeNpi,
        totalPaymentAmount: parsed.totalPaymentAmount,
        rawPayloadPreview: raw835Text,
        claimPaymentsList: matched
      });
      return;
    }

    const paidAmt = Number(structuredForm.insurancePaidAmount || 0);
    const chargeAmt = Number(structuredForm.totalChargeAmount || 0);
    const ptResp = Number(structuredForm.patientResponsibilityAmount || 0);
    const coAdj = Number(structuredForm.contractualAdjustmentAmount || 0);
    const carcList = structuredForm.carcCodes
      .split(/[,;\s/|]+/)
      .map(c => c.trim().toUpperCase())
      .filter(Boolean);

    const cp = {
      patientControlNumber: structuredForm.patientControlNumber || `CLM-${structuredForm.surgeryId}`,
      payerClaimControlNumber: `ICN-${structuredForm.checkEftTraceNumber || Date.now()}`,
      claimStatusCode: structuredForm.claimStatusCode,
      totalClaimChargeAmount: chargeAmt,
      totalClaimPaidAmount: paidAmt,
      patientResponsibilityAmount: ptResp,
      contractualAdjustmentAmount: coAdj,
      patientName: structuredForm.patientName,
      subscriberMemberId: 'ON-FILE',
      matchedSurgeryId: structuredForm.surgeryId || null,
      carcCodes: carcList.join(', '),
      lines: carcList.map((code, idx) => ({
        revenueCode: '0490',
        cptCode: 'CASE',
        lineChargeAmount: idx === 0 ? chargeAmt : 0,
        linePaidAmount: idx === 0 ? paidAmt : 0,
        carcCode: code,
        carcAmount: idx === 0 ? coAdj : 0,
        unitsPaid: 1
      }))
    };

    await persistImported835Batch({
      fileName: `ERA_POST_${structuredForm.patientControlNumber || structuredForm.surgeryId}.json`,
      checkEftTraceNumber: structuredForm.checkEftTraceNumber || `EFT-${Date.now()}`,
      paymentMethodCode: structuredForm.paymentMethodCode,
      paymentEffectiveDate: structuredForm.paymentEffectiveDate,
      payerName: structuredForm.payerName || 'Primary Payer',
      totalPaymentAmount: paidAmt,
      rawPayloadPreview: `Manual ERA Remit Posting | Trace: ${structuredForm.checkEftTraceNumber} | Claim: ${cp.patientControlNumber} | Paid: $${paidAmt.toFixed(2)}`,
      claimPaymentsList: [cp]
    });
  };

  // Sample Preview Ingestion (kept for non-live preview mode)
  const handleSimulateIngestion = () => {
    if (isLiveMode) {
      openImportForCase();
      return;
    }
    const rawSample = `ISA*00*          *00*          *ZZ*AETNAHEALTH    *ZZ*NAPLESSURG     *261104*1400*^*00501*000098599*0*P*:~GS*HP*AETNAHEALTH*NAPLESSURG*20261104*1400*3*X*005010X221A1~ST*835*0003*005010X221A1~BPR*I*1100.00*C*ACH*CCP*01*123456789*DA*987654321*1942049182**01*999999999*DA*111111111*20261104~TRN*1*EFT-9912048819*1942049182~N1*PR*AETNA COMMERCIAL HEALTH~N1*PE*NAPLES SURGERY CENTER*XX*1942049182~CLP*CLM-2026-0893*1*2450.00*1100.00*0.00*12*ICN-9912048819~NM1*QC*1*HAYES*DEVON****MI*AET773410~SVC*HC:45385:SG*1850.00*850.00**1~CAS*CO*45*1000.00~SVC*HC:99070:SG*600.00*250.00**1~CAS*CO*45*350.00~SE*16*0003~GE*1*3~IEA*1*000098599~`;

    const parsed = edi835RemittanceService.parseEdi835Content(rawSample);
    if (!parsed.success) {
      alert('835 Simulation error: ' + parsed.error);
      return;
    }

    const matchedPayments = edi835RemittanceService.matchPaymentsAgainstClaims(
      parsed.claimPayments,
      activeClaims,
      []
    );

    const newBatch = {
      id: `era-835-sim-${Date.now()}`,
      facilityId: 'fac-naples-01',
      batchNumber: `ERA-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-SIM`,
      fileName: `ERA835_SIM_${Date.now()}.x12`,
      fileHashSha256: '7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',
      checkEftTraceNumber: parsed.checkEftTraceNumber,
      paymentMethodCode: parsed.paymentMethodCode,
      totalPaymentAmount: parsed.totalPaymentAmount,
      paymentEffectiveDate: parsed.paymentEffectiveDate,
      payerName: parsed.payerName,
      payerIdentifier: '00320',
      payeeName: parsed.payeeName,
      payeeNpi: parsed.payeeNpi,
      status: REMITTANCE_BATCH_STATUSES.BALANCED_POSTED,
      totalClaimsCount: matchedPayments.length,
      matchedClaimsCount: matchedPayments.filter(c => c.matchScore >= 90).length,
      exceptionClaimsCount: matchedPayments.filter(c => c.matchScore < 90).length,
      rawPayloadPreview: rawSample,
      ingestedAt: new Date().toISOString(),
      isPersisted: false
    };

    setLocalBatches(prev => [newBatch, ...prev]);
    setLocalClaimPayments(prev => [...matchedPayments, ...prev]);
    alert(`Successfully processed 835 Remittance Check ${newBatch.checkEftTraceNumber} ($${newBatch.totalPaymentAmount.toFixed(2)})! 100% balanced and re-associated.`);
  };

  // Resolve Exception
  const handleResolveException = (excId, targetClaimId) => {
    setExceptions(prev => prev.map(e => {
      if (e.id === excId) {
        return {
          ...e,
          resolutionStatus: 'RESOLVED',
          resolutionAction: `MANUAL_REASSOCIATE_${targetClaimId || 'POSTED'}`,
          resolvedAt: new Date().toISOString()
        };
      }
      return e;
    }));
    setSelectedException(null);
  };

  // Export CSV
  const handleExportCsv = () => {
    const headers = ['Batch Number', 'EFT / Check #', 'Payer', 'Effective Date', 'Total Payment', 'Claims Count', 'Matched', 'Status', 'Ingested At'];
    const rows = batches.map(b => [
      b.batchNumber,
      b.checkEftTraceNumber,
      b.payerName,
      b.paymentEffectiveDate,
      `$${b.totalPaymentAmount.toFixed(2)}`,
      b.totalClaimsCount,
      b.matchedClaimsCount,
      b.status,
      b.ingestedAt
    ]);

    // Server-authorized, audited, PHI-minimised export (src/utils/secureExport.js).
    secureLegacyCsvExport({ fileName: `edi_835_remittance_summary_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, tableName: 'Edi835RemittanceView' });
  };

  return (
    <div className="edi835-container">
      {/* Top Header Toolbar */}
      <div className="edi835-topbar">
        <div className="edi835-topbar-left">
          <div className="edi835-header-icon-badge">
            <Receipt size={22} />
          </div>
          <div>
            <h1 className="edi835-title">835 Remittance Advice & Electronic Posting Engine</h1>
            <p className="edi835-subtitle" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>ANSI ASC X12 835 ERA Ingestion, CLP Adjudication, Line-Level CARC Balancing & Auto-Post Reassociation</span>
              <span className={`edi835-badge ${isLiveMode ? 'edi835-badge-emerald' : 'edi835-badge-amber'}`}>
                {isLiveMode ? `Live Persisted (${batches.length} ERA batches)` : 'Preview / Sample Mode'}
              </span>
            </p>
          </div>
        </div>

        <div className="edi835-topbar-right">
          {isLiveMode ? (
            <button onClick={() => openImportForCase()} className="edi835-action-btn edi835-primary-btn" title="Import or Post 835 Remittance">
              <Upload size={14} />
              <span>Import / Post 835 Remittance</span>
            </button>
          ) : (
            <button onClick={handleSimulateIngestion} className="edi835-action-btn edi835-primary-btn" title="Simulate 835 Inbound Remittance">
              <RefreshCw size={14} />
              <span>Simulate 835 Ingestion</span>
            </button>
          )}
          <button onClick={handleExportCsv} className="edi835-action-btn edi835-export-btn" title="Export Remittance Summary">
            <Download size={14} />
            <span>Export Summary CSV</span>
          </button>
        </div>
      </div>

      {syncError && (
        <div
          role="alert"
          style={{
            background: 'rgba(244, 63, 94, 0.12)',
            border: '1px solid rgba(244, 63, 94, 0.4)',
            color: '#f43f5e',
            borderRadius: '8px',
            padding: '10px 14px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '0.8125rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} />
            <span>{syncError}</span>
          </div>
          <button type="button" onClick={() => setSyncError(null)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {syncNotice && (
        <div
          style={{
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            color: '#059669',
            borderRadius: '8px',
            padding: '10px 14px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '0.8125rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} />
            <span>{syncNotice}</span>
          </div>
          <button type="button" onClick={() => setSyncNotice(null)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* 4 Executive KPI Cards */}
      {/* 835 Remittance & Collections Executive Dashboard (All Live Data) */}
      {(() => {
        const fmtUsd = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
        const pendingTotal = awaitingRemittanceCases.reduce((s, c) => s + Number(c.insurancePendingBalance || 0), 0);
        const totalDeposited = Math.max(0, Number(kpis.totalRemittanceAmount || 0));
        const unapplied = Math.max(0, Number(kpis.unappliedAtRiskAmount || 0));
        const totalPipeline = Math.max(1, pendingTotal + totalDeposited);
        const awaitingCount = awaitingRemittanceCases.length;
        const adjCount = Number(kpis.totalClaimsAdjudicated || 0);
        const totalCasesPipeline = Math.max(1, awaitingCount + adjCount);
        const matchPct = Number(kpis.autoPostMatchRatePct || 0);
        const payerTotals = new Map();
        for (const c of awaitingRemittanceCases) {
          const p = String(c.primaryPayerName || 'Unknown Payer').trim();
          payerTotals.set(p, (payerTotals.get(p) || 0) + Number(c.insurancePendingBalance || 0));
        }
        const topPayersPending = [...payerTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
        const maxPayerPending = Math.max(1, ...topPayersPending.map(([, v]) => v));

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
            {/* 1. Hero Banner */}
            <div style={{
              background: 'linear-gradient(90deg, #059669 0%, #0f766e 58%, #064e3b 100%)',
              borderRadius: '14px',
              padding: '15px 18px',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px'
            }}>
              <div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>835 Remittance &amp; Electronic Posting</div>
                <div style={{ fontSize: '0.75rem', opacity: 0.84 }}>
                  Drive electronic posting accuracy, monitor awaiting remittances, and clear unapplied cash exceptions.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  border: '1px solid rgba(255,255,255,0.32)',
                  color: '#fff',
                  borderRadius: '9px',
                  padding: '7px 14px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                ↑ Import / Post 835
              </button>
            </div>

            {/* 2. 6-Card KPI Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '10px' }}>
              {[
                { label: 'Awaiting Remittance', val: fmtUsd(pendingTotal), sub: `${awaitingCount} open case(s)`, color: '#2563eb' },
                { label: 'Total Deposited', val: fmtUsd(totalDeposited), sub: `${kpis.totalBatches} check/EFT batches`, color: '#059669' },
                { label: 'Auto-Post Match Rate', val: `${matchPct}%`, sub: 'Patient Control # match', color: matchPct >= 90 ? '#059669' : '#d97706' },
                { label: 'Adjudicated Claims', val: String(adjCount), sub: 'CLP payments processed', color: '#0284c7' },
                { label: 'Open Exceptions', val: String(kpis.openExceptionsCount || 0), sub: 'Needs review', color: (kpis.openExceptionsCount || 0) > 0 ? '#dc2626' : '#059669' },
                { label: 'Unapplied Cash', val: fmtUsd(unapplied), sub: 'At-risk balance', color: '#7c3aed' }
              ].map((k) => (
                <div key={k.label} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '11px 13px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{k.label}</span>
                  <span style={{ fontSize: '1.22rem', fontWeight: 800, color: k.color }}>{k.val}</span>
                  <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>{k.sub}</span>
                </div>
              ))}
            </div>

            {/* 3. Middle 3-Column Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.55fr) minmax(240px, 1fr) minmax(260px, 1fr)', gap: '12px' }}>
              {/* Cases Awaiting Remittance Queue */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--text-primary)' }}>Remittance Work Queue</span>
                  <button type="button" onClick={() => setActiveTab('awaiting')} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '999px', padding: '3px 10px', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}>
                    All ({awaitingCount})
                  </button>
                </div>
                {awaitingRemittanceCases.length === 0 ? (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', padding: '20px 0', textAlign: 'center' }}>No cases awaiting 835 remittance.</div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem' }}>
                      <thead>
                        <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-card)', textAlign: 'left' }}>
                          <th style={{ padding: '5px 4px' }}>Patient / Claim</th>
                          <th style={{ padding: '5px 4px' }}>Payer</th>
                          <th style={{ padding: '5px 4px', textAlign: 'right' }}>Pending</th>
                          <th style={{ padding: '5px 4px', textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {awaitingRemittanceCases.slice(0, 5).map((c) => (
                          <tr key={c.id || c.claimNumber} style={{ borderBottom: '1px solid var(--border-card)' }}>
                            <td style={{ padding: '6px 4px', fontWeight: 700, color: 'var(--text-primary)' }}>
                              {c.patientName || c.claimNumber}
                              <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)', fontWeight: 500 }}>{c.serviceDate || c.dos || '—'}</div>
                            </td>
                            <td style={{ padding: '6px 4px', color: 'var(--text-secondary)' }}>{c.primaryPayerName || '—'}</td>
                            <td style={{ padding: '6px 4px', textAlign: 'right', fontWeight: 700, color: '#059669' }}>{fmtUsd(c.insurancePendingBalance)}</td>
                            <td style={{ padding: '6px 4px', textAlign: 'right' }}>
                              <button type="button" onClick={() => setActiveTab('awaiting')} style={{ background: 'none', border: '1px solid #059669', color: '#059669', borderRadius: '6px', padding: '2px 7px', fontSize: '0.66rem', fontWeight: 700, cursor: 'pointer' }}>
                                View →
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Electronic Posting Funnel */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--text-primary)' }}>Electronic Posting Funnel</div>
                {[
                  { label: 'Total Claims Pipeline', val: `${awaitingCount + adjCount} claims`, pct: 100, bg: 'linear-gradient(90deg, #0ea5e9, #2563eb)' },
                  { label: 'Awaiting 835 ERA', val: `${awaitingCount} claims`, pct: Math.round((awaitingCount / totalCasesPipeline) * 100), bg: 'linear-gradient(90deg, #3b82f6, #4f46e5)' },
                  { label: 'Adjudicated (CLP)', val: `${adjCount} claims`, pct: Math.round((adjCount / totalCasesPipeline) * 100), bg: 'linear-gradient(90deg, #7c3aed, #a855f7)' }
                ].map((s) => (
                  <div key={s.label} style={{ background: s.bg, borderRadius: '10px', padding: '9px 11px', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: '0.66rem', opacity: 0.88 }}>{s.label}</div>
                      <div style={{ fontSize: '0.96rem', fontWeight: 800 }}>{s.val}</div>
                    </div>
                    <span style={{ background: 'rgba(255,255,255,0.2)', padding: '2px 7px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 700 }}>{s.pct}%</span>
                  </div>
                ))}
              </div>

              {/* Dark Navy Opportunity Card */}
              <div style={{ background: 'linear-gradient(135deg, #064e3b 0%, #0f766e 100%)', borderRadius: '14px', padding: '14px', color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '10px' }}>
                <div>
                  <div style={{ fontSize: '0.72rem', opacity: 0.8 }}>Pending Posting Opportunity</div>
                  <div style={{ fontSize: '1.6rem', fontWeight: 800, lineHeight: 1.1 }}>{fmtUsd(pendingTotal + unapplied)}</div>
                  <div style={{ fontSize: '0.66rem', opacity: 0.72 }}>Awaiting 835 + unapplied cash</div>
                </div>
                <div style={{ display: 'flex', height: '8px', borderRadius: '999px', overflow: 'hidden', background: 'rgba(255,255,255,0.14)' }}>
                  <div style={{ width: `${Math.round((pendingTotal / totalPipeline) * 100)}%`, background: '#38bdf8' }} />
                  <div style={{ width: `${Math.round((totalDeposited / totalPipeline) * 100)}%`, background: '#34d399' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.7rem', opacity: 0.92 }}>
                  <div>✓ Post incoming 835 ERA batches</div>
                  <div>✓ Clear {kpis.openExceptionsCount || 0} open remittance exception(s)</div>
                  <div>✓ Verify Patient Control # matches</div>
                </div>
                <button type="button" onClick={() => setIsImportModalOpen(true)} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '8px', padding: '7px 12px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                  Take Recommended Actions →
                </button>
              </div>
            </div>

            {/* 4. Top Pending Payers Breakdown */}
            {topPayersPending.length > 0 && (
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--text-primary)' }}>Top Pending Remittance Segments (by Payer)</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                  {topPayersPending.map(([payer, amt]) => (
                    <div key={payer} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.74rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{payer}</span>
                        <span style={{ fontWeight: 700, color: '#2563eb' }}>{fmtUsd(amt)}</span>
                      </div>
                      <div style={{ height: '7px', borderRadius: '999px', background: 'rgba(148,163,184,0.18)', overflow: 'hidden' }}>
                        <div style={{ width: `${Math.max(6, Math.round((amt / maxPayerPending) * 100))}%`, height: '100%', background: 'linear-gradient(90deg, #6366f1, #a855f7)', borderRadius: '999px' }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      <div className="edi835-kpi-banner-grid">
        <div className="edi835-kpi-card edi835-highlight-card">
          <div className="edi835-kpi-header">
            <span className="edi835-kpi-label">Total Remittance Deposited</span>
            <DollarSign size={16} style={{ color: '#0284c7' }} />
          </div>
          <div className="edi835-kpi-value-row">
            <span className="edi835-kpi-value">${kpis.totalRemittanceAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="edi835-kpi-footnote">Across {kpis.totalBatches} check/EFT batches</div>
        </div>

        <div className="edi835-kpi-card edi835-success-card">
          <div className="edi835-kpi-header">
            <span className="edi835-kpi-label">Auto-Post Match Rate</span>
            <CheckCircle2 size={16} style={{ color: '#10b981' }} />
          </div>
          <div className="edi835-kpi-value-row">
            <span className="edi835-kpi-value" style={{ color: '#059669' }}>{kpis.autoPostMatchRatePct}%</span>
          </div>
          <div className="edi835-kpi-footnote">Exact Patient Control # reassociation</div>
        </div>

        <div className="edi835-kpi-card edi835-highlight-card">
          <div className="edi835-kpi-header">
            <span className="edi835-kpi-label">Adjudicated Claims</span>
            <FileCheck2 size={16} style={{ color: '#0284c7' }} />
          </div>
          <div className="edi835-kpi-value-row">
            <span className="edi835-kpi-value" style={{ color: '#0284c7' }}>{kpis.totalClaimsAdjudicated}</span>
          </div>
          <div className="edi835-kpi-footnote">CLP Claim-level payments processed</div>
        </div>

        <div className="edi835-kpi-card edi835-warning-card">
          <div className="edi835-kpi-header">
            <span className="edi835-kpi-label">Open Remittance Exceptions</span>
            <AlertTriangle size={16} style={{ color: '#d97706' }} />
          </div>
          <div className="edi835-kpi-value-row">
            <span className="edi835-kpi-value" style={{ color: '#d97706' }}>{kpis.openExceptionsCount}</span>
          </div>
          <div className="edi835-kpi-footnote">${kpis.unappliedAtRiskAmount.toLocaleString()} unapplied cash</div>
        </div>
      </div>

      {/* Tab Navigation Strip */}
      <div className="edi835-tabs-bar">
        <div className="edi835-tab-navigation">
          {isLiveMode && (
            <button
              className={`edi835-tab-btn ${activeTab === 'awaiting' ? 'active' : ''}`}
              onClick={() => { setActiveTab('awaiting'); setStatusFilter('ALL'); }}
            >
              <AlertTriangle size={15} />
              <span>Cases Awaiting Remittance ({awaitingRemittanceCases.length})</span>
            </button>
          )}
          <button
            className={`edi835-tab-btn ${activeTab === 'batches' ? 'active' : ''}`}
            onClick={() => { setActiveTab('batches'); setStatusFilter('ALL'); }}
          >
            <Layers size={15} />
            <span>Remittance Batches & Checks ({batches.length})</span>
          </button>
          <button
            className={`edi835-tab-btn ${activeTab === 'claims' ? 'active' : ''}`}
            onClick={() => { setActiveTab('claims'); setStatusFilter('ALL'); }}
          >
            <Receipt size={15} />
            <span>Claim Payments & Adjudication ({claimPayments.length})</span>
          </button>
          <button
            className={`edi835-tab-btn ${activeTab === 'lines' ? 'active' : ''}`}
            onClick={() => { setActiveTab('lines'); setStatusFilter('ALL'); }}
          >
            <FileCode size={15} />
            <span>Line-Level Remittance & CARC Splits ({allLines.length})</span>
          </button>
          <button
            className={`edi835-tab-btn ${activeTab === 'exceptions' ? 'active' : ''}`}
            onClick={() => { setActiveTab('exceptions'); setStatusFilter('ALL'); }}
          >
            <AlertCircle size={15} />
            <span>Remittance Exceptions ({exceptions.filter(e => e.resolutionStatus === 'OPEN').length})</span>
          </button>
        </div>
      </div>

      {/* Dedicated Filter & Search Toolbar */}
      <div className="edi835-toolbar">
        <div className="edi835-toolbar-left">
          <div className="edi835-search-box">
            <Search size={15} className="edi835-search-icon" />
            <input
              type="text"
              placeholder={
                activeTab === 'batches'
                  ? 'Search by check/EFT #, batch, payer...'
                  : activeTab === 'claims'
                  ? 'Search by control #, patient, member ID...'
                  : activeTab === 'lines'
                  ? 'Search by CPT, rev code, CARC, patient...'
                  : 'Search exceptions by patient, trace #...'
              }
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="edi835-search-input"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="edi835-clear-btn" title="Clear search">
                <X size={14} />
              </button>
            )}
          </div>

          {activeTab === 'batches' && (
            <div className="edi835-filter-group">
              <label className="edi835-filter-label">Method:</label>
              <select value={methodFilter} onChange={e => setMethodFilter(e.target.value)} className="edi835-select">
                <option value="ALL">All Methods</option>
                <option value="ACH">ACH Direct Deposit</option>
                <option value="CHK">Paper Check</option>
              </select>
            </div>
          )}

          <div className="edi835-filter-group">
            <label className="edi835-filter-label">Status:</label>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="edi835-select">
              <option value="ALL">All Statuses</option>
              {activeTab === 'batches' && Object.values(REMITTANCE_BATCH_STATUSES).map(s => (
                <option key={s} value={s}>{REMITTANCE_BATCH_CONFIG[s]?.label || s}</option>
              ))}
              {activeTab === 'claims' && Object.values(REMITTANCE_MATCH_STATUSES).map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
              {activeTab === 'exceptions' && (
                <>
                  <option value="OPEN">Open Exceptions</option>
                  <option value="RESOLVED">Resolved Exceptions</option>
                </>
              )}
            </select>
          </div>

          {(searchTerm || statusFilter !== 'ALL' || methodFilter !== 'ALL') && (
            <button
              onClick={() => { setSearchTerm(''); setStatusFilter('ALL'); setMethodFilter('ALL'); }}
              className="edi835-reset-btn"
            >
              Clear Filters
            </button>
          )}
        </div>

        <div className="edi835-toolbar-right">
          <span className="edi835-results-badge">
            Showing <strong style={{ color: '#059669' }}>{
              activeTab === 'awaiting' ? awaitingRemittanceCases.length :
              activeTab === 'batches' ? filteredBatches.length :
              activeTab === 'claims' ? filteredClaims.length :
              activeTab === 'lines' ? filteredLines.length :
              filteredExceptions.length
            }</strong> records
          </span>
        </div>
      </div>

      {/* TAB 0 (LIVE): CASES AWAITING 835 REMITTANCE */}
      {activeTab === 'awaiting' && isLiveMode && (
        <div className="table-responsive">
          <table className="edi835-table">
            <thead>
              <tr>
                <th style={{ width: '140px' }}>Claim Control #</th>
                <th style={{ width: '170px' }}>Patient & DOS</th>
                <th style={{ width: '190px' }}>Procedure</th>
                <th style={{ width: '170px' }}>Primary Payer</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Billed Charge</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Ins Pending</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Pt Balance</th>
                <th style={{ width: '130px', textAlign: 'center' }}>Claim Status</th>
                <th style={{ width: '150px', textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {awaitingRemittanceCases.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-secondary)' }}>
                    All active insured cases have remittance records synced or zero pending insurance balance.
                  </td>
                </tr>
              ) : (
                awaitingRemittanceCases
                  .filter(c => {
                    const q = searchTerm.trim().toLowerCase();
                    if (!q) return true;
                    return c.patientControlNumber.toLowerCase().includes(q) ||
                      c.patientName.toLowerCase().includes(q) ||
                      c.primaryPayerName.toLowerCase().includes(q);
                  })
                  .map(c => (
                    <tr key={c.id}>
                      <td style={{ fontWeight: 600, color: '#0284c7', fontFamily: 'monospace' }}>
                        {c.patientControlNumber}
                      </td>
                      <td>
                        <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{c.patientName}</div>
                        <div style={{ fontSize: '0.6875rem', color: '#64748b' }}>DOS: {c.dateOfService}</div>
                      </td>
                      <td style={{ fontSize: '0.7813rem', color: 'var(--text-secondary)' }}>{c.procedureName}</td>
                      <td style={{ fontSize: '0.7813rem', color: 'var(--text-secondary)' }}>{c.primaryPayerName}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                        ${Number(c.totalGrossCharge || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#d97706' }}>
                        ${Number(c.insurancePendingBalance || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                        ${Number(c.totalPatientBalance || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className="edi835-badge edi835-badge-amber">{c.claim_status || c.rcmStatus}</span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => openImportForCase(c)}
                          className="edi835-action-btn edi835-primary-btn"
                          style={{ padding: '5px 10px', fontSize: '0.7188rem' }}
                        >
                          <Upload size={12} />
                          <span>Post 835 Remit</span>
                        </button>
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 1: REMITTANCE BATCHES */}
      {activeTab === 'batches' && (
        <div className="table-responsive">
          <table className="edi835-table">
            <thead>
              <tr>
                <th style={{ width: '160px' }}>Batch Number</th>
                <th style={{ width: '180px' }}>EFT / Check Trace #</th>
                <th style={{ width: '110px', textAlign: 'center' }}>Method</th>
                <th style={{ width: '200px' }}>Payer & Submitter</th>
                <th style={{ width: '130px' }}>Payment Date</th>
                <th style={{ width: '140px', textAlign: 'right' }}>Total Payment</th>
                <th style={{ width: '100px', textAlign: 'center' }}>Claims</th>
                <th style={{ width: '100px', textAlign: 'center' }}>Matched</th>
                <th style={{ width: '150px', textAlign: 'center' }}>Batch Status</th>
                <th style={{ width: '100px', textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredBatches.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-secondary)' }}>
                    No remittance batches match active filter criteria.
                  </td>
                </tr>
              ) : (
                filteredBatches.map(b => {
                  const cfg = REMITTANCE_BATCH_CONFIG[b.status] || {};
                  return (
                    <tr key={b.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0284c7', fontFamily: 'monospace' }}>{b.batchNumber}</div>
                        <div style={{ fontSize: '0.6875rem', color: '#64748b' }}>{new Date(b.ingestedAt).toLocaleString()}</div>
                        <span className={`edi835-badge ${b.isPersisted ? 'edi835-badge-emerald' : 'edi835-badge-slate'}`} style={{ marginTop: '3px', display: 'inline-block', fontSize: '0.625rem' }}>
                          {b.isPersisted ? 'Persisted DB' : (isLiveMode ? 'Synced to Case' : 'Preview')}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'monospace' }}>{b.checkEftTraceNumber}</div>
                        <div style={{ fontSize: '0.6875rem', color: '#64748b' }}>File: {b.fileName}</div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className="edi835-badge edi835-badge-sky">{b.paymentMethodCode}</span>
                      </td>
                      <td>
                        <div style={{ fontSize: '0.7813rem', color: 'var(--text-secondary)' }}>{b.payerName}</div>
                        <div style={{ fontSize: '0.6875rem', color: '#64748b' }}>Payer ID: {b.payerIdentifier || 'N/A'}</div>
                      </td>
                      <td>{b.paymentEffectiveDate}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600, fontFamily: 'monospace', color: '#059669' }}>
                        ${b.totalPaymentAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 600 }}>{b.totalClaimsCount}</td>
                      <td style={{ textAlign: 'center', fontWeight: 600, color: '#059669' }}>{b.matchedClaimsCount}</td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={`edi835-badge ${
                          b.status === REMITTANCE_BATCH_STATUSES.BALANCED_POSTED ? 'edi835-badge-emerald' :
                          b.status === REMITTANCE_BATCH_STATUSES.BALANCED_EXCEPTIONS ? 'edi835-badge-amber' :
                          'edi835-badge-sky'
                        }`}>
                          {cfg.label || b.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button onClick={() => setSelectedBatch(b)} className="edi835-inspect-btn">
                          <Eye size={13} style={{ color: '#0284c7' }} />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: CLAIM PAYMENTS & ADJUDICATION */}
      {activeTab === 'claims' && (
        <div className="table-responsive">
          <table className="edi835-table">
            <thead>
              <tr>
                <th style={{ width: '160px' }}>Patient Control #</th>
                <th style={{ width: '180px' }}>Patient & Member ID</th>
                <th style={{ width: '130px', textAlign: 'center' }}>Claim Status</th>
                <th style={{ width: '130px', textAlign: 'right' }}>Billed Charge</th>
                <th style={{ width: '130px', textAlign: 'right' }}>Paid Amount</th>
                <th style={{ width: '130px', textAlign: 'right' }}>Contractual (CO)</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Patient (PR)</th>
                <th style={{ width: '140px', textAlign: 'center' }}>Match Confidence</th>
                <th style={{ width: '100px', textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredClaims.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-secondary)' }}>
                    No claim payments match the active filter criteria.
                  </td>
                </tr>
              ) : (
                filteredClaims.map(c => {
                  const statusCfg = CLAIM_STATUS_CODES[c.claimStatusCode] || {};
                  const isMatched = c.matchScore >= 90;
                  return (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0284c7', fontFamily: 'monospace' }}>{c.patientControlNumber}</div>
                        <div style={{ fontSize: '0.6875rem', color: '#64748b' }}>ICN: {c.payerClaimControlNumber || 'N/A'}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{c.patientName}</div>
                        <div style={{ fontSize: '0.6875rem', color: '#64748b', fontFamily: 'monospace' }}>ID: {c.subscriberMemberId}</div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className="edi835-badge edi835-badge-sky">
                          {statusCfg.label || `Status ${c.claimStatusCode}`}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, fontFamily: 'monospace' }}>
                        ${c.totalClaimChargeAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, fontFamily: 'monospace', color: '#059669' }}>
                        ${c.totalClaimPaidAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#d97706' }}>
                        ${c.contractualAdjustmentAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                        ${c.patientResponsibilityAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={`edi835-badge ${isMatched ? 'edi835-badge-emerald' : 'edi835-badge-rose'}`}>
                          {c.matchScore}% {isMatched ? 'Matched' : 'Unmatched'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button onClick={() => setSelectedClaim(c)} className="edi835-inspect-btn">
                          <Eye size={13} style={{ color: '#0284c7' }} />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: LINE-LEVEL REMITTANCE & CARC SPLITS */}
      {activeTab === 'lines' && (
        <div className="table-responsive">
          <table className="edi835-table">
            <thead>
              <tr>
                <th style={{ width: '150px' }}>Patient Control #</th>
                <th style={{ width: '170px' }}>Patient</th>
                <th style={{ width: '90px' }}>Rev Code</th>
                <th style={{ width: '130px' }}>CPT / Modifiers</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Line Charge</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Line Paid</th>
                <th style={{ width: '170px' }}>CARC Code & Description</th>
                <th style={{ width: '120px', textAlign: 'right' }}>CARC Amount</th>
                <th style={{ width: '80px', textAlign: 'center' }}>Units</th>
              </tr>
            </thead>
            <tbody>
              {filteredLines.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-secondary)' }}>
                    No itemized service line remittances found.
                  </td>
                </tr>
              ) : (
                filteredLines.map(l => {
                  const carcMeta = COMMON_CARC_CODES[l.carcCode] || {};
                  return (
                    <tr key={l.id}>
                      <td style={{ fontWeight: 600, color: '#0284c7', fontFamily: 'monospace' }}>
                        {l.claimControlNumber}
                      </td>
                      <td>{l.patientName}</td>
                      <td><span className="edi835-badge edi835-badge-slate">{l.revenueCode || '0490'}</span></td>
                      <td>
                        <span style={{ fontWeight: 600, color: '#0284c7' }}>{l.cptCode}</span>
                        {l.modifiers && l.modifiers.length > 0 && (
                          <span style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', marginLeft: '4px' }}>
                            ({l.modifiers.join(',')})
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, fontFamily: 'monospace' }}>
                        ${l.lineChargeAmount.toFixed(2)}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, fontFamily: 'monospace', color: '#059669' }}>
                        ${l.linePaidAmount.toFixed(2)}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#d97706' }}>{l.carcCode}</div>
                        <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>{carcMeta.name || 'Contractual Adjustment'}</div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, fontFamily: 'monospace', color: '#d97706' }}>
                        ${(l.carcAmount || 0).toFixed(2)}
                      </td>
                      <td style={{ textAlign: 'center' }}>{l.unitsPaid}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: REMITTANCE EXCEPTIONS QUEUE */}
      {activeTab === 'exceptions' && (
        <div className="table-responsive">
          <table className="edi835-table">
            <thead>
              <tr>
                <th style={{ width: '160px' }}>EFT / Check Trace #</th>
                <th style={{ width: '160px' }}>Control # / Patient</th>
                <th style={{ width: '180px' }}>Payer</th>
                <th style={{ width: '170px' }}>Exception Type</th>
                <th style={{ width: '280px' }}>Reason / Error Details</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Unapplied Paid</th>
                <th style={{ width: '120px', textAlign: 'center' }}>Status</th>
                <th style={{ width: '140px', textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredExceptions.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-secondary)' }}>
                    Remittance exceptions queue is clear! All payments balanced and posted.
                  </td>
                </tr>
              ) : (
                filteredExceptions.map(exc => (
                  <tr key={exc.id}>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'monospace' }}>{exc.checkEftTraceNumber}</div>
                      <div style={{ fontSize: '0.6875rem', color: '#64748b' }}>{exc.batchNumber}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: '#0284c7', fontFamily: 'monospace' }}>{exc.patientControlNumber}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-primary)' }}>{exc.patientName}</div>
                    </td>
                    <td>{exc.payerName}</td>
                    <td>
                      <span className={`edi835-badge ${exc.severity === 'FATAL' ? 'edi835-badge-rose' : 'edi835-badge-amber'}`}>
                        {exc.exceptionType}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontSize: '0.7813rem', color: 'var(--text-secondary)' }}>{exc.errorMessage}</div>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 600, fontFamily: 'monospace', color: '#059669' }}>
                      ${Number(exc.totalClaimPaidAmount || 0).toFixed(2)}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`edi835-badge ${exc.resolutionStatus === 'OPEN' ? 'edi835-badge-rose' : 'edi835-badge-emerald'}`}>
                        {exc.resolutionStatus}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {exc.resolutionStatus === 'OPEN' ? (
                        <button onClick={() => setSelectedException(exc)} className="edi835-resolve-btn">
                          <CheckCircle2 size={13} />
                          <span>Remediate</span>
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.6875rem', color: '#059669' }}>{exc.resolutionAction}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* INSPECT MODAL: BATCH DETAILS */}
      {selectedBatch && (
        <div className="edi835-modal-overlay" onClick={() => setSelectedBatch(null)}>
          <div className="edi835-modal" onClick={e => e.stopPropagation()}>
            <div className="edi835-modal-header">
              <h3 className="edi835-modal-title">Remittance Check Envelope: {selectedBatch.checkEftTraceNumber}</h3>
              <button onClick={() => setSelectedBatch(null)} className="edi835-modal-close"><X size={18} /></button>
            </div>
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px', fontSize: '0.8125rem' }}>
                <div><strong>Batch:</strong> {selectedBatch.batchNumber}</div>
                <div><strong>File:</strong> {selectedBatch.fileName}</div>
                <div><strong>Payer:</strong> {selectedBatch.payerName}</div>
                <div><strong>Payee NPI:</strong> {selectedBatch.payeeNpi}</div>
                <div><strong>Method:</strong> {selectedBatch.paymentMethodCode}</div>
                <div><strong>Payment Amount:</strong> ${selectedBatch.totalPaymentAmount.toFixed(2)}</div>
                <div><strong>Effective Date:</strong> {selectedBatch.paymentEffectiveDate}</div>
                <div><strong>Status:</strong> {selectedBatch.status}</div>
              </div>
              <h4 style={{ margin: '18px 0 8px 0', fontSize: '0.8125rem', color: '#0284c7' }}>Raw ANSI X12 835 Envelope Stream:</h4>
              <pre className="edi835-code-block">{selectedBatch.rawPayloadPreview}</pre>
            </div>
          </div>
        </div>
      )}

      {/* INSPECT MODAL: CLAIM PAYMENT DETAILS */}
      {selectedClaim && (
        <div className="edi835-modal-overlay" onClick={() => setSelectedClaim(null)}>
          <div className="edi835-modal" onClick={e => e.stopPropagation()}>
            <div className="edi835-modal-header">
              <h3 className="edi835-modal-title">CLP Claim Adjudication Audit: {selectedClaim.patientControlNumber}</h3>
              <button onClick={() => setSelectedClaim(null)} className="edi835-modal-close"><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.8125rem' }}>
              <div><strong>Patient:</strong> {selectedClaim.patientName} | <strong>Member ID:</strong> {selectedClaim.subscriberMemberId}</div>
              <div><strong>Payer ICN / Trace:</strong> {selectedClaim.payerClaimControlNumber || 'N/A'}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', background: 'var(--bg-main)', padding: '12px', borderRadius: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>TOTAL CHARGE</div>
                  <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>${selectedClaim.totalClaimChargeAmount.toFixed(2)}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>PAID AMOUNT</div>
                  <div style={{ fontWeight: 600, fontSize: '0.9375rem', color: '#059669' }}>${selectedClaim.totalClaimPaidAmount.toFixed(2)}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>CONTRACTUAL (CO)</div>
                  <div style={{ fontWeight: 600, fontSize: '0.9375rem', color: '#d97706' }}>${selectedClaim.contractualAdjustmentAmount.toFixed(2)}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>PATIENT SHARE (PR)</div>
                  <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>${selectedClaim.patientResponsibilityAmount.toFixed(2)}</div>
                </div>
              </div>

              <h4 style={{ margin: '14px 0 6px 0', fontSize: '0.8125rem', color: '#0284c7' }}>Service Line Adjustments:</h4>
              <div className="table-responsive">
                <table className="edi835-table">
                  <thead>
                    <tr>
                      <th>Rev Code</th>
                      <th>CPT</th>
                      <th style={{ textAlign: 'right' }}>Charge</th>
                      <th style={{ textAlign: 'right' }}>Paid</th>
                      <th>CARC Reason</th>
                      <th style={{ textAlign: 'right' }}>Adjustment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedClaim.lines || []).map((l, i) => (
                      <tr key={i}>
                        <td>{l.revenueCode}</td>
                        <td style={{ fontWeight: 600, color: '#0284c7' }}>{l.cptCode}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>${l.lineChargeAmount.toFixed(2)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: '#059669' }}>${l.linePaidAmount.toFixed(2)}</td>
                        <td>{l.carcCode}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: '#d97706' }}>${(l.carcAmount || 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REMEDIATE EXCEPTION MODAL */}
      {selectedException && (
        <div className="edi835-modal-overlay" onClick={() => setSelectedException(null)}>
          <div className="edi835-modal" onClick={e => e.stopPropagation()}>
            <div className="edi835-modal-header">
              <h3 className="edi835-modal-title">Remittance Remediation: {selectedException.patientControlNumber}</h3>
              <button onClick={() => setSelectedException(null)} className="edi835-modal-close"><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.8125rem' }}>
              <div style={{ background: 'rgba(251, 113, 133, 0.1)', border: '1px solid rgba(251, 113, 133, 0.3)', borderRadius: '8px', padding: '12px' }}>
                <div style={{ color: '#fb7185', fontWeight: 600 }}>{selectedException.exceptionType}</div>
                <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>{selectedException.errorMessage}</div>
              </div>

              <div>
                <strong>Candidate Active Submitted Claim to Re-associate:</strong>
                <select id="target-claim-select" className="edi835-select" style={{ width: '100%', marginTop: '6px' }}>
                  {activeClaims.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.patientControlNumber} — {c.patientName} (${c.totalGrossCharge.toFixed(2)}) - DOS: {c.dateOfService}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
                <button
                  onClick={() => handleResolveException(selectedException.id, 'MANUAL_LINK_CLAIM')}
                  className="edi835-action-btn edi835-primary-btn"
                >
                  <Link size={14} />
                  <span>Confirm Reassociation & Post</span>
                </button>
                <button
                  onClick={() => handleResolveException(selectedException.id, 'POST_TO_UNAPPLIED_CASH')}
                  className="edi835-action-btn edi835-export-btn"
                >
                  <span>Post to Unapplied Cash</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* IMPORT / POST 835 REMITTANCE MODAL */}
      {showImportModal && (
        <div className="edi835-modal-overlay" onClick={() => setShowImportModal(false)}>
          <div className="edi835-modal" style={{ maxWidth: '680px' }} onClick={e => e.stopPropagation()}>
            <div className="edi835-modal-header">
              <h3 className="edi835-modal-title">Import / Post EDI 835 Remittance</h3>
              <button type="button" onClick={() => setShowImportModal(false)} className="edi835-modal-close">
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
              <button
                type="button"
                className={`edi835-action-btn ${importMode === 'structured' ? 'edi835-primary-btn' : 'edi835-export-btn'}`}
                onClick={() => setImportMode('structured')}
              >
                Case-Matched EOB / 835 Entry
              </button>
              <button
                type="button"
                className={`edi835-action-btn ${importMode === 'raw_x12' ? 'edi835-primary-btn' : 'edi835-export-btn'}`}
                onClick={() => setImportMode('raw_x12')}
              >
                Raw ANSI X12 835 Stream
              </button>
            </div>
            <form onSubmit={handleImportSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.8125rem' }}>
              {importMode === 'raw_x12' ? (
                <>
                  <div>
                    <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>
                      Upload `.835` / `.x12` File or Paste Raw Segments
                    </label>
                    <input
                      type="file"
                      accept=".835,.x12,.edi,.txt"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) setRaw835Text(await file.text());
                      }}
                      style={{ marginBottom: '8px', fontSize: '0.75rem' }}
                    />
                    <textarea
                      rows={8}
                      value={raw835Text}
                      onChange={e => setRaw835Text(e.target.value)}
                      placeholder="ISA*00*...~BPR*I*...~TRN*1*...~CLP*CLM-...~SVC*...~CAS*CO*45*...~"
                      style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid var(--border-card)', background: 'var(--bg-main)', color: 'var(--text-primary)', fontFamily: 'monospace', fontSize: '0.75rem' }}
                      required
                    />
                  </div>
                </>
              ) : (
                <>
                  {liveClaims.length > 0 && (
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>Matched Surgical Case</label>
                      <select
                        className="edi835-select"
                        style={{ width: '100%' }}
                        value={structuredForm.surgeryId}
                        onChange={e => {
                          const cl = liveClaims.find(c => String(c.surgeryId) === String(e.target.value));
                          if (cl) {
                            const pending = Number(cl.insurancePendingBalance ?? cl.totalAllowedAmount ?? 0);
                            const contractual = Math.max(0, round2(Number(cl.totalGrossCharge || 0) - Number(cl.totalAllowedAmount || 0)));
                            setStructuredForm(prev => ({
                              ...prev,
                              surgeryId: String(cl.surgeryId),
                              patientControlNumber: cl.patientControlNumber,
                              patientName: cl.patientName,
                              payerName: cl.primaryPayerName,
                              totalChargeAmount: Number(cl.totalGrossCharge || 0).toFixed(2),
                              insurancePaidAmount: pending > 0 ? pending.toFixed(2) : '0.00',
                              patientResponsibilityAmount: Number(cl.totalPatientBalance || 0).toFixed(2),
                              contractualAdjustmentAmount: contractual.toFixed(2)
                            }));
                          }
                        }}
                        required
                      >
                        <option value="">-- Select Case --</option>
                        {liveClaims.map(c => (
                          <option key={c.id} value={String(c.surgeryId)}>
                            {c.patientControlNumber} — {c.patientName} ({c.primaryPayerName}) | Ins Pend: ${Number(c.insurancePendingBalance || 0).toFixed(2)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>EFT / Check Trace #</label>
                      <input
                        type="text"
                        value={structuredForm.checkEftTraceNumber}
                        onChange={e => setStructuredForm(prev => ({ ...prev, checkEftTraceNumber: e.target.value }))}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-card)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>Remittance Effective Date</label>
                      <input
                        type="date"
                        value={structuredForm.paymentEffectiveDate}
                        onChange={e => setStructuredForm(prev => ({ ...prev, paymentEffectiveDate: e.target.value }))}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-card)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                        required
                      />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>Insurance Paid ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={structuredForm.insurancePaidAmount}
                        onChange={e => setStructuredForm(prev => ({ ...prev, insurancePaidAmount: e.target.value }))}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-card)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>Patient Resp PR ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={structuredForm.patientResponsibilityAmount}
                        onChange={e => setStructuredForm(prev => ({ ...prev, patientResponsibilityAmount: e.target.value }))}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-card)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>Contractual CO ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={structuredForm.contractualAdjustmentAmount}
                        onChange={e => setStructuredForm(prev => ({ ...prev, contractualAdjustmentAmount: e.target.value }))}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-card)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>CLP Claim Status</label>
                      <select
                        className="edi835-select"
                        style={{ width: '100%' }}
                        value={structuredForm.claimStatusCode}
                        onChange={e => setStructuredForm(prev => ({ ...prev, claimStatusCode: e.target.value }))}
                      >
                        <option value="1">1 — Processed as Primary</option>
                        <option value="2">2 — Processed as Secondary</option>
                        <option value="4">4 — Denied / Zero Payment</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 600, marginBottom: '4px' }}>CARC Codes (Optional)</label>
                      <input
                        type="text"
                        placeholder="e.g. CO-45, PR-2"
                        value={structuredForm.carcCodes}
                        onChange={e => setStructuredForm(prev => ({ ...prev, carcCodes: e.target.value }))}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-card)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                      />
                    </div>
                  </div>
                </>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button type="button" onClick={() => setShowImportModal(false)} className="edi835-action-btn edi835-export-btn">
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting} className="edi835-action-btn edi835-primary-btn">
                  <Upload size={14} />
                  <span>{isSubmitting ? 'Posting...' : 'Import & Sync to Cases'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

