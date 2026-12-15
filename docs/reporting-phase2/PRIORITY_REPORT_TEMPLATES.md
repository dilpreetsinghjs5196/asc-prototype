# Priority Report Templates (PR-01 .. PR-25)

Generated from `src/reporting/registry/priorityReports.js` by `scripts/reporting/build-template-doc.mjs`. Do not edit by hand.

| ID | Report | Inventory | Access | Implementation | Validation | Provider |
|---|---|---|---|---|---|---|
| PR-01 | Daily Administrator Brief | H2 | EXECUTIVE | AVAILABLE | LOCALLY_VALIDATED | `dailyAdminBrief` |
| PR-02 | Monthly CFO Report | H3 | FINANCIAL | PARTIALLY_AVAILABLE | LOCALLY_VALIDATED | `monthlyCfo` |
| PR-03 | Detailed Monthly Surgical Case Log | C3 | OPERATIONAL | AVAILABLE | LOCALLY_VALIDATED | `monthlyCaseLog` |
| PR-04 | Paid vs. Unpaid Cases | C18 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `paidVsUnpaid` |
| PR-05 | Expected vs. Actual Reimbursement | A17 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `expectedVsActual` |
| PR-06 | Outstanding Insurance Payments | A15 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `outstandingInsurance` |
| PR-07 | Outstanding Patient Balances | B19 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `outstandingPatient` |
| PR-08 | Accounts Receivable Aging | A14 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `arAging` |
| PR-09 | Denied and Rejected Claims | B6 | FINANCIAL | PARTIALLY_AVAILABLE | LOCALLY_VALIDATED | `deniedClaims` |
| PR-10 | Revenue Leakage | A20 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `revenueLeakage` |
| PR-11 | Insurance Underpayments | A18 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `underpayments` |
| PR-12 | Surgeon Productivity | E2 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `surgeonProductivity` |
| PR-13 | Surgeon Financial Scorecard | E1 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `surgeonScorecard` |
| PR-14 | Payer Performance Scorecard | F1 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `payerScorecard` |
| PR-15 | CPT Economics and Profitability | A9 | FINANCIAL | AVAILABLE | LOCALLY_VALIDATED | `cptEconomics` |
| PR-16 | Implant Cost and Profitability | A27 | FINANCIAL | PARTIALLY_AVAILABLE | LOCALLY_VALIDATED | `implantProfitability` |
| PR-17 | Operating Room Utilization | D1 | OPERATIONAL | AVAILABLE | LOCALLY_VALIDATED | `orUtilization` |
| PR-18 | OR Block Utilization | D4 | OPERATIONAL | REQUIRES_ADDITIONAL_DATA | LOCALLY_VALIDATED | `blockUtilization` |
| PR-19 | Management P&L | A21 | FINANCIAL | PARTIALLY_AVAILABLE | LOCALLY_VALIDATED | `managementPnl` |
| PR-20 | Budget vs. Actual | A29 | FINANCIAL | REQUIRES_ADDITIONAL_DATA | LOCALLY_VALIDATED | `budgetVsActual` |
| PR-21 | Break-Even Analysis | A24 | FINANCIAL | REQUIRES_ADDITIONAL_DATA | LOCALLY_VALIDATED | `breakEven` |
| PR-22 | Board of Directors Package | H4 | EXECUTIVE | PARTIALLY_AVAILABLE | LOCALLY_VALIDATED | `boardPackage` |
| PR-23 | 13-Week Cash Flow Forecast | A23 | EXECUTIVE | REQUIRES_ADDITIONAL_DATA | LOCALLY_VALIDATED | `cashFlow13Week` |
| PR-24 | Five-Year Financial Pro Forma | A30 | EXECUTIVE | REQUIRES_ADDITIONAL_DATA | LOCALLY_VALIDATED | `proForma` |
| PR-25 | Company Valuation Report | H15 | EXECUTIVE | REQUIRES_ADDITIONAL_DATA | LOCALLY_VALIDATED | `valuation` |

## PR-01 Daily Administrator Brief

Today's schedule, completions, cancellations, OR workload, expected reimbursement, recorded collections and action items.

