// Reusable report layouts shared by every renderer. A report picks its layout from its category
// (or an explicit `layout` on the registry entry); no report has a private renderer.
// Colors follow the ASCANALYST application design system (src/index.css).
export const BRAND = {
  name: 'ASCANALYST',
  ink: [15, 23, 42], // --text-primary / --bg-sidebar  #0f172a
  muted: [71, 85, 105], // --text-secondary #475569
  accent: [37, 99, 235], // --color-blue #2563eb
  rule: [203, 213, 225], // --border-color #cbd5e1
  panel: [248, 250, 252], // --bg-main #f8fafc
  stripe: [241, 245, 249], // --bg-card-hover #f1f5f9
  danger: [176, 0, 32],
};

export const LAYOUTS = {
  EXECUTIVE: { id: 'EXECUTIVE', label: 'Executive report', orientation: 'portrait', kpiColumns: 3, chartHeight: 150 },
  FINANCIAL_DETAIL: { id: 'FINANCIAL_DETAIL', label: 'Detailed financial report', orientation: 'landscape', kpiColumns: 4, chartHeight: 140 },
  CASE_LOG: { id: 'CASE_LOG', label: 'Surgical case log', orientation: 'landscape', kpiColumns: 5, chartHeight: 120 },
  SCORECARD: { id: 'SCORECARD', label: 'Surgeon and payer scorecard', orientation: 'landscape', kpiColumns: 4, chartHeight: 150 },
  REVENUE_CYCLE: { id: 'REVENUE_CYCLE', label: 'Revenue cycle report', orientation: 'landscape', kpiColumns: 4, chartHeight: 140 },
  FORECAST: { id: 'FORECAST', label: 'Forecasting report', orientation: 'landscape', kpiColumns: 4, chartHeight: 150 },
  VALUATION: { id: 'VALUATION', label: 'Investor and valuation report', orientation: 'portrait', kpiColumns: 3, chartHeight: 150 },
};

const BY_CATEGORY = {
  executive_board: 'EXECUTIVE',
  financial_performance: 'FINANCIAL_DETAIL',
  cpt_economics: 'FINANCIAL_DETAIL',
  inventory_implants: 'FINANCIAL_DETAIL',
  surgical_cases: 'CASE_LOG',
  surgeon_performance: 'SCORECARD',
  insurance_payers: 'SCORECARD',
  operating_rooms: 'SCORECARD',
  revenue_cycle: 'REVENUE_CYCLE',
  forecasting: 'FORECAST',
};

/** Valuation reports use the investor layout; everything else maps by category. */
export function layoutFor(doc) {
  const explicit = doc.report.layout && LAYOUTS[doc.report.layout];
  if (explicit) return explicit;
  if (/valuation/i.test(doc.report.name)) return LAYOUTS.VALUATION;
  return LAYOUTS[BY_CATEGORY[doc.report.category]] || LAYOUTS.FINANCIAL_DETAIL;
}
