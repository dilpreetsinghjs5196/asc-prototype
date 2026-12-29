import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  getCaseGrossCharge,
  getCaseNetRevenue,
  getCaseWriteOff,
  getCaseVariableCost,
  getCaseTotalCost,
  getCaseDurationMins,
  getCaseScheduledMins,
  getCaseTurnoverMins,
  getCaseCptCodes,
  resolveSurgeonName,
  resolveCasePayerName,
  normalizeOrRoomLabel,
  parseTimeToMinutes,
  resolveRoomCapacityMinutes,
  buildLivePayerMetrics,
  buildLivePayerContractPerformance,
  buildLiveCptIntelligence,
  buildLiveCptEconomics,
  buildLiveCptDenialPayment,
  buildLiveVendorCostComparison,
  buildLiveCpSatInputs,
  buildLiveCaseLedgerAndMargins,
  buildLiveManagementPnlAndCash,
  buildLiveDecisionActions,
  buildLiveDataQualityAudit,
  buildLiveRcmAndLeakage,
  buildLiveRcmViewPayloads,
  buildLiveEnterpriseReports,
  buildLiveReportViewPayloads,
  buildLiveOrAndBlockUtilization,
  getCaseBillingPaymentBreakdown
} from '../src/services/liveCaseLogAnalyticsService.js';

import { processAnalystQuery } from '../src/services/aiAnalystService.js';
import fs from 'node:fs';
import path from 'node:path';

import { calculateFacilityPayerKpis } from '../src/services/payerIntelligenceService.js';
import { calculateFacilityContractKpis } from '../src/services/payerContractPerformanceService.js';
import { calculateFacilityCptKpis } from '../src/services/cptIntelligenceService.js';
import { calculateFacilityEconomicsKpis } from '../src/services/cptEconomicsService.js';
import { calculateFacilityDenialPaymentKpis } from '../src/services/cptDenialPaymentService.js';
import { calculateFacilityVendorKpis } from '../src/services/vendorCostComparisonService.js';
import { runCpSatOptimizer } from '../src/services/cpSatSchedulerService.js';
import { calculateScenarioProjections } from '../src/services/scenarioModelingService.js';

const SAMPLE_PAYERS = [
  { id: 'p-bcbs', name: 'Florida Blue (BCBS)', payer_code: 'BCBS-FL', payer_category: 'Commercial' },
  { id: 'p-med', name: 'Medicare Part B', payer_code: 'CMS-FL', payer_category: 'Medicare' }
];

const SAMPLE_CONTRACTS = [
  {
    id: 'c-bcbs',
    payer_id: 'p-bcbs',
    payer_name: 'Florida Blue (BCBS)',
    contract_number: 'BCBS-ASC-2026',
    contract_title: 'Florida Blue Direct ASC',
    reimbursement_methodology: 'PERCENT_OF_MEDICARE',
    medicare_multiplier: 1.5,
    initial_effective_date: '2026-01-01',
    current_expiration_date: '2027-02-15',
    renewal_notice_days: 60,
    status: 'ACTIVE'
  }
];

const SAMPLE_CPTS = [
  { code: '27447', description: 'Total Knee Arthroplasty', specialty: 'Orthopedics', category: 'Knee', reimbursement: 3500, contracted_reimbursement: 5250 },
  { code: '29881', description: 'Knee Arthroscopy w/ Meniscectomy', specialty: 'Orthopedics', category: 'Knee', reimbursement: 1400, contracted_reimbursement: 2100 },
  { code: '66984', description: 'Cataract Removal w/ IOL', specialty: 'Ophthalmology', category: 'Ocular', reimbursement: 1100, contracted_reimbursement: 1650 }
];

const SAMPLE_SURGEONS = [
  { id: 101, firstname: 'Marcus', lastname: 'Vance', specialty: 'Orthopedics' },
  { id: 102, firstname: 'Emily', lastname: 'Carter', specialty: 'Ophthalmology' }
];

const SAMPLE_ROOMS = [
  { id: 'room-1', name: 'OR 1', room_number: 1, hourly_cost_rate: 1500 },
  { id: 'room-2', name: 'OR 2', room_number: 2, hourly_cost_rate: 1500 }
];

const SAMPLE_SURGERIES = [
  {
    id: 's1',
    date: '2026-12-01', // 9 days old vs 2026-12-10 -> 0-30d AR
    status: 'Completed',
    primary_payer_id: 'p-bcbs',
    surgeon_id: 101,
    or_room: 'OR 1',
    start_time: '08:00',
    duration_minutes: 90,
    actual_duration_minutes: 80,
    turnover_time: 22,
    cpt_codes: '27447',
    expected_reimbursement: 7000,
    write_off: 1000,
    supplies_cost: 600,
    implants_cost: 2400,
    medications_cost: 150,
    tray_cost: 50,
    actual_labor_cost: 500,
    actual_room_cost: 600,
    specialty: 'Orthopedics'
  },
  {
    id: 's2',
    date: '2026-08-01', // >120d old vs 2026-12-10 -> >120d AR
    status: 'Completed',
    primary_payer_id: 'p-med',
    surgeon_id: 101,
    or_room: '1',
    start_time: '10:00',
    duration_minutes: 60,
    actual_duration_minutes: 60,
    turnover_time: 18,
    cpt_codes: ['27447', '29881'], // Multi-CPT case
    expected_reimbursement: 5500,
    write_off: 600,
    supplies_cost: 500,
    implants_cost: 1800,
    medications_cost: 100,
    actual_labor_cost: 400,
    specialty: 'Orthopedics'
  },
  {
    id: 's3',
    date: '2026-12-10',
    status: 'Scheduled',
    primary_payer_id: 'p-bcbs',
    surgeon_id: 102,
    or_room: 'OR 2',
    start_time: '08:30',
    duration_minutes: 30,
    cpt_codes: '66984',
    expected_reimbursement: 2200,
    write_off: 400,
    supplies_cost: 200,
    implants_cost: 250,
    actual_labor_cost: 150,
    specialty: 'Ophthalmology'
  },
  {
    id: 's4-probono',
    date: '2026-12-10',
    status: 'Completed',
    is_probono: true,
    payment_model: 'Pro_Bono',
    primary_payer_id: 'p-bcbs',
    surgeon_id: 102,
    or_room: 'OR 2',
    start_time: '09:30',
    duration_minutes: 30,
    cpt_codes: '66984',
    expected_reimbursement: 2200,
    write_off: 0,
    supplies_cost: 200,
    implants_cost: 250,
    actual_labor_cost: 150,
    specialty: 'Ophthalmology'
  },
  {
    id: 's5-cancelled',
    date: '2026-12-10',
    status: 'Cancelled',
    cancellation_reason: 'Patient no-show',
    primary_payer_id: 'p-bcbs',
    surgeon_id: 101,
    or_room: 'OR 1',
    start_time: '13:00',
    duration_minutes: 90,
    cpt_codes: '27447',
    expected_reimbursement: 9000,
    write_off: 0,
    supplies_cost: 700,
    implants_cost: 2500,
    specialty: 'Orthopedics'
  }
];