- Inventory: H2 (also covers A1, C1, C6)
- Category / access: executive_board / EXECUTIVE
- Periods: DAILY
- Filters: facility, operatingRoom, surgeon
- Summary metrics: scheduledCases, completedCases, cancelledCases, remainingCases, expectedReimbursement, recordedCollections, openIssues
- Tables: roomWorkload, actionItems · Charts: roomWorkload
- Methodology: Cases are bucketed by date of service in the facility timezone. Expected reimbursement is EXPECTED basis; collections are cash recorded on cases performed that day (ACTUAL). Remaining = scheduled − completed − cancelled.
- Data dependencies:
  - Surgical cases — `surgeries.date, status, cancelled_at` — CAPTURED
  - Operating room — `surgeries.or_room / operating_room_id` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Claim and payment status — `surgeries.claim_status, payment_status` — CAPTURED

## PR-02 Monthly CFO Report

Charges, expected and collected revenue, refunds, recoupments, net collections, outstanding balances, direct costs, contribution margin, EBITDA (when OpEx configured), month comparisons and budget variance.

- Inventory: H3 (also covers A3, A13, A22)
- Category / access: financial_performance / FINANCIAL
- Periods: MONTHLY, QUARTERLY, YTD, CUSTOM
- Filters: facility, comparisonPeriod
- Summary metrics: grossCharges, expectedReimbursement, insurancePayments, patientPayments, refunds, recoupments, netCollections, insuranceOutstanding, patientOutstanding, directClinicalCost, contributionMargin, ebitda
- Tables: monthlyComparison, budgetVariance, financialRisks · Charts: monthlyNetCollections
- Methodology: All amounts from financialMetricEngine.aggregateFinancials over performed cases. Actual allowed amounts are not captured (835 allowed amount missing); expected reimbursement is shown instead and labeled EXPECTED. EBITDA = contribution margin − configured OpEx; UNAVAILABLE when OpEx is not configured.
- Data dependencies:
  - Gross charges — `surgeries.billed_amount` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Outstanding balances — `surgeries.insurance_pending, patient_balance` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED
  - Facility operating expenses — `facility OpEx configuration` — CONFIG_REQUIRED
  - Budget — `facility budget configuration` — CONFIG_REQUIRED
  - Payer allowed amount (835) — `remittance allowed amount` — NOT_CAPTURED

## PR-03 Detailed Monthly Surgical Case Log

One row per case with authorized operational and financial fields, payment state and data completeness.

- Inventory: C3 (also covers C1, C2, C4, C17)
- Category / access: surgical_cases / OPERATIONAL / patient-level rows (PHI rules of migration 178 apply)
- Periods: MONTHLY, CUSTOM
- Filters: facility, surgeon, specialty, payer, cptCode, operatingRoom, caseStatus, claimStatus, paymentStatus
- Summary metrics: caseCount, grossCharges, expectedReimbursement, netCollections, contributionMargin
- Tables: caseLog · Charts: 
- Methodology: Payment state: FULLY_PAID only when net collections ≥ expected reimbursement and no balance remains; PARTIALLY_PAID when some cash is recorded; UNPAID when none; PAYMENT_INFO_UNAVAILABLE when expected reimbursement or payment fields are missing. "Paid by payer" means insurance cash > 0, not settlement.
- Data dependencies:
  - Surgical cases — `surgeries.date, status, cancelled_at` — CAPTURED
  - Surgeon attribution — `surgeries.surgeon_id / case_surgeons` — CAPTURED
  - CPT codes — `surgery_procedures / surgeries.cpt_codes` — CAPTURED
  - Payer — `surgeries.payer / insurance` — CAPTURED
  - Operating room — `surgeries.or_room / operating_room_id` — CAPTURED
  - Scheduled and actual duration — `surgeries.duration_minutes, actual_duration_minutes, start_time` — CAPTURED
  - Gross charges — `surgeries.billed_amount` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Outstanding balances — `surgeries.insurance_pending, patient_balance` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED
  - Claim and payment status — `surgeries.claim_status, payment_status` — CAPTURED

## PR-04 Paid vs. Unpaid Cases

Cases by payment state with amounts and counts.

- Inventory: C18 (also covers B5, B8)
- Category / access: revenue_cycle / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer, surgeon, paymentStatus
- Summary metrics: fullyPaid, partiallyPaid, unpaid, unavailable
- Tables: byState, byPayer · Charts: byState
- Methodology: Payment state per PR-03 rules. Amounts: expected reimbursement, net collections and remaining balance per state.
- Data dependencies:
  - Surgical cases — `surgeries.date, status, cancelled_at` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Outstanding balances — `surgeries.insurance_pending, patient_balance` — CAPTURED

