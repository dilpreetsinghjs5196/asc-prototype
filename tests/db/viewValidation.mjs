// Database reporting-view validation harness (synthetic data only; no real patients/facilities).
// 1. Seeds a synthetic facility with known cases/claims whose canonical-engine results are known.
// 2. Executes every public reporting view (v_* / vw_*) and records whether it runs.
// 3. Reconciles the views that derive financial metrics from base case tables against
//    src/utils/financialMetricEngine.js, and classifies the rest by data source.
import { aggregateFinancials, arAgingBucket } from '../../src/utils/financialMetricEngine.js';

export const SYN = Object.freeze({
  ORG: 'cccccccc-0000-0000-0000-000000000001',
  FAC: 'cccccccc-0000-0000-0000-0000000000f1',
  PAYER: 'cccccccc-0000-0000-0000-00000000cc01',
});

const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n, now) => iso(new Date(now.getTime() - n * 86400000));

/** Synthetic cases. Amounts chosen so every divergence is attributable to a single rule. */
export function syntheticCases(now = new Date()) {
  return [
    { key: 'A1', surgeon: 'SURGEON_A', date: daysAgo(10, now), status: 'Completed', expected_reimbursement: 4000, write_off: 0, supplies_cost: 600, implants_cost: 900, actual_room_cost: 300, actual_labor_cost: 500, billed_amount: 9000, actual_duration_minutes: 95, turnover_time: 20 },
    { key: 'A2', surgeon: 'SURGEON_A', date: daysAgo(45, now), status: 'Completed', expected_reimbursement: 2500, write_off: 0, supplies_cost: 400, implants_cost: 0, actual_room_cost: 200, actual_labor_cost: 300, billed_amount: 6000, actual_duration_minutes: 60, turnover_time: 15 },
    { key: 'A3', surgeon: 'SURGEON_A', date: daysAgo(5, now), status: 'Cancelled', expected_reimbursement: 3000, write_off: 0, supplies_cost: 0, implants_cost: 0, actual_room_cost: 0, actual_labor_cost: 0 },
    { key: 'A4', surgeon: 'SURGEON_A', date: iso(new Date(now.getTime() + 7 * 86400000)), status: 'Scheduled', expected_reimbursement: 3500, write_off: 0, supplies_cost: 0, implants_cost: 0, actual_room_cost: 0, actual_labor_cost: 0 },
    { key: 'B1', surgeon: 'SURGEON_B', date: daysAgo(100, now), status: 'Completed', expected_reimbursement: 5000, write_off: 0, supplies_cost: 800, implants_cost: 1200, actual_room_cost: 400, actual_labor_cost: 600, billed_amount: 12000, actual_duration_minutes: 120, turnover_time: 25 },
    { key: 'B2', surgeon: 'SURGEON_B', date: daysAgo(140, now), status: 'Completed', expected_reimbursement: 1800, write_off: 0, supplies_cost: 300, implants_cost: 0, actual_room_cost: 150, actual_labor_cost: 250, billed_amount: 4000, is_probono: true },
  ];
}

const exec = async (db, sql, params) => {
  try { return { ok: true, rows: (await db.query(sql, params)).rows }; } catch (e) { return { ok: false, error: e.message.split('\n')[0] }; }
};

