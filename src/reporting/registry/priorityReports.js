// Definitions of the 25 priority report templates (Phase 2). Each maps onto an existing
// 188-report inventory ID; related inventory IDs are covered by the same template.
//
// dataRequirements[].status:
//   CAPTURED        field exists in public.surgeries / ledger and is populated by normal workflows
//   CONFIG_REQUIRED value comes from facility configuration (OpEx, budget, block schedule, assumptions)
//   NOT_CAPTURED    ASCANALYST has no source for it today; the report marks dependent metrics UNAVAILABLE
//
// implementationStatus: AVAILABLE | PARTIALLY_AVAILABLE | REQUIRES_ADDITIONAL_DATA | UNDER_DEVELOPMENT
// validationStatus:     NOT_VALIDATED | LOCALLY_VALIDATED | STAGING_VALIDATED | PRODUCTION_VERIFIED

const ALL_PERIODS = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'YTD', 'CUSTOM'];
const FIN_PERIODS = ['MONTHLY', 'QUARTERLY', 'ANNUAL', 'YTD', 'CUSTOM'];
const FORMATS = ['PDF', 'XLSX', 'CSV', 'PRINT'];

const R = (name, field, status = 'CAPTURED') => ({ name, field, status });
const CASE = R('Surgical cases', 'surgeries.date, status, cancelled_at');
const CHARGES = R('Gross charges', 'surgeries.billed_amount');
const EXPECTED = R('Expected reimbursement', 'surgeries.expected_reimbursement');
const PAYMENTS = R('Insurance and patient payments', 'surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries');
const BALANCES = R('Outstanding balances', 'surgeries.insurance_pending, patient_balance');
const CLAIM = R('Claim and payment status', 'surgeries.claim_status, payment_status');
const COSTS = R('Direct clinical costs', 'surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost');
const SURGEON = R('Surgeon attribution', 'surgeries.surgeon_id / case_surgeons');
const PAYER = R('Payer', 'surgeries.payer / insurance');
const CPT = R('CPT codes', 'surgery_procedures / surgeries.cpt_codes');
const ROOM = R('Operating room', 'surgeries.or_room / operating_room_id');
const TIMES = R('Scheduled and actual duration', 'surgeries.duration_minutes, actual_duration_minutes, start_time');
const OPEX = R('Facility operating expenses', 'facility OpEx configuration', 'CONFIG_REQUIRED');
const BUDGET = R('Budget', 'facility budget configuration', 'CONFIG_REQUIRED');
const BLOCKS = R('OR block schedule', 'or_block_schedule', 'CONFIG_REQUIRED');
const DENIAL_REASON = R('Denial / rejection reason codes', 'claim adjudication reason codes (835 CARC/RARC)', 'NOT_CAPTURED');
const ALLOWED = R('Payer allowed amount (835)', 'remittance allowed amount', 'NOT_CAPTURED');
const CASH_BAL = R('Opening cash balance', 'treasury / bank balance', 'CONFIG_REQUIRED');
const ACCOUNTING = R('General ledger (D&A, interest, taxes)', 'accounting system', 'NOT_CAPTURED');
const DEBT = R('Debt schedule', 'loan agreements', 'CONFIG_REQUIRED');
const ASSUMPTIONS = R('Management forecast assumptions', 'forecast assumption set', 'CONFIG_REQUIRED');

// Reports whose provider and PDF/XLSX/CSV/print outputs have passed the local reconciliation suite
// (tests/reporting/*.test.js). Add an ID only after its reconciliation tests pass; staging and
// production validation are recorded separately and never set from code.
export const LOCALLY_VALIDATED_REPORTS = new Set(Array.from({ length: 36 }, (_, i) => `PR-${String(i + 1).padStart(2, '0')}`));

const base = (o) => ({
  periods: FIN_PERIODS,
  exportFormats: FORMATS,
  reportVersion: '1.0.0',
  implementationStatus: 'AVAILABLE',
  containsPatientLevelRows: false,
  ...o,
  validationStatus: LOCALLY_VALIDATED_REPORTS.has(o.id) ? 'LOCALLY_VALIDATED' : 'NOT_VALIDATED',
});