## PR-05 Expected vs. Actual Reimbursement

Expected reimbursement against cash collected, by payer and month, for cases old enough to be adjudicated.

- Inventory: A17 (also covers A12, A16, F13)
- Category / access: financial_performance / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer, surgeon
- Summary metrics: expectedReimbursement, netCollections, variance, realizationPct
- Tables: byPayer, byMonth · Charts: byMonth
- Methodology: Variance = net collections − expected reimbursement, only on cases with both values and at least 45 days old (mature). Realization % = net collections / expected. Younger cases are counted separately as not yet mature.
- Data dependencies:
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Payer — `surgeries.payer / insurance` — CAPTURED

## PR-06 Outstanding Insurance Payments

Insurance balances still owed, by payer and aging bucket.

- Inventory: A15 (also covers B4)
- Category / access: revenue_cycle / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer, claimStatus
- Summary metrics: insuranceOutstanding, caseCount, estimatedShare
- Tables: byPayer, byBucket · Charts: byBucket
- Methodology: insuranceOutstanding from the engine (ACTUAL when insurance_pending recorded, otherwise ESTIMATED). Aged from date of service to the as-of date.
- Data dependencies:
  - Outstanding balances — `surgeries.insurance_pending, patient_balance` — CAPTURED
  - Payer — `surgeries.payer / insurance` — CAPTURED
  - Claim and payment status — `surgeries.claim_status, payment_status` — CAPTURED

## PR-07 Outstanding Patient Balances

Patient responsibility still owed, by aging bucket and payer class.

- Inventory: B19 (also covers B18)
- Category / access: revenue_cycle / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer
- Summary metrics: patientOutstanding, caseCount, patientPrepayments
- Tables: byBucket, byPayer · Charts: byBucket
- Methodology: patientOutstanding from the engine. Prepayments are already included in patient payments (never double counted).
- Data dependencies:
  - Outstanding balances — `surgeries.insurance_pending, patient_balance` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED

## PR-08 Accounts Receivable Aging

Insurance and patient AR in mutually exclusive aging buckets with DSO.

- Inventory: A14 (also covers B12, B23)
- Category / access: revenue_cycle / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer, agingBuckets
- Summary metrics: totalAr, insuranceAr, patientAr, dso, over90Pct
- Tables: buckets, byPayer · Charts: buckets
- Methodology: Buckets (default 0–30, 31–60, 61–90, 91–120, 121+) are whole days from date of service to the as-of date; each bucket has an inclusive lower and upper bound and buckets never overlap. DSO = AR / (recognized revenue in trailing 90 days / 90).
- Data dependencies:
  - Outstanding balances — `surgeries.insurance_pending, patient_balance` — CAPTURED
  - Surgical cases — `surgeries.date, status, cancelled_at` — CAPTURED

## PR-09 Denied and Rejected Claims

Denied, rejected, appealed and resubmitted claims with amounts at risk.

- Inventory: B6 (also covers B7, B9, B22)
- Category / access: revenue_cycle / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer, surgeon, claimStatus
- Summary metrics: denied, rejected, appealed, resubmitted, amountAtRisk
- Tables: byStatus, byPayer · Charts: byPayer
- Methodology: Claim status classes: DENIED (payer adjudicated, no payment), REJECTED (front-end edit failure), APPEALED, RESUBMITTED. Payment status is reported separately. Reason-code analysis is UNAVAILABLE until 835 CARC/RARC codes are captured.
- Data dependencies:
  - Claim and payment status — `surgeries.claim_status, payment_status` — CAPTURED
  - Payer — `surgeries.payer / insurance` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Denial / rejection reason codes — `claim adjudication reason codes (835 CARC/RARC)` — NOT_CAPTURED

## PR-10 Revenue Leakage

Identifiable leakage: unbilled performed cases, missing expected reimbursement, denials, unexplained write-offs, short payments.

