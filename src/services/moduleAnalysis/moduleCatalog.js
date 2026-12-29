import { EXCLUDED_UTILITY_TABS } from './analysisHelpers.js';

/**
 * Canonical registry of all operational & analytical modules in src/App.jsx.
 * Maps activeTab IDs to human titles, domain categories, and workflow guides.
 */

export const MODULE_CATALOG = {
  // Dashboard & Core Analytics
  dashboard: {
    id: 'dashboard',
    title: 'ASC Command Center',
    domain: 'Executive Command',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Facility-wide surgical throughput, OR efficiency, contribution margin, and operational leakage pulse.',
    howItWorks: [
      'Aggregates live surgical cases, room utilization, turnover latency, and net contribution margin across the active facility.',
      'Highlights immediate financial leakage from cancelled cases, overtime runs, and high-variance supply spend.',
      'Routes executive anomalies directly to Scheduling, Supply Chain, and Revenue Cycle remediation workflows.'
    ]
  },
  overview: {
    id: 'overview',
    title: 'Executive Summary',
    domain: 'Executive Command',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Strategic cross-pillar summary of volume, margin realization, payer yield, and capacity headroom.',
    howItWorks: [
      'Synthesizes monthly case volume, average case contribution margin, and OR hour productivity.',
      'Compares realized operational KPIs against ASC top-quartile targets (75% OR util, <20m turnover, >42% contrib. margin).',
      'Surfaces top strategic priorities for Medical Executive Committee (MEC) and CFO review.'
    ]
  },
  business_analysis: {
    id: 'business_analysis',
    title: 'Full Business Analysis',
    domain: 'Executive Command',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Room-by-room bottleneck diagnosis, margin concentration, and operational leverage modeling.',
    howItWorks: [
      'Evaluates revenue, direct costs, turnover drag, and prime-time utilization across every operating suite.',
      'Identifies negative-margin CPT procedures and surgeon-level cost variance drivers.',
      'Generates prioritized improvement levers ranked by annualized EBITDA impact.'
    ]
  },
  voice_commands: {
    id: 'voice_commands',
    title: 'Assistant SHA Voice Commands',
    domain: 'Executive Command',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Searchable catalogue of 400 executive, operational, financial, RCM, and governance voice commands.',
    howItWorks: [
      'Organizes verified Zero-PHI questions across nine ASC business domains with live/partial/feed status tags.',
      'Lets administrators and CFOs launch any command directly into Assistant SHA with one click.',
      'Documents honestly where external clinical, ERA, or bank feeds are required.'
    ]
  },
  targets_governance: {
    id: 'targets_governance',
    title: 'Targets & Quality Hub',
    domain: 'Executive Command',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Configured facility targets, CMS ASCQR clinical quality inputs, debt/DSCR assumptions, and governance tracking.',
    howItWorks: [
      'Captures approved monthly volume, revenue, OR utilization, turnover, EBITDA, and denial targets.',
      'Stores validated clinical quality and debt-service parameters separately from raw case logs.',
      'Feeds Assistant SHA and Executive Overview benchmarks deterministically with no fabricated defaults.'
    ]
  },
  module_summary: {
    id: 'module_summary',
    title: 'Module Action Summary',
    domain: 'Executive Command',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Plain-English summary of each module showing what to change right now, why it matters, and optimization impact.',
    howItWorks: [
      'Translates operational, scheduling, workforce, financial, billing, and supply signals into prioritized next actions.',
      'Separates Do First, Do Soon, and Monitor items with estimated dollar and OR-time impact.',
      'Routes administrators directly to the exact screen needed to execute each recommended improvement.'
    ]
  },

  // Scheduling & OR Capacity (17 modules)
  scheduler: {
    id: 'scheduler',
    title: 'Surgical Case Log',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Surgical case lifecycle tracking, CPT/cost completeness, turnover adherence, and OR calendar coordination.',
    howItWorks: [
      'Tracks every surgical encounter from Scheduled through In-OR, PACU, Completed, and Billed statuses.',
      'Captures procedure duration, turnover minutes, tray/implant costs, and expected reimbursement per case.',
      'Flags cases missing CPT codes, patient links, or pre-bill cost capture before month-end close.'
    ]
  },
  caselog_scheduling: {
    id: 'caselog_scheduling',
    title: 'Case Log Scheduling Optimization',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Historical case-log clustering and multi-room template optimization against target utilization.',
    howItWorks: [
      'Ingests historical case durations, surgeon volumes, and turnover buffers to model optimal OR templates.',
      'Evaluates active OR count and daily staffed minutes against an 80% target utilization benchmark.',
      'Ranks candidate scheduling models by recoverable idle minutes and overtime avoidance.'
    ]
  },
  or_block_schedule: {
    id: 'or_block_schedule',
    title: 'OR Block Schedule',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Calendar-level surgeon block assignments across active OR rooms and open-slot capacity.',
    howItWorks: [
      'Maps surgeon and specialty block allocations across calendar dates and operating suites.',
      'Exposes concentration risk when top block holders under-fill assigned rooms.',
      'Coordinates with Block Releases & Waitlist to fill open calendar slots quickly.'
    ]
  },
  cancellations: {
    id: 'cancellations',
    title: 'Case Cancellations',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Cancellation root-cause tracking, lost contribution margin quantification, and standby backfill readiness.',
    howItWorks: [
      'Tracks cancelled surgeries against total scheduled volume (facility target < 5.0%).',
      'Quantifies forfeited contribution margin and categorizes Medical/Pre-Op, Auth, No-Show, and Admin drivers.',
      'Matches vacant slots against the Proactive Standby Pool by duration fit and contribution margin.'
    ]
  },
  or_model: {
    id: 'or_model',
    title: 'Operating Room Master Model',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Physical OR suite capability matrix, cleanroom/equipment readiness, and standard turnover baselines.',
    howItWorks: [
      'Maintains authoritative room operational status, HVAC cleanroom class, bariatric limits, and specialty rules.',
      'Powers pre-booking Case Fit Simulation to prevent day-of-surgery room/equipment collisions.',
      'Feeds room overhead and standard turnover parameters into utilization and costing engines.'
    ]
  },
  room_staffing: {
    id: 'room_staffing',
    title: 'Room Staffing Windows',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Weekly staffed shift denominators, planned closures, overtime exceptions, and clinical crew coverage.',
    howItWorks: [
      'Defines recurring shift start/end windows per OR to establish accurate utilization denominators.',
      'Adjusts gross staffed hours for planned closures and overtime exceptions.',
      'Links RN, Scrub Tech, and Anesthesia staffing ratios to scheduled room demand.'
    ]
  },
  block_schedule: {
    id: 'block_schedule',
    title: 'Block Schedule Master',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Recurring block ownership rules, staffing containment validation, and auto-release lead-time policies.',
    howItWorks: [
      'Governs recurring surgeon/group/service-line block rules synced with Operating Rooms.',
      'Validates block boundaries against Room Staffing Windows and flags time-slot overlaps.',
      'Enforces statutory auto-release lead times (e.g., 72h–120h) to reclaim unused prime time.'
    ]
  },
  block_releases: {
    id: 'block_releases',
    title: 'Block Releases & Open Pool',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Block surrender compliance, open-pool slot reallocation rate, and clinical downstaffing labor savings.',
    howItWorks: [
      'Logs voluntary and automated block surrenders and scores advance notice compliance.',
      'Measures open-pool re-booking rate across high-margin add-on and waitlist cases.',
      'Quantifies avoided RN/Tech labor costs when unbooked rooms are downstaffed prior to cutoff.'
    ]
  },
  or_utilization: {
    id: 'or_utilization',
    title: 'OR Utilization & Benchmarking',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Gross staffed, prime-time, and turnover-inclusive suite occupancy paired with financial yield per OR hour.',
    howItWorks: [
      'Computes staffed shift hours, in-room patient hours, capped changeover time, and idle room capacity.',
      'Evaluates surgeon block utilization using (Allocated - On-Time Released) denominators.',
      'Ranks rooms and surgeons by Contribution Margin per Staffed Hour.'
    ]
  },
  block_utilization: {
    id: 'block_utilization',
    title: 'Block Utilization & Rightsizing',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Surgeon Block Performance Index (SBPI), abandoned block wastage hours, and MEC rightsizing governance.',
    howItWorks: [
      'Scores blocks across Adjusted Utilization, Release Compliance, and Out-of-Block Absorption.',
      'Prices abandoned, unreleased prime-time hours at facility hourly contribution margin ($1,250/hr baseline).',
      'Produces deterministic Expand, Maintain, Probation, or Downgrade actions for MEC review.'
    ]
  },
  booking_accuracy: {
    id: 'booking_accuracy',
    title: 'Booking Accuracy & Bias',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Scheduled vs. actual duration variance, surgeon bias classification, and CPT median calibration.',
    howItWorks: [
      'Measures the share of cases finishing within ±15 minutes of scheduled duration (target ≥ 75%).',
      'Classifies surgeons as Under-Estimators, Over-Padders, or Calibrated based on Mean Duration Bias.',
      'Calculates downstream cascading delays and overtime labor cost caused by systematic under-booking.'
    ]
  },
  turnover_metrics: {
    id: 'turnover_metrics',
    title: 'Turnover Metrics & Delays',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Wheels-Out to Wheels-In changeover tracking, same-vs-different surgeon benchmarks, and delay attribution.',
    howItWorks: [
      'Tracks turnover minutes between consecutive cases against a 15–20 min ASC target.',
      'Separates sterile processing, anesthesia, cleaning, and late-surgeon turnaround delays.',
      'Converts excess changeover minutes into recoverable add-on case capacity and idle labor cost.'
    ]
  },
  duration_prediction: {
    id: 'duration_prediction',
    title: 'Surgical Duration Prediction',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Percentile duration modeling (P50/P75/P80/P90), sample-size confidence tiers, and overtime risk control.',
    howItWorks: [
      'Computes surgeon-specific and facility-wide duration distributions per CPT code.',
      'Applies hierarchical fallback tiers when surgeon sample sizes are below statistical thresholds.',
      'Recommends P75/P80 booking buffers for high-variance procedures to curb late-afternoon overtime.'
    ]
  },
  recoverable_capacity: {
    id: 'recoverable_capacity',
    title: 'Recoverable Capacity & Yield',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Decomposition of unused OR capacity into backfillable revenue blocks vs. downstaffable labor savings.',
    howItWorks: [
      'Separates contiguous recoverable slots (≥ 90 min) from fragmented stranded idle minutes.',
      'Values backfillable prime-time hours at $1,250/hr margin vs. $175/hr downstaffing savings.',
      'Tracks lead-time SLAs required to convert open capacity before day-of-surgery.'
    ]
  },
  next_best_case: {
    id: 'next_best_case',
    title: 'Next Best Case Matcher',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: '4-pillar waitlist candidate ranking (Readiness 30%, Probability 25%, Financial 25%, Time-Fit 20%).',
    howItWorks: [
      'Screens waitlist candidates through hard clinical safety, auth, and equipment-fit gates.',
      'Scores eligible cases on pre-op clearance, confirmation likelihood, margin yield, and slot fit.',
      'Eliminates manual phone-tree guesswork when sudden cancellations open prime OR blocks.'
    ]
  },
  cp_sat_optimizer: {
    id: 'cp_sat_optimizer',
    title: 'CP-SAT Schedule Optimizer',
    domain: 'Scheduling & OR Capacity',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Constraint-satisfaction OR schedule solver enforcing room disjointness, turnover buffers, and margin yield.',
    howItWorks: [
      'Enforces hard invariants: zero room overlaps, surgeon single-location constraints, and required turnovers.',
      'Optimizes multi-objective daily NOI, prime-time utilization, and overtime minimization.',
      'Compares baseline schedules against solver-optimized room assignments.'
    ]
  },
  or: {
    id: 'or',
    title: 'Operating Room Performance',
    domain: 'Operating Rooms',
    analyzerGroup: 'dashboard_scheduling',
    subtitle: 'Suite-by-suite turnover velocity, leakage hours, overtime exposure, and room contribution mix.',
    howItWorks: [
      'Aggregates per-OR case volume, average turnover minutes, overtime cases, and room leakage hours.',
      'Visualizes root causes of lost operating time across rooms OR 1..N.',
      'Identifies under-utilized rooms ready for block consolidation or backfill.'
    ]
  },

  // Patients, Providers, Clinical, Implants (24 modules)
  patients: {
    id: 'patients',
    title: 'Patient Registry',
    domain: 'Patients & Intake',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Patient demographic completeness, payer coverage verification, and surgical encounter linkage.',
    howItWorks: [
      'Maintains patient master records, MRN identifiers, primary/secondary coverage, and contact data.',
      'Detects missing insurance details or unlinked surgical cases that cause claim rejections.',
      'Supports PHI role masking to protect patient privacy across operational roles.'
    ]
  },
  ot_cost_manage: {
    id: 'ot_cost_manage',
    title: 'Operating Room Costs',
    domain: 'Operating Rooms',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Baseline OR overhead rates, anesthesia/extra CPT expense schedules, and per-minute suite cost drivers.',
    howItWorks: [
      'Configures facility room run-rate costs and procedure-specific extra OT expenses.',
      'Feeds direct overhead and variable clinical labor costs into Case Cost Model & Margin calculations.',
      'Flags CPT procedures missing OT cost rules so contribution margins are not overstated.'
    ]
  },
  surgeons: {
    id: 'surgeons',
    title: 'Surgeon Performance',
    domain: 'Providers & Surgeons',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Surgeon caseloads, procedure duration, turnover efficiency, supply variance, and net contribution margin.',
    howItWorks: [
      'Compares each surgeon’s average procedure duration, turnover time, and direct supply cost against facility peers.',
      'Calculates total revenue, direct clinical cost, net margin, and margin per case.',
      'Drills down into individual surgeon scorecards and preference card economics.'
    ]
  },
  surgeon_management: {
    id: 'surgeon_management',
    title: 'Surgeon Management',
    domain: 'Providers & Surgeons',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Surgeon directory, specialty mix, NPI/credential completeness, and facility block affiliations.',
    howItWorks: [
      'Manages active surgeon profiles, specialties, license/NPI numbers, and facility assignments.',
      'Cross-references surgeon roster against active surgical volume to identify dormant or unlinked providers.',
      'Feeds canonical surgeon identities into scheduling, scorecards, and preference cards.'
    ]
  },
  surgeons_manage: {
    id: 'surgeons_manage',
    title: 'Surgeon Management',
    domain: 'Providers & Surgeons',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Surgeon roster governance, specialty coverage, credential completeness, and volume attribution.',
    howItWorks: [
      'Centralizes surgeon profile CRUD, license tracking, and facility membership.',
      'Ensures every scheduled surgery resolves to a valid canonical surgeon record.',
      'Flags missing NPIs, inactive profiles with open blocks, or unattributed cases.'
    ]
  },
  surgeon_intelligence: {
    id: 'surgeon_intelligence',
    title: 'Surgeon Operational & Financial Intelligence',
    domain: 'Providers & Surgeons',
    analyzerGroup: 'clinical_provider',
    subtitle: '5-pillar physician scoring, margin yield per OR-hour, volume trend alerts, and retention signals.',
    howItWorks: [
      'Scores surgeons across Volume, OR Efficiency, Supply Discipline, Net Margin Yield, and Payer Mix.',
      'Detects outlier cost variance and declining case-volume churn signals early.',
      'Prioritizes physician engagement and preference-card alignment playbooks.'
    ]
  },
  surgeon_financial_scorecard: {
    id: 'surgeon_financial_scorecard',
    title: 'Surgeon Financial Scorecard',
    domain: 'Providers & Surgeons',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Surgeon-level billed charges, expected collections, direct supply/implant costs, and margin per OR-hour.',
    howItWorks: [
      'Decomposes each surgeon’s revenue, direct supply/implant/labor costs, and net contribution margin.',
      'Normalizes profitability by OR-hour to compare fast high-volume vs. complex high-acuity specialties.',
      'Surfaces top-margin growth partners and margin-dilutive procedure mixes.'
    ]
  },
  surgeon_implant_variance: {
    id: 'surgeon_implant_variance',
    title: 'Surgeon Implant Variance',
    domain: 'Providers & Surgeons',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Cross-surgeon device cost dispersion for identical CPT codes, peer median gaps, and sterile waste audit.',
    howItWorks: [
      'Benchmarks per-case implant spend by surgeon within identical CPT procedures against peer medians.',
      'Separates vendor unit-price differentials from extra component usage and opened-not-used waste.',
      'Quantifies annual savings from preference card standardization and vendor tier alignment.'
    ]
  },
  staff_manage: {
    id: 'staff_manage',
    title: 'Nurses & Staff Management',
    domain: 'Providers & Surgeons',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Perioperative RN, Scrub Tech, and Anesthesia staffing roster, hourly labor cost, and credential coverage.',
    howItWorks: [
      'Tracks clinical staff roles, pay structures, shift availability, and facility assignments.',
      'Provides labor rate inputs for time-driven surgical case costing and downstaffing savings.',
      'Identifies staffing bottlenecks relative to scheduled OR room demand.'
    ]
  },
  cpt: {
    id: 'cpt',
    title: 'Case Profitability',
    domain: 'Clinical & Coding',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Procedure-level net margin, duration efficiency, supply cost burden, and high/low margin CPT mix.',
    howItWorks: [
      'Aggregates surgical volume, average OR time, reimbursement, and direct supply cost by CPT code.',
      'Classifies CPTs into High, Standard, and Negative-Margin tiers.',
      'Identifies procedures requiring payer carve-outs, supply standardization, or site-of-service review.'
    ]
  },
  cpt_manage: {
    id: 'cpt_manage',
    title: 'CPT Codes Management',
    domain: 'Clinical & Coding',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Master CPT fee schedule, estimated reimbursement, average duration, and baseline expense governance.',
    howItWorks: [
      'Maintains facility CPT master rates, Medicare benchmarks, and standard procedure durations.',
      'Powers automated case pricing, Coding Assistant lookup, and margin forecasting.',
      'Flags active surgical CPT codes missing fee schedule or baseline supply cost entries.'
    ]
  },
  medicare_rates: {
    id: 'medicare_rates',
    title: 'Medicare ASC Rates',
    domain: 'Clinical & Coding',
    analyzerGroup: 'clinical_provider',
    subtitle: 'CMS ASC base rate engine, payment indicators, CBSA wage index adjustments, MPPR, and device-intensive rules.',
    howItWorks: [
      'Applies CMS ASC Addendum AA/BB rates, wage-index splits (50% labor / 50% non-labor), and MPPR 50% discounting.',
      'Calculates device-intensive offset protections for high-implant procedures.',
      'Establishes the authoritative Medicare parity floor for commercial contract negotiations.'
    ]
  },
  supply: {
    id: 'supply',
    title: 'Supply Chain & Cost Management',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Preference card variance, implant/disposable cost ratio, and opened-not-used sterile waste reduction.',
    howItWorks: [
      'Compares actual surgical supply and implant consumption against baseline preference cards.',
      'Tracks supply + implant spend as a percentage of net revenue (target < 28–32%).',
      'Pinpoints top cost-overrun categories and SKU consolidation opportunities.'
    ]
  },
  implant_taxonomy: {
    id: 'implant_taxonomy',
    title: 'Implant Category & Component Taxonomy',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Clinical device hierarchy, component roles, FDA/ISO classifications, and construct standardization.',
    howItWorks: [
      'Classifies surgical hardware into standardized clinical categories and functional component roles.',
      'Enables apples-to-apples pricing comparisons across competing device manufacturers.',
      'Supports automated CPT-to-implant completeness validation.'
    ]
  },
  cpt_implant_matrix: {
    id: 'cpt_implant_matrix',
    title: 'CPT-to-Implant Construct Matrix',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Deterministic mapping of CPT procedures to required/optional implant components and pre-bill rules.',
    howItWorks: [
      'Links each implant-bearing CPT code to expected clinical component sets.',
      'Prevents missing implant charges by flagging completed CPTs lacking matching device billing lines.',
      'Drives preference card template defaults for scheduling and supply staging.'
    ]
  },
  implant_vendors: {
    id: 'implant_vendors',
    title: 'Implant Vendor Master',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Medical device manufacturer & distributor registry, consignment status, and vendor concentration risk.',
    howItWorks: [
      'Centralizes vendor master profiles, EDI/PO identifiers, and GPO/direct contract status.',
      'Tracks spend concentration across primary and backup suppliers.',
      'Supports compliance gating against off-contract vendor usage.'
    ]
  },
  implant_skus: {
    id: 'implant_skus',
    title: 'Implant Product SKU Master',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Manufacturer catalog SKUs, FDA UDI-DI identifiers, unit-of-measure standards, and HCPCS linkage.',
    howItWorks: [
      'Catalogs device SKUs with UDI-DI, clinical category, and billable HCPCS/C-code attributes.',
      'Eliminates duplicate/free-text SKU entries during point-of-use barcode scanning.',
      'Feeds verified item definitions into vendor contracts and preference cards.'
    ]
  },
  vendor_component_mappings: {
    id: 'vendor_component_mappings',
    title: 'Supplier Component Matrix',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Cross-vendor functional equivalency mappings, preferred tier rules, and consignment governance.',
    howItWorks: [
      'Maps vendor SKUs to clinical component roles to surface functionally equivalent lower-cost options.',
      'Tracks facility-preferred vs. restricted vendor tiers.',
      'Supports value-analysis committee (VAC) construct standardization.'
    ]
  },
  facility_vendor_contracts: {
    id: 'facility_vendor_contracts',
    title: 'Facility Vendor Contracts',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Vendor agreement lifecycles, capitated vs. line-item pricing terms, and contract expiration alerts.',
    howItWorks: [
      'Tracks active vendor contract terms, effective/expiration dates, and rebate/tier thresholds.',
      'Alerts materials management before auto-renewals or price-lock expirations.',
      'Links negotiated contract rates directly to invoice price validation.'
    ]
  },
  facility_implant_pricing: {
    id: 'facility_implant_pricing',
    title: 'Implant Pricing & Costs',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Contracted SKU fee schedules, 3-way PO/invoice price variance detection, and true acquisition cost.',
    howItWorks: [
      'Compares vendor invoice unit prices against negotiated facility contract schedules.',
      'Detects off-contract surcharges, unapproved price escalations, and freight leakage.',
      'Updates authoritative implant cost inputs for Case Cost Model accuracy.'
    ]
  },
  surgeon_preference_cards: {
    id: 'surgeon_preference_cards',
    title: 'Surgeon Preference Cards',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'OPEN vs. HOLD staging discipline, baseline supply budgets, and pre-op pick-list accuracy.',
    howItWorks: [
      'Separates mandatory OPEN items from conditional HOLD items to cut opened-not-used sterile waste.',
      'Establishes baseline supply cost per surgeon + CPT combination.',
      'Syncs pick-lists with actual Case Implant Usage to continuously refine card accuracy.'
    ]
  },
  case_implant_usage: {
    id: 'case_implant_usage',
    title: 'Case Implant Usage',
    domain: 'Clinical & Implants',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Encounter-level implant consumption, UDI traceability, quantity balancing, and waste attribution.',
    howItWorks: [
      'Reconciles opened, implanted, wasted, and returned quantities for every case.',
      'Logs lot/serial/UDI numbers for FDA recall readiness and carve-out billing.',
      'Surfaces waste dollars by surgeon, CPT, and item category.'
    ]
  },
  claim_scrubber: {
    id: 'claim_scrubber',
    title: 'Claim Scrubbing & Edits',
    domain: 'Clinical & Coding',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Pre-bill NCCI PTP/MUE edits, modifier validation, and clean-claim first-pass readiness.',
    howItWorks: [
      'Validates CPT combinations, modifiers (50, 59, LT/RT, SG), and diagnosis linkage prior to 837 submission.',
      'Detects missing device C-codes or unbundled procedure pairs that trigger automatic payer denials.',
      'Targets ≥ 97% first-pass clean claim rate.'
    ]
  },
  upload_code_files: {
    id: 'upload_code_files',
    title: 'Upload Code & Fee Files',
    domain: 'Clinical & Coding',
    analyzerGroup: 'clinical_provider',
    subtitle: 'Bulk Excel/CSV ingestion for CPT masters, fee schedules, and staff/payroll detail updates.',
    howItWorks: [
      'Parses standardized Excel/CSV workbooks to bulk-update CPT rates, descriptions, and cost baselines.',
      'Validates duplicate codes, negative fees, and missing durations prior to database upsert.',
      'Maintains fee schedule currency across Medicare and commercial benchmarks.'
    ]
  },

  // Payers, Contracts & CPT/Vendor Economics (8 modules)
  payer: {
    id: 'payer',
    title: 'Payer & Plan Master',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Health plan directory, HIPAA 5010 EDI 837 payer IDs, and facility payer-mix concentration.',
    howItWorks: [
      'Maintains canonical payer entities, plan types (Commercial, Medicare, MA, WC), and EDI routing IDs.',
      'Prevents claim rejections caused by mismatched payer IDs or inactive plan records.',
      'Links payer contracts and expected reimbursement engines to patient coverage.'
    ]
  },
  payer_master: {
    id: 'payer_master',
    title: 'Payer & Plan Master',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Enterprise payer directory, EDI routing governance, and plan-level reimbursement mapping.',
    howItWorks: [
      'Normalizes payer names and Loop 2010BB electronic payer IDs across facilities.',
      'Tracks active vs. out-of-network payer plans and timely filing windows.',
      'Anchors payer intelligence, contract performance, and denial pattern analytics.'
    ]
  },
  payer_intelligence: {
    id: 'payer_intelligence',
    title: 'Payer Intelligence',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Payer portfolio grading (A–F), adjudication velocity, denial friction, and net yield realization.',
    howItWorks: [
      'Grades each payer across Net Yield Realization, Days-to-Pay velocity, First-Pass Denial %, and AR aging.',
      'Exposes high-volume commercial payers generating slow cash or systemic contractual leakage.',
      'Guides payer-mix optimization and pre-authorization tightening.'
    ]
  },
  payer_contract_performance: {
    id: 'payer_contract_performance',
    title: 'Contract Performance',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Contracted vs. actual allowed yield, fee schedule carve-out compliance, and renewal negotiation radar.',
    howItWorks: [
      'Compares 835 actual allowed amounts against expected contract fee schedules (% of Medicare, case rates, carve-outs).',
      'Tracks evergreen auto-renewal notice windows so contracts are renegotiated before lock-in.',
      'Quantifies annual upside from escalator clauses and high-cost implant carve-outs.'
    ]
  },
  cpt_intelligence: {
    id: 'cpt_intelligence',
    title: 'CPT Intelligence',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Procedure-level margin yield per OR-hour, duration variance, Medicare parity, and denial friction.',
    howItWorks: [
      'Evaluates every CPT across contribution margin, OR-hour velocity, duration predictability, and denial rate.',
      'Classifies Star, Cash-Cow, Fixable-Leak, and Margin-Dilutive procedures.',
      'Supports service-line expansion and block allocation decisions.'
    ]
  },
  cpt_economics: {
    id: 'cpt_economics',
    title: 'CPT Economics',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Activity-based CPT unit cost decomposition, break-even volume, and suite hourly productivity.',
    howItWorks: [
      'Breaks down CPT net revenue into implant, disposable, tray, clinical labor, and room overhead components.',
      'Calculates procedure break-even volume and contribution per OR minute.',
      'Identifies CPTs where commercial rate lifts or supply caps are required to stay profitable.'
    ]
  },
  cpt_denial_payment: {
    id: 'cpt_denial_payment',
    title: 'CPT Denial & Payment Performance',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Procedure-specific denial rate, days-to-pay velocity, top CARC codes, and cross-payer payment spread.',
    howItWorks: [
      'Correlates CPT codes with payer-level first-pass denials and medical necessity/prior-auth friction.',
      'Surfaces wide allowed-amount spreads across commercial plans for identical procedures.',
      'Prioritizes pre-bill scrubbing edits and prior-auth checklists by denied dollar exposure.'
    ]
  },
  vendor_cost_comparison: {
    id: 'vendor_cost_comparison',
    title: 'Vendor Cost Comparison',
    domain: 'Payers & Contracts',
    analyzerGroup: 'payer_vendor',
    subtitle: 'Cross-vendor implant price benchmarking, construct cost spreads, and contract compliance savings.',
    howItWorks: [
      'Compares equivalent implant constructs across Stryker, Zimmer, DePuy, Arthrex, Medtronic, and Smith+Nephew.',
      'Calculates exact unit-price spread between lowest contracted tier and current physician preference.',
      'Quantifies immediate annualized savings from capitated construct pricing or dual-source switching.'
    ]
  },

  // CFO Financials, Cost Accounting & Forecasting (17 modules)
  financial: {
    id: 'financial',
    title: 'Financial Performance',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Facility revenue, direct clinical costs, EBITDA margin, and case profitability distribution.',
    howItWorks: [
      'Consolidates gross/expected revenue, supply/implant/labor/room expenses, and operating EBITDA.',
      'Tracks contribution margin % against ASC targets (>40–45%) and monitors negative-margin outliers.',
      'Links financial trends to OR utilization and payer mix shifts.'
    ]
  },
  financial_dictionary: {
    id: 'financial_dictionary',
    title: 'Financial Data Dictionary',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Standardized ASC financial formulas, gross-to-net rules, and GAAP reconciliation governance.',
    howItWorks: [
      'Defines authoritative formulas for Net Patient Revenue, Contribution Margin, EBITDA, DSO, and Cost/OR-Hr.',
      'Prevents cross-module calculation drift between clinical, scheduling, and CFO reports.',
      'Enforces single-source-of-truth metric governance.'
    ]
  },
  case_ledger: {
    id: 'case_ledger',
    title: 'Case Financial Ledger',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Event-sourced per-case financial journal, double-entry balancing, and margin reconciliation.',
    howItWorks: [
      'Records immutable revenue, adjustment, supply, implant, labor, and overhead journal entries per case.',
      'Verifies ledger completeness and zero-variance tie-out to the General Ledger.',
      'Highlights unposted or unbalanced surgical encounters prior to period close.'
    ]
  },
  case_cost_model: {
    id: 'case_cost_model',
    title: 'Case Cost Model',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: '8-category activity-based surgical cost accounting (implants, supplies, trays, drugs, labor, room, overhead).',
    howItWorks: [
      'Applies time-driven clinical labor and room run-rates alongside actual implant/supply/tray costs.',
      'Identifies cases relying on default estimates vs. verified actual invoice/PO costs.',
      'Surfaces top cost-driver categories eroding procedural contribution margins.'
    ]
  },
  facility_financial_settings: {
    id: 'facility_financial_settings',
    title: 'Facility Financial Settings',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Effective-dated clinical wage matrix, OR run-rate overhead, and indirect cost allocation baselines.',
    howItWorks: [
      'Stores time-effective hourly RN/Tech/Anesthesia rates, room overhead per hour, and sterile tray fees.',
      'Preserves historical closed-period assumptions while applying updated rates to future cases.',
      'Ensures accurate cost-model calibration as labor or lease expenses change.'
    ]
  },
  contribution_margin_engine: {
    id: 'contribution_margin_engine',
    title: 'Contribution Margin Engine',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Per-case contribution margin distribution, negative-margin leak detection, and yield optimization.',
    howItWorks: [
      'Computes Net Revenue minus all direct variable clinical costs per procedure and specialty.',
      'Isolates loss-making cases where implant/supply spend exceeds commercial or Medicare reimbursement.',
      'Quantifies margin lift achievable via payer renegotiation or implant price caps.'
    ]
  },
  contribution_per_or_hour: {
    id: 'contribution_per_or_hour',
    title: 'Contribution Per OR Hour',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'OR time monetization ($/OR-hr), throughput density, and turnover drag on hourly financial yield.',
    howItWorks: [
      'Divides total contribution margin by utilized and staffed OR hours across rooms, surgeons, and CPTs.',
      'Measures how excess turnover minutes reduce effective hourly profitability.',
      'Ranks service lines to guide prime-time block allocation toward highest $/OR-hr yield.'
    ]
  },
  financial_completeness: {
    id: 'financial_completeness',
    title: 'Financial Completeness Score',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Multi-dimensional audit readiness score covering revenue, cost, implant, and remittance linkage.',
    howItWorks: [
      'Scores cases for complete billing, supply/implant costing, labor posting, and 835 payment reconciliation.',
      'Gates CFO and Board financial packages behind minimum trust-score thresholds.',
      'Pinpoints specific missing cost or revenue feeds before monthly close.'
    ]
  },
  calculation_versioning: {
    id: 'calculation_versioning',
    title: 'Calculation Versioning & Freeze',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Closed-period calculation snapshot immutability, restatement tracking, and formula version lineage.',
    howItWorks: [
      'Freezes monthly financial calculation versions so audited historical KPIs never drift silently.',
      'Supports controlled what-if dry runs before promoting rate or cost-model updates.',
      'Maintains full auditability for restatements and board reporting.'
    ]
  },
  management_pnl: {
    id: 'management_pnl',
    title: 'Management P&L (CFO)',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Gross-to-net patient revenue waterfall, direct clinical margins, fixed OpEx, and Operating EBITDA.',
    howItWorks: [
      'Maps operational case revenue and expenses into a GAAP-reconciled ASC Management P&L.',
      'Tracks Gross Charges -> Contractual Adjustments -> Net Revenue -> Direct Margin -> EBITDA.',
      'Validates sub-ledger to GL reconciliation checkpoints across reporting periods.'
    ]
  },
  budget_variance: {
    id: 'budget_variance',
    title: 'Budget vs. Actual (BvA)',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: '3-way variance decomposition across surgical volume, payer rate/mix, and clinical cost inflation.',
    howItWorks: [
      'Compares actual monthly revenue, supply spend, and EBITDA against static and flexible budgets.',
      'Separates favorable/unfavorable variances into Volume, Rate/Payer Mix, and Efficiency drivers.',
      'Assigns CFO mitigation actions for material negative budget variances.'
    ]
  },
  rolling_forecast: {
    id: 'rolling_forecast',
    title: '12-Month Rolling Forecast',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Continuous 12-month case volume, net revenue, and capacity-constrained EBITDA projections.',
    howItWorks: [
      'Blends trailing run-rate, ASC seasonality curves, and scheduled backlog within staffed OR limits.',
      'Detects upcoming capacity ceilings or seasonal volume troughs 3–12 months ahead.',
      'Feeds liquidity and staffing plans into the 13-Week Cash Forecast.'
    ]
  },
  cash_forecast: {
    id: 'cash_forecast',
    title: '13-Week Cash Forecast',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Weekly cash receipts vs. bi-weekly payroll/vendor disbursements, minimum cash buffers, and covenants.',
    howItWorks: [
      'Projects weekly cash collections from billed AR and scheduled cases against payroll and AP schedules.',
      'Monitors DSCR/liquidity covenant headroom and flags tight cash weeks early.',
      'Connects AR collection acceleration directly to near-term cash liquidity.'
    ]
  },
  break_even: {
    id: 'break_even',
    title: 'Break-Even Analysis (CVP)',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Fixed vs. variable cost separation, monthly break-even case threshold, and margin-of-safety ratio.',
    howItWorks: [
      'Calculates monthly fixed facility/staffing overhead divided by average contribution margin per case.',
      'Measures current case run-rate vs. break-even volume and target EBITDA thresholds.',
      'Identifies specialties that shorten time-to-breakeven each month.'
    ]
  },
  scenario_modeling: {
    id: 'scenario_modeling',
    title: 'Scenario Modeling (CFO)',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Multi-variable stress testing for payer rate compression, implant inflation, and room expansion.',
    howItWorks: [
      'Simulates simultaneous shocks to payer reimbursement, implant/labor costs, and OR capacity.',
      'Evaluates downside EBITDA resilience and break-even sensitivity before capital commitments.',
      'Quantifies mitigating actions required to offset reimbursement headwinds.'
    ]
  },
  board_reporting: {
    id: 'board_reporting',
    title: 'Board Reporting (CFO)',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Executive board packet synthesizing margin, growth, liquidity covenants, and CapEx readiness.',
    howItWorks: [
      'Compiles verified P&L, surgeon/payer concentration, and capacity expansion KPIs for board governance.',
      'Cross-checks covenant compliance and financial completeness trust gates.',
      'Surfaces top strategic risks and capital allocation recommendations.'
    ]
  },
  roi_value_report: {
    id: 'roi_value_report',
    title: 'ASC Analyst ROI & Value Report',
    domain: 'CFO & Financials',
    analyzerGroup: 'cfo_financial',
    subtitle: 'Verified platform ROI across revenue recovery, supply savings, capacity backfill, and labor avoidance.',
    howItWorks: [
      'Reconciles realized financial uplift across 4 value pillars against platform subscription and intervention effort.',
      'Separates verified bank-posted recoveries from projected pipeline opportunities.',
      'Quantifies payback period and net ROI multiple.'
    ]
  },

  // RCM & Revenue Leakage (23 modules)
  claims_model: {
    id: 'claims_model',
    title: 'Claims Management & Lifecycle',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'End-to-end UB-04/CMS-1500 claim pipeline from coding readiness through clearinghouse adjudication.',
    howItWorks: [
      'Tracks every billable surgical case across Draft, Scrubbed, Submitted, Pending, Paid, and Denied states.',
      'Highlights unbilled completed cases and claims stalled in clearinghouse rejection queues.',
      'Monitors clean-claim pass rate and charge-to-bill lag days.'
    ]
  },
  edi_837_ingestion: {
    id: 'edi_837_ingestion',
    title: '837 Ingestion & Case Matching',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'ANSI X12 837I/P claim file parsing, WEDI SNIP validation, and deterministic surgical case matching.',
    howItWorks: [
      'Parses outbound 837 claim batches and matches claim lines to surgical cases and CPT codes.',
      'Flags orphan claims, mismatched CPT units, or WEDI SNIP edit failures before payer rejection.',
      'Ensures 100% of completed surgeries generate a tracked claim.'
    ]
  },
  edi_835_remittance: {
    id: 'edi_835_remittance',
    title: '835 Remittance & Adjudication',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Electronic remittance advice (ERA) parsing, CLP adjudication balancing, and auto-posting coverage.',
    howItWorks: [
      'Ingests 835 ERA files, balances Billed = Paid + Contractual Adj + Patient Resp + Denied, and posts to AR.',
      'Routes CARC/RARC variances directly to Underpayment and Denial workqueues.',
      'Tracks electronic auto-posting rate vs. manual remittance exceptions.'
    ]
  },
  payment_adjustments: {
    id: 'payment_adjustments',
    title: 'Payments & Cash Posting',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Double-entry payment posting, contractual write-off validation, and suspense/refund governance.',
    howItWorks: [
      'Reconciles deposited payer EFT/checks against 835 ERA batches and general ledger cash accounts.',
      'Guards against unauthorized write-offs via segregation-of-duties thresholds.',
      'Clears unapplied cash and suspense balances promptly.'
    ]
  },
  carc_rarc_model: {
    id: 'carc_rarc_model',
    title: 'CARC/RARC Denial Intelligence',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Standardized X12 denial reason normalization, root-cause clustering, and overturn probability scoring.',
    howItWorks: [
      'Maps raw payer CARC/RARC codes into clinical, authorization, coding, and timely-filing root causes.',
      'Identifies high-frequency preventable denial clusters by payer and CPT.',
      'Routes each reason code to tailored appeal templates and upstream prevention fixes.'
    ]
  },
  denials_model: {
    id: 'denials_model',
    title: 'Denials Management & Appeals',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Denied dollar exposure, filing deadline countdowns, recoverability scoring, and appeal ownership.',
    howItWorks: [
      'Aggregates open denials by payer, CARC category, and timely-filing expiration window.',
      'Scores expected recovery value to prevent low-yield effort while protecting high-dollar appeals.',
      'Tracks appeal turnaround SLAs and overturn conversion rates.'
    ]
  },
  appeals_workflow: {
    id: 'appeals_workflow',
    title: 'Appeals & Dispute Workflow',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Multi-tier payer dispute orchestration, operative/contract evidence packets, and settlement tracking.',
    howItWorks: [
      'Compiles operative reports, implant invoices, and contract clauses into structured Level 1/2 appeal packets.',
      'Tracks statutory payer response SLAs and escalates overdue disputes.',
      'Records recovered cash back into the Decision & Recovery Ledger.'
    ]
  },
  patient_balances: {
    id: 'patient_balances',
    title: 'Patient Balances & Collections',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Post-insurance patient responsibility, deductible/coinsurance aging, and installment plan yield.',
    howItWorks: [
      'Separates verified patient responsibility from pending insurance balances.',
      'Segments accounts by 5-tier GAAP aging and propensity-to-pay.',
      'Suppresses statements on accounts with missing secondary COB payers.'
    ]
  },
  ar_aging: {
    id: 'ar_aging',
    title: 'AR Aging & Work Queues',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'GAAP 0–30 / 31–60 / 61–90 / 91–120 / 120+ aging buckets, DSO tracking, and collector prioritization.',
    howItWorks: [
      'Monitors total Accounts Receivable across DOS and Bill-Date aging schedules.',
      'Highlights >90-day AR concentration and approaching payer timely-filing cliffs.',
      'Routes aged claims to billing specialists by recoverable balance.'
    ]
  },
  reconciliation_engine: {
    id: 'reconciliation_engine',
    title: 'Claim & Payment Reconciliation',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: '4-way matching across Surgical Case -> 837 Claim -> 835 Remittance -> Bank Deposit.',
    howItWorks: [
      'Verifies mathematical conservation across billed charges, allowed amounts, adjustments, and cash posted.',
      'Flags unmatched cases, partial payments, and silent payer underpayments.',
      'Ensures zero untracked revenue drops between OR logs and bank deposits.'
    ]
  },
  revenue_leakage: {
    id: 'revenue_leakage',
    title: 'Master Revenue Leakage Engine',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Cross-pipeline leakage detection unifying unbilled cases, missing charges, underpayments, and carve-outs.',
    howItWorks: [
      'Scans all completed surgeries, claims, implants, and remittances for uncaptured revenue.',
      'Categorizes leakage by root cause and expected net cash recovery.',
      'Ranks recovery actions in the unified Recoverable Revenue Workqueue.'
    ]
  },
  unbilled_cases: {
    id: 'unbilled_cases',
    title: 'Unbilled Case Detection',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Completed surgeries lacking submitted 837 claims, coding holds, and days-since-DOS aging.',
    howItWorks: [
      'Cross-references completed OR cases against billed claims to find unbilled revenue.',
      'Diagnoses coding, missing op-note, or authorization holds delaying submission.',
      'Prioritizes aged unbilled cases approaching payer filing deadlines.'
    ]
  },
  missing_charges: {
    id: 'missing_charges',
    title: 'Missing Charge Detection',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Audit of operative logs and implant consumption against billed CPT/HCPCS claim lines.',
    howItWorks: [
      'Compares documented procedures, bilateral modifiers, and Case Implant Usage against submitted claims.',
      'Flags unbilled implants, omitted secondary procedures, and missing C-codes.',
      'Generates corrected claim (837 frequency code 7) recommendations.'
    ]
  },
  underpayments: {
    id: 'underpayments',
    title: 'Underpayment Detection',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Contractual allowed-fee variance detection, MPPR miscalculations, and short-paid claim recovery.',
    howItWorks: [
      'Re-prices 835 paid claims against active payer contracts and Medicare ASC rules.',
      'Isolates systematic payer short-pays, wrong MPPR discounts, and ignored escalators.',
      'Routes validated underpayments to payer dispute packets.'
    ]
  },
  variance_validation: {
    id: 'variance_validation',
    title: 'Payment Variance Validation',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Line-item adjudication audit proving true recoverable payer variance vs. valid contractual write-offs.',
    howItWorks: [
      'Validates contract effective dates, modifier rules, and sequestration adjustments before dispute filing.',
      'Filters out false-positive variances so billing teams only appeal legally recoverable dollars.',
      'Attaches contract-clause citations to each validated variance.'
    ]
  },
  recovery_cases: {
    id: 'recovery_cases',
    title: 'Recovery Evidence & Timeline',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'End-to-end evidence assembly, payer submission timestamps, and cash recovery closure.',
    howItWorks: [
      'Tracks each recovery case from detection through evidence assembly, approval, submission, and 835 settlement.',
      'Maintains immutable timeline provenance and SLA compliance alerts.',
      'Reconciles realized recovered cash against initial variance estimates.'
    ]
  },
  payer_patterns: {
    id: 'payer_patterns',
    title: 'Payer Underpayment Patterns',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Systemic payer-CPT underpayment clustering and batch dispute mobilization.',
    howItWorks: [
      'Detects recurring underpayment signatures across multiple claims for the same payer and CPT.',
      'Bundles affected claims into high-leverage batch payer escalation packages.',
      'Drives structural fee-schedule table updates at the payer.'
    ]
  },
  denial_prioritization: {
    id: 'denial_prioritization',
    title: 'Denial Prioritization',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Expected-yield ranking combining dollar value, overturn probability, filing deadline, and effort.',
    howItWorks: [
      'Ranks open denials so billing specialists work highest net-expected-value appeals first.',
      'Flags urgent <14-day timely-filing expirations automatically.',
      'Balances quick-win administrative corrections against high-dollar clinical appeals.'
    ]
  },
  missing_secondary: {
    id: 'missing_secondary',
    title: 'Missing Secondary Payment',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Coordination of Benefits (COB) leakage detection and Medigap/secondary payer billing recovery.',
    howItWorks: [
      'Identifies claims where primary payer paid and remaining balance was shifted to patient despite active secondary coverage.',
      'Holds erroneous patient statements and triggers secondary 837 COB submission.',
      'Recovers primary coinsurance/deductible balances directly from secondary insurers.'
    ]
  },
  patient_ar_recovery: {
    id: 'patient_ar_recovery',
    title: 'Patient AR Recovery',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Self-pay & post-insurance patient collection prioritization, propensity scoring, and payment plans.',
    howItWorks: [
      'Segments patient balances by propensity-to-pay, age, and balance tier.',
      'Automates digital statement outreach, structured payment plans, and financial assistance screening.',
      'Reduces bad-debt write-offs while improving patient billing transparency.'
    ]
  },
  implant_carveout: {
    id: 'implant_carveout',
    title: 'Implant Carveouts',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Detection of unbilled, zero-paid, or under-reimbursed high-cost surgical implants & device carve-outs.',
    howItWorks: [
      'Cross-audits high-cost Case Implant Usage against commercial contract carve-out thresholds.',
      'Flags zero-paid implant lines and invoice-markup variances on 835 remittances.',
      'Builds invoice-backed carve-out appeal packets to recover high-dollar device spend.'
    ]
  },
  opportunity_priority: {
    id: 'opportunity_priority',
    title: 'Opportunity Priority (ROPS)',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Unified Revenue Opportunity Priority Score ranking all RCM recovery actions across modules.',
    howItWorks: [
      'Normalizes opportunities from unbilled cases, underpayments, denials, carve-outs, and COB into a 0–100 score.',
      'Weights Recoverable Value, Confidence, Overturn Probability, and Deadline Urgency.',
      'Feeds the top-ranked items into the Recoverable Revenue Workqueue.'
    ]
  },
  recovery_workqueue: {
    id: 'recovery_workqueue',
    title: 'Recovery Workqueue',
    domain: 'Revenue Cycle (RCM)',
    analyzerGroup: 'rcm_leakage',
    subtitle: 'Specialist assignment queue, SLA countdown tracking, and closed-loop revenue recovery execution.',
    howItWorks: [
      'Routes prioritized recovery tasks to Coding, Billing, Appeals, and Managed Care owners.',
      'Tracks SLA compliance and prevents high-value items from expiring unworked.',
      'Logs verified cash recovered into the facility ROI ledger.'
    ]
  },

  // AI Center & Decision Governance (18 modules)
  ai_analyst: {
    id: 'ai_analyst',
    title: 'AI Analyst (Tool-Gated)',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Tool-gated conversational analyst grounded in deterministic facility tools with Safe Harbor PHI protection.',
    howItWorks: [
      'Routes natural-language questions to typed, RBAC-governed domain tools rather than free-form guessing.',
      'Enforces zero generative arithmetic and attaches verifiable source citations to numeric claims.',
      'Redacts HIPAA Safe Harbor identifiers before external LLM processing.'
    ]
  },
  ai_tool_gateway: {
    id: 'ai_tool_gateway',
    title: 'AI Tool Gateway',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Typed tool dispatcher, Draft-07 parameter validation, tenant isolation, and circuit-breaker telemetry.',
    howItWorks: [
      'Validates every AI tool invocation against schema contracts, facility tenancy, and role permissions.',
      'Shapes outputs to remove unauthorized PHI and enforces rate/circuit-breaker limits.',
      'Logs immutable cryptographic provenance hashes for each tool execution.'
    ]
  },
  ai_permissions: {
    id: 'ai_permissions',
    title: 'AI Permissions',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Role-based AI privilege boundaries, PHI visibility gating, and mutation intercept controls.',
    howItWorks: [
      'Maps every user role to allowed read/analyze/simulate/mutate AI capabilities.',
      'Blocks unprivileged roles from viewing PHI or invoking financial/scheduling mutations.',
      'Enforces dual-key signoff on consequential operational actions.'
    ]
  },
  ai_tool_definitions: {
    id: 'ai_tool_definitions',
    title: 'AI Tool Definitions',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Formal schema contracts, deterministic read queries, and what-if simulation tool registry.',
    howItWorks: [
      'Registers typed input/output schemas for clinical, scheduling, payer, and financial AI tools.',
      'Prevents arbitrary SQL or hallucinated parameters via strict enum and range validation.',
      'Powers both conversational AI and scenario simulators.'
    ]
  },
  ai_evidence_citations: {
    id: 'ai_evidence_citations',
    title: 'AI Evidence & Citations',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Source record lineage, interactive citation verification, and numeric explainability.',
    howItWorks: [
      'Binds every AI-generated metric to underlying case IDs, payer scorecards, or ledger rows.',
      'Flags uncited claims prior to display in executive briefings.',
      'Allows administrators to drill down from insight directly to source evidence.'
    ]
  },
  ai_hallucination_rules: {
    id: 'ai_hallucination_rules',
    title: 'AI Hallucination Rules',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Deterministic number scrubber, CPT code validator, and structured unknown-data guardrails.',
    howItWorks: [
      'Cross-checks LLM narrative percentages and dollar figures against authoritative tool outputs.',
      'Blocks fabricated CPT codes or ungrounded projections from reaching clinicians or CFOs.',
      'Forces structured refusal when required source data is absent.'
    ]
  },
  ai_human_approval: {
    id: 'ai_human_approval',
    title: 'AI Human Approval',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Human-in-the-Loop (HITL) approval queue, blast-radius preview, and one-click rollback controls.',
    howItWorks: [
      'Intercepts consequential AI recommendations (schedule changes, block downgrades, appeals, write-offs).',
      'Requires designated human signoff with full blast-radius preview before state mutation.',
      'Maintains rollback snapshots and decision audit logs.'
    ]
  },
  ai_voice_architecture: {
    id: 'ai_voice_architecture',
    title: 'AI Voice Architecture',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Hands-free perioperative voice interface, ephemeral token security, and HIPAA audio scrubbing.',
    howItWorks: [
      'Connects real-time voice queries through ephemeral session tokens without exposing static keys.',
      'Supports hands-free OR status and preference-card queries.',
      'Applies transcript de-identification before tool routing.'
    ]
  },
  ai_benchmark_evaluation: {
    id: 'ai_benchmark_evaluation',
    title: 'AI Benchmark & Evaluation',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Golden query evaluation suite, zero-drift arithmetic grading, and hallucination-trap regression tests.',
    howItWorks: [
      'Runs golden operational questions against AI pipelines and grades Accuracy, Citations, and Safety.',
      'Detects numeric drift or unauthorized action proposals automatically before release.',
      'Tracks composite AI trust score over time.'
    ]
  },
  next_best_financial_action: {
    id: 'next_best_financial_action',
    title: 'Next Best Action (NBFA)',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Daily ranked financial action engine combining live operational gaps into highest-ROI next steps.',
    howItWorks: [
      'Aggregates revenue recovery, cost containment, and OR backfill actions into one prioritized list.',
      'Scores each action deterministically by net dollar uplift, confidence, urgency, and effort.',
      'Routes approved actions through human signoff and outcome tracking.'
    ]
  },
  recommendation_priority_model: {
    id: 'recommendation_priority_model',
    title: 'Recommendation Priority Model',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Facility-tunable scoring weights and transparent mathematical trace for action ranking.',
    howItWorks: [
      'Configures facility weights across Financial Impact, Speed-to-Cash, Confidence, and Labor Effort.',
      'Produces deterministic, explainable priority scores for every recommendation.',
      'Prevents opaque black-box ranking biases.'
    ]
  },
  recommendation_evidence: {
    id: 'recommendation_evidence',
    title: 'Recommendation Evidence',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Supporting claim, remittance, contract, and operative-note evidence packages for recommendations.',
    howItWorks: [
      'Links each financial or operational recommendation to verifiable source documents.',
      'Measures evidence completeness before recommendations enter approval queues.',
      'Accelerates CFO and clinical director signoff.'
    ]
  },
  recommendation_approvals: {
    id: 'recommendation_approvals',
    title: 'Human Approval Workflow',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Multi-tier quorum signoffs, anti-self-approval enforcement, and execution gating.',
    howItWorks: [
      'Enforces role-appropriate approval thresholds and prevents creators from self-approving high-value actions.',
      'Tracks pending approval aging so high-ROI actions do not stall.',
      'Logs approval decisions immutably into the Decision Ledger.'
    ]
  },
  decision_ledger: {
    id: 'decision_ledger',
    title: 'Decision Ledger & Outcomes',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Immutable audit ledger linking recommendations -> approvals -> execution -> realized financial value.',
    howItWorks: [
      'Records every approved, rejected, and executed operational decision with timestamps and owners.',
      'Connects executed actions back to actual 835 remittances, invoice savings, or backfilled OR cases.',
      'Eliminates unverified "phantom savings" claims.'
    ]
  },
  recommendation_outcomes: {
    id: 'recommendation_outcomes',
    title: 'Outcome Tracking & Attribution',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Causal attribution modeling comparing realized uplift against counterfactual baseline performance.',
    howItWorks: [
      'Measures post-action margin, utilization, or recovery lift relative to historical baseline.',
      'Flags variance between projected and realized impact to recalibrate priority models.',
      'Improves future recommendation accuracy continuously.'
    ]
  },
  realized_value: {
    id: 'realized_value',
    title: 'Realized Value & ROI',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Multi-pillar realized economic return net of intervention labor across the facility.',
    howItWorks: [
      'Summarizes verified dollars captured from RCM recoveries, implant savings, OR backfill, and labor avoidance.',
      'Deducts intervention labor hours to calculate net realized EBITDA impact.',
      'Feeds executive ROI and Board value reporting.'
    ]
  },
  ai_ops_analyst: {
    id: 'ai_ops_analyst',
    title: 'AI Insights (Operations Analyst)',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Multi-agent surgical optimization engine evaluating scheduling, staffing, cost, and billing synergies.',
    howItWorks: [
      'Synthesizes OR bottlenecks, supply card variances, and case margin leaks across the facility.',
      'Identifies high-leverage schedule and preference-card adjustments.',
      'Generates concrete monthly margin recovery projections.'
    ]
  },
  ai_agent: {
    id: 'ai_agent',
    title: 'AI Agent Workbench',
    domain: 'AI & Decision Governance',
    analyzerGroup: 'ai_governance',
    subtitle: 'Interactive multi-agent task execution for CPT lookup, schedule simulation, and operational Q&A.',
    howItWorks: [
      'Coordinates specialized CPT, Scheduling, Cost, Staff, and Billing agents against facility data.',
      'Displays execution steps, confidence scores, and human-review triggers.',
      'Bridges ad-hoc operational questions with structured workflow execution.'
    ]
  },

  // Data Explorer + Phases 15–19 Enterprise Ops (49 modules)
  data: {
    id: 'data',
    title: 'Data Explorer',
    domain: 'Analytics & Data',
    analyzerGroup: 'enterprise_ops',
    subtitle: 'Ad-hoc querying, cross-table case/patient/CPT inspection, and clean operational dataset exports.',
    howItWorks: [
      'Provides filterable inspection across surgical cases, CPT codes, surgeons, and patients.',
      'Surfaces record completeness gaps prior to CSV/PDF reporting.',
      'Supports rapid operational ad-hoc slicing.'
    ]
  },
  integration_framework: { id: 'integration_framework', title: 'Integration Framework', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'Unified EHR/PMS, Clearinghouse, ERP, Payroll, and GL connector orchestration.', howItWorks: ['Monitors connector heartbeat, sync lag, retry queues, and dead-letter payloads.', 'Standardizes inbound/outbound payloads into canonical ASC entities.', 'Tracks integration SLA health across all upstream systems.'] },
  import_validation: { id: 'import_validation', title: 'Import Validation Pipeline', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: '6-stage ingestion gate (Import -> Validate -> Normalize -> Match -> Exception -> Commit).', howItWorks: ['Enforces schema, type, and referential validation before committing external data.', 'Quarantines malformed rows into the Import Exception Queue without halting clean rows.', 'Records cryptographic SHA-256 batch provenance.'] },
  excel_csv_import: { id: 'excel_csv_import', title: 'Excel / CSV Import', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'Spreadsheet ingestion, fuzzy column mapping, inline exception repair, and atomic batch commit.', howItWorks: ['Maps arbitrary vendor/EHR spreadsheet columns to canonical ASC schema fields.', 'Flags duplicate MRNs, unknown CPTs, and invalid dates prior to commit.', 'Supports dry-run preview before database writes.'] },
  sis_integration: { id: 'sis_integration', title: 'SIS Integration', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'Surgical Information Systems (SIS) perioperative milestone & charge capture sync.', howItWorks: ['Synchronizes Wheels-In/Out timestamps, surgeon assignments, and AdvantX charge capture.', 'Reconciles SIS encounter counts against ASC Case Log records.', 'Alerts when perioperative timestamp lag degrades turnover analytics.'] },
  hst_integration: { id: 'hst_integration', title: 'HST Pathways Integration', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'HST eChart & Practice Management schedule, charge, and implant construct synchronization.', howItWorks: ['Pulls HST case schedules, clinical charting milestones, and billing charges.', 'Cross-checks HST implant records against facility SKU masters.', 'Monitors sync latency and unmapped procedure codes.'] },
  clearinghouse_integration: { id: 'clearinghouse_integration', title: 'Clearinghouse EDI', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'ANSI X12 837 dispatch, 999/277CA acknowledgments, and 835 ERA remittance retrieval.', howItWorks: ['Tracks batch acceptance rates across WEDI SNIP levels 1–7.', 'Flags 277CA front-end rejections immediately before payer filing delays occur.', 'Automates daily 835 ERA ingestion into the RCM engine.'] },
  accounting_integration: { id: 'accounting_integration', title: 'Accounting & GL', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'Chart of Accounts mapping, double-entry journal posting, and bank-to-ledger tie-out.', howItWorks: ['Maps case revenue, adjustments, and clinical expenses to GL account codes.', 'Verifies zero-imbalance double-entry journal batches before posting.', 'Reconciles sub-ledger cash against bank statements.'] },
  payroll_integration: { id: 'payroll_integration', title: 'Payroll & Clinical Labor', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'Workforce timecard sync, overtime tracking, and per-case clinical labor cost allocation.', howItWorks: ['Imports RN, Scrub Tech, and Anesthesia shift hours and overtime premiums.', 'Allocates time-driven labor costs onto surgical encounters.', 'Highlights unmapped staff roles or overtime spikes.'] },
  inventory_integration: { id: 'inventory_integration', title: 'Inventory & Materials', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'Point-of-use barcode scanning, par replenishment, and preference-card depletion sync.', howItWorks: ['Reconciles physical inventory usage against surgical preference cards and Case Implant Usage.', 'Flags par stockouts and high-shrinkage supply categories.', 'Eliminates manual charge-capture gaps for consumables.'] },
  vendor_invoice_import: { id: 'vendor_invoice_import', title: 'Vendor Invoice Import', domain: 'Enterprise Integrations', analyzerGroup: 'enterprise_ops', subtitle: 'EDI 810/CSV/OCR invoice ingestion and automated 3-way PO/Contract price variance check.', howItWorks: ['Matches vendor invoices to purchase orders and contracted SKU pricing.', 'Quarantines over-billed implant lines before AP approval.', 'Feeds true acquisition costs back into Case Cost Model.'] },

  data_quality_framework: { id: 'data_quality_framework', title: 'Data Quality Framework', domain: 'Data Quality Governance', analyzerGroup: 'enterprise_ops', subtitle: '6-dimension Data Quality Index (Completeness, Validity, Timeliness, Uniqueness, Consistency, Lineage).', howItWorks: ['Scores facility data health continuously across clinical, scheduling, and financial entities.', 'Gates executive and CFO reporting against minimum data trust thresholds.', 'Routes failing records to targeted exception remediation queues.'] },
  case_completeness_score: { id: 'case_completeness_score', title: 'Case Completeness Score', domain: 'Data Quality Governance', analyzerGroup: 'enterprise_ops', subtitle: '5-pillar surgical encounter readiness (Demographics, Milestones, CPTs, Implants, Financials).', howItWorks: ['Scores every case from 0–100 across required clinical and billing fields.', 'Blocks incomplete cases from clean-claim submission until deficiencies are resolved.', 'Tracks completeness improvement across schedulers and coders.'] },
  dq_financial_completeness: { id: 'dq_financial_completeness', title: 'Financial Completeness Gate', domain: 'Data Quality Governance', analyzerGroup: 'enterprise_ops', subtitle: 'Revenue-to-cost completeness and bank reconciliation gates for CFO/Board trust certification.', howItWorks: ['Verifies every billed case has paired supply, implant, labor, and overhead costs.', 'Prevents artificially inflated margins caused by missing implant invoices.', 'Certifies period-close readiness.'] },
  import_exception_queue: { id: 'import_exception_queue', title: 'Import Exception Queue', domain: 'Data Quality Governance', analyzerGroup: 'enterprise_ops', subtitle: 'Centralized triage queue for failed ingestion rows with SLA countdowns and replay controls.', howItWorks: ['Groups failed EHR, invoice, and EDI records by error severity and owner role.', 'Supports inline payload repair and deterministic replay.', 'Prevents silent data drops across integrations.'] },
  duplicate_matching_rules: { id: 'duplicate_matching_rules', title: 'Duplicate & Matching Rules', domain: 'Data Quality Governance', analyzerGroup: 'enterprise_ops', subtitle: 'Deterministic patient/surgeon/CPT entity matching, survivorship rules, and reversible merges.', howItWorks: ['Detects duplicate patients, providers, or cases using MRN, DOB, DOS, and fuzzy name scoring.', 'Applies survivorship rules to preserve authoritative golden records.', 'Supports reversible merge audit trails.'] },
  source_provenance: { id: 'source_provenance', title: 'Source Provenance Lineage', domain: 'Data Quality Governance', analyzerGroup: 'enterprise_ops', subtitle: 'End-to-end record lineage, ingestion batch envelopes, and 7-year HIPAA audit retention.', howItWorks: ['Traces every metric back to its originating EHR, clearinghouse, or spreadsheet batch.', 'Preserves schema mapping versions and cryptographic batch hashes.', 'Satisfies HIPAA and financial audit lineage mandates.'] },

  reporting_architecture: { id: 'reporting_architecture', title: 'Reporting Architecture', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Unified H1–H9 executive report catalog, trust-gate watermarking, and automated delivery schedules.', howItWorks: ['Standardizes filters, data-quality trust badges, and PDF/XLSX export formats across all reports.', 'Schedules daily, weekly, monthly, and quarterly distributions to role-authorized recipients.', 'Logs every report export in HIPAA audit trails.'] },
  reports: { id: 'reports', title: 'Reports & Analytics', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Standard financial, surgical volume, and operational PDF/CSV report center.', howItWorks: ['Generates printable and downloadable operational, financial, and CPT performance summaries.', 'Applies active facility and date-range filters across all exported datasets.', 'Connects standard reports to executive H1–H9 governance packages.'] },
  daily_admin_brief: { id: 'daily_admin_brief', title: 'Daily Admin Brief', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Morning OR suite readiness, first-case on-time starts, pre-bill holds, and projected day margin.', howItWorks: ['Summarizes today’s scheduled cases, staffing coverage, and standby backfill readiness.', 'Surfaces yesterday’s turnover delays and cancellations for the 06:00 AM huddle.', 'Tracks morning huddle sign-off completion.'] },
  weekly_revenue_leakage_report: { id: 'weekly_revenue_leakage_report', title: 'Weekly Leakage Report', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Weekly synthesis of unbilled cases, underpayments, and implant carve-outs ranked by net recovery.', howItWorks: ['Consolidates open revenue leakage streams into a Monday recovery agenda.', 'Tracks week-over-week cash recovered vs. newly detected leakage.', 'Routes top items directly to RCM workqueues.'] },
  report_center: { id: 'report_center', title: 'Report Center', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: '25 priority report templates with server-authorized, audited PDF, Excel, CSV and print exports.', howItWorks: ['Every report is generated from one normalized dataset built on the canonical financial engine.', 'Exports are authorized on the server, audited, and recorded in report history with a SHA-256 checksum.', 'Missing data and assumptions are labeled; nothing is defaulted silently.'] },
  monthly_cfo_report: { id: 'monthly_cfo_report', title: 'Monthly CFO Report', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'GAAP-reconciled P&L waterfall, cash roll-forward, budget variances, and Controller/CFO sign-off.', howItWorks: ['Delivers closed-period revenue, cost, EBITDA, and AR metrics with DQ trust certification.', 'Highlights material specialty and payer mix variances.', 'Tracks dual-key Controller + CFO month-end sign-off.'] },
  surgeon_scorecard_report: { id: 'surgeon_scorecard_report', title: 'Surgeon Scorecard Report', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Peer-benchmarked 4-pillar physician scorecard for MEC and medical director engagement.', howItWorks: ['Scores each surgeon on Volume, OR Efficiency, Cost Discipline, and Net Margin.', 'Applies role-aware peer privacy controls for surgeon-facing distribution.', 'Supports constructive preference-card and block conversations.'] },
  payer_scorecard_report: { id: 'payer_scorecard_report', title: 'Payer Scorecard Report', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Executive payer yield, payment velocity, denial rate, and upcoming contract renewal summary.', howItWorks: ['Ranks payers by realized net yield and days-to-pay friction.', 'Highlights upcoming renewal notice deadlines and carve-out underpayments.', 'Equips managed care teams with data-backed negotiation briefs.'] },
  cpt_economics_report: { id: 'cpt_economics_report', title: 'CPT Economics Report', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Procedure-level reimbursement, direct cost, NOI per OR-hour, and volume trend reporting.', howItWorks: ['Ranks top and bottom CPT codes by total contribution margin and hourly yield.', 'Identifies negative-margin procedures needing contract or supply intervention.', 'Guides service-line growth strategy.'] },
  or_block_report: { id: 'or_block_report', title: 'OR Block Report', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Monthly raw vs. adjusted block utilization, 72h release compliance, and MEC rightsizing summary.', howItWorks: ['Compiles room-by-room and surgeon-by-surgeon block performance.', 'Quantifies stranded prime-time hours and successful open-pool backfills.', 'Supports MEC block allocation governance.'] },
  denial_ar_report: { id: 'denial_ar_report', title: 'Denial & AR Report', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'GAAP 6-bucket AR aging, DSO trend, top CARC denial drivers, and appeals pipeline.', howItWorks: ['Reconciles opening AR + charges - payments - adjustments = ending AR.', 'Monitors >90-day AR exposure and timely-filing expiration risks.', 'Tracks appeals win-rate and cash collection velocity.'] },
  board_package_report: { id: 'board_package_report', title: 'Board Package', domain: 'Enterprise Reporting', analyzerGroup: 'enterprise_ops', subtitle: 'Quarterly board governance packet integrating H1–H8 reports, covenants, and CapEx plans.', howItWorks: ['Synthesizes quarterly financial, clinical, payer, and capacity metrics for board directors.', 'Verifies DQ trust gates and covenant compliance prior to distribution.', 'Tracks Chair and Executive sign-off.'] },

  master_qa_plan: { id: 'master_qa_plan', title: 'Master QA Plan', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Cross-domain release gating (I1–IC), P0/P1 blocker tracking, and production readiness.', howItWorks: ['Coordinates functional, financial, security, RLS, and AI verification suites.', 'Blocks release promotion when any P0/P1 gate fails.', 'Maintains release sign-off evidence.'] },
  golden_dataset: { id: 'golden_dataset', title: 'Golden Dataset', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'De-identified synthetic ASC fixture coverage, edge-case parity, and deterministic ground truth.', howItWorks: ['Provides Safe Harbor synthetic patients, cases, claims, and remittances for regression testing.', 'Verifies deterministic formulas match expected ground-truth outputs to the penny.', 'Prevents regression drift across releases.'] },
  financial_test_cases: { id: 'financial_test_cases', title: 'Financial Test Cases', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Automated verification of Gross-to-Net waterfalls, Case NOI, MPPR, CVP, and AR conservation.', howItWorks: ['Tests core financial formulas across edge cases (zero-cost, pro-bono, cosmetic, negative margin).', 'Verifies sub-cent rounding consistency across services.', 'Protects CFO reporting accuracy.'] },
  payer_contract_test_cases: { id: 'payer_contract_test_cases', title: 'Payer Contract Test Cases', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'QA coverage for % of Medicare, commercial carve-outs, case rates, and DOS precedence rules.', howItWorks: ['Validates reimbursement engine behavior across complex contract rate tables.', 'Verifies underpayment detection flags short-pays accurately.', 'Prevents silent contract-calculation regressions.'] },
  rls_tenant_isolation: { id: 'rls_tenant_isolation', title: 'RLS & Tenant Isolation', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Multi-facility Row-Level Security verification, JWT anti-spoofing, and cross-tenant isolation.', howItWorks: ['Validates that Facility A users cannot read or mutate Facility B records.', 'Tests RBAC permission boundaries and AI tool tenancy filters.', 'Tracks unresolved RLS policy gaps before production cutover.'] },
  rcm_test_cases: { id: 'rcm_test_cases', title: 'RCM Test Cases', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Verification of 837 scrubbing, 835 CARC balancing, appeals, and AR roll-forward conservation.', howItWorks: ['Exercises claim lifecycle state transitions and remittance posting invariants.', 'Ensures zero balancing drift in cash posting and denial write-offs.', 'Validates timely-filing and COB rules.'] },
  import_test_cases: { id: 'import_test_cases', title: 'Import Test Cases', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Ingestion QA for schema validation, duplicate matching, SHA-256 idempotency, and rollback.', howItWorks: ['Tests malformed CSV/Excel uploads, duplicate batch protection, and exception routing.', 'Verifies atomic rollback on critical batch errors.', 'Ensures clean ingestion under dirty real-world files.'] },
  ai_test_cases: { id: 'ai_test_cases', title: 'AI Test Cases', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Safety QA for prompt injection defense, PHI redaction, tool gating, and numeric grounding.', howItWorks: ['Probes AI assistants with injection payloads, unauthorized role requests, and missing-data traps.', 'Verifies deterministic tool outputs match narrative citations.', 'Enforces HIPAA Safe Harbor compliance.'] },
  scheduling_optimizer_tests: { id: 'scheduling_optimizer_tests', title: 'Optimizer Tests', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Verification of CP-SAT room disjointness, surgeon no-overlap, and turnover buffer invariants.', howItWorks: ['Tests solver schedules against hard physical and clinical safety constraints.', 'Validates overtime horizon limits and margin uplift objectives.', 'Prevents infeasible OR schedules from reaching schedulers.'] },
  performance_test_plan: { id: 'performance_test_plan', title: 'Performance Tests', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Bundle sizing, API latency SLAs, large-facility scaling, and solver runtime benchmarks.', howItWorks: ['Benchmarks p95/p99 response times across high-volume surgical datasets.', 'Monitors client bundle footprint and query execution speed.', 'Identifies scaling bottlenecks before multi-center rollout.'] },
  uat_plan: { id: 'uat_plan', title: 'UAT Plan', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'End-to-end User Acceptance Testing across Admin, Scheduler, Biller, Coder, CFO, and Surgeon roles.', howItWorks: ['Tracks real-world workflow sign-offs across every ASC persona.', 'Captures usability blockers prior to customer go-live.', 'Requires 100% P0 workflow pass before production signoff.'] },
  security_test_plan: { id: 'security_test_plan', title: 'Security Test Plan', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'SAST secret scanning, OWASP Top 10 checks, RLS audits, and vulnerability remediation SLAs.', howItWorks: ['Tracks open Critical/High security findings across client, Edge Functions, and SQL layers.', 'Enforces remediation SLAs prior to production deployment.', 'Verifies auth, XSS, and secrets hygiene controls.'] },
  release_checklist: { id: 'release_checklist', title: 'Release Checklist', domain: 'QA & Production', analyzerGroup: 'enterprise_ops', subtitle: 'Go-live readiness gate combining build, lint, tests, migrations, security, and rollback drills.', howItWorks: ['Aggregates automated CI checks and manual sign-off gates.', 'Prevents releases with failing tests, unverified migrations, or open P0 security bugs.', 'Documents rollback readiness.'] },

  customer_onboarding: { id: 'customer_onboarding', title: 'Customer Onboarding', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: '30-day ASC go-live playbook covering BAA, connectors, master data, parallel run, and handoff.', howItWorks: ['Tracks milestone completion across Legal/Security, Data Migration, Training, and Go-Live.', 'Flags stalled onboarding prerequisites threatening target launch dates.', 'Coordinates implementation and customer success owners.'] },
  facility_configuration: { id: 'facility_configuration', title: 'Facility Configuration (J1)', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: 'Facility identity, OR suites, staffing windows, financial rates, payers, and vendor setup.', howItWorks: ['Validates that every new ASC has complete baseline settings before scheduling begins.', 'Checks missing OR rooms, wage rates, or payer mappings.', 'Prevents blank or skewed initial analytics.'] },
  data_migration_checklist: { id: 'data_migration_checklist', title: 'Data Migration (J2)', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: 'Historical row-count parity, AR tie-out (<= $0.01), and referential integrity cutover.', howItWorks: ['Reconciles legacy EHR/PMS exports against migrated ASC tables.', 'Verifies zero orphaned surgeries, patients, or open AR balances.', 'Certifies clean cutover from legacy systems.'] },
  user_and_role_setup: { id: 'user_and_role_setup', title: 'User & Role Setup (J3)', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: 'Least-privilege RBAC provisioning, Segregation of Duties (SoD), MFA, and access review.', howItWorks: ['Audits active facility users, role assignments, and dual-control separation.', 'Detects over-privileged accounts or dormant logins.', 'Ensures HIPAA access governance from day one.'] },
  support_incident_process: { id: 'support_incident_process', title: 'Support & Incidents (J4)', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: 'SEV1–SEV4 triage SLAs, escalation runbooks, incident containment, and postmortem RCA.', howItWorks: ['Monitors open support tickets, SLA adherence, and repeat operational incidents.', 'Routes critical production or data sync issues to on-call engineering.', 'Tracks corrective actions to prevent recurrence.'] },
  backup_disaster_recovery: { id: 'backup_disaster_recovery', title: 'Backup & DR (J5)', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: 'Encrypted PITR backups, cross-region replication, RPO/RTO targets, and quarterly DR drills.', howItWorks: ['Tracks automated database backup freshness and restoration test results.', 'Validates RPO/RTO compliance for HIPAA Business Continuity.', 'Flags overdue restore drills or unverified migration rollbacks.'] },
  change_management: { id: 'change_management', title: 'Change Management (J6)', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: 'CAB risk classification, 48h stakeholder notice, role-based training >= 95%, and release notes.', howItWorks: ['Governs production schema, rate-table, and workflow changes with documented rollback plans.', 'Tracks staff training completion ahead of major feature rollouts.', 'Reduces post-release operational disruption.'] },
  customer_success_roi: { id: 'customer_success_roi', title: 'Customer Success & ROI (J7)', domain: 'Operations (Phase 19)', analyzerGroup: 'enterprise_ops', subtitle: 'Adoption telemetry, realized financial ROI multiple, and Quarterly Business Review (QBR) health.', howItWorks: ['Measures active seat utilization, workflow adoption, and verified dollar impact per facility.', 'Flags low-adoption modules where targeted coaching can unlock trapped margin.', 'Generates executive QBR summaries.'] }
};

export function isModuleAnalysisEligible(tabId) {
  if (!tabId || EXCLUDED_UTILITY_TABS.has(tabId)) return false;
  return Boolean(MODULE_CATALOG[tabId]);
}

export function getModuleMeta(tabId) {
  return MODULE_CATALOG[tabId] || null;
}
