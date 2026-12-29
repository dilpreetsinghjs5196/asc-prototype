// Wave 5 Report Providers (PR-142..PR-148):
// Covers remaining UNDER_DEVELOPMENT reports that have partial or configurable data in ASCANALYST
// without inventing uncaptured external clinical, AP, UDI, or cap-table values.
import { kpi, table } from '../dataset/reportDocument.js';
import * as F from '../dataset/caseFields.js';
import { groupBy, pct, sumMetric, val } from './context.js';
import { cols, r2, usdText } from './common.js';
import { proForma, managementPnl } from './finance.js';
import { allocateCaseToSurgeons } from '../../utils/financialMetricEngine.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);

// PR-142 (C8): Rescheduled Cases — PARTIALLY_AVAILABLE (surgeries.status='rescheduled' / rescheduled_at; case_events audit external)
export function rescheduledCases(ctx) {
  const resched = ctx.all.filter((r) =>
    String(r.s?.status || '').toLowerCase() === 'rescheduled' ||
    Boolean(r.s?.rescheduled_from_date || r.s?.rescheduled_at)
  );
  const rows = resched.map((r) => ({
    case_id: F.caseId(r.s),
    date: r.dos,
    surgeon: F.surgeonName(r.s),
    or_room: F.operatingRoom(r.s) ?? F.UNKNOWN,
    rescheduled_from: r.s?.rescheduled_from_date || 'Not recorded',
    status: r.s?.status || 'Rescheduled',
  }));
  const t = table('cases', 'Rescheduled surgical cases', cols('case_id|Case ID', 'date|DOS', 'surgeon|Surgeon', 'or_room|OR Room', 'rescheduled_from|Original date', 'status|Status'), rows);
  t.detail = true;
  return {
    kpis: [
      kpi('totalCases', 'Cases in facility', ctx.all.length, 'integer', 'ACTUAL'),
      kpi('rescheduledCases', 'Rescheduled cases', resched.length, 'integer', 'ACTUAL'),
      kpi('rescheduleRatePct', 'Reschedule rate %', pct(resched.length, ctx.all.length), 'percent', ctx.all.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [t],
    executiveSummary: [`${resched.length} of ${ctx.all.length} cases flagged as rescheduled.`],
    missingData: [{ metric: 'case_events CASE_RESCHEDULED history', reason: 'Historical date-move transitions require querying public.case_events (migration 011) when not attached to surgeries.' }],
    completeness: 'PARTIAL',
  };
}

// PR-143 (E15): Surgeon Revenue Forecast — REQUIRES_ADDITIONAL_DATA (requires approved proForma assumptions)
export function surgeonRevenueForecast(ctx) {
  const pf = proForma(ctx);
  const P = performed(ctx);
  const annualSec = (pf.sections || []).find((s) => s.id === 'annual');
  const yr1Rev = annualSec?.rows?.[1]?.revenue ?? annualSec?.rows?.[0]?.revenue ?? null;
  const yr5Rev = annualSec?.rows?.[5]?.revenue ?? annualSec?.rows?.[annualSec?.rows?.length - 1]?.revenue ?? null;
  const bySurg = new Map();
  let totCents = 0;
  P.forEach((r) => {
    const rev = val(r.f.recognizedRevenue);
    if (rev === null) return;
    const list = F.attributedSurgeons(r.s);
    totCents += Math.round(rev * 100);
    allocateCaseToSurgeons(rev, list).forEach((p, i) => {
      bySurg.set(list[i].name, (bySurg.get(list[i].name) || 0) + Math.round(p.amount * 100));
    });
  });
  const rows = [...bySurg.entries()].map(([surgeon, cents]) => {
    const share = totCents > 0 ? cents / totCents : 0;
    return {
      surgeon,
      share_pct: r2(share * 100),
      yr1_projected: yr1Rev !== null ? r2(yr1Rev * share) : null,
      yr5_projected: yr5Rev !== null ? r2(yr5Rev * share) : null,
      basis: yr1Rev !== null ? 'PROJECTED' : 'UNAVAILABLE',
    };
  }).sort((a, b) => (b.share_pct ?? 0) - (a.share_pct ?? 0));
  return {
    kpis: [
      kpi('surgeons', 'Attributed surgeons', rows.length, 'integer', 'ACTUAL'),
      kpi('yr1FacilityRev', 'Year 1 projected revenue', yr1Rev, 'currency', yr1Rev !== null ? 'PROJECTED' : 'UNAVAILABLE'),
      kpi('yr5FacilityRev', 'Year 5 projected revenue', yr5Rev, 'currency', yr5Rev !== null ? 'PROJECTED' : 'UNAVAILABLE'),
    ],
    sections: [table('bySurgeon', 'Surgeon revenue forecast (share of Pro Forma)', cols('surgeon|Surgeon', 'share_pct|Revenue share %|percent', 'yr1_projected|Year 1 projected|currency', 'yr5_projected|Year 5 projected|currency', 'basis|Basis'), rows)],
    executiveSummary: [yr1Rev !== null ? `Allocated 5-year Pro Forma forecast (${usdText(yr1Rev)} Y1 -> ${usdText(yr5Rev)} Y5) across ${rows.length} surgeons by historical revenue share.` : 'Surgeon revenue forecast unavailable: configure proForma assumptions in Financial Inputs Center.'],
    missingData: pf.missingData || [],
    completeness: yr1Rev !== null ? 'PARTIAL' : 'UNAVAILABLE',
  };
}

// PR-144 (E14): Surgeon Production vs. Target — REQUIRES_ADDITIONAL_DATA (requires surgeon_targets)
export function surgeonProductionVsTarget(ctx) {
  const P = performed(ctx);
  const targets = ctx.config?.surgeonTargets || {};
  const bySurg = groupBy(P, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const rev = sumMetric(rr, 'recognizedRevenue').value;
    const tgt = targets[surgeon] || null;
    return {
      surgeon,
      actual_cases: rr.length,
      target_cases: tgt?.cases ?? null,
      actual_revenue: rev,
      target_revenue: tgt?.revenue ?? null,
      variance_revenue: tgt?.revenue != null && rev !== null ? r2(rev - tgt.revenue) : null,
    };
  }).sort((a, b) => b.actual_cases - a.actual_cases);
  const hasTargets = Object.keys(targets).length > 0;
  return {
    kpis: [
      kpi('surgeons', 'Active surgeons', bySurg.length, 'integer', 'ACTUAL'),
      kpi('actualCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('targetsConfigured', 'Surgeons with targets', Object.keys(targets).length, 'integer', hasTargets ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [table('bySurgeon', 'Surgeon actual production vs target', cols('surgeon|Surgeon', 'actual_cases|Actual cases|integer|sum', 'target_cases|Target cases|integer', 'actual_revenue|Actual revenue|currency|sum', 'target_revenue|Target revenue|currency', 'variance_revenue|Variance|currency'), bySurg)],
    executiveSummary: [hasTargets ? `Compared ${bySurg.length} surgeons against configured production targets.` : 'Surgeon production targets are not configured; showing actual case & revenue baselines only.'],
    missingData: hasTargets ? [] : [{ metric: 'surgeon_targets', reason: 'Per-surgeon case and revenue targets are not configured in facility inputs.' }],
    completeness: hasTargets ? 'COMPLETE' : 'PARTIAL',
  };
}

// PR-145 (G5): Vendor Expenditure — PARTIALLY_AVAILABLE (case implant/supply spend captured; AP vendor invoice lines external)
export function vendorExpenditure(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.specialty(r.s) ?? 'Unknown').map(([specialty, rr]) => {
    const imp = sumMetric(rr, 'implantsCost').value ?? 0;
    const sup = sumMetric(rr, 'suppliesCost').value ?? 0;
    return { specialty, cases: rr.length, implants_spend: imp, supplies_spend: sup, total_material_spend: r2(imp + sup) };
  }).sort((a, b) => b.total_material_spend - a.total_material_spend);
  const t = table('bySpecialty', 'Case-attributed material & implant spend by specialty', cols('specialty|Specialty', 'cases|Cases|integer|sum', 'implants_spend|Implants|currency|sum', 'supplies_spend|Supplies|currency|sum', 'total_material_spend|Total spend|currency|sum'), rows);
  return {
    kpis: [
      kpi('implantsSpend', 'Implant spend (case basis)', t.totals.implants_spend ?? 0, 'currency', 'ACTUAL'),
      kpi('suppliesSpend', 'Supplies spend (case basis)', t.totals.supplies_spend ?? 0, 'currency', 'ACTUAL'),
      kpi('totalSpend', 'Total material spend', t.totals.total_material_spend ?? 0, 'currency', 'ACTUAL'),
    ],
    sections: [t],
    executiveSummary: [`Case-attributed material spend totals ${usdText(t.totals.total_material_spend ?? 0)} across ${P.length} performed cases.`],
    missingData: [{ metric: 'Vendor AP invoice ledger', reason: 'Measured from case implants_cost & supplies_cost; vendor-level AP invoice line items are external.' }],
    completeness: 'PARTIAL',
  };
}

// PR-146 (G10): Inventory Consumption — PARTIALLY_AVAILABLE (case consumption captured; par-level opening/ending UDI counts external)
export function inventoryConsumption(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.cptCodes(r.s)[0] ?? 'No CPT').map(([cpt, rr]) => {
    const imp = sumMetric(rr, 'implantsCost').value ?? 0;
    const sup = sumMetric(rr, 'suppliesCost').value ?? 0;
    return { primary_cpt: cpt, cases: rr.length, implant_cases: rr.filter((r) => (F.implantCost(r.s) ?? 0) > 0).length, implants_cost: imp, supplies_cost: sup };
  }).sort((a, b) => b.cases - a.cases).slice(0, 50);
  const t = table('byCpt', 'Implant & supply consumption by primary CPT', cols('primary_cpt|Primary CPT', 'cases|Cases|integer|sum', 'implant_cases|Implant cases|integer|sum', 'implants_cost|Implants cost|currency|sum', 'supplies_cost|Supplies cost|currency|sum'), rows);
  return {
    kpis: [
      kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('implantCases', 'Cases consuming implants', P.filter((r) => (F.implantCost(r.s) ?? 0) > 0).length, 'integer', 'ACTUAL'),
      kpi('totalConsumed', 'Consumed material cost', r2((t.totals.implants_cost ?? 0) + (t.totals.supplies_cost ?? 0)), 'currency', 'ACTUAL'),
    ],
    sections: [t],
    executiveSummary: [`Tracked case-level implant & supply consumption across ${P.length} performed cases.`],
    missingData: [{ metric: 'Par-level opening/ending UDI inventory ledger', reason: 'Opening/ending stock quantities require barcode/UDI par-level inventory counts.' }],
    completeness: 'PARTIAL',
  };
}

// PR-147 (G13): Actual vs. Estimated Supply Costs — PARTIALLY_AVAILABLE (actual supplies_cost captured; preference-card baseline external)
export function actualVsEstimatedSupplyCosts(ctx) {
  const P = performed(ctx);
  const cards = ctx.config?.preferenceCards || {};
  const rows = groupBy(P, (r) => F.specialty(r.s) ?? 'Unknown').map(([specialty, rr]) => {
    const act = sumMetric(rr, 'suppliesCost').value ?? 0;
    const est = cards[specialty] != null ? r2(Number(cards[specialty]) * rr.length) : null;
    return {
      specialty,
      cases: rr.length,
      actual_supplies: act,
      estimated_supplies: est,
      variance: est !== null ? r2(act - est) : null,
    };
  }).sort((a, b) => b.actual_supplies - a.actual_supplies);
  const hasCards = Object.keys(cards).length > 0;
  const t = table('bySpecialty', 'Actual vs estimated supply costs by specialty', cols('specialty|Specialty', 'cases|Cases|integer|sum', 'actual_supplies|Actual supplies|currency|sum', 'estimated_supplies|Preference card est|currency|sum', 'variance|Variance|currency|sum'), rows);
  return {
    kpis: [
      kpi('actualSupplies', 'Actual supplies cost', t.totals.actual_supplies ?? 0, 'currency', 'ACTUAL'),
      kpi('estimatedSupplies', 'Preference-card baseline', hasCards ? (t.totals.estimated_supplies ?? 0) : null, 'currency', hasCards ? 'EXPECTED' : 'UNAVAILABLE'),
    ],
    sections: [t],
    executiveSummary: [hasCards ? `Compared actual supplies (${usdText(t.totals.actual_supplies ?? 0)}) against preference-card baseline.` : `Actual supplies cost is ${usdText(t.totals.actual_supplies ?? 0)}; preference-card unit cost baseline not loaded.`],
    missingData: hasCards ? [] : [{ metric: 'surgeon_preference_cards baseline cost', reason: 'Estimated supply baseline from surgeon_preference_cards is not attached.' }],
    completeness: hasCards ? 'COMPLETE' : 'PARTIAL',
  };
}

// PR-148 (H5): Investor Performance Report — REQUIRES_ADDITIONAL_DATA (cap table & distributions external)
export function investorPerformanceReport(ctx) {
  const pnl = managementPnl(ctx);
  const ebitda = pnl.kpis?.find((k) => k.id === 'ebitda')?.value ?? null;
  const rev = pnl.kpis?.find((k) => k.id === 'recognizedRevenue')?.value ?? null;
  const dist = ctx.config?.investorDistributions ?? null;
  const rows = [
    { metric: 'Recognized revenue (period)', value: usdText(rev), basis: rev !== null ? 'EXPECTED' : 'UNAVAILABLE' },
    { metric: 'Facility EBITDA (management basis)', value: usdText(ebitda), basis: ebitda !== null ? 'EXPECTED' : 'UNAVAILABLE' },
    { metric: 'Investor cash distributions', value: dist !== null ? usdText(dist) : 'Unavailable', basis: dist !== null ? 'ACTUAL' : 'UNAVAILABLE' },
  ];
  return {
    kpis: [
      kpi('recognizedRevenue', 'Recognized revenue', rev, 'currency', rev !== null ? 'EXPECTED' : 'UNAVAILABLE'),
      kpi('ebitda', 'Facility EBITDA (mgmt basis)', ebitda, 'currency', ebitda !== null ? 'EXPECTED' : 'UNAVAILABLE'),
      kpi('distributions', 'Investor distributions', dist, 'currency', dist !== null ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [table('investor', 'Investor performance summary', cols('metric|Metric', 'value|Value', 'basis|Basis'), rows)],
    executiveSummary: ['Combines facility operating performance with equity/distribution inputs when configured.'],
    missingData: [
      ...(pnl.missingData || []),
      ...(dist === null ? [{ metric: 'Cap table & distributions ledger', reason: 'Ownership percentages and equity distributions are maintained outside the clinical DB.' }] : []),
    ],
    completeness: ebitda !== null && dist !== null ? 'COMPLETE' : 'PARTIAL',
  };
}
