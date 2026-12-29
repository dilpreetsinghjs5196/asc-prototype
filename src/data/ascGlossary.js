export const ASC_TERM_GLOSSARY = {
  // === OR & Scheduling Metrics ===
  'OR Utilization': {
    title: 'OR Utilization Rate',
    definition: 'Percentage of scheduled operating room prime-time capacity actively occupied by surgical cases.',
    formula: '(Total Case Minutes / Total Available Prime-Time Minutes) × 100',
    benchmark: '75% – 85% target in high-performing ASCs'
  },
  'Operating Room Utilization': {
    title: 'Operating Room Utilization',
    definition: 'Share of available daily OR block minutes consumed by logged surgical procedures.',
    formula: '(Sum of Case Durations ÷ Available Room Minutes) × 100',
    benchmark: '≥ 75% institutional benchmark'
  },
  'Profitable OR Utilization': {
    title: 'Profitable OR Utilization',
    definition: 'Portion of total available OR time spent specifically on cases generating positive net contribution margin (Revenue > Direct + Overhead Case Costs).',
    formula: '(Minutes from Positive-Margin Cases ÷ Total Available OR Minutes) × 100',
    benchmark: '≥ 65% indicates healthy case-mix discipline'
  },
  'Profitable Utilization': {
    title: 'Profitable OR Utilization',
    definition: 'Percentage of available OR capacity occupied by procedures yielding positive net operating margin.',
    formula: '(Profitable Case Minutes ÷ Total Available OR Minutes) × 100',
    benchmark: 'Target ≥ 65% of total capacity'
  },
  'Revenue per OR Hour': {
    title: 'Revenue per OR Hour',
    definition: 'Gross/net facility revenue generated per 60 minutes of active surgical room execution.',
    formula: 'Total Case Revenue ÷ (Total Case Minutes ÷ 60)',
    benchmark: 'Specialty-dependent ($2,200 – $4,800/hr typical)'
  },
  'Average Revenue per Case': {
    title: 'Average Revenue per Case',
    definition: 'Mean net facility revenue generated per active (non-cancelled) surgical case, reported for both the selected calendar month and full calendar year.',
    formula: 'Total Net Case Revenue ÷ Active Case Count (Monthly & Yearly)',
    benchmark: 'Specialty-dependent ($2,000 – $6,500/case typical in multi-specialty ASCs)'
  },
  'Net Margin per OR Hour': {
    title: 'Net Margin per OR Hour',
    definition: 'Net operating profit earned per OR hour after subtracting supply, implant, staffing, and allocated facility overhead.',
    formula: 'Total Operating Margin ÷ (Total Case Minutes ÷ 60)',
    benchmark: '> $750/hr strong ASC unit economics'
  },
  'Average Turnover Time': {
    title: 'Average OR Turnover Time',
    definition: 'Mean cleanup and room-setup elapsed minutes between "Wheels Out" of one patient and "Wheels In" of the next in the same suite.',
    formula: 'Sum of Same-Room Valid Turnovers ÷ Count of Turnovers',
    benchmark: '< 20 min elite; ≤ 25 min ASC target'
  },
  'Turnover Time': {
    title: 'OR Turnover Time',
    definition: 'Elapsed minutes between patient exit (Wheels Out) and subsequent patient entry (Wheels In) in the same operating room.',
    formula: 'Next Case Wheels In − Prior Case Wheels Out',
    benchmark: '≤ 20 – 25 minutes'
  },
  'Adjusted Block Util': {
    title: 'Adjusted Block Utilization',
    definition: 'Measures how effectively surgeons use blocked OR time after crediting timely block releases returned to the open pool.',
    formula: '(In-Block Case Mins + Credited Releases) ÷ Total Allocated Block Mins × 100',
    benchmark: '≥ 75% retains recurring block privileges'
  },
  'Active Block Allocations': {
    title: 'Active Block Allocations',
    definition: 'Total active recurring surgical time blocks reserved across facility operating suites.',
    formula: 'Count(Active OR Block Definitions + Synced Surgeon Block Templates)',
    benchmark: 'Reviewed quarterly against surgeon block utilization'
  },
  'Total Blocked Hours': {
    title: 'Total Blocked Hours',
    definition: 'Cumulative OR suite hours per week reserved under dedicated surgeon, group, or service-line blocks.',
    formula: 'Sum(Allocated Block Minutes) ÷ 60',
    benchmark: 'Balanced against staffed room capacity (60%–80% blocked)'
  },
  'Block vs Staffed Ratio': {
    title: 'Block vs. Staffed Capacity Ratio',
    definition: 'Share of total staffed operating room hours locked into recurring blocks versus held as open scheduling time.',
    formula: '(Total Blocked Minutes ÷ Total Staffed Room Minutes) × 100',
    benchmark: '65% – 75% leaves flexibility for urgent add-ons'
  },
  'Release Lead Time': {
    title: 'Auto-Release Lead Time',
    definition: 'Days prior to surgery date when unbooked hours inside a surgeon block automatically release to the open OR pool.',
    formula: 'Surgery Date − Scheduled Auto-Release Timestamp',
    benchmark: '5 – 7 days protects open backfill velocity'
  },
  'Unique Block Owners': {
    title: 'Unique Block Owners',
    definition: 'Count of distinct credentialed surgeons, medical groups, or service lines holding recurring OR block allocations.',
    formula: 'Count(Distinct Block Owner Entities)',
    benchmark: 'Concentrates prime time with high-reliability teams'
  },
  'Block Utilization': {
    title: 'Surgeon Block Utilization',
    definition: 'Ratio of surgical minutes performed inside an assigned block schedule versus total reserved block minutes.',
    formula: '(Performed In-Block Minutes ÷ Reserved Block Minutes) × 100',
    benchmark: '≥ 75% retains prime-time block rights'
  },
  'Prime-Time Utilization': {
    title: 'Prime-Time OR Utilization',
    definition: 'Utilization measured strictly during core staffed operating hours (typically 07:30–15:30).',
    formula: '(Cases Run in Prime Time ÷ Total Prime-Time Minutes) × 100',
    benchmark: '75% – 85%'
  },
  'FCOTS': {
    title: 'First Case On-Time Start (FCOTS)',
    definition: 'Percentage of morning first-case starts entering the OR within grace threshold (≤ 5 min of scheduled start).',
    formula: '(On-Time First Cases ÷ Total First Cases) × 100',
    benchmark: '≥ 85% – 90% operational discipline'
  },
  'First Case On-Time': {
    title: 'First Case On-Time Start (FCOTS)',
    definition: 'Share of opening morning cases hitting Wheels-In on time without downstream cascading delays.',
    formula: '(On-Time Morning Starts ÷ Total Morning First Cases) × 100',
    benchmark: '≥ 85% target'
  },
  'Cancellation Rate': {
    title: 'Scheduled Case Cancellation Rate',
    definition: 'Proportion of scheduled surgeries cancelled prior to incision, creating unrecovered OR capacity and lost margin.',
    formula: '(Cancelled Cases ÷ Total Scheduled Cases) × 100',
    benchmark: '< 5.0% facility ceiling'
  },
  'Standby Pool': {
    title: 'Surgical Standby & Backfill Pool',
    definition: 'Pre-cleared, prior-authorized patients ready to accept sudden open OR slots created by block releases or cancellations.',
    formula: 'Backfill Value = Sum(Recovered Standby Case Contribution Margins)',
    benchmark: 'Maintains ≥ 80% slot recovery on late cancels'
  },
  'CP-SAT': {
    title: 'CP-SAT Constraint Programming Optimizer',
    definition: 'Exact combinatorial solver optimizing surgical case assignments to OR rooms/blocks under duration, staffing, equipment, and turnover constraints.',
    formula: 'Maximize Σ(Case Margin) subject to Room Window & Turnover Constraints',
    benchmark: 'Proven mathematically optimal schedule allocation'
  },
  'DOS': {
    title: 'Date of Service (DOS)',
    definition: 'Exact calendar date on which the surgical procedure or clinical encounter is performed.',
    formula: 'Anchor date for block matching, timely filing & aging',
    benchmark: 'Same-day / pre-DOS readiness gating cuts cancels'
  },
  'P80': {
    title: '80th Percentile Duration (P80)',
    definition: 'Conservative operative duration estimate that 80% of historical cases for a given surgeon + CPT finish within, preventing block overruns.',
    formula: '80th Percentile of Historical Actual Case Durations',
    benchmark: 'Recommended for complex / high-variance bookings'
  },
  'MAPE': {
    title: 'Mean Absolute Percentage Error (MAPE)',
    definition: 'Accuracy metric measuring average percentage deviation between booked case duration and actual room execution duration.',
    formula: 'Mean(|Scheduled Mins − Actual Mins| ÷ Actual Mins) × 100',
    benchmark: '< 12% high booking accuracy'
  },
  'MAE': {
    title: 'Mean Absolute Error (MAE)',
    definition: 'Average absolute minutes between predicted/scheduled case duration and actual OR room duration.',
    formula: 'Mean(|Predicted Duration − Actual Duration|)',
    benchmark: '< 10 minutes tight scheduling precision'
  },

  // === Financial, Profitability & P&L Metrics ===
  'Net Revenue': {
    title: 'Net Revenue',
    definition: 'Total estimated collectible ASC facility reimbursement after contractual payer adjustments and write-offs.',
    formula: 'Sum of (Expected Reimbursement − Contractual Write-Off)',
    benchmark: 'Tracks against monthly ASC revenue budget'
  },
  'NPR': {
    title: 'Net Patient Revenue (NPR)',
    definition: 'Gross billed charges minus contractual payer adjustments, bad debt allowances, and charity discounts.',
    formula: 'Gross Charges − Contractual Adjustments − Write-Offs',
    benchmark: 'Core top-line ASC revenue benchmark'
  },
  'Operating Margin': {
    title: 'Operating Margin (EBITDA / NOI Proxy)',
    definition: 'Net earnings retained from surgical operations after subtracting direct variable and allocated facility costs.',
    formula: 'Net Revenue − Total Case Costs',
    benchmark: '22% – 32% EBITDA margin target'
  },
  'EBITDA': {
    title: 'EBITDA (Earnings Before Interest, Taxes, Depreciation & Amortization)',
    definition: 'Core operating cash-flow profitability generated by the ASC before debt service, taxes, and non-cash depreciation.',
    formula: 'Net Operating Revenue − Operating Expenses',
    benchmark: '25%+ strong multi-specialty ASC performance'
  },
  'NOI': {
    title: 'Net Operating Income (NOI)',
    definition: 'Facility net profit from clinical operations after operating expenses, prior to financing and corporate taxes.',
    formula: 'Total Operating Revenue − Total Operating Expenses',
    benchmark: 'Sustained positive YoY expansion'
  },
  'Contribution Margin': {
    title: 'Contribution Margin',
    definition: 'Incremental earnings each case contributes toward fixed ASC overhead once direct variable supplies, implants, and variable labor are paid.',
    formula: 'Case Net Revenue − Direct Variable Case Cost',
    benchmark: 'Positive across 85%+ of case volume'
  },
  'Avg Contribution / Case': {
    title: 'Average Contribution Margin per Case',
    definition: 'Arithmetic mean net operating margin generated per surgical procedure across the active timeframe.',
    formula: 'Total Operating Margin ÷ Total Case Count',
    benchmark: 'Monitors case-mix & payer yield quality'
  },
  'CM': {
    title: 'Contribution Margin (CM)',
    definition: 'Procedure revenue remaining after direct supplies, implants, and variable clinical expenses.',
    formula: 'Net Case Reimbursement − Direct Variable Costs',
    benchmark: 'Key unit-economics metric per CPT & surgeon'
  },
  'Case Cost Ratio': {
    title: 'Direct Case Cost Ratio',
    definition: 'Share of net facility revenue consumed by direct supplies, implants, pharmaceuticals, trays, and optional room/staff overhead.',
    formula: '(Total Case Costs ÷ Net Revenue) × 100',
    benchmark: '< 68% preserves healthy ASC operating margin'
  },
  'SBPI': {
    title: 'Surgeon Block Profitability Index (SBPI)',
    definition: 'Composite score blending block utilization %, net contribution margin per OR hour, and schedule adherence.',
    formula: 'Weighted Score(Block Util %, Margin/Hr, On-Time & Cancel Rate)',
    benchmark: 'Guides fair block expansion vs reallocation'
  },
  'ROPS': {
    title: 'Return on Preference Card / Supply Spend (ROPS)',
    definition: 'Net margin earned per dollar invested in surgical supplies, disposables, and preference-card consumables.',
    formula: 'Net Case Contribution Margin ÷ Supply & Implant Cost',
    benchmark: 'Higher ROPS identifies lean preference cards'
  },
  'GL': {
    title: 'General Ledger (GL)',
    definition: 'Master chart of accounts recording ASC revenues, direct COGS (implants/supplies), payroll, and operating expenses.',
    formula: 'Debits = Credits mapped to P&L and Balance Sheet accounts',
    benchmark: 'Reconciles monthly against surgical case ledger'
  },
  'GAAP': {
    title: 'Generally Accepted Accounting Principles (GAAP)',
    definition: 'Standard accrual accounting rules governing revenue recognition, contractual reserves, and inventory valuation.',
    formula: 'Accrual recognition aligned to DOS & net realizable value',
    benchmark: 'Audit-grade financial statement compliance'
  },
  'MEC': {
    title: 'Month-End Close (MEC)',
    definition: 'Structured accounting checklist verifying all cases are coded, billed, reconciled to ERA/EFT deposits, and closed for reporting.',
    formula: 'Subledger Cases + AR Aging + GL Reconciliation Complete',
    benchmark: 'Target completion by Business Day 5'
  },
  'Break-Even': {
    title: 'ASC Break-Even Threshold',
    definition: 'Minimum monthly surgical case volume or revenue needed for total contribution margin to cover fixed facility overhead.',
    formula: 'Fixed Monthly Overhead ÷ Avg Contribution Margin per Case',
    benchmark: 'Clear margin-of-safety above break-even volume'
  },
  'ROI': {
    title: 'Return on Investment (ROI)',
    definition: 'Percentage net financial gain achieved relative to capital or operational initiative cost.',
    formula: '((Realized Value − Program Cost) ÷ Program Cost) × 100',
    benchmark: 'Target > 3x realized value within 12 months'
  },
  'NPV': {
    title: 'Net Present Value (NPV)',
    definition: 'Present discounted value of projected future ASC cash flows minus initial capital outlay.',
    formula: 'Σ(Cash Flow_t ÷ (1 + r)^t) − Initial Investment',
    benchmark: 'NPV > $0 justifies capital expansion'
  },
  'MTD': {
    title: 'Month-to-Date (MTD)',
    definition: 'Cumulative performance metric from the 1st of the selected calendar month through the active filter date.',
    formula: 'Aggregated over [Month Start .. Filter Date]',
    benchmark: 'Standard monthly ASC operational pacing'
  },
  'YTD': {
    title: 'Year-to-Date (YTD)',
    definition: 'Cumulative metrics aggregated from January 1 of the fiscal year through the current reporting date.',
    formula: 'Aggregated over [Jan 1 .. Active Date]',
    benchmark: 'Used for annual budget variance tracking'
  },

  // === Revenue Cycle, Claims, EDI & Coding ===
  'RCM': {
    title: 'Revenue Cycle Management (RCM)',
    definition: 'End-to-end financial workflow covering prior authorization, surgical coding, 837 claim submission, 835 ERA posting, and denial recovery.',
    formula: 'Patient Intake → Coding → Billing → Collections → AR Closure',
    benchmark: '> 97% clean claim pass & < 35 DSO'
  },
  'DSO': {
    title: 'Days Sales Outstanding (DSO)',
    definition: 'Average calendar days required to collect cash reimbursement after a surgical claim is billed.',
    formula: '(Accounts Receivable Balance ÷ Total Credit Revenue) × Days',
    benchmark: '< 35 days for healthy ASC cash velocity'
  },
  'AR': {
    title: 'Accounts Receivable (AR)',
    definition: 'Uncollected billed balances owed by commercial payers, Medicare, workers comp, or patients.',
    formula: 'Net Billed Charges − Cash Payments − Approved Write-Offs',
    benchmark: '< 15% of total AR aged over 90 days'
  },
  'AP': {
    title: 'Accounts Payable (AP)',
    definition: 'Short-term vendor invoices owed for surgical implants, medical supplies, and facility services.',
    formula: 'Approved Vendor Invoices Pending Payment',
    benchmark: 'Matched via 3-way PO/receipt/invoice validation'
  },
  'CARC': {
    title: 'Claim Adjustment Reason Code (CARC)',
    definition: 'Standardized HIPAA X12 code explaining why a payer reduced or denied a claim line (e.g., CO-45 contractual, CO-16 missing info, CO-50 medical necessity).',
    formula: 'Billed Amount − Paid Amount = CARC Adjustment Lines',
    benchmark: 'Tracked monthly to eliminate preventable denials'
  },
  'RARC': {
    title: 'Remittance Advice Remark Code (RARC)',
    definition: 'Supplemental ANSI code paired with CARCs on an 835 ERA giving detailed adjudication context for appeals.',
    formula: 'Appears alongside CARC in X12 835 LQ Segment',
    benchmark: 'Guides exact documentation needed for appeal'
  },
  'MPPR': {
    title: 'Multiple Procedure Payment Reduction (MPPR)',
    definition: 'CMS/payer rule paying 100% of the highest-weighted ASC procedure and discounting secondary procedures (typically 50%) in the same session.',
    formula: '100% Primary CPT Allowed + 50% Secondary Covered CPTs',
    benchmark: 'Proper CPT ordering maximizes legal yield'
  },
  'COB': {
    title: 'Coordination of Benefits (COB)',
    definition: 'Rules determining primary vs secondary payer order when a patient has two or more active insurance policies.',
    formula: 'Secondary Allowed − Primary Paid (subject to plan limits)',
    benchmark: 'Verify COB pre-DOS to prevent CO-22 denials'
  },
  'CPT': {
    title: 'Current Procedural Terminology (CPT)',
    definition: 'AMA 5-digit procedure code identifying surgical interventions performed for ASC facility grouping and payer billing.',
    formula: 'Mapped to ASC Fee Schedules, Implants & Cost Standards',
    benchmark: '100% op-note-to-CPT audit compliance'
  },
  'HCPCS': {
    title: 'Healthcare Common Procedure Coding System (HCPCS)',
    definition: 'Level II alphanumeric codes (C-codes, L-codes, J-codes) used to bill implantable devices, pass-through drugs, and ASC supplies.',
    formula: 'Paired with CPT lines for device-intensive/carve-out claims',
    benchmark: 'Essential to prevent missing-charge leakage'
  },
  'ICD-10': {
    title: 'ICD-10-CM Diagnosis Codes',
    definition: 'Standardized clinical diagnosis codes establishing medical necessity for scheduled outpatient surgical procedures.',
    formula: 'Linked to CPT lines on HIPAA 837I/837P claims',
    benchmark: 'Matches LCD/NCD payer medical-necessity rules'
  },
  'EDI': {
    title: 'Electronic Data Interchange (EDI)',
    definition: 'Standardized HIPAA X12 electronic format (837 claims, 835 remittances, 270/271 eligibility) exchanged with clearinghouses & payers.',
    formula: 'ISA / GS / ST Transaction Envelope',
    benchmark: 'Zero SNIP syntax rejections prior to submission'
  },
  'EDI 837': {
    title: 'HIPAA 837 Institutional / Professional Claim',
    definition: 'Electronic claim file (837I / 837P) transmitted to payers containing patient, provider NPI, CPT/HCPCS, ICD-10, and charge lines.',
    formula: 'Validates Loops 2010AA/BB & 2400 SV1/SV2 segments',
    benchmark: '> 98% clearinghouse first-pass acceptance'
  },
  'EDI 835': {
    title: 'HIPAA 835 Electronic Remittance Advice (ERA)',
    definition: 'Electronic payer response detailing allowed amounts, payments, patient responsibility, and CARC/RARC adjustments.',
    formula: 'Reconciles Allowed − Contractual − Patient Resp = Paid',
    benchmark: 'Automated posting reduces billing lag < 24h'
  },
  'ERA': {
    title: 'Electronic Remittance Advice (ERA / 835)',
    definition: 'Structured electronic payment explanation sent by insurers detailing line-item payments and denial reason codes.',
    formula: 'Auto-matched against submitted 837 claims & bank EFT',
    benchmark: '100% EFT-to-ERA reconciliation before close'
  },
  'EFT': {
    title: 'Electronic Funds Transfer (EFT)',
    definition: 'Direct ACH bank deposit from insurance payers matched to 835 ERA trace numbers during cash reconciliation.',
    formula: 'Bank Deposit Amount == Sum(Matched 835 ERA CLP Paid)',
    benchmark: '0 unapplied cash variance at month-end'
  },
  'SNIP': {
    title: 'Strategic National Implementation Process (SNIP) Validation',
    definition: 'WEDI X12 claim validation levels (Level 1 syntax through Level 7 payer-specific edits) run by clearinghouses before adjudication.',
    formula: 'Pre-bill Scrubber Rules across SNIP Levels 1–7',
    benchmark: 'Eliminates front-end clearinghouse rejections'
  },
  'CMS': {
    title: 'Centers for Medicare & Medicaid Services (CMS)',
    definition: 'Federal agency setting Medicare ASC Covered Procedures List, OPPS relative weights, MPPR rules, and base payment rates.',
    formula: 'ASC National Rate × Geographic Wage Index',
    benchmark: 'Baseline anchor for commercial % of Medicare contracts'
  },
  'OPPS': {
    title: 'Outpatient Prospective Payment System (OPPS)',
    definition: 'Medicare payment framework whose APC weights and pass-through policies benchmark ASC surgical reimbursement.',
    formula: 'ASC Rate ≈ 50%–65% of Hospital OPPS APC Weight',
    benchmark: 'Used to benchmark payer contract yield'
  },
  'RVU': {
    title: 'Relative Value Unit (RVU)',
    definition: 'Standardized measure of clinical work, practice expense, and acuity used across Medicare & commercial fee schedules.',
    formula: 'Total RVU × Conversion Factor = Allowed Benchmark',
    benchmark: 'Measures surgeon productivity independent of payer mix'
  },
  'Clean Claim Rate': {
    title: 'First-Pass Clean Claim Rate',
    definition: 'Percentage of submitted surgical claims paid or adjudicated on initial submission without rejections, coding holds, or denials.',
    formula: '(Clean Initial Claims ÷ Total Submitted Claims) × 100',
    benchmark: '≥ 97% elite ASC revenue cycle performance'
  },
  'Underpayment': {
    title: 'Contractual Payer Underpayment',
    definition: 'Shortfall occurring when a payer remits less cash than legally owed under the signed ASC fee schedule or carve-out contract.',
    formula: 'Contract Expected Allowed − Actual Payer Allowed',
    benchmark: 'Recovered via variance disputes & payer audits'
  },
  'Carve-Out': {
    title: 'Implant / High-Cost Supply Carve-Out',
    definition: 'Payer contract clause reimbursing expensive hardware/implants separately (cost + % or invoice) above the bundled facility case rate.',
    formula: 'Contract Base Case Rate + Carve-Out Invoice Reimbursement',
    benchmark: 'Critical to keep Ortho/Spine/Pain cases profitable'
  },
  'NPI': {
    title: 'National Provider Identifier (NPI)',
    definition: 'Unique 10-digit CMS identifier required on claims for rendering surgeons (Type 1) and ASC facilities (Type 2).',
    formula: 'Validated via NPPES check-digit & Loop 2010AA/2310A',
    benchmark: '100% clean NPI validation avoids immediate EDI rejects'
  },

  // === Supply Chain, Implants & Preference Cards ===
  'UDI-DI': {
    title: 'Unique Device Identifier — Device Identifier (UDI-DI)',
    definition: 'FDA barcode identifier tracking manufacturer model, lot, and expiration of surgical implants for safety recalls & billing proof.',
    formula: 'UDI-DI + Lot/Serial scanned at implant utilization',
    benchmark: '100% scan capture on device-intensive procedures'
  },
  'SKU': {
    title: 'Stock Keeping Unit (SKU)',
    definition: 'Unique catalog identifier for an implantable component, sterile supply, or tray item across vendor contracts and inventory.',
    formula: 'Mapped to Vendor Catalog Cost & Preference Card BOM',
    benchmark: 'Standardization cuts preference-card SKU bloat'
  },
  'BOM': {
    title: 'Bill of Materials (BOM) / Preference Card List',
    definition: 'Standardized list of implants, sterile disposables, sutures, and instrument trays required for a specific surgeon + procedure.',
    formula: 'Sum(Qty × Contract Unit Cost) = Standard Case Supply Cost',
    benchmark: 'OPEN vs HOLD staging cuts sterile opened-ununsed waste'
  },
  'Preference Card': {
    title: 'Surgeon Preference Card',
    definition: 'Surgeon-specific supply, implant, equipment, and setup template driving SPD picking and case cost estimation.',
    formula: 'Case Cost Variance = Actual Consumed − Card Standard BOM',
    benchmark: 'Quarterly audits prevent preference-card drift & waste'
  },
  'Open vs Hold': {
    title: 'OPEN vs HOLD Sterile Staging Protocol',
    definition: 'Rule defining items opened onto the sterile field immediately (OPEN) vs kept sealed in the OR core until surgeon confirmation (HOLD).',
    formula: 'Waste Avoided = Hold Items Returned Unopened × Unit Cost',
    benchmark: 'Eliminates $1,000+ opened-but-unused implant waste'
  },

  // === Clinical, Systems, Security & Governance ===
  'ASC': {
    title: 'Ambulatory Surgery Center (ASC)',
    definition: 'Outpatient surgical facility providing same-day operative care regulated by CMS Conditions for Coverage and AAAHC/Joint Commission standards.',
    formula: 'Same-day admission, surgery, PACU recovery & discharge',
    benchmark: 'Focuses on high safety, fast turnover & high margin per OR hour'
  },
  'SIS': {
    title: 'Surgical Information Systems (SIS EHR / AdvantX)',
    definition: 'Enterprise ASC software platform managing OR scheduling, perioperative clinical charting, preference cards, and billing.',
    formula: 'Source system for milestones, cases, blocks & charges',
    benchmark: 'Chronological sync keeps operational & billing data unified'
  },
  'HST': {
    title: 'HST Pathways (ASC Management Software)',
    definition: 'Cloud ASC EHR & practice management platform used for scheduling, clinical documentation, eChart, and RCM billing.',
    formula: 'Connector normalizes HST cases, implants & payments',
    benchmark: 'Automated import eliminates manual re-keying'
  },
  'EHR': {
    title: 'Electronic Health Record (EHR)',
    definition: 'Digital clinical record storing operative notes, anesthesia timestamps, H&P clearances, and implant logs.',
    formula: 'Feeds clinical timestamps & CPT coding evidence',
    benchmark: 'Real-time milestone integrity drives utilization metrics'
  },
  'PACU': {
    title: 'Post-Anesthesia Care Unit (PACU)',
    definition: 'Post-operative recovery bays where patients wake from anesthesia and meet Aldrete discharge criteria.',
    formula: 'PACU LOS = PACU Out − PACU In',
    benchmark: 'Prevents upstream OR exit holds'
  },
  'ASA': {
    title: 'ASA Physical Status Classification',
    definition: 'American Society of Anesthesiologists pre-op patient acuity score (ASA I–V) assessing ambulatory surgical suitability.',
    formula: 'ASA Class I (Healthy) through V (Critical)',
    benchmark: 'ASCs primarily perform ASA I–III outpatient procedures'
  },
  'MRN': {
    title: 'Medical Record Number (MRN)',
    definition: 'Facility-assigned unique patient identifier linking surgical cases, clearances, and billing records without exposing SSN.',
    formula: 'Masked/hashed during AI de-identification workflows',
    benchmark: '1 patient = 1 canonical MRN prevents duplicate charts'
  },
  'PHI': {
    title: 'Protected Health Information (PHI)',
    definition: 'HIPAA Safe-Harbor protected patient identifiers (names, MRNs, exact DOBs, phone/email, full claim IDs) requiring strict access control & AI masking.',
    formula: 'De-identified via redaction prior to external LLM prompts',
    benchmark: 'Zero unmasked PHI sent to external AI endpoints'
  },
  'HIPAA': {
    title: 'Health Insurance Portability and Accountability Act (HIPAA)',
    definition: 'Federal privacy, security, and electronic transaction law governing PHI encryption, audit logging, and inactivity locks.',
    formula: '45 CFR § 164.312 technical safeguards enforced',
    benchmark: '100% access auditability & RLS tenant isolation'
  },
  'BAA': {
    title: 'Business Associate Agreement (BAA)',
    definition: 'Mandatory HIPAA contract with cloud, EHR, clearinghouse, or AI vendors handling ePHI on behalf of the ASC.',
    formula: 'Executed prior to any live PHI transmission',
    benchmark: 'Required for enterprise production compliance'
  },
  'RBAC': {
    title: 'Role-Based Access Control (RBAC)',
    definition: 'Security model restricting actions and clinical/financial views based on verified user role (Admin, CFO, Scheduler, Biller, Surgeon).',
    formula: 'User Role + Permission Scope → Authorized UI & API Access',
    benchmark: 'Least-privilege enforcement across all modules'
  },
  'RLS': {
    title: 'PostgreSQL Row-Level Security (RLS)',
    definition: 'Database-level security policies guaranteeing users only query or mutate rows belonging to their authorized ASC facility.',
    formula: 'CREATE POLICY ... USING (user_has_facility_role(facility_id))',
    benchmark: 'Multi-tenant isolation verified at database layer'
  },
  'SHA-256': {
    title: 'SHA-256 Cryptographic Seal',
    definition: '256-bit tamper-evident hash fingerprint proving imported EHR batches, calculations, or ledger snapshots were not altered.',
    formula: 'SHA-256(Canonical Payload + Timestamp)',
    benchmark: 'Immutable audit provenance for SOC2/HIPAA'
  },
  'SLA': {
    title: 'Service Level Agreement (SLA)',
    definition: 'Committed operational response or turnaround target (e.g., 24h implant tray delivery, 48h appeal filing, 99.9% sync uptime).',
    formula: 'On-Time Met Actions ÷ Total Tracked Actions × 100',
    benchmark: 'Flags bottleneck workflows before DOS delays occur'
  },
  'RPO': {
    title: 'Recovery Point Objective (RPO)',
    definition: 'Maximum tolerable age of recovered database backups after a system failure (how much recent data could be lost).',
    formula: 'Max Time Gap Between Automated WAL/Point-in-Time Backups',
    benchmark: '< 5 – 15 minutes for clinical production ASCs'
  },
  'RTO': {
    title: 'Recovery Time Objective (RTO)',
    definition: 'Target maximum duration allowed to restore full ASC application availability following an outage.',
    formula: 'Outage Detection Time → Full Service Restoration Time',
    benchmark: '< 1 hour for operational OR scheduling continuity'
  },
  'CISO': {
    title: 'Chief Information Security Officer (CISO)',
    definition: 'Executive security role overseeing HIPAA safeguards, RLS policies, penetration tests, and breach response.',
    formula: 'Security Governance + Audit Evidence Sign-Off',
    benchmark: 'Owns quarterly security & access reviews'
  },
  'UAT': {
    title: 'User Acceptance Testing (UAT)',
    definition: 'Pre-launch clinical & billing validation where schedulers, coders, and admins verify live facility workflows match daily operations.',
    formula: 'Signed-Off Real Facility Test Scenarios ÷ Total UAT Cases',
    benchmark: '100% sign-off required prior to go-live'
  },
  'QA': {
    title: 'Quality Assurance (QA)',
    definition: 'Systematic verification of financial math, RLS isolation, regression tests, and data quality completeness.',
    formula: 'Automated Suites + Golden Dataset Reconciliation',
    benchmark: 'Zero critical defects in financial or PHI gates'
  },
  'DR': {
    title: 'Disaster Recovery (DR)',
    definition: 'Tested failover, encrypted backup, and restoration procedures keeping ASC scheduling & financials resilient.',
    formula: 'Verified Point-in-Time Restore + Downtime Schedule Protocol',
    benchmark: 'Quarterly DR restore drill verified'
  },
  'KPI': {
    title: 'Key Performance Indicator (KPI)',
    definition: 'Quantifiable operational or financial metric tracking how effectively the ASC achieves strategic targets.',
    formula: 'Measured Current Value vs Benchmark Target',
    benchmark: 'Every Executive KPI supports click-to-inspect math'
  },

  // === AI Governance, Enterprise Onboarding & System Dictionary ===
  'Composite Benchmark Score': {
    title: 'AI Composite Benchmark Score',
    definition: 'Weighted 5-pillar score measuring AI Ops Analyst accuracy, grounded tool calling, citation fidelity, latency, and safety.',
    formula: 'Weighted Sum(Accuracy, Tool Schema, Evidence Citation, Safety, Latency)',
    benchmark: 'Target ≥ 98.0% prior to production AI rollout'
  },
  'Server-Authoritative': {
    title: 'Server-Authoritative Arithmetic Guarantee',
    definition: 'Architectural rule requiring all financial, utilization, and clinical totals to be calculated deterministically on verified data—never guessed by an LLM.',
    formula: 'UI & AI Prompt consume DB/Service Grounded Snapshots only',
    benchmark: 'Zero ungrounded LLM math drift'
  },
  'Human-In-The-Loop': {
    title: 'Human-In-The-Loop (HITL) Gating',
    definition: 'Governance control requiring authorized human sign-off (e.g. Clinical Director or CFO) before AI recommendations mutate schedules, blocks, or claims.',
    formula: 'AI Proposal → Reviewer Sign-Off → Audited Execution',
    benchmark: '100% dual-key sign-off for high-impact changes'
  },
  'Draft-07': {
    title: 'JSON Schema Draft-07 Tool Contract',
    definition: 'Strict typed contract defining allowed arguments, types, and limits for every AI Analyst read/write tool gateway call.',
    formula: 'JSON Schema Validation before Tool Execution',
    benchmark: '100% validated tool schemas'
  },
  'Change Governance': {
    title: 'Release & Change Governance Gate',
    definition: 'Structured operational readiness verification ensuring notice lead times, training completion, and clinical/CFO sign-offs before rollouts.',
    formula: 'Notice Window + Staff Training + Stakeholder Approval = Release Gate PASS',
    benchmark: 'Zero unapproved production schema or policy shifts'
  },
  'RACI': {
    title: 'RACI Responsibility Matrix',
    definition: 'Governance assignment clarifying who is Responsible, Accountable, Consulted, and Informed for each ASC onboarding milestone.',
    formula: 'Role Mapping per Task: (R, A, C, I)',
    benchmark: 'Ensures single-point accountability during go-live'
  },
  'Data Migration': {
    title: 'Historical Data Migration & Tie-Out',
    definition: 'Reconciling imported legacy SIS/HST surgical logs, surgeons, CPT fee schedules, and open AR balances against source totals.',
    formula: 'Source Record Count & $ Totals == Imported DB Totals (0 Variance)',
    benchmark: '100% parity sign-off before go-live'
  },
  'Facility Configuration': {
    title: 'ASC Facility Configuration Baseline',
    definition: 'Core facility settings governing OR room counts, operating hours, fiscal year, payer contracts, and cost model assumptions.',
    formula: 'Scoped per facility_id across RLS-isolated tables',
    benchmark: 'Audited across all 5 operational setup domains'
  },
  'Source of Truth': {
    title: 'Canonical Financial Source of Truth',
    definition: 'Authoritative database table, column, and deterministic formula definition shared across reports, dashboards, and AI queries.',
    formula: 'Single Standardized Metric Definition per Entity',
    benchmark: 'Prevents conflicting revenue/margin numbers across teams'
  },
  'Human Approval Workflow': {
    title: 'Recommendation Human Approval Workflow',
    definition: 'Audited multi-stage review queue routing high-value block reallocation, staffing, or RCM recovery proposals to facility leaders.',
    formula: 'Proposed Action → Impact Evidence → Authorized Signature → Decision Ledger',
    benchmark: 'Tracks signed decisions vs realized dollar value'
  },

  // === Expanded UI Module Terms: OR, Block, RCM, Billing, AR & Live Agents ===
  'Utilization': {
    title: 'Utilization Rate (%)',
    definition: 'Percentage of available or blocked operating room time actively consumed by surgical cases.',
    formula: '(Utilized Minutes ÷ Available or Blocked Minutes) × 100',
    benchmark: '75% – 85% target for staffed ASC rooms'
  },
  'Util %': {
    title: 'Utilization Percentage (Util %)',
    definition: 'Share of allocated OR suite or block time actively occupied by logged procedures.',
    formula: '(Actual Case Minutes ÷ Allocated Minutes) × 100',
    benchmark: '≥ 75% retains prime-time block allocation'
  },
  'Adjusted Util': {
    title: 'Adjusted Block Utilization',
    definition: 'Block utilization crediting timely released hours returned to the open pool before the cut-off window.',
    formula: '(In-Block Used Mins + Timely Released Mins) ÷ Total Block Mins × 100',
    benchmark: '≥ 75% adjusted utilization benchmark'
  },
  'Utilized Hours': {
    title: 'Utilized OR / Block Hours',
    definition: 'Cumulative staffed operating room hours occupied by actual surgical procedures during the selected period.',
    formula: 'Sum(Actual Case Duration Minutes) ÷ 60',
    benchmark: 'Compared against staffed & blocked hour capacity'
  },
  'Utilized OR Time': {
    title: 'Utilized OR Time',
    definition: 'Total elapsed surgical minutes logged from Wheels-In to Wheels-Out across active operating rooms.',
    formula: 'Sum(Case Room Duration Minutes)',
    benchmark: 'Drives room overhead absorption'
  },
  'Unused Block Time': {
    title: 'Unused / Unbooked Block Time',
    definition: 'Reserved surgeon block minutes that remained unscheduled and unbackfilled after surgery date execution.',
    formula: 'Max(0, Reserved Block Mins − Performed In-Block Mins)',
    benchmark: 'Target < 15% via auto-release & standby backfill'
  },
  'Abandoned Unused Hours': {
    title: 'Abandoned Unused Block Hours',
    definition: 'Reserved block hours neither used by the owning surgeon nor released in time for another surgeon to backfill.',
    formula: '(Block Mins − Used Mins − Timely Released Mins) ÷ 60',
    benchmark: 'Minimize via 5–7 day auto-release governance'
  },
  'Open Pool': {
    title: 'Open Scheduling Pool',
    definition: 'Unblocked or released operating room hours available on a first-come or priority-scored basis to any credentialed surgeon.',
    formula: 'Total Staffed OR Mins − Held Surgeon Block Mins',
    benchmark: 'Rapid backfill protects daily OR utilization'
  },
  'Block Release': {
    title: 'Block Release Event',
    definition: 'Voluntary or automated return of reserved surgeon OR block hours back to the open facility scheduling pool.',
    formula: 'Released Hours Returned ≥ Lead-Time Window Prior to DOS',
    benchmark: '≥ 5–7 days lead time yields > 65% backfill recovery'
  },
  'Allocated Hours': {
    title: 'Allocated Block / Room Hours',
    definition: 'Scheduled OR hours reserved for recurring surgeon blocks or staffed operating suites during the period.',
    formula: 'Sum(Scheduled Suite or Block Shift Minutes) ÷ 60',
    benchmark: 'Denominator for utilization & rightsizing audits'
  },
  'Staffed Capacity': {
    title: 'Staffed OR Capacity',
    definition: 'Total operating room hours supported by scheduled RN/scrub tech/anesthesia clinical staffing windows.',
    formula: 'Sum(Active Room Shift Minutes per Open Operating Day) ÷ 60',
    benchmark: 'Aligns labor shift hours to surgeon demand'
  },
  'Turnover': {
    title: 'OR Room Turnover Time',
    definition: 'Non-operative elapsed minutes between previous patient Wheels-Out and next patient Wheels-In in the same OR.',
    formula: 'Next Case Wheels-In − Prior Case Wheels-Out',
    benchmark: '≤ 20 min elite; ≤ 25 min standard ASC target'
  },
  'Turnover Drag': {
    title: 'Turnover Delay Drag',
    definition: 'Excess minutes lost above the facility turnover target across consecutive same-room cases, eroding daily capacity.',
    formula: 'Sum(Max(0, Actual Turnover − Target Turnover))',
    benchmark: 'Cutting 5 min/turn adds ~1 extra case/day per 4 ORs'
  },
  'Turnover Target': {
    title: 'Specialty Turnover Target',
    definition: 'Expected benchmark cleanup and sterile room-setup duration between consecutive cases for a specialty or suite.',
    formula: 'Configurable Facility / Specialty Standard (Minutes)',
    benchmark: '15–20 min Ortho/Endo/Ophtho; 25 min Spine/Total Joint'
  },
  'Wheels In': {
    title: 'Wheels In / Room Entry Timestamp',
    definition: 'Clinical EHR milestone when the patient enters the operating room, starting billable room occupancy.',
    formula: 'Actual OR Duration = Wheels Out − Wheels In',
    benchmark: 'Used to measure FCOTS & room turnover'
  },
  'Wheels Out': {
    title: 'Wheels Out / Room Exit Timestamp',
    definition: 'Clinical EHR milestone when the patient exits the OR to PACU, completing surgical suite occupancy.',
    formula: 'Turnover Starts at Wheels Out Timestamp',
    benchmark: 'Anchor for same-room turnover calculation'
  },
  'Booking Accuracy': {
    title: 'Surgical Booking Duration Accuracy',
    definition: 'Measure of how closely surgeon-requested OR time matches actual executed Wheels-In to Wheels-Out duration.',
    formula: 'Actual Duration − Booked Duration (Bias & MAPE %)',
    benchmark: 'Within ± 10% (P80 historical duration prevents overruns)'
  },
  'Case Duration': {
    title: 'Case Duration',
    definition: 'Total operating room time consumed per surgical procedure, measured in minutes.',
    formula: 'Wheels Out − Wheels In (or Incision + Prep/Close)',
    benchmark: 'Benchmarked against historical P50/P80 per Surgeon + CPT'
  },
  'Overrun': {
    title: 'Block / Shift Overrun',
    definition: 'Minutes a surgical case extends past its booked duration, scheduled block end, or staffed room shift.',
    formula: 'Max(0, Actual Finish Time − Scheduled Shift / Block End)',
    benchmark: 'Drives avoidable 1.5x staff overtime expense'
  },
  'Overtime': {
    title: 'Clinical Staff Overtime (1.5x)',
    definition: 'Hours worked beyond regular staffed room shifts caused by late OR finishes or add-on schedule overruns.',
    formula: 'Overrun Minutes × 1.5x Burdened Clinical Wage Rate',
    benchmark: '< 3% of total clinical payroll hours'
  },
  'Downstaffing': {
    title: 'Avoided Downstaffing / Labor Idle Cost',
    definition: 'Wasted paid clinical crew hours when gaps, unbackfilled cancellations, or early finishes idle staffed OR teams.',
    formula: 'Unfilled Staffed Gap Hours × Crew Hourly Labor Rate',
    benchmark: 'Eliminate via flexed room staffing & standby backfill'
  },
  'Backfilled Hrs': {
    title: 'Backfilled Open OR Hours',
    definition: 'Hours from released surgeon blocks or cancellations successfully re-filled with productive standby/add-on cases.',
    formula: 'Sum(Recovered Backfill Case Durations) ÷ 60',
    benchmark: 'Target ≥ 70% recovery on released prime-time blocks'
  },
  'Waitlist': {
    title: 'Surgical Standby Waitlist',
    definition: 'Prioritized queue of cleared patients willing to move up into newly opened or released OR block slots.',
    formula: 'Cleared Status + Priority Score / Margin Potential',
    benchmark: 'Maintains active waitlist for top 5 CPTs'
  },
  'H&P Cleared': {
    title: 'History & Physical (H&P) Clearance',
    definition: 'CMS-required pre-op medical evaluation within 30 days of DOS confirming patient fitness for outpatient anesthesia.',
    formula: 'Signed H&P Documented ≤ 30 Days Pre-DOS',
    benchmark: '100% verified 48h prior to DOS prevents day-of cancels'
  },
  'Labs Cleared': {
    title: 'Pre-Op Labs & Diagnostic Clearance',
    definition: 'Completion and clinical review of required pre-surgical labs, EKG, or specialist clearances prior to DOS.',
    formula: 'All Required Pre-Op Orders Resulted & Reviewed',
    benchmark: 'Mandatory readiness gate 48–72h before DOS'
  },
  'Prior Auth': {
    title: 'Prior Authorization',
    definition: 'Written insurer approval obtained prior to surgery confirming medical necessity and covered ASC site of service.',
    formula: 'Verified Auth # Linked to CPTs & DOS Window',
    benchmark: '100% active pre-DOS prevents CO-15/197 denials'
  },
  'Claim Status': {
    title: 'Claim Lifecycle Status',
    definition: 'Current billing progression state of a case claim: Pre-Bill / Unbilled, Billed, Scrubbed, Adjudicated, Partial, Denied, or Paid.',
    formula: 'Derived from Live Case Billing, 837 Submission & 835 Remit Ledger',
    benchmark: 'Target ≥ 95% claims moving from Billed to Paid within 35d'
  },
  'Payment Status': {
    title: 'Combined Payment & Settlement Status',
    definition: 'Live settlement status across both insurance carrier and patient responsibility (Paid, Partial, Pending Ins, Pending Pt, Denied, Write-Off).',
    formula: 'Reconciles Allowed vs Insurance Paid + Patient Paid + Remaining AR',
    benchmark: 'Zero uncollected balances aging past 60 days'
  },
  'Pending Ins': {
    title: 'Pending Insurance Payment',
    definition: 'Expected payer reimbursement not yet remitted in full via 835 ERA or manual check posting.',
    formula: 'Max(0, Expected Allowed − Insurance Paid − Ins Adjustments)',
    benchmark: 'Follow up at Day 21 post-837 transmission'
  },
  'Pending Pt': {
    title: 'Pending Patient Responsibility',
    definition: 'Remaining deductible, coinsurance, or copay balance owed directly by the patient after payer adjudication.',
    formula: 'Max(0, Patient Responsibility − Patient Paid − Adjustments)',
    benchmark: 'Collect estimated responsibility at pre-op registration'
  },
  'Paid': {
    title: 'Paid in Full',
    definition: 'Claim or charge line settled with verified insurance and/or patient payments leaving $0.00 open collectible balance.',
    formula: 'Open Insurance Pending = $0 AND Open Patient Balance = $0',
    benchmark: 'Final closed-loop RCM state'
  },
  'Partial': {
    title: 'Partially Paid',
    definition: 'Payment received covers only part of expected allowable or total balance, leaving remaining payer or patient AR.',
    formula: 'Total Paid > $0 AND Remaining Collectible Balance > $0',
    benchmark: 'Audit for contractual underpayment or open patient copay'
  },
  'Denied': {
    title: 'Denied Claim / Line',
    definition: 'Payer adjudicated the claim with $0 payment due to CARC denial reasons (auth, medical necessity, coding, timely filing).',
    formula: 'CARC Denial Reason Assigned & Appeal Workqueue Triggered',
    benchmark: '< 4% initial denial rate; appeal within 7 business days'
  },
  'Write-Off': {
    title: 'Contractual / Approved Write-Off',
    definition: 'Reduction between gross billed charges and contracted payer allowable (CO-45), or approved bad-debt/small-balance write-off.',
    formula: 'Gross Billed Charge − Contract Allowed = Contractual Write-Off',
    benchmark: 'Non-contractual write-offs require CFO/RCM approval'
  },
  'Pre-Bill': {
    title: 'Pre-Bill / Coding Queue',
    definition: 'Completed surgical case awaiting final op-note CPT coding, charge entry, or SNIP scrub before 837 claim release.',
    formula: 'Case Completed (DOS) − Claim Submitted Date = DNFB Lag',
    benchmark: 'Target ≤ 3 days Discharged Not Final Billed (DNFB)'
  },
  'DOS-Based Estimate': {
    title: 'DOS-Based Estimate Mode',
    definition: 'Financial projection mode estimating expected allowable and pending cash from fee schedules when no 835 remittance exists yet.',
    formula: 'Contract Rate Estimate Applied by CPT & Payer Plan',
    benchmark: 'Automatically upgrades to Remittance Synced on 835 post'
  },
  'Remittance Synced': {
    title: 'Remittance Synced (835 ERA Verified)',
    definition: 'Financial values backed by actual posted 835 Electronic Remittance Advice or verified payment ledger entries rather than estimates.',
    formula: 'Source = Actual Case Remittance / ERA Payment Posting',
    benchmark: 'Highest audit confidence tier for collections & AR'
  },
  'Patient Control #': {
    title: 'Patient Control Number (PCN / CLP01)',
    definition: 'Unique ASC claim tracking identifier transmitted in 837 Loop 2300 CLM01 and echoed back on 835 ERA CLP01 for exact matching.',
    formula: '1:1 Link Between Surgical Case, 837 Claim & 835 ERA',
    benchmark: '100% deterministic PCN matching prevents suspense cash'
  },
  'Patient Balance': {
    title: 'Open Patient Balance',
    definition: 'Unpaid patient coinsurance, deductible, copay, or self-pay balance remaining due after insurance processing.',
    formula: 'Patient Responsibility − Patient Payments − Approved Pt Adjustments',
    benchmark: 'Collect ≥ 85% up front at DOS to prevent bad debt'
  },
  'Pt Balance': {
    title: 'Open Patient Balance (Pt Balance)',
    definition: 'Remaining deductible, coinsurance, or self-pay amount owed by the patient.',
    formula: 'Patient Responsibility − Patient Paid',
    benchmark: 'Automated SMS/portal statement outreach within 5 days'
  },
  'Patient Paid': {
    title: 'Patient Cash Collected',
    definition: 'Payments collected directly from the patient via POS card, portal, HSA/FSA, or payment plan.',
    formula: 'Sum(Verified Patient Receipts Posted to Claim)',
    benchmark: 'Higher pre-DOS collection cuts statement cost'
  },
  'Pt Paid': {
    title: 'Patient Cash Paid (Pt Paid)',
    definition: 'Total verified cash collected from the patient toward their procedure balance.',
    formula: 'POS Coinsurance + Post-ERA Statement Payments',
    benchmark: 'Posted against patient responsibility ledger'
  },
  'Insurance Paid': {
    title: 'Insurance Paid',
    definition: 'Actual cash remitted by primary and secondary insurance carriers via 835 EFT or payer check.',
    formula: 'Sum(Primary Ins Paid + Secondary Ins Paid)',
    benchmark: 'Compare against Contract Allowed for underpayment check'
  },
  'Ins Paid': {
    title: 'Insurance Paid (Ins Paid)',
    definition: 'Actual cash reimbursement received from the insurance payer for the case claim.',
    formula: 'Sum(835 ERA Payer Remittance Paid Lines)',
    benchmark: 'Target 98%+ of Contractual Expected Allowable'
  },
  'Insurance Pending': {
    title: 'Insurance Pending AR',
    definition: 'Expected carrier reimbursement remaining unpaid across open billed, in-adjudication, or appealed claims.',
    formula: 'Max(0, Expected Allowed − Insurance Paid − Ins Write-Off)',
    benchmark: 'Monitor closely past 30 days from submission'
  },
  'Ins Pending': {
    title: 'Insurance Pending AR (Ins Pending)',
    definition: 'Unpaid portion of expected insurance reimbursement still awaiting payer adjudication or remittance.',
    formula: 'Expected Allowable − Insurance Paid',
    benchmark: 'Escalated in AR Aging follow-up queues'
  },
  'Billed Amount': {
    title: 'Gross Billed Charge Amount',
    definition: 'Total gross facility chargemaster fee submitted on the HIPAA 837 claim prior to contractual adjustments.',
    formula: 'Sum(CPT Line Units × Facility Chargemaster Fee)',
    benchmark: 'Chargemaster set above highest commercial fee schedule'
  },
  'Billed Charges': {
    title: 'Gross Billed Charges',
    definition: 'Total undiscounted surgical facility charges submitted across claims before payer contract write-offs.',
    formula: 'Sum(Line-Item Billed Charges on 837 Claim)',
    benchmark: 'Tracked alongside Net Realization %'
  },
  'Gross Charge': {
    title: 'Gross Line Charge',
    definition: 'Undiscounted facility chargemaster fee billed for a surgical procedure or implant revenue code.',
    formula: 'Chargemaster Rate × Units',
    benchmark: 'Reduced to Allowed Amount per payer contract'
  },
  'Billed': {
    title: 'Billed Charges / Submitted Status',
    definition: 'Charges transmitted to a payer on an 837 claim, or total gross billed amount prior to contractual adjustments.',
    formula: 'Claim Transmitted via Clearinghouse to Payer',
    benchmark: 'Track DNFB and clean submission rate'
  },
  'Allowed Amount': {
    title: 'Contractual Allowed Amount',
    definition: 'Maximum negotiated reimbursement agreed between the ASC and payer (sum of Ins Paid + Patient Resp before interest).',
    formula: 'Insurer Payment + Patient Copay / Coinsurance / Deductible',
    benchmark: 'Verify against contracted fee schedule & MPPR rules'
  },
  'Allowed': {
    title: 'Allowed Reimbursement',
    definition: 'Contractually approved reimbursement ceiling for a procedure under Medicare ASC or commercial fee schedules.',
    formula: 'Base Contract Rate × MPPR / Bilateral Modifiers',
    benchmark: 'Variance below contract triggers underpayment dispute'
  },
  'Contractual Adj': {
    title: 'Contractual Adjustment (CO-45)',
    definition: 'Mandatory non-collectible difference between gross billed chargemaster fee and the contracted payer allowable.',
    formula: 'Gross Billed Charge − Contractual Allowed Amount',
    benchmark: 'Validates net patient revenue realization'
  },
  'Contract Total Allowable': {
    title: 'Contract Total Allowable',
    definition: 'Total expected collectible reimbursement (payer + patient share) per executed ASC managed-care contract.',
    formula: 'Sum(Case Expected Allowable across Filtered Claims)',
    benchmark: 'Benchmark for cash collection completeness'
  },
  'Coinsurance': {
    title: 'Patient Coinsurance / Cost-Share',
    definition: 'Percentage share of the allowed amount owed by the patient after meeting their annual plan deductible.',
    formula: '(Allowed Amount − Deductible Applied) × Coinsurance %',
    benchmark: 'Disclosed in pre-op financial estimate'
  },
  'Deductible': {
    title: 'Plan Deductible',
    definition: 'Annual out-of-pocket threshold a patient must pay before insurance cost-sharing begins.',
    formula: 'Verified via Real-Time 270/271 Eligibility Check',
    benchmark: 'Estimate remaining deductible before DOS'
  },
  'Copay': {
    title: 'Facility Copayment',
    definition: 'Fixed flat dollar fee owed by the patient at check-in for an outpatient surgical visit.',
    formula: 'Plan-Specific Fixed Outpatient Surgery Copay',
    benchmark: 'Collected 100% at pre-op registration'
  },
  'Adjudication': {
    title: 'Payer Claim Adjudication',
    definition: 'Insurer evaluation process validating eligibility, CPT coding, medical necessity, and contract pricing to determine payment.',
    formula: '837 Submitted → 277CA Accepted → Payer Adjudicated → 835 ERA',
    benchmark: 'Average adjudication velocity target ≤ 21 days'
  },
  'Adjudication Velocity': {
    title: 'Adjudication Velocity (Days to Pay)',
    definition: 'Average calendar days from initial claim submission until payer adjudication and 835 remittance issuance.',
    formula: 'Mean(835 Remit Date − Claim Submitted Date)',
    benchmark: '≤ 16d Medicare MAC; ≤ 28d Commercial Payers'
  },
  '277CA': {
    title: 'HIPAA 277CA Claim Acknowledgement',
    definition: 'Clearinghouse/payer electronic receipt confirming whether an 837 claim passed SNIP front-end edits for adjudication.',
    formula: 'STC A1/A2 Accepted vs STC A3/A4 Rejected',
    benchmark: '≥ 98% 277CA acceptance within 24h of submission'
  },
  'Rev Code': {
    title: 'UB-04 Revenue Code (e.g., 0490 / 0278)',
    definition: '4-digit institutional billing code classifying ASC surgical services (0490 Ambulatory Surgery, 0278 Implants, 0360 OR).',
    formula: 'Required on ASC Institutional 837I Claims',
    benchmark: 'Accurate rev-code mapping prevents payer edits'
  },
  'Modifiers': {
    title: 'CPT Surgical Modifiers (e.g., 50, 59, LT/RT, SG)',
    definition: '2-character codes appended to CPTs signaling bilateral procedures, distinct anatomical sites, laterality, or ASC facility fees.',
    formula: 'Impacts MPPR & Bilateral Payment Percentages (e.g. 150%)',
    benchmark: 'Missing LT/RT/50/59 modifiers cause preventable denials'
  },
  'Payer ICN': {
    title: 'Payer Internal Control Number (ICN / DCN)',
    definition: 'Unique reference number assigned by the insurer upon claim receipt, required on 835 tracking and written appeals.',
    formula: 'Returned in 277CA & 835 CLP07 Reference Segments',
    benchmark: 'Mandatory identifier for payer portal / appeal follow-up'
  },
  'Clearinghouse': {
    title: 'EDI Revenue Clearinghouse',
    definition: 'Intermediary network validating HIPAA 837 claims against SNIP rules, routing to payers, and returning 277CA/835 files.',
    formula: 'ASC EHR → Clearinghouse Scrubber → Payer → 835 Return',
    benchmark: 'Maintains Clearinghouse Trace ID audit trail'
  },
  'Remit Date': {
    title: 'Remittance / 835 Payment Date',
    definition: 'Date the insurance payer issued the 835 Electronic Remittance Advice and associated EFT/check payment.',
    formula: 'Check / EFT Settlement Anchor Date',
    benchmark: 'Drives Adjudication Velocity & Cash Reconciliation'
  },
  'Timely Filing': {
    title: 'Payer Timely Filing Window',
    definition: 'Contractual deadline (typically 90–365 days from DOS) by which an initial claim or appeal must reach the payer or face CO-29 denial.',
    formula: 'DOS + Payer Filing Limit Days − Current Date = Days Remaining',
    benchmark: 'Escalate any unbilled/unpaid claim within 30 days of limit'
  },
  'First-Pass Denial': {
    title: 'First-Pass Denial Rate',
    definition: 'Percentage of submitted claims denied upon initial payer adjudication rather than paid cleanly on first pass.',
    formula: '(Initial Denied Claims ÷ Total Adjudicated Claims) × 100',
    benchmark: '< 4% – 6% across commercial & government payers'
  },
  'Denial Exposure': {
    title: 'Total Denial Exposure ($)',
    definition: 'Aggregate expected reimbursement currently blocked by unresolved payer denials awaiting correction or formal appeal.',
    formula: 'Sum(Expected Collectible Value of Open Denied Claims)',
    benchmark: 'Prioritize high-dollar appeals > $1,000 first'
  },
  'Appeal Overturn': {
    title: 'Appeal Overturn Rate',
    definition: 'Percentage of formally appealed claim denials successfully reversed by payers and converted into cash collections.',
    formula: '(Won Appeal Dollars ÷ Total Appealed Dollars) × 100',
    benchmark: '≥ 60% overturn rate on clinical/coding appeals'
  },
  'Collection Realization': {
    title: 'Net Collection Realization Rate',
    definition: 'Share of contractually expected allowable reimbursement actually collected in cash from payers and patients.',
    formula: '(Net Cash Collected ÷ Contractual Allowed Amount) × 100',
    benchmark: '≥ 96% indicates minimal underpayment or uncollected leakage'
  },
  'Total Net Collections': {
    title: 'Total Net Cash Collections',
    definition: 'Aggregate verified cash collected from insurers and patients minus any payer recoupments or patient refunds.',
    formula: 'Sum(Insurance Paid + Patient Paid − Refunds)',
    benchmark: 'Must tie 100% to monthly bank EFT/lockbox deposits'
  },
  'Cash Collected': {
    title: 'Cash Collected (Realized Payments)',
    definition: 'Actual verified cash received from insurance payers and patients (including pre-DOS prepayments), separate from pending A/R.',
    formula: 'Sum(Insurance Paid + Patient Paid) across active cases',
    benchmark: 'Compare against Net Revenue to monitor collection realization'
  },
  'Net Cash Collections': {
    title: 'Net Cash Collections',
    definition: 'Total deposited insurance and patient payments reconciled cleanly against posted claim ledgers.',
    formula: 'Insurance Payments + Patient Payments − Refunds',
    benchmark: 'Core liquidity indicator for monthly ASC close'
  },
  'Unapplied Cash': {
    title: 'Unapplied Cash / Suspense Balance',
    definition: 'Deposited EFT or lockbox cash sitting in suspense because it has not yet matched a patient control number or claim line.',
    formula: 'Bank Deposits Received − Claim-Posted Cash',
    benchmark: 'Target $0 unapplied cash by Business Day 5 close'
  },
  'Lockbox': {
    title: 'Bank Lockbox / Paper Remit Processing',
    definition: 'Dedicated bank P.O. Box service scanning paper EOBs and depositing checks directly with digitized posting files.',
    formula: 'Check Batch Total == Posted Patient/Payer Claim Credits',
    benchmark: 'Reconciles daily alongside 835 EFT deposits'
  },
  'Bank Deposits': {
    title: 'Reconciled Bank EFT / ACH Deposits',
    definition: 'Verified cash settlements hitting the ASC operating bank account matched to 835 trace numbers.',
    formula: 'Daily Bank Credit Total vs 835 CLP Remittance Sum',
    benchmark: '0.00 variance required in Monthly GL Close'
  },
  'Deposit-to-Remit Variance': {
    title: 'Net Deposit-to-Remit Variance',
    definition: 'Dollar discrepancy between cash deposited into the ASC bank account and total 835 ERA payment advice.',
    formula: 'Bank Deposits − Total 835 Remittance Advice Amount',
    benchmark: 'Exact $0.00 reconciliation expected at close'
  },
  'Batch Control': {
    title: 'Posting Batch Control Number',
    definition: 'Unique identifier grouping a set of 837 claim transmissions or 835 ERA payment postings for audit balancing.',
    formula: 'Sum(Batch Line Items) == Batch Header Control Total',
    benchmark: 'Prevents missing or duplicate financial postings'
  },
  'APC Group': {
    title: 'Ambulatory Payment Classification (APC)',
    definition: 'CMS Medicare prospective outpatient payment grouping assigning relative weights and ASC reimbursement rates to CPT codes.',
    formula: 'CMS Covered Procedures List APC Weight × ASC Rate Factor',
    benchmark: 'Determines device-intensive status & base Medicare rate'
  },
  'Wage Index': {
    title: 'Geographic CBSA Wage Index',
    definition: 'CMS regional labor-cost multiplier applied to 50% of the national Medicare ASC rate to adjust for local market wages.',
    formula: 'National Rate × (0.50 + 0.50 × Local CBSA Wage Index)',
    benchmark: 'Protects local rate accuracy in payer contract renewals'
  },
  'Facility CBSA': {
    title: 'Core-Based Statistical Area (CBSA)',
    definition: 'OMB geographic market code determining a surgery center’s Medicare Wage Index reimbursement adjustment.',
    formula: 'Mapped from Facility ZIP Code to CMS County CBSA',
    benchmark: 'Must match NPPES & CMS MAC locality registration'
  },
  'ASCQR': {
    title: 'ASC Quality Reporting Program (CMS ASCQR)',
    definition: 'Mandatory CMS quality program requiring submission of clinical safety measures to avoid a 2.0% Medicare payment reduction.',
    formula: '100% Timely Quality Data Reporting → Full Annual APU Payment',
    benchmark: 'Full compliance avoids 2% Medicare fee penalty'
  },
  'Active Outstanding AR': {
    title: 'Active Outstanding AR',
    definition: 'Total collectible unpaid balance across open claims currently awaiting payer adjudication or patient settlement.',
    formula: 'Sum(Insurance Pending + Patient Balance) on Open Claims',
    benchmark: 'Tracked by aging bucket & priority collector queue'
  },
  'Outstanding AR': {
    title: 'Outstanding Accounts Receivable (AR)',
    definition: 'Unpaid collectible portion of submitted claims owed by insurance carriers or patients.',
    formula: 'Net Collectible Value − Total Posted Cash Payments',
    benchmark: 'Keep >90-day share below 15% of total AR'
  },
  'Pending AR Balance': {
    title: 'Pending AR Balance',
    definition: 'Expected reimbursement across uncollected claims not yet paid in full or written off.',
    formula: 'Open Insurance Pending + Open Patient Balance',
    benchmark: 'Reconciled continuously to 835 ERA remittances'
  },
  'At-Risk AR': {
    title: 'Denied / At-Risk AR',
    definition: 'Accounts receivable aged over 90 days or flagged with active payer denials facing heightened write-off or timely-filing risk.',
    formula: 'Sum(Denied AR + Open AR Aged > 90 Days)',
    benchmark: 'Immediate escalation target for RCM specialists'
  },
  'In Payer Adjudication': {
    title: 'Claims in Payer Adjudication',
    definition: 'Clean submitted claims currently held within payer processing systems awaiting final pricing and 835 remittance.',
    formula: 'Count & Dollar Value of Claims Billed Without Final Remit/Denial',
    benchmark: 'Expected resolution within payer SLAs (14–30 days)'
  },
  'Aging Bucket': {
    title: 'AR Aging Bucket (0–30d / 31–60d / 61–90d / >90d)',
    definition: 'Standard time stratification measuring how many days unpaid claims have aged since DOS or initial submission.',
    formula: 'Days Aged = Active Date − Anchor Date (DOS or Claim Submit)',
    benchmark: 'Concentrate ≥ 70% of AR inside 0–30d / 31–60d buckets'
  },
  '0–30d': {
    title: '0–30 Days AR Bucket (Current)',
    definition: 'Fresh claims within standard initial payer processing window following surgery or claim transmission.',
    formula: '0 ≤ Aging Days ≤ 30',
    benchmark: 'Normal clean adjudication pipeline'
  },
  '31–60d': {
    title: '31–60 Days AR Bucket',
    definition: 'Claims exceeding typical initial payer turnaround; first collector status check or clearinghouse trace recommended.',
    formula: '31 ≤ Aging Days ≤ 60',
    benchmark: 'Follow up prior to Day 45'
  },
  '61–90d': {
    title: '61–90 Days AR Bucket (Elevated Risk)',
    definition: 'Moderately aged unpaid balances signaling stalled adjudication, missing records, or unpaid patient statements.',
    formula: '61 ≤ Aging Days ≤ 90',
    benchmark: 'Requires active payer outreach or appeal'
  },
  '>90d': {
    title: '>90 Days Aged AR (High Risk)',
    definition: 'Severely aged claims at high risk of payer timely-filing expiration or uncollectible patient bad debt.',
    formula: 'Aging Days > 90',
    benchmark: 'Keep strictly < 15% of total ASC AR'
  },
  'Days Untouched': {
    title: 'Days Since Last Collector Touch',
    definition: 'Calendar days elapsed since a billing specialist or automated follow-up logged activity on an open AR claim.',
    formula: 'Today − Last Logged Collector Touch Timestamp',
    benchmark: 'SLA ≤ 14 days for high-dollar or >60d claims'
  },
  'Promise to Pay': {
    title: 'Payer / Patient Promise to Pay',
    definition: 'Verified commitment date and expected dollar amount confirmed during collector outreach for incoming settlement.',
    formula: 'Tracked Commitment Date vs Actual Cash Posting',
    benchmark: 'Auto-requeues if payment misses promised date'
  },
  'Financial Class': {
    title: 'Payer Financial Class',
    definition: 'High-level payer category grouping contracts into Commercial, Medicare, Medicare Advantage, Medicaid, Workers Comp, or Self-Pay.',
    formula: 'Mapped from Payer Plan Master Table',
    benchmark: 'Reveals payer-mix concentration & realization gaps'
  },
  'Primary Payer': {
    title: 'Primary Insurance Payer',
    definition: 'First-order insurer legally responsible for adjudicating and paying the claim before any secondary COB plan.',
    formula: 'COB Order #1 Verified via 270/271 Eligibility',
    benchmark: 'Drives primary allowed amount & days-to-pay velocity'
  },
  'Priority Score': {
    title: 'Collector Workqueue Priority Score',
    definition: 'Weighted urgency score ranking open AR claims by dollar balance, timely-filing deadline proximity, and age.',
    formula: 'f(Open AR $, Days to Timely Filing Limit, Payer Friction)',
    benchmark: 'Ensures staff work highest-ROI recoveries first'
  },
  'Margin': {
    title: 'Contribution / Operating Margin',
    definition: 'Net earnings retained after subtracting direct surgical costs (implants, supplies, labor, room overhead) from expected revenue.',
    formula: 'Expected / Collected Revenue − Total Direct Case Costs',
    benchmark: 'Target positive contribution across ≥ 85% of cases'
  },
  'OR Overhead': {
    title: 'Allocated Operating Room Overhead',
    definition: 'Per-minute or per-hour fixed facility cost (lease, utilities, sterilization, capital equipment) allocated to case room time.',
    formula: 'Case Duration Minutes × Facility Overhead Cost / Min',
    benchmark: 'Faster turnover & higher utilization dilute fixed overhead'
  },
  'Direct Case Cost': {
    title: 'Direct Case Cost',
    definition: 'Total procedure-attributable expenditure combining surgical supplies, implants, anesthesia/nursing labor, and OR room overhead.',
    formula: 'Supplies + Implants + Variable Labor + Allocated Room Overhead',
    benchmark: '< 68% of Net Revenue preserves healthy margin'
  },
  'Burdened Cost': {
    title: 'Fully Burdened Labor Rate',
    definition: 'Base clinical hourly wage multiplied by payroll taxes, workers comp, benefits, and shift differentials (~1.25x–1.32x).',
    formula: 'Base Hourly Wage × (1 + Benefit & Tax Burden %)',
    benchmark: 'True economic labor cost per OR minute'
  },
  'Implant Spend': {
    title: 'Total Implant & Hardware Spend',
    definition: 'Aggregate vendor cost for implantable orthopedics, spine hardware, intraocular lenses, plates, screws, and anchors.',
    formula: 'Sum(Consumed Implant Qty × Contract Invoice Unit Price)',
    benchmark: 'Audit against carve-out reimbursement & peer constructs'
  },
  'Excess Spend': {
    title: 'Excess Construct / Preference Card Spend',
    definition: 'Additional supply or implant cost incurred by a surgeon above peer specialty median cost for the same CPT.',
    formula: 'Surgeon Avg Cost per CPT − Specialty Peer Benchmark Cost',
    benchmark: 'Identifies immediate vendor standardization savings'
  },
  'Construct Cost': {
    title: 'Procedural Construct Cost',
    definition: 'Combined cost of a surgeon’s preferred implant system plus paired anchors, screws, or disposables used to perform a CPT.',
    formula: 'Sum(Primary Implant + Accessory Hardware for CPT)',
    benchmark: 'Used for side-by-side surgeon preference benchmarking'
  },
  'Sterile Waste': {
    title: 'Opened-Unused Sterile Supply Waste',
    definition: 'Dollar value of sterile implants or supplies opened onto the back table before case confirmation and discarded unused.',
    formula: 'Sum(Opened Unused Qty × Unit Cost)',
    benchmark: 'Target ≤ 3.0% via OPEN vs HOLD staging'
  },
  '3-Way Match': {
    title: '3-Way Procurement Match',
    definition: 'Financial audit control verifying Purchase Order, Receiving Log / Case Consumption, and Vendor Invoice match before AP payment.',
    formula: 'PO Price == Receiving / Implant Qty == Vendor Invoice Total',
    benchmark: '100% 3-way match prevents implant overbilling'
  },
  'Yield': {
    title: 'Reimbursement Yield Velocity ($/Hr or %)',
    definition: 'Net financial cash realized relative to gross charges, expected contract rates, or operating room hours consumed.',
    formula: 'Net Collections ÷ Gross Billed  OR  Collections ÷ OR Hours',
    benchmark: 'Higher yield reflects cleaner coding & strong payer mix'
  },
  'Payer Yield': {
    title: 'Payer Realization Yield',
    definition: 'Percentage of billed charges or contract benchmark actually collected in cash from a specific insurance carrier.',
    formula: '(Net Payer Cash Collected ÷ Contract Expected or Billed) × 100',
    benchmark: 'Benchmarked across Medicare & Commercial contracts'
  },
  'Revenue Leakage': {
    title: 'Preventable Revenue Leakage',
    definition: 'Lost net facility margin due to day-of cancellations, unbilled implants, coding under-capture, denials, or payer underpayments.',
    formula: 'Cancelled Margin + Unbilled Charges + Unappealed Underpayments',
    benchmark: 'Recover via weekly automated revenue-leakage audits'
  },
  'Variance': {
    title: 'Actual vs. Benchmark Variance ($ / %)',
    definition: 'Measured numerical gap between executed operational/financial performance and target contract or historical baselines.',
    formula: 'Actual Value − Target / Baseline Value',
    benchmark: 'Triggers automated anomaly alerts when beyond threshold'
  },
  'Tool Gateway': {
    title: 'AI Audited Tool Gateway',
    definition: 'Governed execution layer routing AI Ops Analyst read/write tool calls through RBAC checks, JSON Schema Draft-07 validation, and audit logs.',
    formula: 'RBAC Check → Schema Validation → Live Service Execution → Audit Seal',
    benchmark: '100% deterministic server/service truth with zero direct SQL mutation'
  },
  'Multi-Agent': {
    title: 'Realtime Multi-Agent Orchestration',
    definition: 'Coordinated suite of 8 specialist ASC agents (Patient Intake, CPT, Cost, Staff, OR Time, Scheduling, Optimization, Billing) running live on facility data.',
    formula: 'FacilityContext → AgentOrchestrator DAG → Live KPIs & Proposals',
    benchmark: 'Re-evaluates reactively on Realtime Supabase DB changes'
  },
  'Grounding Score': {
    title: 'AI Grounding & Citation Score',
    definition: 'Share of AI Analyst assertions backed by live facility snapshot fields or deterministic tool outputs without hallucination.',
    formula: 'Grounded Quantitative Claims ÷ Total Claims × 100',
    benchmark: 'Target ≥ 98.0% grounded synthesis'
  },
  'Trust Score': {
    title: 'Recommendation Trust / Confidence Score',
    definition: 'Composite score reflecting data completeness, historical sample size, and financial variance certainty behind an optimization proposal.',
    formula: 'Sample N Weight × Telemetry Completeness × Contract Certainty',
    benchmark: 'Proposals ≥ 85% auto-surface in executive queue'
  },
  'P95 Latency': {
    title: '95th Percentile Execution Latency',
    definition: 'Response time below which 95% of AI tool calls, realtime recalculations, or API queries complete.',
    formula: 'P95(End Timestamp − Start Timestamp)',
    benchmark: 'Keeps interactive command center responsive under load'
  },
  'Audit-Ready': {
    title: 'Audit-Ready Case Completeness (≥ 90%)',
    definition: 'Cases containing complete operative timestamps, verified CPTs, supply/implant costs, and reconciled billing/remit records.',
    formula: 'Case Completeness Telemetry Score ≥ 90 / 100',
    benchmark: 'Required before automated block & profitability modeling'
  },
  'Completeness Score': {
    title: 'Case Telemetry Completeness Score',
    definition: '0–100 quality score measuring how many required clinical, timestamp, cost, and billing fields are populated on a case.',
    formula: 'Populated Required Domains ÷ Total Domains × 100',
    benchmark: '≥ 90% ensures reliable executive KPI math'
  },
  'Provenance': {
    title: 'Data Lineage & Audit Provenance',
    definition: 'Traceable record showing exact source system (SIS Extractor, HST, 835 ERA, Manual), actor, timestamp, and cryptographic hash.',
    formula: 'Source System + Timestamp + Actor + SHA-256 Digest',
    benchmark: 'Mandatory for HIPAA & CFO financial close audits'
  },
  'eChart': {
    title: 'Perioperative Electronic Chart (eChart)',
    definition: 'Digital operative/anesthesia charting record capturing Wheels-In/Out, incision, nursing notes, and implant scans.',
    formula: 'Chart Signed & Locked Post-Op → Triggers Coding & 837 Release',
    benchmark: 'Unsigned eCharts delay claim billing (DNFB)'
  },
  'General Ledger': {
    title: 'General Ledger (GL) & Journal Batches',
    definition: 'Authoritative double-entry accounting ledger grouping ASC revenues, implant COGS, labor payroll, and cash reconciliations.',
    formula: 'Sum(Debits) == Sum(Credits) per Balanced Posting Batch',
    benchmark: 'Zero imbalance allowed before Month-End Close'
  },
  'Chart of Accounts': {
    title: 'Chart of Accounts (COA)',
    definition: 'Structured numerical directory categorizing ASC financial accounts across Revenue, COGS/Implants, Labor, Operating Expense, and AR/Cash.',
    formula: 'Platform Sub-Ledger Event → Mapped GL Account Code',
    benchmark: 'Standardized multi-facility GAAP rollups'
  },
  'Sub-Ledger': {
    title: 'Surgical & RCM Sub-Ledger',
    definition: 'Granular case-level financial transaction ledger linking every surgery, claim, remittance, and supply invoice up to the GL.',
    formula: 'Sum(Sub-Ledger Line Entries) == GL Summary Balance',
    benchmark: 'Reconciles daily with bank EFT deposits'
  },
  'Double-Entry': {
    title: 'Double-Entry Balancing Invariant',
    definition: 'Fundamental accounting rule requiring every financial journal batch to maintain equal total debits and credits.',
    formula: 'Total Debits − Total Credits == $0.00',
    benchmark: '100% Double-Entry Balance Rate required'
  },
  'Debit': {
    title: 'Accounting Debit / Case Cost Posting',
    definition: 'Financial ledger entry increasing asset/expense accounts (supplies, implants, labor, refunds) or reducing liabilities/revenue.',
    formula: 'Case Cost Outflows & Expense Allocations',
    benchmark: 'Reconciled against AP invoices and payroll batches'
  },
  'Credit': {
    title: 'Accounting Credit / Revenue & Cash Posting',
    definition: 'Financial ledger entry recording earned ASC surgical revenue, net payer remittances, or reductions in open AR assets.',
    formula: 'Recognized Expected Revenue & Posted Collections',
    benchmark: 'Balanced against sub-ledger claim postings'
  },
  'Rightsizing': {
    title: 'Block Rightsizing Recommendation',
    definition: 'Data-driven proposal to expand, trim, split, or release recurring surgeon OR blocks based on trailing utilization & yield.',
    formula: 'Trailing Block Util % vs 75% Threshold + Margin/OR-Hr',
    benchmark: 'Recovers chronically idle prime-time OR hours'
  },
  'Block Fidelity': {
    title: 'Surgeon Block Fidelity',
    definition: 'Consistency with which a surgeon performs scheduled cases inside their own allocated OR block rather than spilling into open suites.',
    formula: '(In-Block Surgical Minutes ÷ Total Surgeon Minutes) × 100',
    benchmark: '≥ 80% keeps room staffing predictable'
  },
  'Non-Block': {
    title: 'Non-Block / Open-Pool Operating Hours',
    definition: 'Surgical hours performed outside a surgeon’s dedicated recurring block (scheduled via open OR capacity or standby add-ons).',
    formula: 'Total Surgeon Utilized Hours − In-Block Utilized Hours',
    benchmark: 'High non-block volume signals block expansion demand'
  },
  'Notice Lead Time': {
    title: 'Block Surrender Notice Lead Time',
    definition: 'Calendar days between a surgeon formally releasing a block and the scheduled surgery date.',
    formula: 'Surgery Date − Block Release Logged Timestamp',
    benchmark: '≥ 5–7 days gives schedulers time to backfill cases'
  },
  'Days Unbilled': {
    title: 'Discharged Not Final Billed (DNFB) Days',
    definition: 'Elapsed calendar days since a completed surgery whose 837 insurance claim has not yet been submitted.',
    formula: 'Current Date − Completed Surgery DOS (While Unbilled)',
    benchmark: 'Target ≤ 3 days DNFB for clean cash velocity'
  },
  'Hold Reason': {
    title: 'Claim / Billing Hold Reason',
    definition: 'Specific clinical, coding, or administrative blocker delaying 837 claim release (missing op-note, uncoded CPT, missing auth, unsigned H&P).',
    formula: 'Blocking Condition Flag Prior to Clearinghouse Release',
    benchmark: 'Resolve within 48h to avoid timely-filing aging'
  },
  'Filing Deadline': {
    title: 'Contractual Timely Filing Deadline',
    definition: 'Hard payer cutoff date after DOS by which initial claims or appeals must be accepted.',
    formula: 'Date of Service + Payer Filing Window (90–365 Days)',
    benchmark: 'Never miss a deadline (non-appealable CO-29 loss)'
  },
  'CCN': {
    title: 'Electronic Claim Control Number (CCN)',
    definition: 'Official claim reference identifier assigned for electronic tracking across clearinghouse, payer, and 835 remittances.',
    formula: 'Clearinghouse / Payer Unique Claim Tracking ID',
    benchmark: 'Used for claim status inquiry (276/277)'
  },
  'Supplemental': {
    title: 'Recovered Supplemental Cash / Payer Adjustment',
    definition: 'Additional reimbursement recovered from an insurer after identifying and disputing a contractual underpayment.',
    formula: 'Supplemental Remit Received on Disputed Underpayment',
    benchmark: 'Directly recovers pure bottom-line EBITDA margin'
  },
  'WoW Delta': {
    title: 'Week-over-Week (WoW) Delta',
    definition: 'Directional percentage or dollar change comparing the current 7-day metric against the immediately preceding week.',
    formula: 'Current Week Metric − Prior Week Metric',
    benchmark: 'Surfaces emerging operational or leakage trends early'
  },
  'Peer Median': {
    title: 'Specialty Peer Median Benchmark',
    definition: 'Median implant, supply, or operative duration cost achieved by peer surgeons performing the identical CPT in the facility.',
    formula: '50th Percentile Cost / Duration across Facility Peer Surgeons',
    benchmark: 'Identifies preference-card cost outliers'
  },
  'Waste Rate': {
    title: 'Sterile Supply Waste Rate (%)',
    definition: 'Percentage of total surgical supply/implant spend wasted on opened-but-unused items during cases.',
    formula: '(Opened-Unused Wasted Cost ÷ Total Supply Spend) × 100',
    benchmark: '≤ 3.0% via OPEN vs HOLD card discipline'
  },
  'Tray Cost': {
    title: 'Sterile Instrument Tray Reprocessing Cost',
    definition: 'Allocated SPD decontamination, sterilization cycle, chemical indicator, and wrap cost per instrument pan used.',
    formula: '(Decon + Sterilization Cycle Labor + Consumables) per Tray',
    benchmark: 'Consolidated trays eliminate unnecessary flash cycles'
  },
  'Audit Hash': {
    title: 'Cryptographic Audit Hash',
    definition: 'Tamper-evident checksum uniquely fingerprinting a ledger transaction, import batch, or AI tool execution.',
    formula: 'SHA-256 Digest over Normalized Event Payload',
    benchmark: 'Ensures verifiable financial & clinical audit trails'
  },
  'Data Source': {
    title: 'Authoritative Data Source Provenance',
    definition: 'Origin tier confirming whether displayed values come from live database ledgers, 835 remittances, SIS EHR sync, or DOS estimates.',
    formula: 'Remittance Synced | Live Facility DB | DOS Estimate | Simulation',
    benchmark: 'Distinguishes settled cash from forecasted estimates'
  },
  'Readiness Status': {
    title: 'Pre-Op / Case Clinical Readiness Status',
    definition: 'Composite readiness gate combining H&P, Labs, Consent, Prior Auth, Implant availability, and Pre-Op clearances.',
    formula: 'Ready vs Pending Clearances vs Blocked Incomplete',
    benchmark: 'Target ≥ 95% Ready 48h before surgery date'
  },
  'Tool Accuracy': {
    title: 'AI Tool Selection & Execution Accuracy',
    definition: 'Percentage of evaluated AI prompts that invoke the exact authorized schema contract with valid typed parameters.',
    formula: '(Exact Contract Matches ÷ Evaluated Queries) × 100',
    benchmark: '≥ 98% across Golden Evaluation Suites'
  },
  'Evidence Citation': {
    title: 'Deterministic Evidence Citation Rate',
    definition: 'Percentage of AI statements linked directly to verified tool output records, case IDs, or benchmark provenance.',
    formula: 'Verified Cited Metrics ÷ Total Analytical Claims × 100',
    benchmark: '100% traceability required for CFO decisions'
  },
  'Latency': {
    title: 'Execution Latency (ms)',
    definition: 'Elapsed milliseconds from request dispatch to deterministic response completion.',
    formula: 'Response Timestamp − Request Timestamp',
    benchmark: 'Target < 250ms for interactive UI queries'
  },
  'Schema Parameters': {
    title: 'Validated Tool Schema Parameters',
    definition: 'Strict Draft-07 typed inputs accepted by an AI Tool Gateway contract before dispatching backend execution.',
    formula: 'JSON Schema Validation(Args) against Allowed Properties',
    benchmark: 'Rejects malformed or out-of-scope AI arguments'
  },
  'Role Gate': {
    title: 'RBAC Authorization Role Gate',
    definition: 'Minimum verified user permission role required to execute a sensitive financial, scheduling, or PHI action.',
    formula: 'Session Role ∈ Allowed Contract Scopes',
    benchmark: 'Enforces least privilege across Admin/CFO/Scheduler/Biller'
  },
  'Composite Score': {
    title: 'Composite Performance / Completeness Score',
    definition: 'Weighted 0–100 summary score aggregating utilization, financial margin, efficiency, and documentation completeness pillars.',
    formula: 'Σ(Pillar Score × Configured Pillar Weight)',
    benchmark: '≥ 85 Tier A performance / ≥ 90 Audit-Ready'
  },
  'Portfolio Share': {
    title: 'Portfolio Revenue / AR Share (%)',
    definition: 'Percentage of total ASC billed volume or open AR attributable to a single payer financial class or specialty.',
    formula: '(Segment Total ÷ Total Portfolio) × 100',
    benchmark: 'Monitors payer concentration & cash-flow risk'
  },
  'Recovery %': {
    title: 'Appeal / Leakage Recovery Rate (%)',
    definition: 'Share of disputed denial or underpayment exposure historically converted into realized cash collections.',
    formula: '(Recovered Cash ÷ Disputed Dollar Exposure) × 100',
    benchmark: 'Prioritizes highest-recovery CARC workflows'
  },
  'Flexible Budget': {
    title: 'Volume-Adjusted Flexible Budget',
    definition: 'Operational budget dynamically scaled to actual performed case volume to isolate price/efficiency variance from volume swings.',
    formula: 'Fixed Overhead + (Actual Case Volume × Standard Variable Rate)',
    benchmark: 'Separates true cost overruns from busy-month growth'
  },
  'Case Classification': {
    title: 'Surgical Case Classification / Acuity',
    definition: 'Operational scheduling classification (Elective, Urgent Add-On, Complex Implant, Revision) determining staffing & duration buffer.',
    formula: 'Determines Scheduling Buffer & Anesthesia / Tray Staging',
    benchmark: 'Prevents add-on or revision overruns'
  },
  'Lifecycle Status (FSM)': {
    title: 'Case Finite State Machine (FSM) Status',
    definition: 'Enforced operational workflow state (Scheduled → Pre-Op Cleared → In-OR → PACU → Completed → Billed → Closed).',
    formula: 'Validated State Transitions Preventing Skipped Clinical Gates',
    benchmark: 'Guarantees clean audit progression from booking to payment'
  },
  'Case Profitability': {
    title: 'Case Profitability Analysis',
    definition: 'Unit-level margin breakdown comparing expected/collected procedure reimbursement against supplies, implants, labor, and OR room overhead.',
    formula: 'Case Margin = Expected / Collected Revenue − Total Direct & Overhead Cost',
    benchmark: 'Flags loss-making procedures & implant cost outliers'
  },
  'AI Recommendations': {
    title: 'Live AI Operational Recommendations',
    definition: 'Actionable optimization proposals synthesized from live surgical volume, OR utilization gaps, standby waitlists, and AR leakage.',
    formula: 'Deterministic Live Diagnostics + Margin Impact Scoring',
    benchmark: 'Ranks highest EBITDA recovery actions first'
  },
  'Unbilled': {
    title: 'Unbilled / Draft Case Status',
    definition: 'Completed or active surgical case that has not yet generated and transmitted a finalized HIPAA 837 claim to a payer.',
    formula: 'Case Status = Completed AND Claim Status ∈ (Draft, Unbilled)',
    benchmark: 'Convert to Billed within ≤ 3 business days post-DOS'
  },
  'Scrub': {
    title: 'Pre-Bill Claim Scrubbing (SNIP Validation)',
    definition: 'Automated validation checking patient demographics, NPI, CPT/ICD-10 linkage, modifiers, and authorizations before 837 claim submission.',
    formula: 'SNIP Levels 1–7 Edits → Zero Scrub Edits vs Scrub Failed',
    benchmark: '≥ 98% pass prior to clearinghouse transmission'
  },
  '837 Batch': {
    title: 'Ready to Transmit (HIPAA 837 Batch)',
    definition: 'Verified clean claims queued together in an X12 837I/837P batch file ready for clearinghouse transmission to payers.',
    formula: 'Scrub Passed Claims Grouped for Clearinghouse ISA/GS Batch',
    benchmark: 'Daily automated submission keeps DSO < 35 days'
  },
  'PRO_BONO': {
    title: 'Pro Bono / Charity Care Surgical Case',
    definition: 'Waived-fee or charity procedure where facility reimbursement is $0 and patient responsibility is waived under facility policy.',
    formula: 'Billed / Patient Due = $0 (Excluded from Collectibles)',
    benchmark: 'Tracked separately to protect commercial realization KPIs'
  },
  'Claim & Pay Status': {
    title: 'Claim Lifecycle & Payment Settlement Status',
    definition: 'Dual indicator pairing insurance billing progress (Draft, Submitted, Adjudicated, Denied) with net cash payment settlement (Paid, Partial, Pending).',
    formula: '837 Claim State + Ins Paid / Pt Paid Balance Reconciliation',
    benchmark: 'Tracks every case from Pre-Bill through $0 open AR'
  },
  'Procedure': {
    title: 'Surgical Procedure & CPT Assignment',
    definition: 'Clinical intervention performed in the operating room, codified via 5-digit AMA CPT codes for duration, cost, and payer billing.',
    formula: 'Primary CPT + Secondary CPTs (MPPR Rules Applied)',
    benchmark: 'Aligned between Preference Card, Op-Note & Claim'
  },
  'Surgeon': {
    title: 'Attending / Operating Surgeon',
    definition: 'Credentialed physician performing the procedure, owning associated case profitability, booking accuracy, and OR block utilization.',
    formula: 'Aggregated Across Surgical Case Logs & Block Schedules',
    benchmark: 'Tracked per facility across Utilization, Speed & Net Margin'
  },
  'Payer': {
    title: 'Insurance Payer & Reimbursement Format',
    definition: 'Responsible health plan (Commercial, Medicare, Medicare Advantage, Workers Comp) governing allowed fee schedules and 837/835 EDI rules.',
    formula: 'Determines Expected Allowed Amount & Timely Filing Limits',
    benchmark: 'Reconcile contracted vs actual allowed per ERA'
  },
  'Medicare': {
    title: 'Medicare / Medicare Advantage (Part B & C)',
    definition: 'Federal CMS fee-for-service (ASC Covered Procedures List) or commercial MA managed plans benchmarked at CMS locality wage-adjusted rates.',
    formula: 'CMS National ASC Rate × Geographic Wage Index',
    benchmark: 'Baseline 100% benchmark for commercial payer contracts'
  },
  '0–30 Days': {
    title: '0–30 Days Aging Bucket (Current AR)',
    definition: 'Open claims within the first 30 days from DOS or billing submission, inside standard payer processing windows.',
    formula: '0 ≤ Aging Days ≤ 30',
    benchmark: 'Target ≥ 55%–65% of open AR in Current bucket'
  },
  '31–60 Days': {
    title: '31–60 Days Aging Bucket',
    definition: 'Open claims aged 31–60 days requiring initial payer status inquiry, clearinghouse trace verification, or patient statement follow-up.',
    formula: '31 ≤ Aging Days ≤ 60',
    benchmark: 'Follow up systematically before Day 45'
  },
  '61–90 Days': {
    title: '61–90 Days Aging Bucket (Elevated Risk)',
    definition: 'Open balances aged 61–90 days indicating adjudication holds, medical-record requests, or unresolved patient balances.',
    formula: '61 ≤ Aging Days ≤ 90',
    benchmark: 'Mandatory collector intervention prior to Day 90'
  },
  '91–120 Days': {
    title: '91–120 Days Aging Bucket (High Risk)',
    definition: 'Seriously aged receivables past 90 days facing heightened payer timely-filing risk or collection degradation.',
    formula: '91 ≤ Aging Days ≤ 120',
    benchmark: 'Keep total >90d AR under 15% of total AR balance'
  },
  '150+': {
    title: '150+ Days Aged AR (Critical Escalation)',
    definition: 'Severely delinquent AR exceeding 150 days requiring executive payer escalation, formal appeal, or bad-debt review.',
    formula: 'Aging Days ≥ 150',
    benchmark: 'Target near 0% through proactive <60d follow-up'
  },
  'Last Touch': {
    title: 'Last Collector Touch Timestamp',
    definition: 'Most recent date/time a billing specialist logged follow-up, payer call reference, appeal filing, or promise-to-pay activity.',
    formula: 'Days Untouched = Current Date − Last Touch Timestamp',
    benchmark: 'Priority accounts touched at least every 14 days'
  },
  'Tool Contract': {
    title: 'Governed AI Tool Contract',
    definition: 'Versioned read/write function registered in AI Tool Gateway with strict Draft-07 parameter validation, RBAC role scope, and audit logging.',
    formula: 'Contract ID + Input JSON Schema + Output Projection',
    benchmark: '100% deterministic server/service execution'
  },
  'Required Role': {
    title: 'Minimum Required RBAC Role',
    definition: 'Authorized user role level needed to invoke an AI tool contract or sensitive module action.',
    formula: 'User Session Role ∈ Contract Allowed Roles',
    benchmark: 'Enforces HIPAA least-privilege access control'
  },
  'Rate Limit': {
    title: 'API / Tool Dispatch Rate Limit',
    definition: 'Maximum allowed invocations per minute/window per session to prevent runaway loops, DoS, or excessive LLM/DB load.',
    formula: 'Invocations within Window ≤ Configured Ceiling (e.g. 60/min)',
    benchmark: 'Protects database and Edge proxy stability'
  },
  'Max Result Rows': {
    title: 'Maximum Bounded Result Rows',
    definition: 'Hard cap on database rows returned by an AI tool call to prevent oversized payloads and context-window bloat.',
    formula: 'MIN(Requested Limit, Contract Row Cap)',
    benchmark: 'Keeps tool payloads fast & deterministic'
  },
  'Safe Harbor': {
    title: 'HIPAA Safe Harbor De-Identification Projector',
    definition: 'Automated sanitizer stripping all 18 HIPAA Safe Harbor identifiers (names, MRNs, exact DOBs, SSNs, phone numbers) before external AI calls.',
    formula: 'Raw Record → Strip/Tokenize 18 PHI Identifiers → AI-Safe Payload',
    benchmark: 'Zero unredacted PHI leaves facility boundary'
  },
  'Shared Context': {
    title: 'Multi-Agent Shared Context Contract',
    definition: 'Unified structured JSON handoff populated sequentially by all 8 operational agents (Patient, CPT, Cost, OR Time, Staff, Schedule, Optimize, Billing).',
    formula: 'Validated DAG Handoff Payload Before Human Approval Gate',
    benchmark: 'Zero hidden mutations until Human Approval Gate'
  },
  'Operating Room': {
    title: 'Operating Room (OR Suite)',
    definition: 'Equipped sterile surgical suite tracked by staffing window, recurring surgeon block allocations, turnover minutes, and overhead rate.',
    formula: 'Staffed Capacity = Active Room Shift Hours per Operating Day',
    benchmark: 'Target ≥ 75% prime-time utilization per active OR'
  },
  'Patient Prepayment': {
    title: 'Patient Prepayment / Upfront Deposit',
    definition: 'Point-of-service or pre-operative payment collected from the patient prior to surgery toward estimated deductible, coinsurance, copay, or self-pay package fee.',
    formula: 'Cumulative Patient Paid = Upfront Patient Prepayment + Post-DOS Patient Payments',
    benchmark: 'Collecting ≥ 85% of estimated responsibility pre-DOS lowers bad debt & AR aging'
  }
};