- Inventory: A20 (also covers C19, C20)
- Category / access: revenue_cycle / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, surgeon, payer
- Summary metrics: leakageAmount, leakageCases
- Tables: byClass · Charts: byClass
- Methodology: Each case counts in at most one leakage class (priority: missing charges, missing expected reimbursement, denied, non-contractual write-off, short-paid). Amounts are EXPECTED basis where derived from expected reimbursement; missing-charge cases are counted but carry no amount.
- Data dependencies:
  - Gross charges — `surgeries.billed_amount` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Claim and payment status — `surgeries.claim_status, payment_status` — CAPTURED

## PR-11 Insurance Underpayments

Adjudicated, paid claims collected below expected reimbursement.

- Inventory: A18 (also covers F11)
- Category / access: insurance_payers / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer
- Summary metrics: underpaidClaims, underpaymentAmount
- Tables: byPayer · Charts: byPayer
- Methodology: Only claims with claim_status PAID and expected reimbursement recorded: underpayment = expected − net collections when greater than $1.00 (contract rounding).
- Data dependencies:
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Claim and payment status — `surgeries.claim_status, payment_status` — CAPTURED
  - Payer — `surgeries.payer / insurance` — CAPTURED

## PR-12 Surgeon Productivity

Cases, OR minutes and average case duration per surgeon.

- Inventory: E2 (also covers E3, C10, E11)
- Category / access: surgeon_performance / FINANCIAL
- Periods: DAILY, WEEKLY, MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, surgeon, specialty
- Summary metrics: surgeons, caseCredits, orMinutes
- Tables: bySurgeon · Charts: bySurgeon
- Methodology: Multi-surgeon cases give each participant a case credit equal to their attribution share (credits sum to 1 per case). Minutes use actual duration when recorded, otherwise scheduled duration (counted separately as scheduled-basis minutes).
- Data dependencies:
  - Surgical cases — `surgeries.date, status, cancelled_at` — CAPTURED
  - Surgeon attribution — `surgeries.surgeon_id / case_surgeons` — CAPTURED
  - Scheduled and actual duration — `surgeries.duration_minutes, actual_duration_minutes, start_time` — CAPTURED

## PR-13 Surgeon Financial Scorecard

Allocated revenue, collections, direct cost and contribution margin per surgeon.

- Inventory: E1 (also covers E4, E5, E6)
- Category / access: surgeon_performance / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, surgeon, specialty, payer
- Summary metrics: recognizedRevenue, netCollections, contributionMargin
- Tables: bySurgeon · Charts: bySurgeon
- Methodology: Case amounts allocated with allocateCaseToSurgeons (cent-exact per case, so surgeon rows sum exactly to the case-level total).
- Data dependencies:
  - Surgeon attribution — `surgeries.surgeon_id / case_surgeons` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED

## PR-14 Payer Performance Scorecard

Volume, expected reimbursement, collections, realization, denial rate and days to payment per payer.

- Inventory: F1 (also covers F2, F4, F7, F9, F12)
- Category / access: insurance_payers / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, payer
- Summary metrics: payers, netCollections, realizationPct, denialRatePct
- Tables: byPayer · Charts: byPayer
- Methodology: Days to payment = remittance_date − date of service, averaged over claims with a remittance date. Denial rate = denied or rejected claims / claims with a claim status.
- Data dependencies:
  - Payer — `surgeries.payer / insurance` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Claim and payment status — `surgeries.claim_status, payment_status` — CAPTURED

## PR-15 CPT Economics and Profitability

Volume, expected reimbursement, cost and margin per primary CPT code.

- Inventory: A9 (also covers B21, F5)
- Category / access: cpt_economics / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, cptCode, payer, surgeon
- Summary metrics: cptCodes, cases, contributionMargin
- Tables: byCpt · Charts: byCpt
- Methodology: Case economics are attributed to the primary (first) CPT code; secondary codes are counted for line volume only, so revenue is never counted twice for multi-CPT cases. Cases with no CPT code are grouped as "No CPT recorded".
- Data dependencies:
  - CPT codes — `surgery_procedures / surgeries.cpt_codes` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED

## PR-16 Implant Cost and Profitability

Implant cost share and margin for implant cases, by surgeon.