export const PRIORITY_REPORTS = [
  base({
    id: 'PR-01', inventoryId: 'H2', relatedInventoryIds: ['A1', 'C1', 'C6'], name: 'Daily Administrator Brief',
    category: 'executive_board', provider: 'dailyAdminBrief', periods: ['DAILY'],
    description: "Today's schedule, completions, cancellations, OR workload, expected reimbursement, recorded collections and action items.",
    filters: ['facility', 'operatingRoom', 'surgeon'],
    methodology: 'Cases are bucketed by date of service in the facility timezone. Expected reimbursement is EXPECTED basis; collections are cash recorded on cases performed that day (ACTUAL). Remaining = scheduled − completed − cancelled.',
    summaryMetrics: ['scheduledCases', 'completedCases', 'cancelledCases', 'remainingCases', 'expectedReimbursement', 'recordedCollections', 'openIssues'],
    tables: ['roomWorkload', 'actionItems'], charts: ['roomWorkload'],
    dataRequirements: [CASE, ROOM, EXPECTED, PAYMENTS, CLAIM],
  }),
  base({
    id: 'PR-02', inventoryId: 'H3', relatedInventoryIds: ['A3', 'A13', 'A22'], name: 'Monthly CFO Report',
    category: 'financial_performance', provider: 'monthlyCfo', periods: ['MONTHLY', 'QUARTERLY', 'YTD', 'CUSTOM'],
    description: 'Charges, expected and collected revenue, refunds, recoupments, net collections, outstanding balances, direct costs, contribution margin, EBITDA (when OpEx configured), month comparisons and budget variance.',
    filters: ['facility', 'comparisonPeriod'],
    methodology: 'All amounts from financialMetricEngine.aggregateFinancials over performed cases. Actual allowed amounts are not captured (835 allowed amount missing); expected reimbursement is shown instead and labeled EXPECTED. EBITDA = contribution margin − configured OpEx; UNAVAILABLE when OpEx is not configured.',
    summaryMetrics: ['grossCharges', 'expectedReimbursement', 'insurancePayments', 'patientPayments', 'refunds', 'recoupments', 'netCollections', 'insuranceOutstanding', 'patientOutstanding', 'directClinicalCost', 'contributionMargin', 'ebitda'],
    tables: ['monthlyComparison', 'budgetVariance', 'financialRisks'], charts: ['monthlyNetCollections'],
    dataRequirements: [CHARGES, EXPECTED, PAYMENTS, BALANCES, COSTS, OPEX, BUDGET, ALLOWED],
    implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-03', inventoryId: 'C3', relatedInventoryIds: ['C1', 'C2', 'C4', 'C17'], name: 'Detailed Monthly Surgical Case Log',
    category: 'surgical_cases', provider: 'monthlyCaseLog', periods: ['MONTHLY', 'CUSTOM'],
    description: 'One row per case with authorized operational and financial fields, payment state and data completeness.',
    filters: ['facility', 'surgeon', 'specialty', 'payer', 'cptCode', 'operatingRoom', 'caseStatus', 'claimStatus', 'paymentStatus'],
    methodology: 'Payment state: FULLY_PAID only when net collections ≥ expected reimbursement and no balance remains; PARTIALLY_PAID when some cash is recorded; UNPAID when none; PAYMENT_INFO_UNAVAILABLE when expected reimbursement or payment fields are missing. "Paid by payer" means insurance cash > 0, not settlement.',
    summaryMetrics: ['caseCount', 'grossCharges', 'expectedReimbursement', 'netCollections', 'contributionMargin'],
    tables: ['caseLog'], charts: [],
    dataRequirements: [CASE, SURGEON, CPT, PAYER, ROOM, TIMES, CHARGES, EXPECTED, PAYMENTS, BALANCES, COSTS, CLAIM],
    containsPatientLevelRows: true,
  }),
  base({
    id: 'PR-04', inventoryId: 'C18', relatedInventoryIds: ['B5', 'B8'], name: 'Paid vs. Unpaid Cases', category: 'revenue_cycle', provider: 'paidVsUnpaid',
    description: 'Cases by payment state with amounts and counts.', filters: ['facility', 'payer', 'surgeon', 'paymentStatus'],
    methodology: 'Payment state per PR-03 rules. Amounts: expected reimbursement, net collections and remaining balance per state.',
    summaryMetrics: ['fullyPaid', 'partiallyPaid', 'unpaid', 'unavailable'], tables: ['byState', 'byPayer'], charts: ['byState'],
    dataRequirements: [CASE, EXPECTED, PAYMENTS, BALANCES],
  }),
  base({
    id: 'PR-05', inventoryId: 'A17', relatedInventoryIds: ['A12', 'A16'], name: 'Expected vs. Actual Reimbursement', category: 'financial_performance', provider: 'expectedVsActual',
    description: 'Expected reimbursement against cash collected, by payer and month, for cases old enough to be adjudicated.',
    filters: ['facility', 'payer', 'surgeon'],
    methodology: 'Variance = net collections − expected reimbursement, only on cases with both values and at least 45 days old (mature). Realization % = net collections / expected. Younger cases are counted separately as not yet mature.',
    summaryMetrics: ['expectedReimbursement', 'netCollections', 'variance', 'realizationPct'], tables: ['byPayer', 'byMonth'], charts: ['byMonth'],
    dataRequirements: [EXPECTED, PAYMENTS, PAYER],
  }),
  base({
    id: 'PR-06', inventoryId: 'A15', relatedInventoryIds: ['B4'], name: 'Outstanding Insurance Payments', category: 'revenue_cycle', provider: 'outstandingInsurance',
    description: 'Insurance balances still owed, by payer and aging bucket.', filters: ['facility', 'payer', 'claimStatus'],
    methodology: 'insuranceOutstanding from the engine (ACTUAL when insurance_pending recorded, otherwise ESTIMATED). Aged from date of service to the as-of date.',
    summaryMetrics: ['insuranceOutstanding', 'caseCount', 'estimatedShare'], tables: ['byPayer', 'byBucket'], charts: ['byBucket'],
    dataRequirements: [BALANCES, PAYER, CLAIM],
  }),
  base({
    id: 'PR-07', inventoryId: 'B19', relatedInventoryIds: ['B18'], name: 'Outstanding Patient Balances', category: 'revenue_cycle', provider: 'outstandingPatient',
    description: 'Patient responsibility still owed, by aging bucket and payer class.', filters: ['facility', 'payer'],
    methodology: 'patientOutstanding from the engine. Prepayments are already included in patient payments (never double counted).',
    summaryMetrics: ['patientOutstanding', 'caseCount', 'patientPrepayments'], tables: ['byBucket', 'byPayer'], charts: ['byBucket'],
    dataRequirements: [BALANCES, PAYMENTS],
  }),
  base({
    id: 'PR-08', inventoryId: 'A14', relatedInventoryIds: ['B12', 'B23'], name: 'Accounts Receivable Aging', category: 'revenue_cycle', provider: 'arAging',
    description: 'Insurance and patient AR in mutually exclusive aging buckets with DSO.', filters: ['facility', 'payer', 'agingBuckets'],
    methodology: 'Buckets (default 0–30, 31–60, 61–90, 91–120, 121+) are whole days from date of service to the as-of date; each bucket has an inclusive lower and upper bound and buckets never overlap. DSO = AR / (recognized revenue in trailing 90 days / 90).',
    summaryMetrics: ['totalAr', 'insuranceAr', 'patientAr', 'dso', 'over90Pct'], tables: ['buckets', 'byPayer'], charts: ['buckets'],
    dataRequirements: [BALANCES, CASE],
  }),
  base({
    id: 'PR-09', inventoryId: 'B6', relatedInventoryIds: ['B7', 'B9'], name: 'Denied and Rejected Claims', category: 'revenue_cycle', provider: 'deniedClaims',
    description: 'Denied, rejected, appealed and resubmitted claims with amounts at risk.', filters: ['facility', 'payer', 'surgeon', 'claimStatus'],
    methodology: 'Claim status classes: DENIED (payer adjudicated, no payment), REJECTED (front-end edit failure), APPEALED, RESUBMITTED. Payment status is reported separately. Reason-code analysis is UNAVAILABLE until 835 CARC/RARC codes are captured.',
    summaryMetrics: ['denied', 'rejected', 'appealed', 'resubmitted', 'amountAtRisk'], tables: ['byStatus', 'byPayer'], charts: ['byPayer'],
    dataRequirements: [CLAIM, PAYER, EXPECTED, DENIAL_REASON], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-10', inventoryId: 'A20', relatedInventoryIds: ['C19', 'C20'], name: 'Revenue Leakage', category: 'revenue_cycle', provider: 'revenueLeakage',
    description: 'Identifiable leakage: unbilled performed cases, missing expected reimbursement, denials, unexplained write-offs, short payments.',
    filters: ['facility', 'surgeon', 'payer'],
    methodology: 'Each case counts in at most one leakage class (priority: missing charges, missing expected reimbursement, denied, non-contractual write-off, short-paid). Amounts are EXPECTED basis where derived from expected reimbursement; missing-charge cases are counted but carry no amount.',
    summaryMetrics: ['leakageAmount', 'leakageCases'], tables: ['byClass'], charts: ['byClass'],
    dataRequirements: [CHARGES, EXPECTED, PAYMENTS, CLAIM],
  }),
  base({
    id: 'PR-11', inventoryId: 'A18', relatedInventoryIds: ['F11'], name: 'Insurance Underpayments', category: 'insurance_payers', provider: 'underpayments',
    description: 'Adjudicated, paid claims collected below expected reimbursement.', filters: ['facility', 'payer'],
    methodology: 'Only claims with claim_status PAID and expected reimbursement recorded: underpayment = expected − net collections when greater than $1.00 (contract rounding).',
    summaryMetrics: ['underpaidClaims', 'underpaymentAmount'], tables: ['byPayer'], charts: ['byPayer'],
    dataRequirements: [EXPECTED, PAYMENTS, CLAIM, PAYER],
  }),
  base({
    id: 'PR-12', inventoryId: 'E2', relatedInventoryIds: ['C10', 'E11'], name: 'Surgeon Productivity', category: 'surgeon_performance', provider: 'surgeonProductivity',
    description: 'Cases, OR minutes and average case duration per surgeon.', filters: ['facility', 'surgeon', 'specialty'], periods: ALL_PERIODS,
    methodology: 'Multi-surgeon cases give each participant a case credit equal to their attribution share (credits sum to 1 per case). Minutes use actual duration when recorded, otherwise scheduled duration (counted separately as scheduled-basis minutes).',
    summaryMetrics: ['surgeons', 'caseCredits', 'orMinutes'], tables: ['bySurgeon'], charts: ['bySurgeon'],
    dataRequirements: [CASE, SURGEON, TIMES],
  }),
  base({
    id: 'PR-13', inventoryId: 'E1', relatedInventoryIds: ['E4', 'E5', 'E6'], name: 'Surgeon Financial Scorecard', category: 'surgeon_performance', provider: 'surgeonScorecard',
    description: 'Allocated revenue, collections, direct cost and contribution margin per surgeon.', filters: ['facility', 'surgeon', 'specialty', 'payer'],
    methodology: 'Case amounts allocated with allocateCaseToSurgeons (cent-exact per case, so surgeon rows sum exactly to the case-level total).',
    summaryMetrics: ['recognizedRevenue', 'netCollections', 'contributionMargin'], tables: ['bySurgeon'], charts: ['bySurgeon'],
    dataRequirements: [SURGEON, EXPECTED, PAYMENTS, COSTS],
  }),
  base({
    id: 'PR-14', inventoryId: 'F1', relatedInventoryIds: ['F2', 'F4', 'F7'], name: 'Payer Performance Scorecard', category: 'insurance_payers', provider: 'payerScorecard',
    description: 'Volume, expected reimbursement, collections, realization, denial rate and days to payment per payer.', filters: ['facility', 'payer'],
    methodology: 'Days to payment = remittance_date − date of service, averaged over claims with a remittance date. Denial rate = denied or rejected claims / claims with a claim status.',
    summaryMetrics: ['payers', 'netCollections', 'realizationPct', 'denialRatePct'], tables: ['byPayer'], charts: ['byPayer'],
    dataRequirements: [PAYER, EXPECTED, PAYMENTS, CLAIM],
  }),
  base({
    id: 'PR-15', inventoryId: 'A9', relatedInventoryIds: ['B21', 'F5'], name: 'CPT Economics and Profitability', category: 'cpt_economics', provider: 'cptEconomics',
    description: 'Volume, expected reimbursement, cost and margin per primary CPT code.', filters: ['facility', 'cptCode', 'payer', 'surgeon'],
    methodology: 'Case economics are attributed to the primary (first) CPT code; secondary codes are counted for line volume only, so revenue is never counted twice for multi-CPT cases. Cases with no CPT code are grouped as "No CPT recorded".',
    summaryMetrics: ['cptCodes', 'cases', 'contributionMargin'], tables: ['byCpt'], charts: ['byCpt'],
    dataRequirements: [CPT, EXPECTED, COSTS],
  }),
  base({
    id: 'PR-16', inventoryId: 'A27', relatedInventoryIds: ['G3'], name: 'Implant Cost and Profitability', category: 'inventory_implants', provider: 'implantProfitability',
    description: 'Implant cost share and margin for implant cases, by surgeon.', filters: ['facility', 'surgeon', 'specialty'],
    methodology: 'Implant cases: implants_cost > 0. Implant carve-out reimbursement is NOT captured; margin uses whole-case recognized revenue.',
    summaryMetrics: ['implantCases', 'implantCost', 'implantCostPctOfRevenue', 'contributionMargin'], tables: ['bySurgeon'], charts: ['bySurgeon'],
    dataRequirements: [COSTS, EXPECTED, SURGEON, R('Implant carve-out reimbursement', 'payer implant carve-outs', 'NOT_CAPTURED')],
    implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-17', inventoryId: 'D1', relatedInventoryIds: ['D2', 'D3', 'D6', 'D12'], name: 'Operating Room Utilization', category: 'operating_rooms', provider: 'orUtilization', periods: ALL_PERIODS,
    description: 'Occupied vs. available minutes per room.', filters: ['facility', 'operatingRoom'],
    methodology: 'Occupied = case minutes (actual when recorded, else scheduled) + recorded turnover. Available = staffed minutes from the facility room schedule (actual); if there is no schedule, approved planned room-hours per operating day × days the room had any case (assumption). With neither, or when a day with cases has no staffing window, available minutes and utilization are unavailable.',
    summaryMetrics: ['rooms', 'occupiedMinutes', 'availableMinutes', 'utilizationPct'], tables: ['byRoom'], charts: ['byRoom'],
    dataRequirements: [ROOM, TIMES, R('Room operating hours', 'facility room-hour configuration', 'CONFIG_REQUIRED')],
  }),
  base({
    id: 'PR-18', inventoryId: 'D4', relatedInventoryIds: ['E9'], name: 'OR Block Utilization', category: 'operating_rooms', provider: 'blockUtilization', periods: ALL_PERIODS,
    description: 'Block minutes allocated vs. used per surgeon.', filters: ['facility', 'surgeon', 'operatingRoom'],
    methodology: 'Used minutes = case minutes of the block owner in the block room on the block date, capped at the block length. Without a block schedule the report is REQUIRES_ADDITIONAL_DATA.',
    summaryMetrics: ['blocks', 'allocatedMinutes', 'usedMinutes', 'utilizationPct'], tables: ['bySurgeon'], charts: ['bySurgeon'],
    dataRequirements: [BLOCKS, ROOM, TIMES, SURGEON], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
  base({
    id: 'PR-19', inventoryId: 'A21', relatedInventoryIds: ['A22', 'A25', 'A26'], name: 'Management P&L', category: 'financial_performance', provider: 'managementPnl',
    description: 'Management-basis P&L: recognized revenue, direct costs, contribution margin, OpEx, EBITDA.',
    filters: ['facility', 'comparisonPeriod'],
    methodology: 'computeFacilityPnl. Not a GAAP statement: depreciation, interest and taxes are not captured, so operating profit and net income are UNAVAILABLE.',
    summaryMetrics: ['recognizedRevenue', 'directClinicalCost', 'contributionMargin', 'operatingExpenses', 'ebitda'], tables: ['pnl', 'byMonth'], charts: ['byMonth'],
    dataRequirements: [EXPECTED, COSTS, OPEX, ACCOUNTING], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-20', inventoryId: 'A29', relatedInventoryIds: ['A28'], name: 'Budget vs. Actual', category: 'financial_performance', provider: 'budgetVsActual',
    description: 'Monthly actuals against the configured budget with variance and variance %.', filters: ['facility'],
    methodology: 'Variance = actual − budget; favorable when revenue/cases are above budget or costs below. Without a budget the report is REQUIRES_ADDITIONAL_DATA.',
    summaryMetrics: ['revenueVariance', 'costVariance', 'casesVariance'], tables: ['lines'], charts: ['lines'],
    dataRequirements: [BUDGET, EXPECTED, COSTS], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
  base({
    id: 'PR-21', inventoryId: 'A24', relatedInventoryIds: [], name: 'Break-Even Analysis', category: 'financial_performance', provider: 'breakEven',
    description: 'Cases and revenue needed to cover fixed OpEx.', filters: ['facility'],
    methodology: 'computeBreakEvenModel: revenue and variable cost per performed case; fixed OpEx from configuration. UNAVAILABLE when OpEx is not configured or contribution per case ≤ 0.',
    summaryMetrics: ['breakEvenCases', 'breakEvenRevenue', 'marginOfSafetyPct', 'contributionPerCase'], tables: ['model'], charts: ['curve'],
    dataRequirements: [EXPECTED, COSTS, OPEX], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
  base({
    id: 'PR-22', inventoryId: 'H4', relatedInventoryIds: ['H9'], name: 'Board of Directors Package', category: 'executive_board', provider: 'boardPackage',
    description: 'Concise board summary assembled from PR-02, PR-08, PR-14, PR-17 and PR-19 for the same period and calculation version.',
    filters: ['facility', 'comparisonPeriod'],
    methodology: 'Composite: every figure is taken from the component report documents generated in the same run; nothing is recalculated.',
    summaryMetrics: ['netCollections', 'contributionMargin', 'ebitda', 'totalAr', 'utilizationPct'], tables: ['highlights', 'risks'], charts: ['monthlyNetCollections'],
    dataRequirements: [CHARGES, EXPECTED, PAYMENTS, COSTS, OPEX], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-23', inventoryId: 'A23', relatedInventoryIds: [], name: '13-Week Cash Flow Forecast', category: 'forecasting', provider: 'cashFlow13Week',
    description: 'Weekly projected receipts from open AR and scheduled cases against configured cash outflows.',
    filters: ['facility', 'scenario'],
    methodology: 'Receipts: open insurance and patient AR collected on configured collection curves; scheduled cases collected after the configured lag. Outflows and opening cash from configuration. All values PROJECTED. Without opening cash the ending balance is UNAVAILABLE; without collection assumptions the report does not project.',
    summaryMetrics: ['projectedReceipts', 'projectedOutflows', 'endingCash'], tables: ['weeks'], charts: ['weeks'],
    dataRequirements: [BALANCES, CASE, EXPECTED, CASH_BAL, OPEX, ASSUMPTIONS], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
  base({
    id: 'PR-24', inventoryId: 'A30', relatedInventoryIds: ['H14', 'H13', 'H12', 'H18'], name: 'Five-Year Financial Pro Forma', category: 'forecasting', provider: 'proForma',
    description: 'Monthly and annual five-year projections from management assumptions with conservative, base and optimistic scenarios.',
    filters: ['facility', 'scenario'],
    methodology: 'See FORECAST_AND_VALUATION_SPECIFICATION.md. Historical actuals seed the run-rate; every projected line is labeled PROJECTED and traced to its assumption source (IMPORTED, MANUAL or HISTORICAL). Missing assumptions make dependent lines UNAVAILABLE; none are invented.',
    summaryMetrics: ['year5Revenue', 'year5Ebitda', 'cumulativeFreeCashFlow'], tables: ['annual', 'assumptions'], charts: ['annual'],
    dataRequirements: [ASSUMPTIONS, EXPECTED, COSTS, OPEX, DEBT, ACCOUNTING], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
  base({
    id: 'PR-25', inventoryId: 'H15', relatedInventoryIds: ['H16', 'H17'], name: 'Company Valuation Report', category: 'forecasting', provider: 'valuation',
    description: 'DCF and EV/EBITDA valuation of the surgery-center business (not ASCANALYST software) with discount-rate sensitivity.',
    filters: ['facility', 'scenario'],
    methodology: 'Enterprise value = PV of projected unlevered free cash flow + PV of terminal value (Gordon growth or exit multiple). Equity value = EV − debt + cash. Discount rates 10% and 15% are initial comparison scenarios. UNAVAILABLE when the pro forma, terminal, debt or cash inputs are missing.',
    summaryMetrics: ['enterpriseValue', 'equityValue'], tables: ['dcf', 'sensitivity', 'snapshots'], charts: ['sensitivity'],
    dataRequirements: [ASSUMPTIONS, DEBT, CASH_BAL, ACCOUNTING], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
  base({
    id: 'PR-26', inventoryId: 'B22', relatedInventoryIds: [], name: 'Appeals and Resubmission Tracking', category: 'revenue_cycle', provider: 'appealsTracking',
    description: 'Appealed, resubmitted, denied and rejected claims with collections and remaining amounts at risk by payer.',
    filters: ['facility', 'payer', 'surgeon', 'claimStatus'],
    methodology: 'Tracks claim_status stages APPEALED, RESUBMITTED, DENIED, REJECTED across performed cases. 835 CARC/RARC denial reason codes and appeal level exhibits (L1/L2/L3) are NOT_CAPTURED.',
    summaryMetrics: ['appealedClaims', 'resubmittedClaims', 'awaitingAppeal', 'recoveredAmount', 'amountAtRisk'], tables: ['byStage', 'byPayer'], charts: ['byStage'],
    dataRequirements: [CLAIM, PAYER, EXPECTED, PAYMENTS, DENIAL_REASON], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-27', inventoryId: 'D5', relatedInventoryIds: [], name: 'Block Utilization by Specialty', category: 'operating_rooms', provider: 'blockUtilizationBySpecialty', periods: ALL_PERIODS,
    description: 'Allocated vs. used block minutes aggregated by surgical specialty.',
    filters: ['facility', 'specialty', 'operatingRoom'],
    methodology: 'Reuses PR-18 block schedule matching; attributes blocks to specialty via block specialty or owner surgeon specialty.',
    summaryMetrics: ['specialties', 'allocatedMinutes', 'usedMinutes', 'utilizationPct'], tables: ['bySpecialty'], charts: ['bySpecialty'],
    dataRequirements: [BLOCKS, ROOM, TIMES, SURGEON], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
  base({
    id: 'PR-28', inventoryId: 'E3', relatedInventoryIds: [], name: 'Monthly Surgeon Production', category: 'surgeon_performance', provider: 'monthlySurgeonProduction',
    description: 'Trailing 12-month Surgeon × Month production matrix for case credits, OR minutes, recognized revenue and net collections.',
    filters: ['facility', 'surgeon', 'specialty'],
    methodology: 'Multi-surgeon case credits and financial amounts allocated cent-exactly per case across trailing 12 months.',
    summaryMetrics: ['activeMonths', 'caseCredits', 'orMinutes', 'recognizedRevenue'], tables: ['byMonth', 'surgeonMonthMatrix'], charts: ['byMonth'],
    dataRequirements: [CASE, SURGEON, TIMES, EXPECTED, PAYMENTS],
  }),
  base({
    id: 'PR-29', inventoryId: 'F9', relatedInventoryIds: [], name: 'Payer Payment Turnaround Time', category: 'insurance_payers', provider: 'payerTurnaround',
    description: 'Average, median, min/max days from date of service to remittance date and turnaround buckets by payer.',
    filters: ['facility', 'payer'],
    methodology: 'Days to payment = remittance_date − date of service for performed cases with a valid remittance_date >= DOS.',
    summaryMetrics: ['avgDaysToPayment', 'medianDaysToPayment', 'pctWithin30Days', 'remittedCases'], tables: ['byBucket', 'byPayer'], charts: ['byPayer'],
    dataRequirements: [PAYER, PAYMENTS],
  }),
  base({
    id: 'PR-30', inventoryId: 'F12', relatedInventoryIds: [], name: 'Payer Profitability', category: 'insurance_payers', provider: 'payerProfitability',
    description: 'Recognized revenue, net collections, direct clinical cost and contribution margin by insurance payer.',
    filters: ['facility', 'payer'],
    methodology: 'Aggregates financialMetricEngine case financials by payer over performed cases.',
    summaryMetrics: ['payers', 'recognizedRevenue', 'directClinicalCost', 'contributionMargin'], tables: ['byPayer'], charts: ['byPayer'],
    dataRequirements: [PAYER, EXPECTED, PAYMENTS, COSTS],
  }),
  base({
    id: 'PR-31', inventoryId: 'F13', relatedInventoryIds: [], name: 'Reimbursement Variance Analysis', category: 'insurance_payers', provider: 'reimbursementVariance',
    description: 'Expected reimbursement vs. net collections variance across mature cases (45+ days) by payer and primary CPT.',
    filters: ['facility', 'payer', 'cptCode'],
    methodology: 'Variance = net collections − expected reimbursement on mature cases (>= 45 days old). 835 allowed amounts are NOT_CAPTURED.',
    summaryMetrics: ['expectedReimbursement', 'netCollections', 'variance', 'variancePct', 'unfavorableCases'], tables: ['byPayer', 'byCpt'], charts: ['byPayer'],
    dataRequirements: [EXPECTED, PAYMENTS, PAYER, CPT, ALLOWED], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-32', inventoryId: 'G2', relatedInventoryIds: [], name: 'Implant Cost per Case', category: 'inventory_implants', provider: 'implantCostPerCase',
    description: 'Total, average, min and max implant costs per case by CPT/procedure and surgeon.',
    filters: ['facility', 'surgeon', 'cptCode'],
    methodology: 'Evaluates implants_cost across performed cases; separates implant-bearing cases from all performed cases.',
    summaryMetrics: ['implantCases', 'totalImplantCost', 'avgImplantCost', 'avgAllCases'], tables: ['byProcedure', 'bySurgeon'], charts: ['byProcedure'],
    dataRequirements: [COSTS, CPT, SURGEON],
  }),
  base({
    id: 'PR-33', inventoryId: 'G8', relatedInventoryIds: [], name: 'Implant Profit Margin', category: 'inventory_implants', provider: 'implantProfitMargin',
    description: 'Implant spend vs. whole-case recognized revenue and contribution margin by surgeon.',
    filters: ['facility', 'surgeon', 'specialty'],
    methodology: 'Implant cases (implants_cost > 0). Implant carve-out revenue is NOT_CAPTURED; margin uses whole-case recognized revenue.',
    summaryMetrics: ['implantCases', 'recognizedRevenue', 'implantCost', 'contributionMargin', 'marginPct'], tables: ['bySurgeon'], charts: ['bySurgeon'],
    dataRequirements: [COSTS, EXPECTED, SURGEON, R('Implant carve-out reimbursement', 'payer implant carve-outs', 'NOT_CAPTURED')], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-34', inventoryId: 'H6', relatedInventoryIds: [], name: 'Facility Financial Health Report', category: 'executive_board', provider: 'facilityFinancialHealth',
    description: 'Executive composite scorecard covering realization, contribution margin, EBITDA, DSO, AR > 90 days and OR utilization.',
    filters: ['facility', 'comparisonPeriod'],
    methodology: 'Composite assembled directly from PR-02, PR-08, PR-17, and PR-19 in the same run; each pillar retains its authority basis.',
    summaryMetrics: ['realizationPct', 'contributionMarginPct', 'ebitda', 'dso', 'utilizationPct'], tables: ['healthPillars'], charts: [],
    dataRequirements: [EXPECTED, PAYMENTS, COSTS, BALANCES, OPEX, ROOM], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-35', inventoryId: 'H8', relatedInventoryIds: [], name: 'Financial Risk Report', category: 'executive_board', provider: 'financialRisk',
    description: 'Denied/appealed claims at risk, revenue leakage, aged AR > 90 days, top-payer concentration and 13-week cash trough.',
    filters: ['facility'],
    methodology: 'Composite risk register combining PR-08, PR-09, PR-10, PR-14, and PR-23. Cash risk evaluates the 13-week trough rather than Week 13 alone.',
    summaryMetrics: ['deniedAtRisk', 'leakageAmount', 'agedArOver90', 'topPayerSharePct', 'cashTrough'], tables: ['riskRegister'], charts: ['risks'],
    dataRequirements: [CLAIM, EXPECTED, PAYMENTS, BALANCES, CASH_BAL, OPEX], implementationStatus: 'PARTIALLY_AVAILABLE',
  }),
  base({
    id: 'PR-36', inventoryId: 'H19', relatedInventoryIds: [], name: 'Cash Runway Analysis', category: 'forecasting', provider: 'cashRunway',
    description: 'Projected monthly net cash burn, 13-week cash trough and estimated cash runway from opening cash and outflows.',
    filters: ['facility', 'scenario'],
    methodology: 'Extends PR-23 13-week cash flow; computes runway = opening cash / avg monthly net burn when net cash flow is negative.',
    summaryMetrics: ['openingCash', 'monthlyNetBurn', 'runwayMonths', 'troughCash', 'endingCash'], tables: ['weeks', 'runwaySummary'], charts: ['weeks'],
    dataRequirements: [BALANCES, CASE, EXPECTED, CASH_BAL, OPEX, ASSUMPTIONS], implementationStatus: 'REQUIRES_ADDITIONAL_DATA',
  }),
];
