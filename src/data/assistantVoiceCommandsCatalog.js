/**
 * Authoritative catalog of all 400 Assistant SHA Voice & Text Commands
 * across 9 sections (A–I) and 40 categories (1–40).
 *
 * Each category carries:
 *  - id, sectionId, title, domainKey (used by assistantDomainQueryService)
 *  - dataStatus: 'live' | 'partial' | 'requires_feed'
 *  - note (optional transparency note on required source feeds)
 *  - questions: exact 10 question strings
 */

export const VOICE_COMMAND_SECTIONS = [
  { id: 'A', label: 'A. Executive Management & Business Intelligence', shortLabel: 'Executive & BI' },
  { id: 'B', label: 'B. Surgical Operations & Scheduling', shortLabel: 'Operations & Scheduling' },
  { id: 'C', label: 'C. OR Capacity & Utilization', shortLabel: 'OR Capacity & Utilization' },
  { id: 'D', label: 'D. Providers & Clinical Workforce', shortLabel: 'Providers & Staff' },
  { id: 'E', label: 'E. Financial Intelligence & AI CFO', shortLabel: 'Financial & AI CFO' },
  { id: 'F', label: 'F. Forecasting, Financing & Business Valuation', shortLabel: 'Forecast & Valuation' },
  { id: 'G', label: 'G. Revenue Cycle Management', shortLabel: 'Revenue Cycle (RCM)' },
  { id: 'H', label: 'H. Reimbursement, Contracting & Purchasing', shortLabel: 'Payers, CPT & Supply' },
  { id: 'I', label: 'I. Clinical Quality, Data Governance & Enterprise Management', shortLabel: 'Quality, Data & Admin' }
];