- Inventory: A27 (also covers G2, G8, G3)
- Category / access: inventory_implants / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, surgeon, specialty
- Summary metrics: implantCases, implantCost, implantCostPctOfRevenue, contributionMargin
- Tables: bySurgeon · Charts: bySurgeon
- Methodology: Implant cases: implants_cost > 0. Implant carve-out reimbursement is NOT captured; margin uses whole-case recognized revenue.
- Data dependencies:
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Surgeon attribution — `surgeries.surgeon_id / case_surgeons` — CAPTURED
  - Implant carve-out reimbursement — `payer implant carve-outs` — NOT_CAPTURED

## PR-17 Operating Room Utilization

Occupied vs. available minutes per room.

- Inventory: D1 (also covers D2, D3, D6, D12)
- Category / access: operating_rooms / OPERATIONAL
- Periods: DAILY, WEEKLY, MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, operatingRoom
- Summary metrics: rooms, occupiedMinutes, availableMinutes, utilizationPct
- Tables: byRoom · Charts: byRoom
- Methodology: Occupied = case minutes (actual when recorded, else scheduled) + recorded turnover. Available = configured room-hours per operating day × days the room had any case. Room-hours default to 10 h only when the facility supplies no value, and the default is disclosed as an assumption.
- Data dependencies:
  - Operating room — `surgeries.or_room / operating_room_id` — CAPTURED
  - Scheduled and actual duration — `surgeries.duration_minutes, actual_duration_minutes, start_time` — CAPTURED
  - Room operating hours — `facility room-hour configuration` — CONFIG_REQUIRED

## PR-18 OR Block Utilization

Block minutes allocated vs. used per surgeon.

- Inventory: D4 (also covers D5, E9)
- Category / access: operating_rooms / OPERATIONAL
- Periods: DAILY, WEEKLY, MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, surgeon, operatingRoom
- Summary metrics: blocks, allocatedMinutes, usedMinutes, utilizationPct
- Tables: bySurgeon · Charts: bySurgeon
- Methodology: Used minutes = case minutes of the block owner in the block room on the block date, capped at the block length. Without a block schedule the report is REQUIRES_ADDITIONAL_DATA.
- Data dependencies:
  - OR block schedule — `or_block_schedule` — CONFIG_REQUIRED
  - Operating room — `surgeries.or_room / operating_room_id` — CAPTURED
  - Scheduled and actual duration — `surgeries.duration_minutes, actual_duration_minutes, start_time` — CAPTURED
  - Surgeon attribution — `surgeries.surgeon_id / case_surgeons` — CAPTURED

## PR-19 Management P&L

Management-basis P&L: recognized revenue, direct costs, contribution margin, OpEx, EBITDA.

- Inventory: A21 (also covers A22, A25, A26)
- Category / access: financial_performance / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, comparisonPeriod
- Summary metrics: recognizedRevenue, directClinicalCost, contributionMargin, operatingExpenses, ebitda
- Tables: pnl, byMonth · Charts: byMonth
- Methodology: computeFacilityPnl. Not a GAAP statement: depreciation, interest and taxes are not captured, so operating profit and net income are UNAVAILABLE.
- Data dependencies:
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED
  - Facility operating expenses — `facility OpEx configuration` — CONFIG_REQUIRED
  - General ledger (D&A, interest, taxes) — `accounting system` — NOT_CAPTURED

## PR-20 Budget vs. Actual

Monthly actuals against the configured budget with variance and variance %.

- Inventory: A29 (also covers A28)
- Category / access: financial_performance / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility
- Summary metrics: revenueVariance, costVariance, casesVariance
- Tables: lines · Charts: lines
- Methodology: Variance = actual − budget; favorable when revenue/cases are above budget or costs below. Without a budget the report is REQUIRES_ADDITIONAL_DATA.
- Data dependencies:
  - Budget — `facility budget configuration` — CONFIG_REQUIRED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED

## PR-21 Break-Even Analysis

Cases and revenue needed to cover fixed OpEx.

- Inventory: A24
- Category / access: financial_performance / FINANCIAL
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility
- Summary metrics: breakEvenCases, breakEvenRevenue, marginOfSafetyPct, contributionPerCase
- Tables: model · Charts: curve
- Methodology: computeBreakEvenModel: revenue and variable cost per performed case; fixed OpEx from configuration. UNAVAILABLE when OpEx is not configured or contribution per case ≤ 0.
- Data dependencies:
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED
  - Facility operating expenses — `facility OpEx configuration` — CONFIG_REQUIRED

## PR-22 Board of Directors Package