export async function seedSynthetic(db, now = new Date()) {
  const seedErrors = [];
  const run = async (label, sql, params) => { const r = await exec(db, sql, params); if (!r.ok) seedErrors.push(`${label}: ${r.error}`); return r; };
  await run('org', `INSERT INTO public.organizations (id, name) VALUES ($1,'Synthetic Validation Org') ON CONFLICT DO NOTHING`, [SYN.ORG]);
  await run('facility', `INSERT INTO public.facilities (id, organization_id, name, timezone) VALUES ($1,$2,'Synthetic Validation Facility','UTC') ON CONFLICT DO NOTHING`, [SYN.FAC, SYN.ORG]);
  // surgeons.id is BIGINT (identity): capture generated ids
  const surgeonIds = {};
  for (const [key, last, spec] of [['SURGEON_A', 'SurgeonA', 'Orthopedics'], ['SURGEON_B', 'SurgeonB', 'General']]) {
    const r = await run(key, `INSERT INTO public.surgeons (facility_id, firstname, lastname, specialty) VALUES ($1,'Synthetic',$2,$3) RETURNING id`, [SYN.FAC, last, spec]);
    if (r.ok) surgeonIds[key] = r.rows[0].id;
  }
  await run('payer', `INSERT INTO public.payers (id, facility_id, name, payer_type) VALUES ($1,$2,'Synthetic Commercial Payer','Commercial') ON CONFLICT DO NOTHING`, [SYN.PAYER, SYN.FAC]);
  const ids = {};
  for (const c of syntheticCases(now)) {
    const r = await run(`surgery ${c.key}`, `INSERT INTO public.surgeries
      (facility_id, surgeon_id, doctor_name, date, status, expected_reimbursement, write_off, supplies_cost, implants_cost,
       actual_room_cost, actual_labor_cost, billed_amount, actual_duration_minutes, turnover_time, is_probono)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
    [SYN.FAC, surgeonIds[c.surgeon] ?? null, `Synthetic ${c.surgeon}`, c.date, c.status, c.expected_reimbursement, c.write_off, c.supplies_cost, c.implants_cost,
      c.actual_room_cost, c.actual_labor_cost, c.billed_amount ?? null, c.actual_duration_minutes ?? null, c.turnover_time ?? null, Boolean(c.is_probono)]);
    if (r.ok) ids[c.key] = r.rows[0].id;
  }
  const pat = await run('patient', `INSERT INTO public.patients (facility_id, name, mrn) VALUES ($1,'Synthetic Patient One','SYN-MRN-0001') RETURNING id`, [SYN.FAC]);
  const patientId = pat.ok ? pat.rows[0].id : null;
  const claimPlan = [['A1', 4000, 1000], ['A2', 2500, 2500], ['B1', 5000, 3000]];
  for (const [key, expected, outstanding] of claimPlan) {
    if (!ids[key]) continue;
    // synthetic provider identifiers (format-valid placeholders, not real providers)
    await run(`claim ${key}`, `INSERT INTO public.claims (facility_id, surgery_id, patient_id, patient_control_number, primary_payer_id,
        billing_provider_npi, billing_provider_tax_id, rendering_provider_npi,
        total_expected_reimbursement, total_allowed_amount, total_paid_amount, outstanding_ar_balance, rcm_status)
      VALUES ($1,$2,$8,$3,$4,'0000000000','00-0000000','0000000000',$5,$5,$6,$7,'IN_ADJUDICATION')`, [SYN.FAC, ids[key], `SYN-PCN-${key}`, SYN.PAYER, expected, expected - outstanding, outstanding, patientId]);
  }
  return { ids, surgeonIds, seedErrors };
}

const DOMAIN_RULES = [
  [/surgeon/, 'Surgeon'], [/payer|contract/, 'Payer'], [/ar_|aging|patient_balance|collections/, 'AR / Collections'],
  [/cash|posting|deposit/, 'Collections'], [/cpt/, 'CPT profitability'], [/implant|device|carveout/, 'Implant costs'],
  [/or_|block|utiliz|room/, 'OR utilization'], [/revenue|profit|margin|financ|ledger|break_even|budget|pnl/, 'Case/monthly financials'],
];
const domainOf = (name) => (DOMAIN_RULES.find(([re]) => re.test(name)) || [null, 'Other'])[1];
// Transactional case tables: a view computing from these can be reconciled against the engine.
// Master tables (surgeons, payers, patients, operating_rooms) only label rows and do not count.
const BASE_TABLES = new Set(['surgeries', 'claims', 'claim_lines', 'case_surgeons', 'case_devices', 'case_staff_assignments']);

export async function runViewValidation(db, { now = new Date(), deployedMissing = [], surgeonIds = {} } = {}) {
  const views = (await db.query(`SELECT table_name FROM information_schema.views
      WHERE table_schema='public' AND (table_name LIKE 'v\\_%' OR table_name LIKE 'vw\\_%') ORDER BY table_name`)).rows.map((r) => r.table_name);
  const deps = (await db.query(`SELECT view_name, string_agg(DISTINCT table_name, ' ' ORDER BY table_name) t
      FROM information_schema.view_table_usage WHERE view_schema='public' GROUP BY view_name`)).rows;
  const depMap = new Map(deps.map((d) => [d.view_name, d.t.split(' ')]));
  const results = [];
  for (const v of views) {
    const r = await exec(db, `SELECT * FROM public.${v} LIMIT 5`);
    const sources = depMap.get(v) || [];
    const hasBase = sources.some((t) => BASE_TABLES.has(t));
    results.push({
      view: v,
      domain: domainOf(v),
      deployedInProd: !deployedMissing.includes(v),
      executes: r.ok,
      error: r.ok ? '' : r.error,
      sources,
      sourceType: hasBase ? 'BASE_CASE_TABLES' : 'STORED_METRIC_OR_WORKFLOW_TABLES',
      engineReconciliation: hasBase ? 'NOT_YET_RECONCILED' : 'NOT_APPLICABLE_STORED_VALUES',
      status: !r.ok ? 'FAIL_EXECUTION' : (hasBase ? 'EXECUTES_UNRECONCILED' : 'EXECUTES_PASS_THROUGH_ONLY'),
      notes: '',
    });
  }
  const byName = new Map(results.map((x) => [x.view, x]));
  const cases = syntheticCases(now);

  const sp = byName.get('v_surgeon_performance_summary');
  if (sp?.executes) {
    const rows = (await db.query(`SELECT surgeon_id, total_cases_done::int n, total_attributed_revenue::float rev, net_margin_contribution::float cm
        FROM public.v_surgeon_performance_summary WHERE facility_id=$1 ORDER BY surgeon_id`, [SYN.FAC])).rows;
    const diffs = [];
    for (const key of ['SURGEON_A', 'SURGEON_B']) {
      const mine = cases.filter((c) => c.surgeon === key).map((c) => ({ ...c, id: c.key }));
      const agg = aggregateFinancials(mine, { asOfDate: iso(now) });
      const row = rows.find((r) => String(r.surgeon_id) === String(surgeonIds[key])) || { n: 0, rev: 0, cm: 0 };
      const engRev = agg.totals.recognizedRevenue.value ?? 0;
      const engCm = agg.totals.contributionMargin.value ?? 0;
      if (row.n !== agg.caseCount || Math.abs(row.rev - engRev) > 0.01 || Math.abs(row.cm - engCm) > 0.01) {
        diffs.push(`${key}: view cases=${row.n} revenue=${row.rev} margin=${row.cm}; engine cases=${agg.caseCount} revenue=${engRev} margin=${engCm}`);
      }
    }
    sp.engineReconciliation = diffs.length ? 'MISMATCH' : 'MATCH';
    sp.status = diffs.length ? 'FAIL_RECONCILIATION' : 'PASS';
    sp.notes = diffs.length
      ? `${diffs.join(' | ')}. Cause: no service-date <= as-of filter, so future Scheduled cases are counted as performed revenue/margin; also defaults duration 60 / turnover 15 when missing and recognizes expected (not collected) revenue.`
      : 'Matches engine for synthetic fixture.';
  }

  const ar = byName.get('vw_rcm_ar_aging_summary');
  if (ar?.executes) {
    const rows = (await db.query(`SELECT claim_number, outstanding_ar_balance::float bal, aging_bucket_dos b FROM public.vw_rcm_ar_aging_summary WHERE facility_id=$1`, [SYN.FAC])).rows;
    const toEngine = { '0_30': '0-30', '31_60': '31-60', '61_90': '61-90', '91_120': '91-120', '121_150': '120+', '150_PLUS': '120+' };
    const diffs = [];
    for (const r of rows) {
      const key = r.claim_number.replace('SYN-PCN-', '');
      const c = cases.find((x) => x.key === key);
      const eng = arAgingBucket(c.date, iso(now));
      if (toEngine[r.b] !== eng) diffs.push(`${key}: view ${r.b} vs engine ${eng}`);
    }
    const total = rows.reduce((a, r) => a + r.bal, 0);
    const bucketNote = 'View uses 6 buckets (121_150, 150_PLUS) vs engine 5 (120+); ages against server CURRENT_DATE (UTC), not facility timezone; exposes patient_name/patient_mrn columns (minimum-necessary review needed).';
    ar.engineReconciliation = diffs.length || rows.length !== 3 || Math.abs(total - 6500) > 0.01 ? 'MISMATCH' : 'MATCH_WITH_BUCKET_MAPPING';
    ar.status = ar.engineReconciliation === 'MISMATCH' ? 'FAIL_RECONCILIATION' : 'PASS_WITH_CONDITIONS';
    ar.notes = `${rows.length} open claims, outstanding ${total}. ${diffs.join('; ')} ${bucketNote}`.trim();
  }

  const lg = byName.get('v_legacy_surgeries_compat');
  if (lg?.executes) {
    const row = (await db.query(`SELECT count(*)::int n, sum(expected_reimbursement)::float exp FROM public.v_legacy_surgeries_compat WHERE facility_id=$1`, [SYN.FAC])).rows[0];
    const rawExp = cases.reduce((a, c) => a + c.expected_reimbursement, 0);
    lg.engineReconciliation = row.n === cases.length && Math.abs(row.exp - rawExp) < 0.01 ? 'RAW_COLUMNS_MATCH' : 'MISMATCH';
    lg.status = lg.engineReconciliation === 'RAW_COLUMNS_MATCH' ? 'PASS_RAW_PASSTHROUGH' : 'FAIL_RECONCILIATION';
    lg.notes = 'Raw surgeries columns (no lifecycle filter). Usable as an engine input; NOT a report-ready metric (includes cancelled/future cases).';
  }

  const cr = byName.get('vw_claims_rcm_summary');
  if (cr?.executes) {
    const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='vw_claims_rcm_summary'`)).rows.map((r) => r.column_name);
    const balCol = cols.find((c) => c === 'outstanding_ar_balance');
    if (balCol) {
      const row = (await db.query(`SELECT count(*)::int n, sum(outstanding_ar_balance)::float bal FROM public.vw_claims_rcm_summary WHERE facility_id=$1`, [SYN.FAC])).rows[0];
      const ok = row.n === 3 && Math.abs(row.bal - 6500) < 0.01;
      cr.engineReconciliation = ok ? 'CLAIM_TOTALS_MATCH' : 'MISMATCH';
      cr.status = ok ? 'PASS_WITH_CONDITIONS' : 'FAIL_RECONCILIATION';
      cr.notes = `${row.n} claims, outstanding ${row.bal} (expected 3 / 6500). Stored claim header amounts, not recomputed from 835 remittance lines.`;
    }
  }

  const engineTotals = aggregateFinancials(cases.map((c) => ({ ...c, id: c.key })), { asOfDate: iso(now) });
  return { results, engineTotals };
}