describe('Live Case Log Analytics Service', () => {
  describe('1. Canonical Case-Level Primitives', () => {
    it('computes charges, write-offs, net revenue, and pro-bono zeroing accurately', () => {
      assert.equal(getCaseGrossCharge(SAMPLE_SURGERIES[0]), 7000);
      assert.equal(getCaseWriteOff(SAMPLE_SURGERIES[0]), 1000);
      assert.equal(getCaseNetRevenue(SAMPLE_SURGERIES[0]), 6000);

      // Pro-bono forces gross, write-off, and net revenue to 0
      assert.equal(getCaseGrossCharge(SAMPLE_SURGERIES[3]), 0);
      assert.equal(getCaseWriteOff(SAMPLE_SURGERIES[3]), 0);
      assert.equal(getCaseNetRevenue(SAMPLE_SURGERIES[3]), 0);

      // Mapped revenue + write_off fallback
      assert.equal(getCaseGrossCharge({ revenue: 1800, write_off: 200 }), 2000);
      assert.equal(getCaseNetRevenue({ revenue: 1800, write_off: 200 }), 1800);
      assert.equal(getCaseGrossCharge(null), 0);
    });

    it('computes variable and total costs including tray notes fallback', () => {
      // s1: 600 + 2400 + 150 + 50 + 500 = 3700; total = +600 room = 4300
      assert.equal(getCaseVariableCost(SAMPLE_SURGERIES[0]), 3700);
      assert.equal(getCaseTotalCost(SAMPLE_SURGERIES[0]), 4300);

      const trayFromNotes = { supplies_cost: 100, notes: 'Case note [Tray Cost: 75.5]', actual_room_cost: 200 };
      assert.equal(getCaseVariableCost(trayFromNotes), 175.5);
      assert.equal(getCaseTotalCost(trayFromNotes), 375.5);
    });

    it('resolves durations, turnover, CPT codes, surgeons, payers, rooms, and times', () => {
      assert.equal(getCaseDurationMins(SAMPLE_SURGERIES[0]), 80);
      assert.equal(getCaseScheduledMins(SAMPLE_SURGERIES[0]), 90);
      assert.equal(getCaseTurnoverMins(SAMPLE_SURGERIES[0]), 22);
      assert.equal(getCaseDurationMins({ actual_start_time: '08:15', actual_end_time: '09:45' }), 90);

      assert.deepEqual(getCaseCptCodes(SAMPLE_SURGERIES[1]), ['27447', '29881']);
      assert.deepEqual(getCaseCptCodes({ code: 'General' }), []);
      assert.deepEqual(getCaseCptCodes({ surgery_procedures: [{ cpt_code: '66984' }, { cpt_code: '66984' }] }), ['66984']);

      assert.equal(resolveSurgeonName(SAMPLE_SURGERIES[0], SAMPLE_SURGEONS), 'Dr. Vance Marcus');
      assert.equal(resolveCasePayerName(SAMPLE_SURGERIES[0], SAMPLE_PAYERS), 'Florida Blue (BCBS)');
      assert.equal(resolveCasePayerName({ payment_model: 'Self_Pay' }), 'Self-Pay / Direct');

      assert.equal(normalizeOrRoomLabel('1'), 'OR 1');
      assert.equal(normalizeOrRoomLabel('or-2'), 'OR 2');
      assert.equal(normalizeOrRoomLabel('OR 3 - Ophthalmology'), 'OR 3');

      assert.equal(parseTimeToMinutes('07:30'), 450);
      assert.equal(parseTimeToMinutes('1:15 PM'), 795);
      assert.equal(parseTimeToMinutes('invalid'), null);

      assert.equal(resolveRoomCapacityMinutes(SAMPLE_ROOMS[0], [{ room_name: 'OR 1', date: '2026-12-10', start_time: '07:00', end_time: '16:00' }], '2026-12-10'), 540);
      assert.equal(resolveRoomCapacityMinutes(SAMPLE_ROOMS[1], []), 540);

      // Multi-week/overlapping/undated block rows must NOT sum into 24h+ shifts (% 24 wraparound bug)
      const bloatedBlocks = [
        { room_name: 'OR 1', day_of_week: 'Wednesday', start_time: '07:00', end_time: '16:00' },
        { room_name: 'OR 1', day_of_week: 3, start_time: '07:00', end_time: '16:00' },
        { room_name: 'OR 1', start_time: '07:00', end_time: '16:00' }, // undated row ignored for targeted date
        { room_name: 'OR 2', start_time: '07:00', end_time: '15:00' },
        { room_name: 'OR 2', day_of_week: 'Monday', start_time: '07:00', end_time: '15:00' },
        { room_name: 'OR 2', day_of_week: 'Wednesday', start_time: '07:00', end_time: '16:00' }
      ];
      assert.equal(resolveRoomCapacityMinutes({ id: 1, name: 'OR 1' }, bloatedBlocks, '2026-12-30'), 540);
      assert.equal(resolveRoomCapacityMinutes({ id: 2, name: 'OR 2' }, bloatedBlocks, '2026-12-30'), 540);
    });
  });

  describe('2. Empty Inputs & Cancelled Case Filtering', () => {
    it('returns empty arrays/structures safely on empty inputs', () => {
      assert.deepEqual(buildLivePayerMetrics([]), []);
      assert.deepEqual(buildLivePayerContractPerformance([]), []);
      assert.deepEqual(buildLiveCptIntelligence([]), []);
      assert.deepEqual(buildLiveCptEconomics([]), []);
      assert.deepEqual(buildLiveCptDenialPayment([]), []);
      const emptyVendor = buildLiveVendorCostComparison([]);
      assert.deepEqual(emptyVendor.comparisons, []);
      assert.deepEqual(emptyVendor.surgeonPreferences, []);
      assert.deepEqual(emptyVendor.skuPricing, []);
      assert.equal(emptyVendor.hasSkuDetail, false);
      const emptyCpSat = buildLiveCpSatInputs([], SAMPLE_ROOMS, [], '2026-12-10');
      assert.deepEqual(emptyCpSat.candidateCases, []);
      assert.equal(emptyCpSat.roomsConfig.length, 2);
    });

    it('excludes cancelled cases from all 7 Wave 1 builders', () => {
      const onlyCancelled = [SAMPLE_SURGERIES[4]];
      assert.deepEqual(buildLivePayerMetrics(onlyCancelled, SAMPLE_PAYERS), []);
      assert.deepEqual(buildLivePayerContractPerformance(onlyCancelled, SAMPLE_PAYERS, SAMPLE_CONTRACTS, SAMPLE_CPTS), []);
      assert.deepEqual(buildLiveCptIntelligence(onlyCancelled, SAMPLE_CPTS, SAMPLE_SURGEONS, SAMPLE_PAYERS), []);
      assert.deepEqual(buildLiveCptEconomics(onlyCancelled, SAMPLE_CPTS), []);
      assert.deepEqual(buildLiveCptDenialPayment(onlyCancelled, SAMPLE_CPTS, SAMPLE_PAYERS), []);
      assert.deepEqual(buildLiveVendorCostComparison(onlyCancelled).comparisons, []);
      assert.deepEqual(buildLiveCpSatInputs(onlyCancelled, SAMPLE_ROOMS, [], '2026-12-10').candidateCases, []);
    });
  });

  describe('3. Wave 1 Builders & Zero Invented 835 CARC Verification', () => {
    it('buildLivePayerMetrics computes multi-payer realization, DOS AR aging, and zero invented 835 fields', () => {
      const metrics = buildLivePayerMetrics(SAMPLE_SURGERIES, SAMPLE_PAYERS, SAMPLE_CONTRACTS);
      assert.equal(metrics.length, 2);

      const bcbs = metrics.find((m) => m.payerCode === 'BCBS-FL');
      assert.ok(bcbs);
      // s1 (7000 gross / 6000 net) + s3 (2200 gross / 1800 net) + s4 probono (0/0) = 3 claims, 9200 gross, 7800 net
      assert.equal(bcbs.claimsCount, 3);
      assert.equal(bcbs.totalBilledAmount, 9200);
      assert.equal(bcbs.totalNetCollections, 7800);
      assert.equal(bcbs.arCurrent30, 6000); // s1 is Completed unpaid from 2026-12-01; s3 is Scheduled; s4 is $0
      assert.equal(bcbs.avgDaysToPay, null);
      assert.equal(bcbs.has835Feed, false);
      assert.equal(bcbs.topDenialCarc, 'N/A (No 835 Feed)');
      assert.equal(bcbs.firstPassDenialCount, 0);

      const med = metrics.find((m) => m.payerCode === 'CMS-FL');
      assert.ok(med);
      assert.equal(med.arOver120, 4900); // s2 is Completed unpaid from 2026-08-01 (>120d)
      assert.equal(med.agedArOver90Pct, 100);

      const kpis = calculateFacilityPayerKpis(metrics);
      assert.equal(kpis.totalBilled, 14700);
      assert.equal(kpis.totalCollections, 12700);
      assert.equal(kpis.payersCount, 2);
    });

    it('buildLivePayerContractPerformance reconciles live volumes, Medicare parity, and contract exhibits', () => {
      const contracts = buildLivePayerContractPerformance(SAMPLE_SURGERIES, SAMPLE_PAYERS, SAMPLE_CONTRACTS, SAMPLE_CPTS);
      assert.equal(contracts.length, 2);

      const bcbs = contracts.find((c) => c.payerCode === 'BCBS-FL');
      assert.equal(bcbs.contractNumber, 'BCBS-ASC-2026');
      assert.equal(bcbs.totalCasesVolume, 3);
      assert.equal(bcbs.actualAllowedAmount, 7800);
      assert.ok(bcbs.contractExhibits.some((e) => e.cptCode === '27447'));
      assert.ok(bcbs.contractExhibits.some((e) => e.cptCode === '66984'));

      const kpis = calculateFacilityContractKpis(contracts);
      assert.equal(kpis.totalActualAllowed, 12700);
      assert.equal(kpis.contractsCount, 2);
    });

    it('buildLiveCptIntelligence conserves multi-CPT totals and reports honest non-835 denials', () => {
      const cpts = buildLiveCptIntelligence(SAMPLE_SURGERIES, SAMPLE_CPTS, SAMPLE_SURGEONS, SAMPLE_PAYERS);
      assert.equal(cpts.length, 3); // 27447, 29881, 66984

      // Total netCollections across all CPTs must equal active surgery net revenue: 6000 + 4900 + 1800 + 0 = 12700
      const totalNet = cpts.reduce((sum, c) => sum + c.netCollections, 0);
      assert.equal(Math.round(totalNet), 12700);

      const tka = cpts.find((c) => c.cptCode === '27447');
      assert.equal(tka.annualCaseVolume, 2);
      assert.equal(tka.firstPassDenialRatePct, 0);
      assert.equal(tka.avgDaysToPay, null);
      assert.equal(tka.has835Feed, false);
      assert.ok(tka.surgeonBreakdown.length >= 1);
      assert.ok(tka.payerSpread.every((p) => p.primaryDenialReason === 'N/A (No 835 Feed)'));

      const kpis = calculateFacilityCptKpis(cpts);
      assert.equal(kpis.totalEvaluatedCpts, 3);
      assert.equal(kpis.avgFirstPassDenialRatePct, 0);
    });

    it('buildLiveCptEconomics models cost breakdown, overhead rate, and economic quadrants', () => {
      const econ = buildLiveCptEconomics(SAMPLE_SURGERIES, SAMPLE_CPTS, 500);
      assert.equal(econ.length, 3);

      const cat = econ.find((c) => c.cptCode === '66984');
      assert.ok(cat);
      assert.equal(cat.annualCaseVolume, 2); // s3 + s4 probono
      // s3 (30m) + s4 (30m) have no actual_room_cost -> allocatedOverhead = 500 * (30/60) = 250
      assert.equal(cat.allocatedOverheadPerCase, 250);
      assert.ok(cat.costComponents.length >= 3);

      const kpis = calculateFacilityEconomicsKpis(econ);
      assert.equal(kpis.totalEvaluatedProcedures, 3);
      assert.equal(kpis.totalNetCollections, 12700);
    });

    it('buildLiveCptDenialPayment never invents 835 CARC codes and checks completeness & underpayment', () => {
      const denialList = buildLiveCptDenialPayment(SAMPLE_SURGERIES, SAMPLE_CPTS, SAMPLE_PAYERS);
      assert.equal(denialList.length, 3);

      const serialized = JSON.stringify(denialList);
      assert.equal(/CO-50|CO-197|CO-97|CO-16|CO-45|CO-18|PR-197|CO-4/.test(serialized), false);

      denialList.forEach((item) => {
        assert.equal(item.primaryCarcCode, 'N/A');
        assert.equal(item.primaryCarcDescription, 'N/A (No 835 Feed)');
        assert.deepEqual(item.carcBreakdown, []);
        assert.equal(item.firstPassDeniedClaims, 0);
        assert.equal(item.has835Feed, false);
      });

      const kpis = calculateFacilityDenialPaymentKpis(denialList);
      assert.equal(kpis.firstPassDeniedClaims, 0);
      assert.equal(kpis.totalBilledClaims, 5); // s1 (1 CPT) + s2 (2 CPTs) + s3 (1 CPT) + s4 (1 CPT)
    });

    it('buildLiveVendorCostComparison handles unlinked implants honestly and joins SKU detail when provided', () => {
      // Unlinked mode (from surgeries.implants_cost only)
      const unlinked = buildLiveVendorCostComparison(SAMPLE_SURGERIES, [], [], SAMPLE_SURGEONS, SAMPLE_CPTS);
      assert.equal(unlinked.hasSkuDetail, false);
      assert.match(unlinked.unlinkedMessage, /unlinked/i);
      assert.ok(unlinked.comparisons.length >= 2);
      const kpis = calculateFacilityVendorKpis(unlinked.comparisons);
      // s1(2400) + s2(1800) + s3(250) + s4(250) = 4700 (s5 cancelled excluded)
      assert.equal(kpis.totalImplantSpend, 4700);

      // Linked mode with case_implant_usage + facility_implant_pricing
      const linked = buildLiveVendorCostComparison(
        SAMPLE_SURGERIES,
        [{ surgery_id: 's1', catalog_number: '5510-F-401', device_name: 'Triathlon Femoral', manufacturer: 'Stryker', quantity_implanted: 1, verified_acquisition_cost: 1600, sourcing_channel: 'VENDOR_CONSIGNMENT' }],
        [{ vendor: { vendor_code: 'STRYKER', display_name: 'Stryker' }, sku_prices: [{ catalog_number: '5510-F-401', contract_unit_price: 1450, list_price_at_signing: 2850 }] }],
        SAMPLE_SURGEONS,
        SAMPLE_CPTS
      );
      assert.equal(linked.hasSkuDetail, true);
      assert.equal(linked.skuPricing[0].invoiceVarianceDollars, 150);
    });

    it('buildLiveCpSatInputs feeds runCpSatOptimizer cleanly without constraint violations', () => {
      const { roomsConfig, candidateCases, effectiveDate } = buildLiveCpSatInputs(
        SAMPLE_SURGERIES,
        SAMPLE_ROOMS,
        [{ room_name: 'OR 1', date: '2026-12-10', start_time: '07:30', end_time: '17:00' }],
        '2026-12-10'
      );
      assert.equal(effectiveDate, '2026-12-10');
      assert.equal(candidateCases.length, 2); // s3 + s4 (s5 cancelled excluded; s1/s2 on earlier dates)
      const result = runCpSatOptimizer(candidateCases, roomsConfig, 'BALANCED', effectiveDate);
      assert.equal(result.hardConstraintsSatisfied, true);
      assert.equal(result.metrics.totalCasesScheduled, 2);
    });
  });

  describe('4. Wave 2 Builders — Phases 71-77 & CFO E0-E7', () => {
    it('buildLiveCaseLedgerAndMargins handles empty and cancelled-only inputs cleanly', () => {
      const empty = buildLiveCaseLedgerAndMargins([]);
      assert.deepEqual(empty.ledgerCases, []);
      assert.deepEqual(empty.ledgerEntries, []);
      assert.deepEqual(empty.costModels, []);
      assert.deepEqual(empty.marginEvaluations, []);
      assert.deepEqual(empty.orHourContributions, []);
      assert.deepEqual(empty.versionPeriods, []);
      assert.equal(empty.summary.totalCases, 0);
      assert.equal(empty.summary.totalNetRevenue, 0);

      const cancelledOnly = buildLiveCaseLedgerAndMargins([SAMPLE_SURGERIES[4]]);
      assert.equal(cancelledOnly.summary.totalCases, 0);
      assert.deepEqual(cancelledOnly.ledgerCases, []);
    });

    it('buildLiveCaseLedgerAndMargins derives Phases 71-77 shapes strictly from live surgeries without SAMPLE_CASES', () => {
      const res = buildLiveCaseLedgerAndMargins(
        SAMPLE_SURGERIES,
        { targetHourlyHurdle: 1500, indirectCostPerCase: 100, equipmentDepreciationHourlyRate: 60 },
        { id: 'fac-live', name: 'Live Test ASC' },
        SAMPLE_CPTS
      );

      // 4 active cases (s1, s2, s3, s4-probono); s5-cancelled excluded
      assert.equal(res.ledgerCases.length, 4);
      assert.equal(res.costModels.length, 4);
      assert.equal(res.marginEvaluations.length, 4);
      assert.equal(res.orHourContributions.length, 4);
      assert.equal(res.summary.totalCases, 4);
      assert.equal(res.summary.totalGrossCharges, 14700);
      assert.equal(res.summary.totalWriteOffs, 2000);
      assert.equal(res.summary.totalNetRevenue, 12700);

      // Never contains hardcoded SAMPLE_CASES patients
      const serialized = JSON.stringify(res);
      assert.equal(/Marcus Vance|Eleanor Rigby|David Kowalski/.test(serialized), false);

      // Pro-bono case retains costs/minutes while net revenue is $0
      const proBono = res.ledgerCases.find((c) => c.id === 's4-probono');
      assert.ok(proBono);
      assert.equal(proBono.grossBilledCharges, 0);
      assert.equal(proBono.totalNetCollections, 0);
      assert.ok(proBono.totalDirectCaseCosts > 0);

      // Ledger entries & versionPeriods grouped by real YYYY-MM dates (2026-12 and 2026-08)
      assert.ok(res.ledgerEntries.length > 0);
      assert.deepEqual(res.versionPeriods.map((p) => p.periodName), ['2026-12', '2026-08']);
      assert.equal(res.completenessReport.cases.length, 4);
      assert.equal(res.completenessReport.facilityKpis.totalCases, 4);
    });

    it('buildLiveManagementPnlAndCash handles empty inputs and explicit facilityOpexConfig cleanly', () => {
      const emptyCfo = buildLiveManagementPnlAndCash([], [], SAMPLE_ROOMS, {});
      assert.deepEqual(emptyCfo.pnlPeriods, []);
      assert.deepEqual(emptyCfo.budgetVariances, []);
      assert.deepEqual(emptyCfo.rollingForecast.periods, []);
      assert.deepEqual(emptyCfo.cashForecast.weeks, []);
      assert.equal(emptyCfo.hasExternalGlOpex, false);
      assert.equal(emptyCfo.breakEven.model.actualCases, 0);

      const cfo = buildLiveManagementPnlAndCash(
        SAMPLE_SURGERIES,
        SAMPLE_SURGEONS,
        SAMPLE_ROOMS,
        {
          monthlyFixedOpex: 1000,
          monthlyDepAmort: 200,
          budgetCases: 4,
          budgetNpr: 10000,
          budgetDirectCost: 5000,
          budgetEbitda: 3000,
          openingCashBalance: 50000,
          minimumCashCovenant: 20000,
          monthlyRent: 1500,
          monthlyDebtService: 500,
          platformInvestment: 12000
        },
        { id: 'fac-live', name: 'Live Test ASC' }
      );

      assert.equal(cfo.hasExternalGlOpex, false);
      assert.deepEqual(cfo.pnlPeriods.map((p) => p.monthKey), ['2026-12', '2026-08']);

      const decPnl = cfo.pnlPeriods[0];
      assert.equal(decPnl.opexSourceLabel, 'Facility Baseline Inputs');
      assert.equal(decPnl.hasExternalGlOpex, false);
      assert.equal(decPnl.casesCount, 3); // s1 + s3 + s4-probono (s5 cancelled excluded)
      assert.equal(decPnl.netPatientRevenue, 7800); // 6000 + 1800 + 0
      assert.equal(decPnl.totalFixedOverhead, 1000);
      assert.ok(decPnl.lines.some((l) => l.lineCode === 'EBITDA' && l.amount === decPnl.ebitda));

      assert.equal(cfo.budgetVariances.length, 2);
      assert.equal(cfo.budgetVariances[0].budgetLabel, 'Facility Baseline Inputs');
      assert.equal(cfo.rollingForecast.periods.length, 12);
      assert.equal(cfo.cashForecast.weeks.length, 13);
      assert.equal(cfo.cashForecast.hasBankFeed, false);
      assert.equal(cfo.breakEven.model.fixedOverheadCosts, 1000);
      assert.ok(cfo.breakEven.specialties.length >= 2);

      // Scenario baseline integrates seamlessly with calculateScenarioProjections
      const sim = calculateScenarioProjections(cfo.scenarioBaseline, { caseVolumeDeltaPercent: 10 });
      assert.ok(sim.projectedNpr >= cfo.scenarioBaseline.npr);

      // Board & ROI report preserve honest flags
      assert.equal(cfo.boardReport.package.hasExternalGlOpex, false);
      assert.equal(cfo.roiReport.hasVerifiedRoiAudit, false);
      assert.equal(cfo.roiReport.recoveredRevenue, 0);
    });
  });

  describe('5. Wave 3 & 4 Builders — Decision, Data Quality, RCM, Reporting & AI Live Context', () => {
    it('buildLiveDecisionActions derives ranked actions with compatibility fields and empty safety', () => {
      const empty = buildLiveDecisionActions([]);
      assert.deepEqual(empty.actions, []);
      assert.equal(empty.telemetry.totalActions, 0);

      const res = buildLiveDecisionActions(SAMPLE_SURGERIES, SAMPLE_SURGEONS, SAMPLE_ROOMS, [], SAMPLE_CPTS);
      assert.ok(res.actions.length >= 1);
      assert.ok(res.actions.every((a) => Array.isArray(a.evidenceSummary) && typeof a.compositePriorityRank === 'number'));
      assert.ok(res.telemetry.totalOpportunityValue > 0);
    });

    it('buildLiveDataQualityAudit evaluates DQI domains, exception tickets, and duplicates', () => {
      const dupPatients = [
        { id: 'pat-1', name: 'Jane Doe', dob: '1970-01-01' },
        { id: 'pat-2', name: 'Jane Doe', dob: '1970-01-01' }
      ];
      const audit = buildLiveDataQualityAudit(SAMPLE_SURGERIES, dupPatients, SAMPLE_SURGEONS, SAMPLE_CPTS, [{ id: 'a1', action: 'LOGIN' }]);
      assert.ok(audit.overallDqi > 0 && audit.overallDqi <= 100);
      assert.equal(audit.domainScores.length, 4);
      assert.equal(audit.duplicateCandidates.length, 1);
      assert.equal(audit.duplicateCandidates[0].entityType, 'PATIENT');
      assert.equal(audit.counts.auditEvents, 1);
    });

    it('buildLiveRcmAndLeakage & buildLiveRcmViewPayloads compute DOS AR cleanly without invented 835 feeds', () => {
      const rcm = buildLiveRcmAndLeakage(SAMPLE_SURGERIES, [], SAMPLE_CPTS, SAMPLE_CONTRACTS, []);
      assert.equal(rcm.has835Feed, false);
      assert.equal(rcm.hasBankLockboxFeed, false);
      assert.equal(rcm.claims.length, 4);

      const payloads = buildLiveRcmViewPayloads(SAMPLE_SURGERIES, [], SAMPLE_CPTS, SAMPLE_CONTRACTS, []);
      assert.equal(payloads.claimsModel.length, 4);
      assert.ok(payloads.claimsModel.every((c) => c.payerClaimControlNumber === 'N/A (No 835 Feed)'));
      assert.ok(payloads.arAgingClaims.every((c) => c.agingBasisNote.includes('DOS-Based Estimate')));
    });

    it('buildLiveEnterpriseReports & buildLiveReportViewPayloads generate H1-H9 metrics from live surgeries', () => {
      const ent = buildLiveEnterpriseReports(SAMPLE_SURGERIES, SAMPLE_SURGEONS, SAMPLE_ROOMS, [], SAMPLE_PAYERS, SAMPLE_CPTS, [], {}, { id: 'fac-live', name: 'Live Test ASC' });
      assert.equal(ent.denialArReport.has835Feed, false);
      assert.equal(ent.dailyAdminBrief.totalActiveCases, 4);

      const rpt = buildLiveReportViewPayloads(SAMPLE_SURGERIES, SAMPLE_SURGEONS, SAMPLE_ROOMS, [], SAMPLE_PAYERS, SAMPLE_CPTS, [], {}, { id: 'fac-live', name: 'Live Test ASC' });
      assert.equal(rpt.daily.snapshot.scheduled_cases_count, 4);
      assert.equal(rpt.monthly.edition.completed_cases, ent.monthlyCfo.casesCount);
      assert.equal(rpt.monthly.edition.net_patient_revenue_usd, ent.monthlyCfo.netPatientRevenue);
      const lineByCode = Object.fromEntries(rpt.monthly.pnlLines.map((l) => [l.line_code, l.actual_usd]));
      assert.ok(lineByCode['5000'] > 0, 'Direct variable clinical costs must be non-zero when live cases exist');
      const recomputedEbitda = lineByCode['4100'] - lineByCode['5000'] - lineByCode['5100'] - lineByCode['5200'];
      assert.ok(Math.abs(recomputedEbitda - lineByCode['6000']) <= 0.05, 'Monthly CFO P&L must tie Net - Costs - OpEx === EBITDA');
      // Remediation (Phase 1C): closing cash is cash-basis and must NOT equal accrual EBITDA.
      // Fixture configures no opening cash, so ending cash is explicitly unavailable (null).
      assert.equal(rpt.monthly.cashBridge.closing_cash_usd, null);
      assert.equal(rpt.monthly.cashBridge.opening_cash_usd, 'NOT CONFIGURED');
      assert.equal(rpt.payer.scorecards.length, 2);
      assert.equal(rpt.cpt.scorecards.length, 3);
      assert.deepEqual(rpt.denialAr.workqueue, []);
      assert.equal(rpt.board.sections.length, 3);
    });

    it('processAnalystQuery routes through liveContext instead of static seed narratives', () => {
      const resp = processAnalystQuery('Give me an overview of our facility net revenue', [], {
        role: 'facility_admin',
        facilityId: 'fac-live',
        liveContext: {
          surgeries: SAMPLE_SURGERIES,
          surgeons: SAMPLE_SURGEONS,
          cptCodes: SAMPLE_CPTS,
          payers: SAMPLE_PAYERS,
          operatingRooms: SAMPLE_ROOMS
        }
      });
      assert.match(resp.markdownText, /12,700/);
      assert.equal(resp.markdownText.includes('Marcus Vance'), false);
    });

    it('buildLiveOrAndBlockUtilization handles OR-1-only months, variable blocks, and open-pool surgeons cleanly', () => {
      const configuredRooms = [
        { id: 'r1', room_number: 'OR 1', room_name: 'OR 1', is_active: true },
        { id: 'r2', room_number: 'OR 2', room_name: 'OR 2', is_active: true },
        { id: 'r4', room_number: 'OR 4', room_name: 'OR 4', is_active: true }
      ];
      // Two surgeons:
      // 1) Dr. BlockHolder holds ONLY a 4h (240m) block on 2026-08-03 (08:00-12:00), NOT 8h
      // 2) Dr. OpenPool has ZERO blocks and books 1 case (90m) on 2026-08-04 in OR 1
      const augSurgeries = [
        {
          id: 'aug-1',
          date: '2026-08-03',
          or_room: 'OR 1',
          doctor_name: 'Dr. Block Holder',
          status: 'Completed',
          duration_minutes: 150,
          actual_duration_minutes: 150,
          turnover_time: 20,
          expected_reimbursement: 4000,
          write_off: 500,
          supplies_cost: 400
        },
        {
          id: 'aug-2',
          date: '2026-08-04',
          or_room: 'OR 1',
          doctor_name: 'Dr. Open Pool',
          status: 'Completed',
          duration_minutes: 90,
          actual_duration_minutes: 90,
          turnover_time: 15,
          expected_reimbursement: 2500,
          write_off: 300,
          supplies_cost: 250
        }
      ];
      const augBlocks = [
        { id: 'blk-1', date: '2026-08-03', room_name: 'OR 1', provider_name: 'Dr. Block Holder', start_time: '08:00', end_time: '12:00' },
        // December block outside August cohort must NOT inflate August denominators
        { id: 'blk-dec', date: '2026-12-10', room_name: 'OR 2', provider_name: 'Dr. Open Pool', start_time: '07:00', end_time: '15:00' }
      ];

      const res = buildLiveOrAndBlockUtilization({
        surgeries: augSurgeries,
        operatingRooms: configuredRooms,
        orBlockSchedule: augBlocks
      });

      // Only OR 1 operated in August; OR 2 & OR 4 have 0 staffed minutes and 0 idle OR wastage
      assert.equal(res.facilityCapacitySummary.activeRoomsCount, 1);
      assert.equal(res.facilityCapacitySummary.activeRoomDaysCount, 2);
      const or1 = res.roomSnapshots.find((r) => r.room_name === 'OR 1');
      const or2 = res.roomSnapshots.find((r) => r.room_name === 'OR 2');
      assert.equal(or1.is_active_in_period, true);
      // Day 1 (unconfigured room staffing = STANDARD_OR_DAY_MINUTES 540m) + Day 2 (540m) => 1080m
      assert.equal(or1.staffed_minutes, 1080);
      assert.equal(or2.is_active_in_period, false);
      assert.equal(or2.staffed_minutes, 0);
      assert.equal(or2.prime_time_staffed_minutes, 0);
      assert.equal(res.dailyRoomBreakdown.length, 2);

      // Verify Room Staffing Window overrides default shift length (e.g. 6h = 360m on Tuesday 2026-08-04)
      const withWindow = buildLiveOrAndBlockUtilization({
        surgeries: augSurgeries,
        operatingRooms: configuredRooms,
        orBlockSchedule: augBlocks,
        roomStaffingWindows: [
          { operating_room_id: 'r1', room_name: 'OR 1', day_of_week: 2, start_time: '08:00', end_time: '14:00', is_active: true }
        ]
      });
      const or1WithWin = withWindow.roomSnapshots.find((r) => r.room_name === 'OR 1');
      assert.equal(or1WithWin.staffed_minutes, 900); // 540m (Mon) + 360m (Tue)

      // Block Holder gets exact 240m (4h) block & 90m unused (240 - 150)
      const blkSurg = res.surgeonLedgers.find((l) => l.surgeon_name === 'Dr. Block Holder');
      assert.equal(blkSurg.allocation_mode, 'BLOCK_HOLDER');
      assert.equal(blkSurg.allocated_minutes, 240);
      assert.equal(blkSurg.unused_block_minutes, 90);

      // Open-Pool surgeon gets ZERO phantom 480m block & ZERO unused block wastage
      const openSurg = res.surgeonLedgers.find((l) => l.surgeon_name === 'Dr. Open Pool');
      assert.equal(openSurg.allocation_mode, 'OPEN_POOL');
      assert.equal(openSurg.allocated_minutes, 90);
      assert.equal(openSurg.unused_block_minutes, 0);
      assert.equal(openSurg.wastage_opportunity_cost, 0);
      assert.equal(res.dailySurgeonBreakdown.length, 2);

      // Overlapping block sources (e.g. '0730'-'1300' + '07:00'-'16:00') union cleanly to 540m (9.0h), NOT 18.5h
      const mergedOverlap = buildLiveOrAndBlockUtilization({
        surgeries: [{ id: 's-ol', date: '2026-12-21', or_room: 'OR 2', doctor_name: 'Dr. Prysi Mark', status: 'Completed', duration_minutes: 240, actual_duration_minutes: 240 }],
        operatingRooms: configuredRooms,
        orBlockSchedule: [
          { id: 'b-ol-1', date: '2026-12-21', room_name: 'OR 2', provider_name: 'Dr. Prysi Mark', start_time: '0730', end_time: '1300' }
        ],
        blockDefinitions: [
          { id: 'def-ol-1', day_of_week: 1, room_name: 'OR 2', owner_name: 'Dr. Prysi Mark', start_time: '07:00', end_time: '16:00', recurrence_type: 'WEEKLY' }
        ]
      });
      assert.equal(mergedOverlap.surgeonLedgers[0].allocated_minutes, 540);
      assert.equal(mergedOverlap.dailyRoomBreakdown[0].staffed_minutes, 540);
      assert.equal(mergedOverlap.dailySurgeonBreakdown[0].block_window, '07:00–16:00 (9.0h)');
    });

    it('liveCaseLogAnalyticsService maintains Zero-Purple & Zero-DB-Mutation invariants', () => {
      const svcSrc = fs.readFileSync(path.resolve('src/services/liveCaseLogAnalyticsService.js'), 'utf8');
      assert.equal(/\.(insert|update|upsert|delete)\s*\(/i.test(svcSrc), false);
      assert.equal(/#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea/i.test(svcSrc), false);
    });
  });

  describe('6. Case Billing & Payment Sync Lifecycle (Migration 174)', () => {
    it('getCaseBillingPaymentBreakdown handles all 6 billing lifecycle states deterministically', () => {
      // (a) Scheduled / Unbilled
      const scheduled = getCaseBillingPaymentBreakdown({
        id: 'lc-a',
        status: 'Scheduled',
        primary_payer_id: 'p-bcbs',
        cpt_codes: '29881',
        expected_reimbursement: 2100
      });
      assert.equal(scheduled.claimStatus, 'SCHEDULED');
      assert.equal(scheduled.paymentStatus, 'PENDING_INSURANCE');
      assert.equal(scheduled.totalCollected, 0);
      assert.equal(scheduled.isPaid, false);

      const scheduledUnpriced = getCaseBillingPaymentBreakdown({
        id: 'lc-a0',
        status: 'Scheduled',
        cpt_codes: '29881'
      });
      assert.equal(scheduledUnpriced.claimStatus, 'SCHEDULED');
      assert.equal(scheduledUnpriced.paymentStatus, 'UNPAID');
      assert.equal(scheduledUnpriced.totalCollected, 0);

      // (b) Billed & Unpaid (SUBMITTED, PENDING_INSURANCE)
      const submitted = getCaseBillingPaymentBreakdown({
        id: 'lc-b',
        status: 'Billed',
        primary_payer_id: 'p-bcbs',
        cpt_codes: '27447',
        billed_amount: 9500,
        expected_reimbursement: 5250,
        claim_status: 'SUBMITTED'
      });
      assert.equal(submitted.claimStatus, 'SUBMITTED');
      assert.equal(submitted.paymentStatus, 'PENDING_INSURANCE');
      assert.equal(submitted.insurancePaid, 0);
      assert.equal(submitted.insurancePending, 5250);
      assert.equal(submitted.totalCollected, 0);
      assert.equal(submitted.totalPending, 5250);
      assert.equal(submitted.isPaid, false);

      // (c) Partially Paid (insurance_paid 4000, insurance_pending 800, patient_paid 200, patient_balance 300)
      const partial = getCaseBillingPaymentBreakdown({
        id: 'lc-c',
        status: 'Completed',
        primary_payer_id: 'p-bcbs',
        cpt_codes: '27447',
        expected_reimbursement: 5300,
        insurance_paid: 4000,
        insurance_pending: 800,
        patient_paid: 200,
        patient_balance: 300
      });
      assert.equal(partial.paymentStatus, 'PARTIAL');
      assert.equal(partial.claimStatus, 'PARTIALLY_PAID');
      assert.equal(partial.isPartial, true);
      assert.equal(partial.isPaid, false);
      assert.equal(partial.totalCollected, 4200);
      assert.equal(partial.totalPending, 1100);
      assert.equal(partial.insurancePaid, 4000);
      assert.equal(partial.insurancePending, 800);
      assert.equal(partial.patientPaid, 200);
      assert.equal(partial.patientBalance, 300);

      // (d) Fully Paid (PAID)
      const paid = getCaseBillingPaymentBreakdown({
        id: 'lc-d',
        status: 'Completed',
        primary_payer_id: 'p-bcbs',
        cpt_codes: '27447',
        expected_reimbursement: 5000,
        claim_status: 'PAID',
        payment_status: 'PAID',
        insurance_paid: 4500,
        insurance_pending: 0,
        patient_paid: 500,
        patient_balance: 0,
        remittance_date: '2026-12-08'
      });
      assert.equal(paid.claimStatus, 'PAID');
      assert.equal(paid.paymentStatus, 'PAID');
      assert.equal(paid.isPaid, true);
      assert.equal(paid.isPartial, false);
      assert.equal(paid.totalCollected, 5000);
      assert.equal(paid.totalPending, 0);
      assert.equal(paid.has835Feed, true);

      // (e) Denied (zero collected unless paid > 0)
      const deniedZero = getCaseBillingPaymentBreakdown({
        id: 'lc-e1',
        status: 'Completed',
        primary_payer_id: 'p-med',
        cpt_codes: '29881',
        expected_reimbursement: 2100,
        claim_status: 'DENIED',
        carc_codes: 'CO-50'
      });
      assert.equal(deniedZero.claimStatus, 'DENIED');
      assert.equal(deniedZero.paymentStatus, 'DENIED');
      assert.equal(deniedZero.isDenied, true);
      assert.equal(deniedZero.isPaid, false);
      assert.equal(deniedZero.totalCollected, 0);
      assert.deepEqual(deniedZero.carcCodes, ['CO-50']);

      const deniedWithPatPaid = getCaseBillingPaymentBreakdown({
        id: 'lc-e2',
        status: 'Completed',
        primary_payer_id: 'p-med',
        cpt_codes: '29881',
        expected_reimbursement: 2100,
        claim_status: 'DENIED',
        patient_paid: 150,
        patient_balance: 0
      });
      assert.equal(deniedWithPatPaid.isDenied, true);
      assert.equal(deniedWithPatPaid.isPaid, false);
      assert.equal(deniedWithPatPaid.totalCollected, 150);

      // (f) Pro-bono & WRITEOFF
      const probono = getCaseBillingPaymentBreakdown({
        id: 'lc-f1',
        status: 'Completed',
        is_probono: true,
        expected_reimbursement: 3500
      });
      assert.equal(probono.claimStatus, 'PRO_BONO');
      assert.equal(probono.paymentStatus, 'PRO_BONO');
      assert.equal(probono.totalCollected, 0);
      assert.equal(probono.totalPending, 0);
      assert.equal(probono.isPaid, false);

      const writeoff = getCaseBillingPaymentBreakdown({
        id: 'lc-f2',
        status: 'Completed',
        payment_status: 'WRITEOFF',
        claim_status: 'CLOSED',
        expected_reimbursement: 3500,
        write_off: 3500,
        insurance_paid: 0,
        insurance_pending: 0,
        patient_paid: 0,
        patient_balance: 0
      });
      assert.equal(writeoff.paymentStatus, 'WRITEOFF');
      assert.equal(writeoff.claimStatus, 'CLOSED');
      assert.equal(writeoff.totalCollected, 0);
      assert.equal(writeoff.totalPending, 0);
    });

    it('buildLiveCaseLedgerAndMargins & buildLiveRcmViewPayloads expose real paid/pending splits, honest source badges, and insured+self-pay patient balances without inventing CARCs', () => {
      const mixedSurgeries = [
        {
          id: 'mix-remit',
          case_number: 'C-REM-1',
          date: '2026-12-01',
          status: 'Completed',
          primary_payer_id: 'p-bcbs',
          payers: SAMPLE_PAYERS[0],
          surgeon_id: 101,
          cpt_codes: '27447',
          expected_reimbursement: 5300,
          billed_amount: 9500,
          supplies_cost: 600,
          claim_status: 'PARTIALLY_PAID',
          payment_status: 'PARTIAL',
          insurance_paid: 4000,
          insurance_pending: 800,
          patient_paid: 200,
          patient_balance: 300,
          remittance_date: '2026-12-06',
          statement_date: '2026-12-07',
          carc_codes: 'CO-45'
        },
        {
          id: 'mix-noremit',
          case_number: 'C-NOREM-2',
          date: '2026-11-15',
          status: 'Completed',
          primary_payer_id: 'p-med',
          payers: SAMPLE_PAYERS[1],
          surgeon_id: 102,
          cpt_codes: '66984',
          expected_reimbursement: 1650,
          billed_amount: 3200,
          supplies_cost: 300
        },
        {
          id: 'mix-selfpay',
          case_number: 'C-SP-3',
          date: '2026-12-04',
          status: 'Completed',
          payment_model: 'Self_Pay',
          surgeon_id: 102,
          cpt_codes: '66984',
          expected_reimbursement: 2500,
          supplies_cost: 300,
          patient_paid: 1000,
          patient_balance: 1500
        }
      ];

      const ledger = buildLiveCaseLedgerAndMargins(mixedSurgeries, {}, { id: 'fac-live', name: 'Live ASC' }, SAMPLE_CPTS);
      assert.equal(ledger.summary.totalInsurancePaid, 4000);
      assert.equal(ledger.summary.totalInsurancePending, 2450); // 800 + 1650
      assert.equal(ledger.summary.totalPatientPaid, 1200); // 200 + 1000
      assert.equal(ledger.summary.totalPatientBalance, 1800); // 300 + 1500
      assert.equal(ledger.summary.totalActualCollected, 5200); // 4000 + 1200
      assert.equal(ledger.summary.totalPendingAr, 4250); // 2450 + 1800

      const remitLedgerCase = ledger.ledgerCases.find((c) => c.id === 'mix-remit');
      assert.equal(remitLedgerCase.insurancePaid, 4000);
      assert.equal(remitLedgerCase.insurancePending, 800);
      assert.equal(remitLedgerCase.patientPaid, 200);
      assert.equal(remitLedgerCase.patientBalance, 300);
      assert.equal(remitLedgerCase.pendingArBalance, 1100);

      const payloads = buildLiveRcmViewPayloads(mixedSurgeries, [], SAMPLE_CPTS, SAMPLE_CONTRACTS, []);
      const remitClaim = payloads.claimsModel.find((c) => c.surgeryId === 'mix-remit');
      assert.equal(remitClaim.insurancePaidAmount, 4000);
      assert.equal(remitClaim.insurancePendingBalance, 800);
      assert.equal(remitClaim.patientPaidAmount, 200);
      assert.equal(remitClaim.totalPatientBalance, 300);
      assert.equal(remitClaim.has835Feed, true);
      assert.deepEqual(remitClaim.carcCodes, ['CO-45']);

      // Case without remittance data must never have invented 835 CARCs or ERA trace IDs
      const noRemitClaim = payloads.claimsModel.find((c) => c.surgeryId === 'mix-noremit');
      assert.equal(noRemitClaim.has835Feed, false);
      assert.deepEqual(noRemitClaim.carcCodes, []);
      assert.equal(noRemitClaim.payerClaimControlNumber, 'N/A (No 835 Feed)');

      // ArAging source badges distinguish Remittance Synced vs DOS-Based Estimate
      const arRemit = payloads.arAgingClaims.find((a) => a.claimNumber === 'CLM-C-REM-1');
      const arNoRemit = payloads.arAgingClaims.find((a) => a.claimNumber === 'CLM-C-NOREM-2');
      assert.equal(arRemit.agingBasisNote, 'Remittance Synced');
      assert.equal(arNoRemit.agingBasisNote, 'DOS-Based Estimate (No Lockbox Feed)');

      // PatientBalances includes BOTH insured case with patient_balance > 0 AND Self-Pay/Cosmetic case
      assert.equal(payloads.patientBalances.length, 2);
      const insuredPb = payloads.patientBalances.find((pb) => pb.claimNumber === 'CLM-mix-remit');
      const selfPayPb = payloads.patientBalances.find((pb) => pb.claimNumber === 'CLM-mix-selfpay');
      assert.ok(insuredPb, 'Insured case with patientBalance > 0 or patientPaid > 0 must appear in patientBalances');
      assert.equal(insuredPb.paidAmount, 200);
      assert.equal(insuredPb.patientBalance, 300);
      assert.ok(selfPayPb, 'Self-Pay case must appear in patientBalances');
      assert.equal(selfPayPb.responsibilityType, 'SELF_PAY');
      assert.equal(selfPayPb.paidAmount, 1000);
      assert.equal(selfPayPb.patientBalance, 1500);
    });
  });
});