Concise board summary assembled from PR-02, PR-08, PR-14, PR-17 and PR-19 for the same period and calculation version.

- Inventory: H4 (also covers H6, H8, H9)
- Category / access: executive_board / EXECUTIVE
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, comparisonPeriod
- Summary metrics: netCollections, contributionMargin, ebitda, totalAr, utilizationPct
- Tables: highlights, risks · Charts: monthlyNetCollections
- Methodology: Composite: every figure is taken from the component report documents generated in the same run; nothing is recalculated.
- Data dependencies:
  - Gross charges — `surgeries.billed_amount` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Insurance and patient payments — `surgeries.insurance_paid, patient_paid, patient_prepayment / case_financial_ledger_entries` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED
  - Facility operating expenses — `facility OpEx configuration` — CONFIG_REQUIRED

## PR-23 13-Week Cash Flow Forecast

Weekly projected receipts from open AR and scheduled cases against configured cash outflows.

- Inventory: A23 (also covers H19)
- Category / access: forecasting / EXECUTIVE
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, scenario
- Summary metrics: projectedReceipts, projectedOutflows, endingCash
- Tables: weeks · Charts: weeks
- Methodology: Receipts: open insurance and patient AR collected on configured collection curves; scheduled cases collected after the configured lag. Outflows and opening cash from configuration. All values PROJECTED. Without opening cash the ending balance is UNAVAILABLE; without collection assumptions the report does not project.
- Data dependencies:
  - Outstanding balances — `surgeries.insurance_pending, patient_balance` — CAPTURED
  - Surgical cases — `surgeries.date, status, cancelled_at` — CAPTURED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Opening cash balance — `treasury / bank balance` — CONFIG_REQUIRED
  - Facility operating expenses — `facility OpEx configuration` — CONFIG_REQUIRED
  - Management forecast assumptions — `forecast assumption set` — CONFIG_REQUIRED

## PR-24 Five-Year Financial Pro Forma

Monthly and annual five-year projections from management assumptions with conservative, base and optimistic scenarios.

- Inventory: A30 (also covers H14, H13, H12, H18)
- Category / access: forecasting / EXECUTIVE
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, scenario
- Summary metrics: year5Revenue, year5Ebitda, cumulativeFreeCashFlow
- Tables: annual, assumptions · Charts: annual
- Methodology: See FORECAST_AND_VALUATION_SPECIFICATION.md. Historical actuals seed the run-rate; every projected line is labeled PROJECTED and traced to its assumption source (IMPORTED, MANUAL or HISTORICAL). Missing assumptions make dependent lines UNAVAILABLE; none are invented.
- Data dependencies:
  - Management forecast assumptions — `forecast assumption set` — CONFIG_REQUIRED
  - Expected reimbursement — `surgeries.expected_reimbursement` — CAPTURED
  - Direct clinical costs — `surgeries.supplies_cost, implants_cost, actual_labor_cost, actual_room_cost` — CAPTURED
  - Facility operating expenses — `facility OpEx configuration` — CONFIG_REQUIRED
  - Debt schedule — `loan agreements` — CONFIG_REQUIRED
  - General ledger (D&A, interest, taxes) — `accounting system` — NOT_CAPTURED

## PR-25 Company Valuation Report

DCF and EV/EBITDA valuation of the surgery-center business (not ASCANALYST software) with discount-rate sensitivity.

- Inventory: H15 (also covers H16, H17)
- Category / access: forecasting / EXECUTIVE
- Periods: MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM
- Filters: facility, scenario
- Summary metrics: enterpriseValue, equityValue
- Tables: dcf, sensitivity, snapshots · Charts: sensitivity
- Methodology: Enterprise value = PV of projected unlevered free cash flow + PV of terminal value (Gordon growth or exit multiple). Equity value = EV − debt + cash. Discount rates 10% and 15% are initial comparison scenarios. UNAVAILABLE when the pro forma, terminal, debt or cash inputs are missing.
- Data dependencies:
  - Management forecast assumptions — `forecast assumption set` — CONFIG_REQUIRED
  - Debt schedule — `loan agreements` — CONFIG_REQUIRED
  - Opening cash balance — `treasury / bank balance` — CONFIG_REQUIRED
  - General ledger (D&A, interest, taxes) — `accounting system` — NOT_CAPTURED
