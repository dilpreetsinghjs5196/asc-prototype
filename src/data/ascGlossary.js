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

  for (const matcher of TERM_MATCHERS) {
    if (matcher.regex.test(trimmed)) {
      return { key: matcher.key, ...ASC_TERM_GLOSSARY[matcher.key] };
    }
  }
  return null;
}