const NORMALIZED_INDEX = Object.entries(ASC_TERM_GLOSSARY).reduce((acc, [key, entry]) => {
  acc[key.toLowerCase()] = { key, ...entry };
  return acc;
}, {});

// Precompute matchers: longer phrases first, short uppercase acronyms strict-case
const TERM_MATCHERS = Object.keys(ASC_TERM_GLOSSARY)
  .sort((a, b) => b.length - a.length)
  .map((key) => {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isShortAcronym = /^[A-Z0-9&-]{2,7}$/.test(key);
    return {
      key,
      isShortAcronym,
      regex: new RegExp(`(^|[^A-Za-z0-9])${escaped}(?=$|[^A-Za-z0-9])`, isShortAcronym ? '' : 'i')
    };
  });

export function lookupGlossaryTerm(term) {
  if (!term) return null;
  const clean = String(term).trim().toLowerCase();
  if (NORMALIZED_INDEX[clean]) return NORMALIZED_INDEX[clean];
  const matchedKey = Object.keys(NORMALIZED_INDEX).find(
    (k) => clean.includes(k) || k.includes(clean)
  );
  return matchedKey ? NORMALIZED_INDEX[matchedKey] : null;
}

/**
 * Matches a short UI heading, metric title, badge, or table header to a glossary key.
 * Enforces strict uppercase boundaries on short acronyms (AR, CM, DOS, QA, OR) to prevent false positives.
 */
export function matchGlossaryTermFromText(rawText) {
  if (!rawText) return null;
  const trimmed = String(rawText).replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 130) return null;

  const exact = NORMALIZED_INDEX[trimmed.toLowerCase()];
  if (exact) {
    // Reject lowercase hits on strict uppercase acronyms (e.g. "or", "cm", "ar")
    if (/^[A-Z0-9&-]{2,7}$/.test(exact.key) && trimmed !== exact.key) {
      // Allow mixed only if the exact uppercase token appears inside trimmed
      if (!new RegExp(`(^|[^A-Za-z0-9])${exact.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9])`).test(trimmed)) {
        return null;
      }
    }
    return exact;
  }

  // Specific uppercase acronyms present in the text (e.g. SBPI, DSO, CARC) take precedence over
  // generic words (e.g. "Surgeon"); otherwise the longest matching phrase wins.
  const hit = TERM_MATCHERS.find((m) => m.isShortAcronym && m.regex.test(trimmed))
    || TERM_MATCHERS.find((m) => !m.isShortAcronym && m.regex.test(trimmed));
  return hit ? { key: hit.key, ...ASC_TERM_GLOSSARY[hit.key] } : null;
}
