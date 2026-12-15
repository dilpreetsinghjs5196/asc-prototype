// Financial definitions printed with every report that uses the term (PDF "Definitions" section,
// XLSX Report Information sheet). Wording matches the canonical engine (financialMetricEngine.js).
export const DEFINITIONS = [
  ['Gross charges', /gross|charges/i, 'Billed chargemaster amount. Not revenue and not what the payer will pay.'],
  ['Expected reimbursement', /expected/i, 'Contracted amount the facility expects to be paid (EXPECTED basis). Not cash received.'],
  ['Net collections', /collect/i, 'Insurance + patient payments received, less refunds and recoupments (ACTUAL cash).'],
  ['Refunds and recoupments', /refund|recoup/i, 'Money returned to patients or taken back by payers; always deducted from collections.'],
  ['Outstanding balance', /outstanding|balance|\bar\b|aging/i, 'Expected amount not yet collected, aged from date of service to the as-of date.'],
  ['Contractual adjustment', /contractual|adjust/i, 'Gross charges minus expected reimbursement; not a loss.'],
  ['Direct clinical cost', /direct|cost|supply|implant/i, 'Supplies, implants, clinical labor and room cost recorded on the case.'],
  ['Contribution margin', /margin|contribution/i, 'Recognized revenue minus direct clinical cost; before operating expenses.'],
  ['EBITDA (management basis)', /ebitda/i, 'Accrual measure: recognized revenue - direct cost - configured operating expenses. Not cash flow.'],
  ['Cash flow', /cash/i, 'Cash receipts minus cash disbursements in the period. Not EBITDA.'],
  ['Enterprise value', /enterprise|valuation|\bev\b/i, 'Present value of projected free cash flow plus terminal value, before debt and cash.'],
  ['Equity value', /equity/i, 'Enterprise value minus debt plus cash. May be negative.'],
  ['Basis labels', /./, 'ACTUAL = recorded transactions; EXPECTED = contracted; ESTIMATED = derived; PROJECTED = forecast from stated assumptions; UNAVAILABLE = data not captured (never shown as 0).'],
];

/** Definitions relevant to a document: matched against its KPI labels, column labels and name. */
export function definitionsFor(doc) {
  const text = [doc.report.name, ...doc.kpis.map((k) => k.label),
    ...doc.sections.filter((s) => s.type === 'table').flatMap((t) => t.columns.map((c) => c.label))].join(' | ');
  return DEFINITIONS.filter(([, re]) => re.test(text)).map(([term, , meaning]) => ({ term, meaning }));
}