export const VOICE_COMMAND_CATEGORIES = [
  // A. Executive Management & Business Intelligence
  {
    id: 1,
    sectionId: 'A',
    title: 'Executive Dashboard',
    domainKey: 'executive_dashboard',
    dataStatus: 'live',
    questions: [
      'How is our surgery center performing today?',
      'How did we perform this month?',
      'Give me a complete overview of our facility.',
      'What are our most important management KPIs?',
      'Which KPIs are below target?',
      'What are our five biggest operational problems?',
      'Where are we performing better than last month?',
      'What are the biggest risks facing our surgery center?',
      'Which departments require management attention?',
      'Give me a five-minute executive briefing.'
    ]
  },
  {
    id: 2,
    sectionId: 'A',
    title: 'Business Growth & Strategy',
    domainKey: 'growth_strategy',
    dataStatus: 'live',
    questions: [
      'How much has our surgical volume grown this year?',
      'How much has our net revenue grown?',
      'What is driving our revenue growth?',
      'Which specialties are contributing most to growth?',
      'Which specialties have the greatest growth potential?',
      'How dependent are we on our largest surgeons?',
      'How dependent are we on our largest insurance companies?',
      'What are our biggest operational constraints to growth?',
      'Can we increase revenue without adding another operating room?',
      'What should our management team prioritize over the next 90 days?'
    ]
  },
  {
    id: 3,
    sectionId: 'A',
    title: 'Management Targets & Benchmarking',
    domainKey: 'targets_benchmarking',
    dataStatus: 'live',
    questions: [
      'Are we meeting our monthly case-volume target?',
      'Are we meeting our monthly revenue target?',
      'Are we meeting our profitability target?',
      'Are we meeting our OR utilization target?',
      'How does our turnover time compare with our benchmark?',
      'How does our labor cost compare with our budget?',
      'How does our denial rate compare with our target?',
      'Which metrics have deteriorated over the last three months?',
      'What verified industry benchmarks are available for our facility?',
      'How large is the gap between our current performance and management targets?'
    ]
  },

  // B. Surgical Operations & Scheduling
  {
    id: 4,
    sectionId: 'B',
    title: 'Surgical Case Logs',
    domainKey: 'surgical_case_logs',
    dataStatus: 'live',
    questions: [
      'How many surgeries were performed today?',
      'How many surgeries were completed this month?',
      'How many surgeries have been completed this year?',
      'How many surgeries are currently scheduled?',
      'How many surgeries were rescheduled?',
      'How many surgeries were cancelled?',
      'What is our average daily surgical volume?',
      'Which month had the highest surgical volume?',
      'Which procedures are most frequently performed?',
      'Show me the case-volume comparison by month, specialty and surgeon.'
    ]
  },
  {
    id: 5,
    sectionId: 'B',
    title: 'Patient Intake & Surgical Readiness',
    domainKey: 'patient_readiness',
    dataStatus: 'partial',
    note: 'Uses live surgery scheduling & clearance flags; missing consent/auth fields depend on SIS tracker capture.',
    questions: [
      'How many upcoming cases have completed registration?',
      'Which scheduled cases are missing insurance verification?',
      'Which cases require prior authorization?',
      'Which cases have outstanding authorization requests?',
      'Which cases are missing required consent records?',
      'Which cases have incomplete preoperative documentation?',
      'Which cases are waiting for clinical clearance?',
      'Which upcoming cases have incomplete patient financial arrangements?',
      'Which cases are not yet administratively ready for tomorrow?',
      'Give me a preoperative readiness exception report.'
    ]
  },
  {
    id: 6,
    sectionId: 'B',
    title: 'OR Scheduling',
    domainKey: 'or_scheduling',
    dataStatus: 'live',
    questions: [
      "Show me today's complete surgical schedule.",
      'What is scheduled for tomorrow?',
      'Which surgeons are operating next week?',
      'Which rooms are available on Friday?',
      'When is the next available two-hour surgical slot?',
      'Are any operating rooms double-booked?',
      'Are any surgeons scheduled in multiple rooms simultaneously?',
      "Do tomorrow's procedures have the required staffing and equipment?",
      'Which scheduled procedures are at risk of overtime?',
      "Show me the expected financial value of next week's schedule."
    ]
  },
  {
    id: 7,
    sectionId: 'B',
    title: 'Scheduling Optimization',
    domainKey: 'scheduling_optimization',
    dataStatus: 'live',
    questions: [
      'Can we accommodate five additional cases next week?',
      'Can we improve our current schedule without adding staff?',
      'Which cases could be moved to reduce overtime?',
      'Which available slots match our current case requests?',
      'Which unused gaps could accommodate another procedure?',
      'Can we consolidate suitable cases into fewer staffed rooms?',
      'What is the estimated benefit of optimizing the schedule?',
      'Which constraints prevent us from adding more cases?',
      'Compare the existing schedule with an optimized schedule.',
      'Generate a proposed optimized schedule for administrator review.'
    ]
  },
  {
    id: 8,
    sectionId: 'B',
    title: 'Cancellations & Recoverable Cases',
    domainKey: 'cancellations',
    dataStatus: 'live',
    questions: [
      'What is our cancellation rate?',
      'What are the most common cancellation reasons?',
      'Which cancellations occurred on the day of surgery?',
      'Which cancelled cases have not been rescheduled?',
      'How much scheduled revenue was associated with cancellations?',
      'How much contribution margin was potentially lost?',
      'Which cancelled slots were successfully refilled?',
      'Which surgeons have unusually high cancellation rates?',
      'Which cancellation reasons may be preventable?',
      'Show me eligible replacement cases for newly available slots.'
    ]
  },

  // C. OR Capacity & Utilization
  {
    id: 9,
    sectionId: 'C',
    title: 'Facility Operating Room Utilization',
    domainKey: 'or_utilization',
    dataStatus: 'live',
    questions: [
      'What is our overall facility OR utilization?',
      'What was our OR utilization in September, October, November and December?',
      'How many physical operating rooms do we have?',
      'How many operating rooms are operational?',
      'How many operating rooms are staffed today?',
      'How many rooms actually performed surgery today?',
      'How many total staffed hours were available this month?',
      'How many staffed hours were occupied by surgery?',
      'Which operating rooms were staffed but unused?',
      'What is the difference between physical capacity, staffed capacity and actual utilization?'
    ]
  },
  {
    id: 10,
    sectionId: 'C',
    title: 'Block Management',
    domainKey: 'block_management',
    dataStatus: 'live',
    questions: [
      'How many surgeon blocks do we have per week?',
      'How many allocated block hours do we have this month?',
      'What is our overall block utilization?',
      'What is our adjusted block utilization?',
      'How many reserved hours remained unused?',
      'How many block hours were released?',
      'Which surgeons released their blocks on time?',
      'Which block-holding surgeons have low utilization?',
      'Which surgeons should be considered for block allocation review?',
      'How much additional surgical capacity could be created through approved block reallocation?'
    ]
  },
  {
    id: 11,
    sectionId: 'C',
    title: 'Non-Block Surgical Activity',
    domainKey: 'non_block_activity',
    dataStatus: 'live',
    questions: [
      'How many surgeons operate without allocated blocks?',
      'How many surgeries were performed during open scheduling time?',
      'How many surgical hours occurred outside assigned blocks?',
      'What is our non-block utilization?',
      'How much net revenue was generated by non-block cases?',
      'How much contribution margin was generated by non-block cases?',
      'Which non-block surgeons have consistently high surgical demand?',
      'How much released block time was successfully refilled?',
      'Why does a surgeon with completed cases have N/A block utilization?',
      'How does non-block surgery contribute to overall facility utilization?'
    ]
  },
  {
    id: 12,
    sectionId: 'C',
    title: 'Turnover & Surgical Delays',
    domainKey: 'turnover_delays',
    dataStatus: 'live',
    questions: [
      'What is our average turnover time?',
      'Which room has the fastest turnover?',
      'Which procedures have the longest turnover?',
      'What is our first-case on-time start rate?',
      'What are the most common delay reasons?',
      'How many hours were lost to excessive turnover?',
      'How much overtime resulted from surgical delays?',
      'How much time could we recover by reducing turnover by 10 minutes?',
      'How many additional cases could fit into the recovered time?',
      'Which operational changes could improve surgical efficiency?'
    ]
  },
  {
    id: 13,
    sectionId: 'C',
    title: 'Duration Prediction & Booking Accuracy',
    domainKey: 'duration_prediction',
    dataStatus: 'live',
    questions: [
      'What is the average actual duration of each procedure?',
      'How accurate are our scheduled surgical durations?',
      'Which procedures commonly exceed scheduled time?',
      'Which surgeons systematically underestimate case duration?',
      'Which surgeons consistently overestimate case duration?',
      'What is the predicted duration of this upcoming case?',
      'What are the P50, P75 and P90 duration estimates?',
      'How much historical data supports this prediction?',
      'Which duration estimates have insufficient historical evidence?',
      'What scheduling adjustments could reduce duration-related overtime?'
    ]
  },
  {
    id: 14,
    sectionId: 'C',
    title: 'Capacity Expansion',
    domainKey: 'capacity_expansion',
    dataStatus: 'live',
    questions: [
      'How much unused staffed capacity do we have?',
      'How much of that capacity is realistically recoverable?',
      'How many additional cases can our existing ORs accommodate?',
      'What additional staffing would be required to increase capacity?',
      'How much physical capacity is currently unstaffed?',
      'When would demand justify activating an additional operating room?',
      'Can we accommodate additional surgeons without physical expansion?',
      'What contribution margin could additional eligible cases generate?',
      'What operational constraints limit our capacity expansion?',
      'Compare the economics of improving utilization versus adding staffed operating hours.'
    ]
  },

  // D. Providers & Clinical Workforce
  {
    id: 15,
    sectionId: 'D',
    title: 'Surgeon Intelligence',
    domainKey: 'surgeon_intelligence',
    dataStatus: 'live',
    questions: [
      'Who are our highest-volume surgeons?',
      'Which surgeons generate the most net facility revenue?',
      'Which surgeons have growing surgical activity?',
      'Which surgeons have declining surgical activity?',
      'Which active surgeons have no cases this month?',
      'Which surgeons have the highest cancellation rates?',
      'Which surgeons consistently exceed booking estimates?',
      'Which surgeons make best use of their allocated blocks?',
      'Which surgeons are contributing most to specialty growth?',
      'Give me a complete performance summary for a selected surgeon.'
    ]
  },
  {
    id: 16,
    sectionId: 'D',
    title: 'Surgeon Financial Scorecards',
    domainKey: 'surgeon_scorecards',
    dataStatus: 'live',
    questions: [
      "What is each surgeon's net facility revenue?",
      "What is each surgeon's average revenue per case?",
      "What is each surgeon's contribution margin?",
      'Which surgeon generates the highest contribution per OR hour?',
      "What are each surgeon's direct case costs?",
      'How do surgeon costs compare for similar procedures?',
      'Which surgeons have high revenue but relatively low contribution margins?',
      'How much revenue concentration exists among our top five surgeons?',
      'What is the financial impact if a major surgeon leaves?',
      'Compare two surgeons after accounting for procedure and payer mix.'
    ]
  },
  {
    id: 17,
    sectionId: 'D',
    title: 'Surgeon Recruitment & Credentialing',
    domainKey: 'surgeon_credentialing',
    dataStatus: 'partial',
    note: 'Live surgeon roster & capacity are available; document/expiration dates require credentialing records.',
    questions: [
      'How many surgeons are currently credentialed?',
      'Which surgeons are undergoing credentialing?',
      'Which surgeons have expiring credentials?',
      'Which required credentialing documents are missing?',
      'Which surgeons have restrictions affecting scheduling?',
      'What is the projected volume from newly recruited surgeons?',
      'How much capacity is available for new surgeons?',
      'What is the estimated revenue opportunity associated with new surgeons?',
      'Which specialties could accommodate additional providers?',
      'Which credentialing and onboarding items require management attention?'
    ]
  },
  {
    id: 18,
    sectionId: 'D',
    title: 'Staff & Clinical Workforce',
    domainKey: 'staff_workforce',
    dataStatus: 'partial',
    note: 'Live staff directory & labor cost/case are available; shift schedules/credentials require workforce feed.',
    questions: [
      'How many staff members are scheduled today?',
      "Do we have sufficient clinical staff for tomorrow's surgeries?",
      'Which staffed rooms require additional coverage?',
      'Which rooms are unavailable because of staffing constraints?',
      'How much overtime was recorded this month?',
      'What is our labor cost per surgical case?',
      'What is our labor cost per occupied OR hour?',
      'Which days have staffing shortages or excess capacity?',
      'Are any required staff credentials approaching expiration?',
      'What staffing plan would support our forecasted surgical growth?'
    ]
  },

  // E. Financial Intelligence & AI CFO
  {
    id: 19,
    sectionId: 'E',
    title: 'Financial Performance',
    domainKey: 'financial_performance',
    dataStatus: 'live',
    questions: [
      'What is our total net revenue this month?',
      'What are our gross billed charges?',
      'What are our total contractual adjustments?',
      'What is our total operating expense?',
      'What is our net operating income?',
      'What is our EBITDA?',
      'What is our operating profit margin?',
      'What is our total contribution margin?',
      'How profitable was each month this year?',
      'Give me a complete profit and loss analysis.'
    ]
  },
  {
    id: 20,
    sectionId: 'E',
    title: 'Case-Level Economics',
    domainKey: 'case_economics',
    dataStatus: 'live',
    questions: [
      'What is our weighted average net revenue per case?',
      'What is our average direct variable cost per case?',
      'What is our average contribution margin per case?',
      'What is our average contribution margin percentage?',
      'What is our net revenue per occupied OR hour?',
      'What is our contribution margin per occupied OR hour?',
      'Which individual cases generated negative contribution?',
      'Which procedures have the highest direct case costs?',
      'What is the complete financial breakdown of a selected case?',
      'Which case-level financial records are incomplete?'
    ]
  },
  {
    id: 21,
    sectionId: 'E',
    title: 'Insurance, Cosmetic & Specialty Case Mix',
    domainKey: 'case_mix',
    dataStatus: 'live',
    questions: [
      'What percentage of our cases are insurance versus self-pay?',
      'What is our average net reimbursement for insurance cases?',
      'What is our average net revenue for cosmetic cases?',
      'What is our average contribution margin for complex insurance cases?',
      'What is our average contribution margin for routine insurance cases?',
      'What is our average contribution margin for cosmetic cases?',
      'Which specialties generate the highest contribution margin per OR hour?',
      'How has our case mix changed compared with last year?',
      'How has the changing case mix affected our average revenue per case?',
      'Why does a high-revenue surgery sometimes generate a lower contribution margin?'
    ]
  },
  {
    id: 22,
    sectionId: 'E',
    title: 'Cost Management',
    domainKey: 'cost_management',
    dataStatus: 'live',
    questions: [
      'What are our fixed operating expenses?',
      'What are our variable operating expenses?',
      'How much are we spending on salaries and benefits?',
      'How much are we spending on implants and supplies?',
      'How much are we spending on equipment and maintenance?',
      'Which expenses have increased most this year?',
      'Which costs exceed our approved budget?',
      'What are our largest cost drivers by specialty?',
      'What is our estimated cost of unused staffed operating time?',
      'Where can management investigate cost savings without compromising patient care?'
    ]
  },
  {
    id: 23,
    sectionId: 'E',
    title: 'Cash Flow & Accounting',
    domainKey: 'cash_flow',
    dataStatus: 'partial',
    note: 'Live case payments & expected cash flow are available; bank deposit reconciliation requires bank/GL feed.',
    questions: [
      'What is our verified cash balance?',
      'How much cash was received this month?',
      'What are our expected cash inflows over the next 30 days?',
      'What are our expected cash outflows over the next 30 days?',
      'What is our monthly cash burn?',
      'How many months of cash runway do we have?',
      'How much revenue has been recognized but not collected?',
      'Are our ledger payments reconciled with bank deposits?',
      'What material financial reconciliation discrepancies remain unresolved?',
      'Give me a cash-flow projection for the next 13 weeks.'
    ]
  },
  {
    id: 24,
    sectionId: 'E',
    title: 'Budgeting & Break-Even Analysis',
    domainKey: 'budget_breakeven',
    dataStatus: 'live',
    questions: [
      'What is our annual operating budget?',
      'What is our current budget variance?',
      'Which departments are exceeding their budgets?',
      'What is our monthly break-even revenue?',
      'How many surgical cases are required to break even?',
      'Are we operating above or below break-even?',
      'How much additional contribution margin is needed to cover fixed costs?',
      'How would a change in average reimbursement affect break-even?',
      'How would an increase in payroll affect break-even?',
      'What is our projected year-end budget variance?'
    ]
  },

  // F. Forecasting, Financing & Business Valuation
  {
    id: 25,
    sectionId: 'F',
    title: 'Five-Year Financial Forecasting',
    domainKey: 'five_year_forecast',
    dataStatus: 'partial',
    note: 'Computed dynamically from current live run-rate baselines with explicit growth assumptions.',
    questions: [
      'What is our projected revenue from 2027 through 2031?',
      'What is our projected surgical volume for each year?',
      'What are our projected annual operating expenses?',
      'What is our projected annual contribution margin?',
      'What is our projected annual EBITDA?',
      'What is our projected annual net operating income?',
      'What is our projected average net revenue per case?',
      'What operating room capacity is needed each year?',
      'What staffing expansion is assumed in the forecast?',
      'Explain the assumptions supporting our year-over-year growth.'
    ]
  },
  {
    id: 26,
    sectionId: 'F',
    title: 'What-If Scenario Modeling',
    domainKey: 'what_if_scenarios',
    dataStatus: 'live',
    questions: [
      'What happens if we operate at 53% facility utilization?',
      'What happens if we operate at 60% facility utilization?',
      'What happens if we operate at 65% facility utilization?',
      'What happens if we operate at 72% facility utilization?',
      'How many cases are needed to generate $9.5 million in net revenue?',
      'What happens if our case volume is 20% below forecast?',
      'What happens if our average net revenue per case falls by 10%?',
      'What happens if we add three new surgeons?',
      'What happens if implant costs rise by 10%?',
      'Compare our conservative, base-case and growth forecasts.'
    ]
  },
  {
    id: 27,
    sectionId: 'F',
    title: 'Bank Financing, Debt & Valuation',
    domainKey: 'debt_valuation',
    dataStatus: 'partial',
    note: 'DCF/EBITDA valuation runs off live EBITDA; actual debt balances & covenants require bank financing schedules.',
    questions: [
      'What is our total outstanding debt?',
      'What are our scheduled monthly debt payments?',
      'What is our projected cash flow after debt service?',
      'What is our current debt service coverage ratio?',
      'What is our projected debt service coverage ratio for each forecast year?',
      'Are we meeting our documented bank covenants?',
      'What happens if revenue falls below the bank financing model?',
      'What is the estimated enterprise value under our approved valuation assumptions?',
      'Compare discounted cash-flow valuations using 10% and 15% discount rates.',
      'Prepare a management summary explaining our ability to support the proposed financing.'
    ]
  },

  // G. Revenue Cycle Management
  {
    id: 28,
    sectionId: 'G',
    title: 'Pre-Billing & Charge Capture',
    domainKey: 'pre_billing',
    dataStatus: 'live',
    questions: [
      'How many completed surgeries have not yet been billed?',
      'What is the estimated net value of unbilled cases?',
      'Which cases are waiting for coding completion?',
      'Which cases have missing procedure codes?',
      'Which cases have incomplete charge capture?',
      'Which cases are on documentation hold?',
      'Which cases are missing billable implant information?',
      'Which unbilled cases are approaching filing deadlines?',
      'What is our average time from surgery to billing?',
      'Generate a prioritized pre-billing worklist.'
    ]
  },
  {
    id: 29,
    sectionId: 'G',
    title: 'Claims & Electronic Transactions',
    domainKey: 'claims_837',
    dataStatus: 'partial',
    note: 'Live claims table is queried; clearinghouse 837 acknowledgements require EDI gateway feed.',
    questions: [
      'How many claims were created this month?',
      'How many claims have been submitted?',
      'How many claims are waiting for submission?',
      'How many submitted claims were accepted?',
      'How many claims were rejected by the clearinghouse?',
      'Which 837 transactions have unresolved errors?',
      'Which submitted claims have not received an acknowledgement?',
      'What is our clean claim rate?',
      'Which claims require correction and resubmission?',
      'Give me a complete claims submission status report.'
    ]
  },
  {
    id: 30,
    sectionId: 'G',
    title: 'Payments & Remittance Reconciliation',
    domainKey: 'payments_835',
    dataStatus: 'partial',
    note: 'Live insurance/patient payments are reported; 835 ERA & bank deposit matching require EDI/bank feed.',
    questions: [
      'How much did insurance companies pay this month?',
      'How much did patients pay this month?',
      'Which remittance files have not been processed?',
      'How much payment remains unapplied?',
      'Which payments have not been matched to claims?',
      'Which 835 remittance records contain exceptions?',
      'Which posted payments differ from the expected reimbursement?',
      'How much was recorded in refunds or recoupments?',
      'What discrepancies exist between remittances and bank deposits?',
      'Give me a complete payment reconciliation report.'
    ]
  },
  {
    id: 31,
    sectionId: 'G',
    title: 'Denials & Appeals',
    domainKey: 'denials_appeals',
    dataStatus: 'partial',
    note: 'Denial counts come from live claims/cases; appeal overturns require 835 remittance history.',
    questions: [
      'How many claims have been denied?',
      'What is our denial rate?',
      'What is the financial exposure from denied claims?',
      'What are our most common denial reasons?',
      'Which payers have the highest denial rates?',
      'Which denied claims have the highest estimated recovery potential?',
      'Which appeals are approaching their deadlines?',
      'What is our appeal success rate?',
      'How much denied revenue has actually been recovered?',
      'Generate a prioritized denial and appeal worklist.'
    ]
  },
  {
    id: 32,
    sectionId: 'G',
    title: 'Accounts Receivable & Patient Collections',
    domainKey: 'ar_collections',
    dataStatus: 'live',
    questions: [
      'What is our total accounts receivable balance?',
      'What is our outstanding insurance receivable balance?',
      'What is our outstanding patient receivable balance?',
      'Show me our accounts receivable aging.',
      'How much is outstanding beyond 90 days?',
      'What is our days sales outstanding?',
      'Which payers have the oldest unpaid balances?',
      'How much patient responsibility remains uncollected?',
      'What payment arrangements are overdue?',
      'What are our most urgent collection follow-up opportunities?'
    ]
  },
  {
    id: 33,
    sectionId: 'G',
    title: 'Revenue Leakage & Underpayment Recovery',
    domainKey: 'revenue_leakage',
    dataStatus: 'live',
    questions: [
      'Where is our facility potentially losing revenue?',
      'How much potential contractual underpayment has been identified?',
      'How much revenue leakage comes from unbilled cases?',
      'How much leakage is associated with implant carve-outs?',
      'Which claims were paid below their expected contract rate?',
      'What are the biggest recoverable revenue opportunities?',
      'How much potential leakage is considered unlikely to be recovered?',
      'How much leakage has actually been recovered this year?',
      'Which recovery opportunities are past their assigned deadlines?',
      'Give me a prioritized revenue recovery action plan.'
    ]
  },

  // H. Reimbursement, Contracting & Purchasing
  {
    id: 34,
    sectionId: 'H',
    title: 'Payer Contracts & Fee Schedules',
    domainKey: 'payer_contracts',
    dataStatus: 'live',
    questions: [
      'Which insurance companies are currently contracted?',
      'Which payer contracts are performing best?',
      'Which payer contracts have the lowest effective reimbursement?',
      'Which payers are not complying with their contracted rates?',
      'Which insurance contracts are due for renewal?',
      'What reimbursement changes have occurred under our contracts?',
      "How does each payer's turnaround time compare?",
      'Are applicable implant carve-outs being reimbursed correctly?',
      'Which fee schedules are missing, outdated or incomplete?',
      'What verified financial evidence should we use during contract negotiations?'
    ]
  },
  {
    id: 35,
    sectionId: 'H',
    title: 'CPT Codes & Procedure Economics',
    domainKey: 'cpt_economics',
    dataStatus: 'live',
    questions: [
      'Which CPT codes are performed most frequently?',
      'What is the applicable Medicare ASC rate for a selected CPT code?',
      'What is the contracted payer rate for a selected CPT code?',
      'Which procedures generate the highest net facility reimbursement?',
      'Which procedures generate the highest contribution margin?',
      'Which procedures have high implant costs relative to reimbursement?',
      "How does the same procedure's profitability vary by surgeon?",
      'How does procedure profitability vary by payer?',
      'How do applicable multiple-procedure payment rules affect expected reimbursement?',
      'Which frequently performed procedures require a financial performance review?'
    ]
  },
  {
    id: 36,
    sectionId: 'H',
    title: 'Implants, Inventory, Procurement & Vendor Management',
    domainKey: 'implants_vendors',
    dataStatus: 'partial',
    note: 'Live implant/supply spend per case & surgeon is available; POs/invoice matching require procurement feed.',
    questions: [
      'How much did we spend on implants this month?',
      'Which implants have the highest unit costs?',
      'Which surgeons have unusually high implant costs for comparable procedures?',
      'Which preference cards contain unusually expensive items?',
      'Which suppliers receive the largest share of our spending?',
      'Which purchase orders remain outstanding?',
      'Which vendor invoices exceed contracted prices?',
      'Which invoice records do not match their purchase orders or receipts?',
      'Which inventory items are below their configured reorder levels or approaching expiration?',
      'What verified purchasing and supply-cost reduction opportunities exist?'
    ]
  },

  // I. Clinical Quality, Data Governance & Enterprise Management
  {
    id: 37,
    sectionId: 'I',
    title: 'Clinical Quality & Patient Safety',
    domainKey: 'clinical_quality',
    dataStatus: 'requires_feed',
    note: 'Requires validated clinical outcome records & CMS ASCQR definitions; case logs alone cannot establish outcome rates.',
    questions: [
      'What is our documented unplanned hospital transfer rate?',
      'How many patient safety incidents were recorded?',
      'Which reported clinical incidents remain unresolved?',
      'How many surgical site infections were recorded during the applicable follow-up period?',
      'What are our documented postoperative complication rates?',
      'How many cases have incomplete required surgical safety documentation?',
      'What are our current patient satisfaction results?',
      'Which applicable clinical quality measures have incomplete data?',
      'Are we ready for our required CMS ASC quality reporting submissions?',
      'Give me a clinical quality and patient safety management report.'
    ]
  },
  {
    id: 38,
    sectionId: 'I',
    title: 'Data Quality, SIS Integration & Provenance',
    domainKey: 'data_quality_sis',
    dataStatus: 'live',
    questions: [
      'When was our last successful SIS synchronization?',
      'How many surgical records were successfully imported?',
      'Which import batches failed or require review?',
      'Which surgical records are suspected duplicates?',
      'Which cases have missing or invalid actual OR timestamps?',
      'Which cases are missing critical CPT, payer or cost information?',
      "What is our facility's current Data Quality Index?",
      'Which reports are blocked by insufficient data quality?',
      'Which source records and calculation versions support this particular figure?',
      'Why does a specific ASCANALYST figure differ from the SIS source?'
    ]
  },
  {
    id: 39,
    sectionId: 'I',
    title: 'Enterprise Reporting & Board Management',
    domainKey: 'enterprise_reporting',
    dataStatus: 'live',
    questions: [
      "Generate today's administrator briefing.",
      'Generate the weekly revenue leakage report.',
      'Generate the monthly CFO report.',
      'Generate a surgeon performance scorecard.',
      'Generate the payer performance scorecard.',
      'Generate the CPT economics report.',
      'Generate the OR and surgeon block utilization report.',
      'Generate the denial and accounts receivable report.',
      'Generate the quarterly board reporting package.',
      'Which reports remain in draft, require approval, or have been officially certified?'
    ]
  },
  {
    id: 40,
    sectionId: 'I',
    title: 'System Administration, QA & Customer Governance',
    domainKey: 'system_governance',
    dataStatus: 'partial',
    note: 'Live facility & role context available; backups, restore tests, and UAT gates require admin/DevOps records.',
    questions: [
      'Which users have access to our facility?',
      'What permissions does each user role have?',
      'Which user accounts have outstanding access-review requirements?',
      'Which facility configuration requirements remain incomplete?',
      'Which onboarding and migration reconciliation tasks are outstanding?',
      'Are our latest backups and restore-test results satisfactory?',
      'Are there any unresolved security or operational incidents?',
      'Which automated tests, UAT activities and production release gates remain incomplete?',
      'What changes have recently been made to our system and calculated metrics?',
      'What documented ROI and realized operational improvements has our facility achieved using the platform?'
    ]
  }
];

export const ALL_VOICE_COMMANDS_FLAT = VOICE_COMMAND_CATEGORIES.flatMap((cat) =>
  cat.questions.map((question, idx) => ({
    id: `${cat.id}.${idx + 1}`,
    sectionId: cat.sectionId,
    categoryId: cat.id,
    categoryTitle: cat.title,
    domainKey: cat.domainKey,
    dataStatus: cat.dataStatus,
    note: cat.note || '',
    question
  }))
);

export const VOICE_COMMANDS_STATS = {
  sections: VOICE_COMMAND_SECTIONS.length,
  categories: VOICE_COMMAND_CATEGORIES.length,
  questions: ALL_VOICE_COMMANDS_FLAT.length,
  liveCategories: VOICE_COMMAND_CATEGORIES.filter((c) => c.dataStatus === 'live').length,
  partialCategories: VOICE_COMMAND_CATEGORIES.filter((c) => c.dataStatus === 'partial').length,
  requiresFeedCategories: VOICE_COMMAND_CATEGORIES.filter((c) => c.dataStatus === 'requires_feed').length
};
