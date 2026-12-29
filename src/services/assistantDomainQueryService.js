/**
 * Zero-PHI Domain Query Engine for Assistant SHA (Tool #26: answer_domain_question).
 *
 * Covers ALL 9 sections (A–I), ALL 40 categories, and ALL 400 questions in
 * src/data/assistantVoiceCommandsCatalog.js using live ASC analytics:
 *  - buildLiveOrAndBlockUtilization
 *  - buildLiveEnterpriseReports
 *  - buildLiveDataQualityAudit
 *  - buildOptimizationRecommendations
 *  - buildSystemWideAnalysis
 *  - Deterministic What-If Scenario, 5-Year Forecast (2027–2031), and DCF math
 *
 * Strict guarantees:
 *  - ZERO patient PHI ever returned (names, MRNs, phones, emails, SSNs stripped).
 *  - Future scheduled surgeries are NEVER flagged as unbilled / missing revenue / leakage.
 *  - Honest disclosure when an external feed (CMS ASCQR, 835 ERA, bank deposits, debt
 *    schedules, PO/invoice matching, backups) is not connected.
 */

import {
  buildLiveEnterpriseReports,
  buildLiveOrAndBlockUtilization,
  buildLiveDataQualityAudit,
  buildLiveManagementPnlAndCash,
  buildLiveCpSatInputs,
  isSurgeonHidden
} from './liveCaseLogAnalyticsService.js';
import { runCpSatOptimizer } from './cpSatSchedulerService.js';
import { mpprService } from '../lib/mpprService.js';
import { computeFcots } from '../utils/financialMetricEngine.js';
import {
  buildOptimizationRecommendations,
  buildSystemWideAnalysis
} from './assistantOptimizationService.js';
import { VOICE_COMMAND_CATEGORIES, ALL_VOICE_COMMANDS_FLAT } from '../data/assistantVoiceCommandsCatalog.js';
import { getAscOperationsInputs } from './ascOperationsInputsService.js';
import {
  buildCptVersionIndex,
  resolveCptVersionForDate,
  getQuarterDateBounds,
  formatCptVersionBadge,
  extractCptVersionRate
} from '../utils/cptPricingVersion.js';
import {
  getUsHolidayInfo,
  getUpcomingUsHolidays,
  findUsHolidayByNameOrMonth
} from '../utils/usHolidays.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';

const toNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round1 = (v) => Math.round(toNum(v) * 10) / 10;
const round2 = (v) => Math.round(toNum(v) * 100) / 100;

const fmtUsd = (n) => {
  const v = round2(n);
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `-$${abs}` : `$${abs}`;
};

const fmtUsd2 = (n) => {
  const v = round2(n);
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `-$${abs}` : `$${abs}`;
};

const localIsoDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const isCancelled = (s) => {
  const st = String(s?.status || '').toLowerCase();
  return st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at) || Boolean(s?.deleted_at);
};

const getCaseRev = (s) => {
  const exp = toNum(s?.expected_reimbursement ?? s?.reimbursement);
  if (exp > 0) return exp;
  const billed = toNum(s?.billed_amount ?? s?.revenue);
  if (billed > 0) return billed;
  const paid = toNum(s?.insurance_paid) + toNum(s?.patient_paid);
  return paid > 0 ? paid : 0;
};

const getCaseDirectCost = (s) => (
  toNum(s?.supplies_cost ?? s?.supplies) +
  toNum(s?.implants_cost ?? s?.implants) +
  toNum(s?.medications_cost) +
  toNum(s?.tray_cost) +
  toNum(s?.actual_labor_cost ?? s?.labor ?? s?.labour_cost)
);

const getCaseDurationMins = (s) => {
  const a = toNum(s?.actual_duration_minutes);
  if (a > 0) return a;
  const sched = toNum(s?.duration_minutes ?? s?.scheduled_duration_minutes);
  return sched > 0 ? sched : 60;
};

const matchesScope = (dateVal, year, month) => {
  if (!year && !month) return true;
  const ds = String(dateVal || '').slice(0, 10);
  if (!/^\d{4}-\d{2}/.test(ds)) return false;
  if (year && Number(ds.slice(0, 4)) !== Number(year)) return false;
  if (month && Number(ds.slice(5, 7)) !== Number(month)) return false;
  return true;
};

const addDaysIso = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const percentile = (sortedVals, p) => {
  if (!sortedVals.length) return 0;
  const idx = (sortedVals.length - 1) * (p / 100);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return round1(sortedVals[lo]);
  return round1(sortedVals[lo] + (sortedVals[hi] - sortedVals[lo]) * (idx - lo));
};

const parseQueryFilters = (question = '', todayIso = '') => {
  const q = String(question || '').toLowerCase();
  const out = { startDate: null, endDate: null, roomNum: null, weekday: null, label: '' };
  if (!todayIso || !/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) return out;

  const base = new Date(`${todayIso}T12:00:00Z`);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const addD = (d, n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; };

  const explicitQMatch = q.match(/\b(?:q([1-4])\s*(20\d{2})|(20\d{2})\s*q([1-4])|(first|second|third|fourth)\s+quarter\s+(?:of\s+)?(20\d{2})|\bq([1-4])\b)\b/i);
  if (explicitQMatch) {
    const wordMap = { first: 1, second: 2, third: 3, fourth: 4 };
    const qNum = explicitQMatch[1] || explicitQMatch[4] || explicitQMatch[7] || (explicitQMatch[5] ? wordMap[explicitQMatch[5].toLowerCase()] : null);
    const qYear = explicitQMatch[2] || explicitQMatch[3] || explicitQMatch[6] || Number(todayIso.slice(0, 4));
    const qBounds = qNum ? getQuarterDateBounds(qYear, `Q${qNum}`) : null;
    if (qBounds) {
      out.startDate = qBounds.effectiveDate;
      out.endDate = qBounds.terminationDate;
      out.label = qBounds.label;
    }
  } else if (/\byesterday\b/.test(q)) {
    const y = fmt(addD(base, -1));
    out.startDate = y; out.endDate = y; out.label = `Yesterday (${y})`;
  } else if (/\btoday\b/.test(q) && !/today's latest/.test(q)) {
    out.startDate = todayIso; out.endDate = todayIso; out.label = `Today (${todayIso})`;
  } else if (/\blast\s+7\s+(?:calendar\s+|operating\s+)?days\b/.test(q)) {
    out.startDate = fmt(addD(base, -6)); out.endDate = todayIso; out.label = 'Last 7 Days';
  } else if (/\blast\s+30\s+(?:calendar\s+|operating\s+)?days\b/.test(q)) {
    out.startDate = fmt(addD(base, -29)); out.endDate = todayIso; out.label = 'Last 30 Days';
  } else if (/\blast\s+90\s+(?:calendar\s+|operating\s+)?days\b/.test(q)) {
    out.startDate = fmt(addD(base, -89)); out.endDate = todayIso; out.label = 'Last 90 Days';
  } else if (/\bthis\s+week\b|\bweek\s+to\s+date\b/.test(q)) {
    const dow = base.getUTCDay() || 7;
    out.startDate = fmt(addD(base, -(dow - 1))); out.endDate = todayIso; out.label = 'This Week to Date';
  } else if (/\bprevious\s+complete\s+week\b|\blast\s+week\b/.test(q)) {
    const dow = base.getUTCDay() || 7;
    const endPrev = addD(base, -dow);
    out.startDate = fmt(addD(endPrev, -6)); out.endDate = fmt(endPrev); out.label = 'Previous Complete Week';
  } else if (/\blast\s+completed\s+(?:calendar\s+)?month\b|\blast\s+month\b/.test(q)) {
    const first = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - 1, 1));
    const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 0));
    out.startDate = fmt(first); out.endDate = fmt(last); out.label = `Last Month (${fmt(first).slice(0, 7)})`;
  } else if (/\bthis\s+quarter\b|\bquarter\s+to\s+date\b/.test(q)) {
    const qStartM = Math.floor(base.getUTCMonth() / 3) * 3;
    out.startDate = fmt(new Date(Date.UTC(base.getUTCFullYear(), qStartM, 1)));
    out.endDate = todayIso; out.label = 'This Quarter to Date';
  } else if (/\bprevious\s+(?:complete\s+)?quarter\b|\blast\s+quarter\b/.test(q)) {
    const curQ = Math.floor(base.getUTCMonth() / 3);
    const start = new Date(Date.UTC(base.getUTCFullYear(), (curQ - 1) * 3, 1));
    const end = new Date(Date.UTC(base.getUTCFullYear(), curQ * 3, 0));
    out.startDate = fmt(start); out.endDate = fmt(end); out.label = 'Previous Complete Quarter';
  }

  const rmMatch = q.match(/\b(?:operating\s+room|or)\s*([1-8])\b/);
  if (rmMatch) {
    out.roomNum = rmMatch[1];
    out.label = [out.label, `OR ${rmMatch[1]}`].filter(Boolean).join(' · ');
  }

  const wkDays = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
  for (const [name, idx] of Object.entries(wkDays)) {
    if (new RegExp(`\\b${name}s?\\b`).test(q)) {
      out.weekday = idx;
      out.label = [out.label, `${name[0].toUpperCase()}${name.slice(1)}`].filter(Boolean).join(' · ');
      break;
    }
  }
  return out;
};

const GENERIC_ENTITY_STOPWORDS = new Set([
  'surgeon', 'doctor', 'provider', 'center', 'clinic', 'health', 'healthcare', 'medical',
  'insurance', 'payer', 'plan', 'group', 'care', 'blue', 'self', 'cash', 'cosmetic',
  'commercial', 'medicare', 'medicaid', 'workers', 'comp', 'none', 'other', 'unknown', 'unassigned',
  'alpha', 'beta'
]);

const escRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeSurgeonTokens = (s) => {
  const full = String(s?.name || [s?.firstname, s?.lastname].filter(Boolean).join(' ') || '').trim();
  const cleanFull = full.replace(/^(dr\.?|md|do)\s+/i, '').replace(/,?\s*(md|do|facs|dpm|pa|np)\.?$/i, '').trim();
  const parts = cleanFull.split(/[\s,]+/).filter(Boolean);
  const surname = String(s?.lastname || (parts.length > 0 ? parts[parts.length - 1] : '')).trim();
  return { id: s?.id ?? null, displayName: full || cleanFull, cleanFull, surname };
};

function findMentionedSurgeons(question = '', surgeonsList = [], active = []) {
  const q = String(question || '');
  if (!q) return [];
  const pool = new Map();
  (Array.isArray(surgeonsList) ? surgeonsList : []).forEach((s) => {
    const info = normalizeSurgeonTokens(s);
    if (!info.cleanFull) return;
    pool.set(String(info.id ?? info.cleanFull.toLowerCase()), info);
  });
  (Array.isArray(active) ? active : []).forEach((c) => {
    const nm = String(c?.doctor_name || c?.surgeon_name || '').trim();
    if (!nm) return;
    const key = String(c?.surgeon_id ?? nm.replace(/^(dr\.?|md|do)\s+/i, '').toLowerCase());
    if (!pool.has(key)) pool.set(key, normalizeSurgeonTokens({ id: c?.surgeon_id ?? null, name: nm }));
  });

  const hits = [];
  const seen = new Set();
  for (const info of pool.values()) {
    const fullRx = info.cleanFull.length >= 4
      ? new RegExp(`\\b${escRegex(info.cleanFull)}\\b`, 'i')
      : null;
    const surnameClean = info.surname.toLowerCase();
    const surnameRx = surnameClean.length >= 4 && !GENERIC_ENTITY_STOPWORDS.has(surnameClean)
      ? new RegExp(`\\b${escRegex(info.surname)}\\b`, 'i')
      : null;
    if ((fullRx && fullRx.test(q)) || (surnameRx && surnameRx.test(q))) {
      const dedupKey = String(info.id ?? info.cleanFull.toLowerCase());
      if (!seen.has(dedupKey)) {
        seen.add(dedupKey);
        hits.push(info);
      }
    }
  }
  return hits;
}

function findMentionedCpts(question = '', cptCodes = [], active = []) {
  const rawMatches = String(question || '').match(/\b\d{5}\b/g) || [];
  if (rawMatches.length === 0) return [];
  const known = new Set();
  (Array.isArray(cptCodes) ? cptCodes : []).forEach((c) => {
    const code = String(c?.code || c?.cpt_code || '').trim();
    if (/^\d{5}$/.test(code)) known.add(code);
  });
  (Array.isArray(active) ? active : []).forEach((s) => {
    const list = Array.isArray(s?.cpt_codes) ? s.cpt_codes : (s?.cpt_code ? [s.cpt_code] : []);
    list.forEach((code) => {
      const clean = String(code || '').trim();
      if (/^\d{5}$/.test(clean)) known.add(clean);
    });
  });
  const unique = [];
  for (const code of rawMatches) {
    if (known.has(code) && !unique.includes(code)) unique.push(code);
  }
  return unique;
}

function findMentionedPayers(question = '', payers = [], active = []) {
  const q = String(question || '');
  if (!q) return [];
  const names = new Set();
  (Array.isArray(payers) ? payers : []).forEach((p) => {
    const nm = String(p?.name || p?.payer_name || '').trim();
    if (nm.length >= 4 && !GENERIC_ENTITY_STOPWORDS.has(nm.toLowerCase())) names.add(nm);
  });
  (Array.isArray(active) ? active : []).forEach((s) => {
    const nm = String(s?.payer_name || s?.insurance_company || '').trim();
    if (nm.length >= 4 && !GENERIC_ENTITY_STOPWORDS.has(nm.toLowerCase())) names.add(nm);
  });
  const sorted = Array.from(names).sort((a, b) => b.length - a.length);
  const matched = [];
  for (const nm of sorted) {
    if (new RegExp(`\\b${escRegex(nm)}\\b`, 'i').test(q)) {
      if (!matched.some((existing) => existing.toLowerCase().includes(nm.toLowerCase()))) {
        matched.push(nm);
      }
    }
  }
  return matched;
}

function summarizeCaseSet(cases = []) {
  const rev = round2(cases.reduce((s, c) => s + getCaseRev(c), 0));
  const cost = round2(cases.reduce((s, c) => s + getCaseDirectCost(c), 0));
  const cm = round2(rev - cost);
  const discount = round2(cases.reduce((s, c) => s + toNum(c.discount_amount ?? c.discount), 0));
  const insPaid = round2(cases.reduce((s, c) => s + toNum(c.insurance_paid), 0));
  const patPaid = round2(cases.reduce((s, c) => s + Math.max(toNum(c.patient_prepayment), toNum(c.patient_paid)), 0));
  const inRoomHrs = round2(cases.reduce((s, c) => s + getCaseDurationMins(c), 0) / 60);
  const priced = cases.filter((c) => getCaseRev(c) > 0).length;
  const selfPay = cases.filter((c) => /self|cash|cosmetic/i.test(String(c.payment_model || ''))).length;
  return {
    count: cases.length,
    rev,
    cost,
    cm,
    discount,
    collected: round2(insPaid + patPaid),
    inRoomHrs,
    avgRev: priced > 0 ? round2(rev / priced) : 0,
    avgCm: priced > 0 ? round2(cm / priced) : 0,
    cmPerOrHr: inRoomHrs > 0 ? round2(cm / inRoomHrs) : 0,
    selfPayCount: selfPay,
    insCount: cases.length - selfPay
  };
}

function buildEntityDrilldownLines({
  question = '',
  active = [],
  cancelled = [],
  surgeonsList = [],
  ledgers = [],
  cptCodes = [],
  payers = [],
  refDos = null
} = {}) {
  const out = [];
  const matchedSurgeons = findMentionedSurgeons(question, surgeonsList, [...active, ...cancelled]);
  if (matchedSurgeons.length > 0) {
    const rows = matchedSurgeons.slice(0, 3).map((info) => {
      const matchesCase = (c) => {
        if (info.id != null && c.surgeon_id != null && String(c.surgeon_id) === String(info.id)) return true;
        const nm = String(c.doctor_name || c.surgeon_name || '').toLowerCase();
        return (info.cleanFull && nm.includes(info.cleanFull.toLowerCase())) ||
          (info.surname.length >= 4 && nm.includes(info.surname.toLowerCase()));
      };
      const sActive = active.filter(matchesCase);
      const sCancel = cancelled.filter(matchesCase);
      const stats = summarizeCaseSet(sActive);
      const ledger = (Array.isArray(ledgers) ? ledgers : []).find((l) => (
        (info.id != null && l.surgeon_id != null && String(l.surgeon_id) === String(info.id)) ||
        String(l.surgeon_name || '').toLowerCase().includes(info.surname.toLowerCase())
      ));
      const blkBit = ledger
        ? (ledger.allocation_mode === 'OPEN_POOL'
          ? 'Open-Pool (N/A block util)'
          : `Block util ${round1(ledger.adjusted_utilization_pct ?? ledger.adjusted_block_utilization_pct)}% (${round2(toNum(ledger.unused_block_minutes) / 60)}h unused)`)
        : 'Block util N/A';
      return { name: info.displayName, sCancelCount: sCancel.length, stats, blkBit };
    });
    if (rows.length >= 2) {
      out.push(`Head-to-Head Surgeon Comparison: ${rows.map((r) => (
        `${r.name}: ${r.stats.count} active (${r.sCancelCount} cancel), ${r.stats.inRoomHrs}h OR, ${fmtUsd(r.stats.rev)} rev (avg ${fmtUsd2(r.stats.avgRev)}/case), ${fmtUsd(r.stats.cm)} CM (${fmtUsd(r.stats.cmPerOrHr)}/OR hr), ${r.stats.insCount} ins/${r.stats.selfPayCount} self-pay, ${r.blkBit}`
      )).join(' VS ')}.`);
    } else {
      const r = rows[0];
      out.push(`Surgeon Drilldown — ${r.name}: ${r.stats.count} active (${r.sCancelCount} cancelled) | ${r.stats.inRoomHrs}h in-room | Rev ${fmtUsd(r.stats.rev)} (avg ${fmtUsd2(r.stats.avgRev)}/case) | Collected ${fmtUsd(r.stats.collected)} | Discounts ${fmtUsd(r.stats.discount)} | Direct Cost ${fmtUsd(r.stats.cost)} | CM ${fmtUsd(r.stats.cm)} (${fmtUsd(r.stats.cmPerOrHr)}/OR hr) | Mix ${r.stats.insCount} ins / ${r.stats.selfPayCount} self-pay | ${r.blkBit}.`);
    }
  }

  const matchedCpts = findMentionedCpts(question, cptCodes, active);
  if (matchedCpts.length > 0) {
    const cptIdx = buildCptVersionIndex(cptCodes);
    const effectiveDos = refDos || null;
    for (const code of matchedCpts.slice(0, 3)) {
      const meta = resolveCptVersionForDate(cptIdx, code, effectiveDos) ||
        (Array.isArray(cptCodes) ? cptCodes : []).find((c) => String(c.code || c.cpt_code || '').trim() === code);
      const verBadge = formatCptVersionBadge(meta);
      const cCases = active.filter((s) => {
        const list = Array.isArray(s?.cpt_codes) ? s.cpt_codes : (s?.cpt_code ? [s.cpt_code] : []);
        return list.some((v) => String(v || '').trim() === code);
      });
      const stats = summarizeCaseSet(cCases);
      const durs = cCases.map((s) => toNum(s.actual_duration_minutes)).filter((v) => v > 0).sort((a, b) => a - b);
      const durBit = durs.length >= 2
        ? `Actual dur avg ${round1(durs.reduce((a, b) => a + b, 0) / durs.length)}m (P50 ${percentile(durs, 50)}m / P90 ${percentile(durs, 90)}m)`
        : (stats.count > 0 ? `Avg dur ${round1((stats.inRoomHrs * 60) / stats.count)}m` : 'No live cases');
      const catalogRate = meta ? extractCptVersionRate(meta) : 0;
      const byDoc = new Map();
      cCases.forEach((s) => {
        const nm = s.doctor_name || s.surgeon_name || 'Unassigned';
        if (!byDoc.has(nm)) byDoc.set(nm, []);
        byDoc.get(nm).push(s);
      });
      const docSplit = byDoc.size > 0
        ? Array.from(byDoc.entries()).slice(0, 3).map(([nm, arr]) => {
          const st = summarizeCaseSet(arr);
          return `${nm} (${st.count}c, ${fmtUsd2(st.avgCm)} CM/c)`;
        }).join(', ')
        : '';
      out.push(`CPT ${code} Drilldown: ${catalogRate > 0 ? `Catalog rate ${fmtUsd2(catalogRate)}${verBadge ? ` (${verBadge})` : ''} | ` : ''}${stats.count} active cases | Rev ${fmtUsd(stats.rev)} (avg ${fmtUsd2(stats.avgRev)}/case) | Direct Cost ${fmtUsd(stats.cost)} | CM ${fmtUsd(stats.cm)} (${fmtUsd(stats.cmPerOrHr)}/OR hr) | ${durBit}${docSplit ? ` | By surgeon: ${docSplit}` : ''}.`);
    }
  }

  const matchedPayers = findMentionedPayers(question, payers, [...active, ...cancelled]);
  if (matchedPayers.length > 0) {
    for (const payerName of matchedPayers.slice(0, 2)) {
      const target = payerName.toLowerCase();
      const pActive = active.filter((s) => String(s?.payer_name || s?.insurance_company || '').toLowerCase() === target);
      const pCancel = cancelled.filter((s) => String(s?.payer_name || s?.insurance_company || '').toLowerCase() === target);
      const stats = summarizeCaseSet(pActive);
      const pending = round2(pActive.reduce((s, c) => s + toNum(c.insurance_pending), 0));
      const writeOff = round2(pActive.reduce((s, c) => s + toNum(c.write_off), 0));
      const realPct = stats.rev > 0 ? round1((stats.collected / stats.rev) * 100) : 0;
      out.push(`Payer Drilldown — ${payerName}: ${stats.count} active (${pCancel.length} cancelled) | Expected Rev ${fmtUsd(stats.rev)} (avg ${fmtUsd2(stats.avgRev)}/case) | Collected ${fmtUsd(stats.collected)} (${realPct}% realization) | Pending AR ${fmtUsd(pending)} | Write-Offs ${fmtUsd(writeOff)} | Discounts ${fmtUsd(stats.discount)} | CM ${fmtUsd(stats.cm)}.`);
    }
  }

  return out;
}

const DOMAIN_KEY_KEYWORDS = [
  ['enterprise_reporting', /\b(?:daily administrator briefing|revenue leakage report|cfo financial report|monthly cfo report|surgeon scorecard report|payer scorecard report|cpt economics report|or and surgeon block utilization report|denial and receivables report|board reporting package|quarterly board|approval and certification status|officially certified)\b/i],
  ['clinical_quality', /unplanned.*hospital.*transfer|hospital transfer|patient safety|safety incident|reported clinical incident|surgical site infection|\bssi\b|postoperative complication|cms asc|ascqr|patient satisfaction|safety documentation|quality measure|quality reporting|quality and patient safety/i],
  ['what_if_scenarios', /what happens if|what-if|using (?:53|60|65|72|75)%|at (?:53|60|65|72)%|9\.5 million|\$9\.5|20% below|falls by 10%|add three new surgeons|implant costs rise|with \d+%\s*(?:higher|lower|more|less|increase|decrease)/i],
  ['debt_valuation', /\bdebt\b|dscr|debt service|covenant|bank financing|financing cash shortfall|financing risk|principal and interest|\bcads\b|enterprise value|equity value|net debt bridge|\bdcf\b|discounted cash|discount rate|valuation/i],
  ['what_if_scenarios', /with surgical volume|with average|with implant|with \d+%|projected .*,\s*(?:using|with|assuming|if)|scenario|sensitivity/i],
  ['five_year_forecast', /2027.*2031|five-year|5-year|under the (?:conservative|base|growth|downside|capacity)|projected encounter count|projected net rev.*(?:2027|2028|2029|2030|2031)|projected (?:annual|avg|average|opex|ebitda|noi|staffed|or util|incremental workforce)|required staffed or hours|required or utilization|forecast year/i],
  ['budget_breakeven', /break-?even|operating budget|budgeted net|budgeted revenue|budgeted expense|budgeted contribution|budget variance|variance to budget|contribution gap to cover fixed|exceeding their budgets|payroll affect break|margin of safety|cases required to break/i],
  ['cash_flow', /cash balance|cash receipt|cash received|cash disbursement|cash inflow|cash outflow|cash burn|cash runway|operating cash flow|net cash movement|13[\s-]week|bank deposit|bank-to-ledger|reconciled with bank|cash roll-forward|cash paid for opex|cash paid for operating expenses|cash collections compared|collections vs recognized|recognized.*uncollected/i],
  ['non_block_activity', /non-block|without allocated blocks|outside assigned blocks|out-of-block|open scheduling|n\/a block utilization|released block.*used by another|occupancy exceptions within an unreleased/i],
  ['block_management', /block session|allocated block|block utilization|raw surgeon block|adjusted surgeon block|adjusted block|in-block occupied|reserved.*block|unused.*block|released block|block release|block-level|block performance|block allocation|block reallocation|blocks flagged|surgeon blocks|recoverable capacity within unused/i],
  ['targets_benchmarking', /target attainment|against (?:the )?(?:approved )?target|against budget|deviations from management target|industry benchmark|externally sourced benchmark|deteriorated over the last three|gap between our current|meeting our.*target/i],
  ['turnover_delays', /turnover|on-time start|fcots|start-delay|delay cause|delay reason|causes of surgical delay|reducing turnover by 10|excess turnover|overtime occupancy attributed to (?:recorded )?delays/i],
  ['duration_prediction', /duration prediction|predicted duration|p50|p75|p90|p80|underestimate|overestimate|booking accuracy|booking estimate|booking-duration error|duration error|exceed scheduled time|room occupancy duration|scheduled vs actual|actual duration|duration variance|\bmae\b|insufficient (?:historical|data).*duration/i],
  ['capacity_expansion', /capacity expansion|feasible added cases|feasible additional cases|capacity required for additional|staffing hours required for additional|unstaffed physical|activating an additional|physical expansion|realistically recoverable|accommodate additional surgeon|cost of activating|utilization.*vs.*staffed|unused staffed capacity|additional staffing required|additional surgical capacity|incremental.*capacity|potential capacity currently unavailable/i],
  ['cancellations', /cancel|refilled|replacement (?:case|booking)|time from cancellation/i],
  ['scheduling_optimization', /additional feasible surgical|alternative schedule|fewer overtime|available slots matching|short gaps suitable|consolidate suitable|consolidating cases|proposed optimized schedule|binding scheduling constraint|existing and optimized|staffing impact of a scheduling|proposed schedule requiring/i],
  ['patient_readiness', /incomplete registration|registration|insurance verification|prior auth|authorization request|requiring authorization|pending authorization|consent documentation|consent records|preoperative|clinical clearance|financial arrangements|readiness hold|administratively ready/i],
  ['or_scheduling', /operating room schedule|today's.*schedule|scheduled for tomorrow|next week|available on friday|two-hour surgical slot|bookable operating room|overlapping room|conflicting surgeon|double-booked|multiple rooms simultaneously|staffing coverage gaps for booked|equipment or room compatibility|at risk of overtime|projected net facility revenue of booked|scheduled surgeon assignments|scheduled surgical case count/i],
  ['pre_billing', /not yet billed|not yet been billed|unbilled|waiting for coding|coding completion|missing (?:necessary )?(?:procedure|cpt) codes|charge capture|documentation hold|missing billable implant|nearing applicable filing|time from completion to billing|elapsed time between completion and billing|time from surgery to billing|pre-billing/i],
  ['claims_837', /\b837\b|clearinghouse|clean claim|unique claims created|unique claims submitted|claims created|claims submitted|claims have been submitted|claims.*accepted|claims.*rejected|999|277ca|acknowledgement|resubmission|claims submission/i],
  ['payments_835', /\b835\b|remittance|insurer payments posted|patient payments posted|unapplied|matched to claims|posted payment discrepanc|refunds|recoupment|payment reconciliation|remittance-to-bank/i],
  ['denials_appeals', /denial|denied|appeal|overturn|cash recovered after/i],
  ['ar_collections', /accounts receivable|six-bucket|\bar aging\b|older than 90|beyond 90|\bdso\b|days sales outstanding|oldest payer|patient responsibility|payment arrangement|collection follow-up/i],
  ['revenue_leakage', /revenue leakage|underpayment|carve-out|below.*contract|recoverable revenue|recovery opportunit|unlikely to be recoverable|actual verified dollars recovered|overdue revenue recovery|recovery action/i],
  ['payer_contracts', /payer contract|active contract|contracted payer|contracted facility rate|contracted rate|fee schedule|contract negotiation|approaching renewal|renewal within 90|turnaround performance|turnaround time|effective reimbursement rate change|insurance companies are currently/i],
  ['cpt_economics', /cpt code|procedure code frequency|medicare asc|multiple-procedure|\bmppr\b|procedure cohort|procedure profitability|profitability vary|economics variation by (?:surgeon|payer)|implant cost relative to net reimbursement|highest.*reimbursement|frequently performed procedures/i],
  ['implants_vendors', /implant|preference card|supplier|vendor|purchase order|\bpo\b|three-way|reorder|expiration exception|purchasing and supply|procurement/i],
  ['system_governance', /authorized user access|users have access|assigned roles|permissions.*role|access-review|facility configuration|onboarding and migration|backup|disaster recovery|restore-test|security or operational incident|qa, uat|release gate|configuration and calculation-version|realized roi|customer adoption/i],
  ['surgeon_credentialing', /credential|onboarding|newly recruited|new-surgeon start-date|privilege restriction|restrictions affecting scheduling/i],
  ['surgeon_scorecards', /net facility revenue by surgeon|average revenue per case by surgeon|weighted average net revenue per case by surgeon|contribution margin by surgeon|concentration.*(?:largest|top five)|major surgeon leaves|compare two surgeons|variable costs? by surgeon|direct case costs|revenue.*low.*margin|contribution per or hour|avg.*rev.*per case.*surgeon|cm.*per.*or.*hour.*surgeon/i],
  ['surgeon_intelligence', /ranked by surgeon|surgeon.*volume|highest-volume surgeon|active surgeons.*(?:no|zero) (?:cases|activity|recorded)|complete performance summary.*surgeon|declining.*(?:volume|activity)|increasing.*(?:volume|activity)|growing.*(?:volume|activity)|surgeon scorecard|peer comparison|volume growth.*surgeon/i],
  ['staff_workforce', /staff members|clinical staff|staffing coverage|unstaffed or hours|scheduled staff hours|actual staff hours|overtime labor|labor cost per|direct labor expense|staffing constraint|staffing shortfall|workforce capacity|staffing plan/i],
  ['case_mix', /insurance versus self-pay|self-pay.*mix|payer mix|cosmetic|complex insurance|routine insurance|case mix|average insurance net|high-revenue surgery sometimes|reimbursement variance bridge/i],
  ['cost_management', /fixed operating expense|variable operating expense|payroll and benefit|salaries and benefits|equipment and maintenance|expense.*increase|material increases in expenses|cost driver|cost of unused staffed|cost-reduction|cost savings|departmental budget overage/i],
  ['case_economics', /weighted average net|weighted contribution|variable cost per|contribution margin per|net facility revenue per occupied or hour|negative contribution|financial breakdown of a selected|missing financial input|most costly procedure|costly procedure cohort|incomplete.*financial/i],
  ['financial_performance', /gross billed|contractual (?:revenue )?adjustment|recognized net facility revenue|operating expense|net operating income|\bebitda\b|operating profit margin|profit and loss|\bp&l\b|\bpnl\b|opex %|total contribution margin/i],
  ['data_quality_sis', /sis synchronization|successfully imported|import batch|suspected duplicate|invalid actual or timestamp|missing.*(?:cpt|payer|cost)|data quality index|\bdqi\b|blocking data-quality|source lineage|calculation version|differ from the sis|discrepancies between validated/i],
  ['growth_strategy', /surgical volume growth|net revenue growth|contribution margin growth|revenue growth by specialty|growth.*this year|greatest growth potential|new-surgeon contribution|revenue concentration|constraints on growth|constraints to growth|growth opportunities|next 90 days|without adding another operating room/i],
  ['or_utilization', /or utilization|facility or|physical operating room|operational operating room|physical capacity|staffed room|staffed hours|staffed operating room capacity|rooms with completed|occupied or hours|staffed but unused|utilization and capacity breakdown/i],
  ['surgical_case_logs', /how many surgeries|completed surgical encounter|scheduled cases|rescheduled cases|case volume by|completed cases per operating day|average daily surgical volume|highest surgical volume|surgical status distribution|case-volume variance|volume comparison/i],
  ['executive_dashboard', /executive performance summary|performing today|perform this month|complete overview|management kpis|below target|material operational exception|material financial exception|improved or deteriorated|management actions ranked|unresolved decisions|five biggest|better than last month|biggest risks|five-minute executive/i]
];

const normalizeForMatch = (s) => String(s || '')
  .toLowerCase()
  .replace(/[^a-z0-9\s]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'with', 'and', 'or', 'are', 'is', 'was',
  'were', 'our', 'we', 'my', 'by', 'from', 'at', 'as', 'this', 'that', 'have', 'has', 'had',
  'how', 'what', 'which', 'who', 'when', 'where', 'why', 'can', 'do', 'does', 'did', 'be',
  'been', 'many', 'much', 'me', 'us', 'their', 'they', 'give', 'show', 'tell', 'about'
]);

const EXACT_QUESTION_DOMAIN_MAP = new Map(
  ALL_VOICE_COMMANDS_FLAT.map((item) => [normalizeForMatch(item.question), item.domainKey])
);

const TOKENIZED_CATALOG = ALL_VOICE_COMMANDS_FLAT.map((item) => ({
  domainKey: item.domainKey,
  tokens: normalizeForMatch(item.question).split(' ').filter((t) => t.length > 1 && !STOP_WORDS.has(t))
}));

export function resolveDomainKeyForQuestion(question = '', explicitDomainKey = '') {
  if (explicitDomainKey) {
    const clean = String(explicitDomainKey).trim().toLowerCase();
    if (VOICE_COMMAND_CATEGORIES.some((c) => c.domainKey === clean)) return clean;
  }
  const q = String(question || '').trim();
  const normQ = normalizeForMatch(q);
  if (normQ && EXACT_QUESTION_DOMAIN_MAP.has(normQ)) {
    return EXACT_QUESTION_DOMAIN_MAP.get(normQ);
  }
  // High-precision domain regexes run BEFORE fuzzy token overlap so trailing
  // date/filter words ("for yesterday", "by surgeon") never hijack the category.
  for (const [key, rx] of DOMAIN_KEY_KEYWORDS) {
    if (rx.test(q)) return key;
  }
  // Best token-overlap match against all 400 catalogued questions (handles paraphrases)
  const qTokens = normQ.split(' ').filter((t) => t.length > 1 && !STOP_WORDS.has(t));
  if (qTokens.length >= 2) {
    const qSet = new Set(qTokens);
    let bestKey = null;
    let bestScore = 0;
    for (const entry of TOKENIZED_CATALOG) {
      if (entry.tokens.length === 0) continue;
      let hits = 0;
      for (const tok of entry.tokens) {
        if (qSet.has(tok)) hits += 1;
      }
      if (hits < 2) continue;
      const ratio = hits / Math.max(qTokens.length, entry.tokens.length);
      if (ratio > bestScore) {
        bestScore = ratio;
        bestKey = entry.domainKey;
      }
    }
    if (bestKey && bestScore >= 0.4) return bestKey;
  }
  return 'executive_dashboard';
}

/**
 * Answers any of the 400 catalogued voice/text questions deterministically with Zero-PHI.
 */
export function answerDomainQuestion({
  question = '',
  domainKey = '',
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  payers = [],
  cptCodes = [],
  staffList = [],
  patients = [],
  otExtraCosts = [],
  claims = [],
  edi835Batches = [],
  rcmPaymentBatches = [],
  rcmPatientBalances = [],
  staffShifts = [],
  staffCredentials = [],
  surgeonPrivileges = [],
  auditLogs = [],
  roomClosureEvents = [],
  facilityOpexConfig = {},
  activeFacility = null,
  hiddenSurgeons = [],
  year = null,
  month = null,
  todayIso = null
} = {}) {
  const resolvedKey = resolveDomainKeyForQuestion(question, domainKey);
  const categoryMeta = VOICE_COMMAND_CATEGORIES.find((c) => c.domainKey === resolvedKey) || VOICE_COMMAND_CATEGORIES[0];
  const cleanToday = typeof todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : localIsoDate();
  const tomorrowIso = addDaysIso(cleanToday, 1);
  const weekEndIso = addDaysIso(cleanToday, 7);
  const hiddenNames = Array.isArray(hiddenSurgeons) ? hiddenSurgeons.filter(Boolean) : [];
  const facilityName = activeFacility?.name || 'Active Surgery Center';
  const opsInputs = getAscOperationsInputs(activeFacility?.id || null);
  const parsedFilters = parseQueryFilters(question, cleanToday);

  const scopedSurgeries = (Array.isArray(surgeries) ? surgeries : []).filter((s) => {
    if (!s) return false;
    if (!matchesScope(s.date, year, month)) return false;
    const ds = String(s.date || '').slice(0, 10);
    if (parsedFilters.startDate && ds && ds < parsedFilters.startDate) return false;
    if (parsedFilters.endDate && ds && ds > parsedFilters.endDate) return false;
    if (parsedFilters.roomNum) {
      const rm = String(s.or_room || s.or || '').match(/\d+/);
      if (!rm || rm[0] !== parsedFilters.roomNum) return false;
    }
    if (parsedFilters.weekday !== null && /^\d{4}-\d{2}-\d{2}$/.test(ds)) {
      const dow = new Date(`${ds}T12:00:00Z`).getUTCDay();
      if (dow !== parsedFilters.weekday) return false;
    }
    if (hiddenNames.length > 0 && isSurgeonHidden(s, hiddenNames, surgeonsList)) return false;
    return true;
  });
  const scopedBlocks = (Array.isArray(orBlockSchedule) ? orBlockSchedule : []).filter((b) => {
    if (!b) return false;
    if (b.date && !matchesScope(b.date, year, month)) return false;
    const ds = String(b.date || '').slice(0, 10);
    if (parsedFilters.startDate && ds && ds < parsedFilters.startDate) return false;
    if (parsedFilters.endDate && ds && ds > parsedFilters.endDate) return false;
    if (parsedFilters.roomNum) {
      const rm = String(b.room_name || '').match(/\d+/);
      if (!rm || rm[0] !== parsedFilters.roomNum) return false;
    }
    if (parsedFilters.weekday !== null && /^\d{4}-\d{2}-\d{2}$/.test(ds)) {
      const dow = new Date(`${ds}T12:00:00Z`).getUTCDay();
      if (dow !== parsedFilters.weekday) return false;
    }
    if (hiddenNames.length > 0 && isSurgeonHidden(b, hiddenNames, surgeonsList)) return false;
    return true;
  });

  const active = scopedSurgeries.filter((s) => !isCancelled(s));
  const cancelled = scopedSurgeries.filter(isCancelled);
  const completed = active.filter((s) => ['completed', 'billed'].includes(String(s.status || '').toLowerCase()));
  const scheduled = active.filter((s) => String(s.status || 'Scheduled').toLowerCase() === 'scheduled');
  const todayCases = active.filter((s) => String(s.date || '').slice(0, 10) === cleanToday);
  const tomorrowCases = active.filter((s) => String(s.date || '').slice(0, 10) === tomorrowIso);
  const nextWeekCases = active.filter((s) => {
    const ds = String(s.date || '').slice(0, 10);
    return ds >= cleanToday && ds <= weekEndIso;
  });
  const pastActive = active.filter((s) => {
    const ds = String(s.date || '').slice(0, 10);
    return !/^\d{4}-\d{2}-\d{2}$/.test(ds) || ds <= cleanToday;
  });
  const futureScheduled = active.filter((s) => {
    const ds = String(s.date || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(ds) && ds > cleanToday;
  });
  const pastUnbilled = pastActive.filter((s) => getCaseRev(s) <= 0);

  const orUtil = buildLiveOrAndBlockUtilization({
    surgeries: scopedSurgeries,
    operatingRooms,
    orBlockSchedule: scopedBlocks,
    blockDefinitions,
    roomStaffingWindows,
    surgeonsList
  });
  const pnlBundle = buildLiveManagementPnlAndCash(scopedSurgeries, surgeonsList, operatingRooms, facilityOpexConfig, activeFacility);
  const enterprise = buildLiveEnterpriseReports(
    scopedSurgeries,
    surgeonsList,
    operatingRooms,
    scopedBlocks,
    payers,
    cptCodes,
    staffList,
    facilityOpexConfig,
    activeFacility
  );
  const cap = orUtil.facilityCapacitySummary || {};
  const rooms = orUtil.roomSnapshots || [];
  const activeRooms = rooms.filter((r) => r.is_active_in_period);
  const ledgers = orUtil.surgeonLedgers || [];

  const totalRev = round2(active.reduce((s, c) => s + getCaseRev(c), 0));
  const totalDirectCost = round2(active.reduce((s, c) => s + getCaseDirectCost(c), 0));
  const totalImplants = round2(active.reduce((s, c) => s + toNum(c.implants_cost ?? c.implants), 0));
  const totalSupplies = round2(active.reduce((s, c) => s + toNum(c.supplies_cost ?? c.supplies), 0));
  const totalLabor = round2(active.reduce((s, c) => s + toNum(c.actual_labor_cost ?? c.labor ?? c.labour_cost), 0));
  const totalInsPaid = round2(active.reduce((s, c) => s + toNum(c.insurance_paid), 0));
  const totalPatPaid = round2(active.reduce((s, c) => s + Math.max(toNum(c.patient_prepayment), toNum(c.patient_paid)), 0));
  const totalInsPend = round2(active.reduce((s, c) => s + toNum(c.insurance_pending), 0));
  const totalPatBal = round2(active.reduce((s, c) => s + toNum(c.patient_balance), 0));
  const totalMargin = round2(totalRev - totalDirectCost);
  const pricedCount = active.filter((c) => getCaseRev(c) > 0).length;
  const avgRevPerCase = pricedCount > 0 ? round2(totalRev / pricedCount) : 0;
  const avgDirectCostPerCase = active.length > 0 ? round2(totalDirectCost / active.length) : 0;
  const avgMarginPerCase = pricedCount > 0 ? round2(totalMargin / pricedCount) : 0;
  const totalInRoomHrs = round2(toNum(cap.totalInRoomMinutes) / 60);
  const totalTurnoverHrs = round2(toNum(cap.totalTurnoverMinutes) / 60);
  const totalUsedHrs = round2(totalInRoomHrs + totalTurnoverHrs);
  const totalStaffedHrs = round2(toNum(cap.totalStaffedMinutes) / 60);
  const orUtilWithToPct = totalStaffedHrs > 0 ? round2((totalUsedHrs / totalStaffedHrs) * 100) : 0;
  const revPerOrHr = totalInRoomHrs > 0 ? round2(totalRev / totalInRoomHrs) : 0;
  const marginPerOrHr = totalInRoomHrs > 0 ? round2(totalMargin / totalInRoomHrs) : 0;
  const cancelRatePct = scopedSurgeries.length > 0 ? round1((cancelled.length / scopedSurgeries.length) * 100) : 0;

  // Monthly grouping for trend/growth/forecast answers
  const byMonth = new Map();
  active.forEach((s) => {
    const ym = String(s.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) return;
    if (!byMonth.has(ym)) byMonth.set(ym, { month: ym, cases: 0, revenue: 0, cost: 0 });
    const b = byMonth.get(ym);
    b.cases += 1;
    b.revenue = round2(b.revenue + getCaseRev(s));
    b.cost = round2(b.cost + getCaseDirectCost(s));
  });
  const monthRows = Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month));
  const monthCount = Math.max(1, monthRows.length);
  const annualizedCases = Math.round((active.length / monthCount) * 12);
  const annualizedRev = round2((totalRev / monthCount) * 12);
  const annualizedMargin = round2((totalMargin / monthCount) * 12);
  const annualizedCost = round2((totalDirectCost / monthCount) * 12);

  // Build concise, exact, Zero-PHI answer lines
  const lines = [];
  const dataCaveats = [];
  if (categoryMeta.note) dataCaveats.push(categoryMeta.note);
  if (futureScheduled.length > 0 && ['pre_billing', 'revenue_leakage', 'data_quality_sis', 'case_economics'].includes(resolvedKey)) {
    dataCaveats.push(`${futureScheduled.length} future scheduled case(s) after ${cleanToday} are excluded from unbilled/missing-revenue counts.`);
  }

  switch (resolvedKey) {
    case 'executive_dashboard':
    case 'growth_strategy':
    case 'targets_benchmarking': {
      const sys = buildSystemWideAnalysis({
        surgeries: scopedSurgeries, surgeonsList, operatingRooms, orBlockSchedule: scopedBlocks,
        blockDefinitions, roomStaffingWindows, payers, cptCodes, staffList, patients, otExtraCosts, claims,
        facilityOpexConfig, activeFacility, hiddenSurgeons: hiddenNames, year, month,
        includeRecommendations: true, todayIso: cleanToday,
        precomputed: { orUtil, enterprise }
      });
      const upsideUsd = toNum(sys.optimizationSummary?.totalEstimatedUpsideUsd);
      lines.push(`System Health: ${sys.overallHealthScore}/100 (${sys.overallHealthStatus}) across ${sys.domainsEvaluated} domains.`);
      lines.push(`Volume: ${active.length} active cases (${todayCases.length} today, ${completed.length} completed, ${futureScheduled.length} future scheduled, ${cancelled.length} cancelled = ${cancelRatePct}%).`);
      lines.push(`Financials: ${fmtUsd(totalRev)} expected revenue (avg ${fmtUsd2(avgRevPerCase)}/case), ${fmtUsd(totalMargin)} direct margin, ${fmtUsd(totalInsPaid + totalPatPaid)} collected.`);
      lines.push(`OR Utilization (w/ TO): ${orUtilWithToPct}% (${activeRooms.length}/${rooms.length} ORs active, ${totalUsedHrs}h/${totalStaffedHrs}h staffed, ${fmtUsd(upsideUsd)} combined optimization upside).`);
      if (monthRows.length >= 2) {
        const first = monthRows[0];
        const last = monthRows[monthRows.length - 1];
        lines.push(`Monthly Trend: ${first.month} (${first.cases} cases, ${fmtUsd(first.revenue)}) → ${last.month} (${last.cases} cases, ${fmtUsd(last.revenue)}).`);
      }
      if (sys.weakestDomains?.length > 0) {
        lines.push(`Weakest Areas: ${sys.weakestDomains.map((d) => `${d.label} (${d.healthScore}/100)`).join(', ')}.`);
      }
      const top5Surgs = (enterprise.surgeonScorecard || []).slice(0, 5);
      if (top5Surgs.length > 0 && totalRev > 0) {
        const top5Rev = top5Surgs.reduce((s, r) => s + toNum(r.revenue), 0);
        lines.push(`Top 5 Surgeon Revenue Concentration: ${round1((top5Rev / totalRev) * 100)}% (${top5Surgs.map((r) => r.surgeonName || r.doctor || 'Surgeon').slice(0, 3).join(', ')}).`);
      }
      if (resolvedKey === 'targets_benchmarking') {
        const t = opsInputs.targets || {};
        const targetBits = [
          t.monthlyCaseVolume !== '' ? `Volume target: ${t.monthlyCaseVolume}/mo vs ${active.length} actual` : '',
          t.monthlyNetRevenue !== '' ? `Revenue target: ${fmtUsd(t.monthlyNetRevenue)}/mo vs ${fmtUsd(totalRev)} actual` : '',
          `OR Util target: ${t.orUtilizationPct || 75}% vs ${orUtilWithToPct}% actual`,
          `Turnover benchmark: ${t.turnoverBenchmarkMins || 25}m`,
          `EBITDA target: ${t.ebitdaMarginPct || 22}%`,
          `Denial target: ${t.denialRatePct || 5}%`
        ].filter(Boolean);
        lines.push(`Management Targets: ${targetBits.join(' | ')}.`);
      }
      break;
    }

    case 'surgical_case_logs': {
      const peakMonth = [...monthRows].sort((a, b) => b.cases - a.cases)[0];
      const topCpts = (enterprise.cptEconomics || []).slice(0, 5).map((c) => `CPT ${c.cptCode} (${c.annualCaseVolume})`).join(', ');
      lines.push(`Case Counts: ${todayCases.length} today | ${active.length} active in scope (${completed.length} completed, ${scheduled.length} scheduled, ${cancelled.length} cancelled).`);
      lines.push(`By Month (${monthRows.length} mo): ${monthRows.slice(-6).map((m) => `${m.month}: ${m.cases}`).join(' | ') || 'No dated cases'}.`);
      if (peakMonth) lines.push(`Highest Volume Month: ${peakMonth.month} (${peakMonth.cases} active cases).`);
      if (topCpts) lines.push(`Top Procedures: ${topCpts}.`);
      break;
    }

    case 'patient_readiness': {
      const missingIns = futureScheduled.filter((s) => !s.payer_name && !s.insurance_company && !s.payer_id).length;
      const missingCpt = futureScheduled.filter((s) => !s.cpt_codes || (Array.isArray(s.cpt_codes) && s.cpt_codes.length === 0)).length;
      const hpPending = futureScheduled.filter((s) => s.hp_cleared === false).length;
      const labsPending = futureScheduled.filter((s) => s.labs_cleared === false).length;
      lines.push(`Upcoming Scheduled Cases: ${futureScheduled.length} total (${tomorrowCases.length} tomorrow).`);
      lines.push(`Readiness Flags: ${missingIns} missing payer | ${missingCpt} awaiting CPT coding | ${hpPending} H&P pending | ${labsPending} labs pending.`);
      dataCaveats.push('Consent signatures and prior-auth approvals require live SIS Financial Clearance tracker sync.');
      break;
    }

    case 'or_scheduling':
    case 'scheduling_optimization': {
      const nextWeekVal = round2(nextWeekCases.reduce((s, c) => s + getCaseRev(c), 0));
      const roomDayCounts = new Map();
      nextWeekCases.forEach((c) => {
        const k = `${String(c.date || '').slice(0, 10)}|${c.or_room || 'OR 1'}`;
        roomDayCounts.set(k, (roomDayCounts.get(k) || 0) + 1);
      });
      const opt = buildOptimizationRecommendations({
        surgeries: scopedSurgeries, surgeonsList, operatingRooms, orBlockSchedule: scopedBlocks,
        blockDefinitions, roomStaffingWindows, payers, cptCodes, staffList, facilityOpexConfig, activeFacility,
        hiddenSurgeons: hiddenNames, year, month, focus: 'or_utilization', limit: 4, todayIso: cleanToday,
        precomputed: { orUtil, enterprise }
      });
      lines.push(`Schedule: ${todayCases.length} today | ${tomorrowCases.length} tomorrow | ${nextWeekCases.length} over next 7 days (est. value ${fmtUsd(nextWeekVal)}).`);
      lines.push(`Capacity Headroom: ${opt.summary.totalUnusedOrHours}h idle staffed OR time; can fit ~${opt.summary.potentialExtraCasesFromIdle} additional average-length case(s) toward 75% util without adding suites.`);
      lines.push(`Active Room-Day Slots Next 7 Days: ${roomDayCounts.size} scheduled suite-days.`);
      if (resolvedKey === 'scheduling_optimization' && active.length > 0) {
        const targetDate = nextWeekCases[0]?.date
          ? String(nextWeekCases[0].date).slice(0, 10)
          : String(active[active.length - 1]?.date || cleanToday).slice(0, 10);
        const cpInputs = buildLiveCpSatInputs(scopedSurgeries, operatingRooms, scopedBlocks, targetDate);
        const cpResult = runCpSatOptimizer(cpInputs.candidateCases, cpInputs.roomsConfig, 'BALANCED', targetDate);
        const schedCount = cpResult?.scheduledCases?.length || 0;
        const unschedCount = cpResult?.unscheduledCases?.length || 0;
        const totalMarginOpt = round2((cpResult?.scheduledCases || []).reduce((s, c) => s + toNum(c.projectedContributionMargin), 0));
        lines.push(`CP-SAT Optimizer (${targetDate}): Scheduled ${schedCount}/${schedCount + unschedCount} eligible cases (${unschedCount} unscheduled) | Est. contribution margin ${fmtUsd(totalMarginOpt)}.`);
      }
      break;
    }

    case 'cancellations': {
      const lostRev = round2(cancelled.length * avgRevPerCase);
      const lostMargin = round2(cancelled.length * avgMarginPerCase);
      const byDoc = new Map();
      cancelled.forEach((c) => {
        const nm = c.doctor_name || c.doctor || 'Unassigned';
        byDoc.set(nm, (byDoc.get(nm) || 0) + 1);
      });
      const topCancelDocs = Array.from(byDoc.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, k]) => `${n} (${k})`).join(', ');
      lines.push(`Cancellations: ${cancelled.length} of ${scopedSurgeries.length} total cases (${cancelRatePct}% cancellation rate).`);
      lines.push(`Estimated Exposure: ~${fmtUsd(lostRev)} scheduled revenue | ~${fmtUsd(lostMargin)} potential margin (using avg ${fmtUsd(avgRevPerCase)}/case).`);
      if (topCancelDocs) lines.push(`Top Surgeons w/ Cancellations: ${topCancelDocs}.`);
      break;
    }

    case 'or_utilization':
    case 'capacity_expansion': {
      const roomLine = rooms.map((r) => `${r.room_name}: ${round2((toNum(r.in_room_case_minutes) + toNum(r.turnover_minutes)) / 60)}h/${round2(toNum(r.staffed_minutes) / 60)}h (${round1(r.turnover_inclusive_utilization_pct)}%)`).join(' | ');
      const idleHrs = round2(toNum(cap.totalUnusedOrMinutes) / 60);
      const avgSlotMins = Math.max(30, round1(active.reduce((s, c) => s + getCaseDurationMins(c), 0) / Math.max(1, active.length)) + 25);
      const recoverableHrs = round2(Math.max(0, totalStaffedHrs * 0.75 - totalUsedHrs));
      const extraCases = Math.floor((recoverableHrs * 60) / avgSlotMins);
      lines.push(`OR Utilization (w/ TO): ${orUtilWithToPct}% | Active ORs: ${activeRooms.length}/${rooms.length} | Used: ${totalUsedHrs}h (${totalInRoomHrs}h in-room + ${totalTurnoverHrs}h turnover) of ${totalStaffedHrs}h staffed | Idle: ${idleHrs}h.`);
      lines.push(`By Room: ${roomLine || 'No rooms configured'}.`);
      lines.push(`Expansion Headroom: ${recoverableHrs}h realistically recoverable toward 75% util → ~${extraCases} extra cases (~${fmtUsd(extraCases * avgRevPerCase)} revenue potential without adding a room).`);
      break;
    }

    case 'block_management':
    case 'non_block_activity': {
      const holders = ledgers.filter((l) => l.allocation_mode !== 'OPEN_POOL');
      const openPool = ledgers.filter((l) => l.allocation_mode === 'OPEN_POOL');
      const openCases = openPool.reduce((s, l) => s + toNum(l.case_count), 0);
      const openHrs = round2(openPool.reduce((s, l) => s + toNum(l.utilized_minutes), 0) / 60);
      const outOfBlockHrs = round2(holders.reduce((s, l) => s + toNum(l.out_of_block_minutes), 0) / 60);
      const lowHolders = holders.filter((l) => toNum(l.adjusted_utilization_pct ?? l.adjusted_block_utilization_pct) < 75 && toNum(l.unused_block_minutes) >= 60).slice(0, 4);
      lines.push(`Block Summary: ${toNum(cap.totalBlockedHours)}h allocated (${toNum(cap.totalBlockedBlocksCount)} blocks) | ${toNum(cap.totalUsedInBlockHours)}h used | ${toNum(cap.totalUnusedBlockHours)}h unused (${round1(cap.overallBlockUtilizationPct)}% overall util, ${fmtUsd(cap.totalWastedBlockOpportunityCost)} opportunity cost).`);
      lines.push(`Non-Block / Open-Pool: ${openPool.length} surgeons without blocks (${openCases} cases, ${openHrs}h) + ${outOfBlockHrs}h out-of-block by block-holders. Non-block surgeons show N/A block utilization because they hold 0 allocated block minutes (excluded from wastage).`);
      if (lowHolders.length > 0) {
        lines.push(`Low-Util Block Holders (<75%): ${lowHolders.map((l) => `${l.surgeon_name} (${round1(l.adjusted_utilization_pct ?? l.adjusted_block_utilization_pct)}%, ${round2(l.unused_block_minutes / 60)}h unused)`).join('; ')}.`);
      }
      break;
    }

    case 'turnover_delays': {
      const manualTos = active.map((s) => toNum(s.turnover_time ?? s.turnover_minutes)).filter((v) => v > 0).sort((a, b) => a - b);
      const avgManualTo = manualTos.length > 0 ? round1(manualTos.reduce((a, b) => a + b, 0) / manualTos.length) : 0;
      const medianManualTo = manualTos.length > 0 ? percentile(manualTos, 50) : 0;
      const overrunMins = round1(manualTos.filter((v) => v > 25).reduce((a, b) => a + (b - 25), 0));
      const save10mHrs = round2((Math.max(1, active.length - rooms.length) * 10) / 60);
      const avgSlotMins = Math.max(30, round1(active.reduce((s, c) => s + getCaseDurationMins(c), 0) / Math.max(1, active.length)) + 25);
      const fcots = computeFcots(active);
      const fcotsText = fcots.pct !== null
        ? `${fcots.pct}% (${fcots.onTimeFirstCases}/${fcots.eligibleFirstCases} eligible first cases)`
        : 'Unavailable (no actual start timestamps)';
      lines.push(`Turnover: Avg recorded SIS turnover ${avgManualTo}m (median ${medianManualTo}m, n=${manualTos.length}) | Total applied (incl. 25m/gap default rule): ${totalTurnoverHrs}h (${round1(cap.totalTurnoverMinutes)}m).`);
      lines.push(`FCOTS (First-Case On-Time Start): ${fcotsText} | Overruns (>25m): ${overrunMins}m | Back-to-back (0m gap): ${toNum(cap.backToBackZeroGapCasesCount)} | Gap-capped (<25m): ${toNum(cap.gapCappedTurnoverCasesCount)}.`);
      lines.push(`If turnover drops by 10m per follow-on case: recovers ~${save10mHrs}h (~${Math.floor((save10mHrs * 60) / avgSlotMins)} extra average case slot(s)).`);
      break;
    }

    case 'duration_prediction': {
      const actuals = active.map((s) => toNum(s.actual_duration_minutes)).filter((v) => v > 0).sort((a, b) => a - b);
      const pairs = active.filter((s) => toNum(s.actual_duration_minutes) > 0 && toNum(s.duration_minutes) > 0);
      const diffs = pairs.map((s) => toNum(s.actual_duration_minutes) - toNum(s.duration_minutes));
      const avgVar = diffs.length > 0 ? round1(diffs.reduce((a, b) => a + b, 0) / diffs.length) : 0;
      const mae = diffs.length > 0 ? round1(diffs.reduce((a, b) => a + Math.abs(b), 0) / diffs.length) : 0;
      const overruns = diffs.filter((d) => d > 10).length;
      const topLongCpts = (enterprise.cptEconomics || []).slice(0, 4).map((c) => `CPT ${c.cptCode}: avg ${round1(c.avgOperativeMinutes)}m (n=${c.annualCaseVolume})`).join(' | ');
      lines.push(`Booking Accuracy: ${diffs.length} paired cases | avg variance ${avgVar > 0 ? '+' : ''}${avgVar}m | MAE ${mae}m | ${overruns} cases ran >10m over estimate.`);
      if (actuals.length > 0) {
        lines.push(`Actual Duration Percentiles (n=${actuals.length}): P50 ${percentile(actuals, 50)}m | P75 ${percentile(actuals, 75)}m | P90 ${percentile(actuals, 90)}m.`);
      }
      if (topLongCpts) lines.push(`Procedure Durations: ${topLongCpts}.`);
      break;
    }

    case 'surgeon_intelligence':
    case 'surgeon_scorecards':
    case 'surgeon_credentialing': {
      const sc = [...(enterprise.surgeonScorecard || [])].sort((a, b) => toNum(b.revenue) - toNum(a.revenue));
      const top5Rev = sc.slice(0, 5).reduce((s, r) => s + toNum(r.revenue), 0);
      const topNames = sc.slice(0, 6).map((r) => `${r.surgeonName || r.doctor}: ${r.cases} cases, ${fmtUsd(r.revenue)} rev, ${fmtUsd(r.margin)} margin`).join(' | ');
      const activeIds = new Set(active.map((c) => String(c.surgeon_id || '')).filter(Boolean));
      const zeroCaseCount = (surgeonsList || []).filter((s) => !activeIds.has(String(s.id))).length;
      lines.push(`Surgeon Roster: ${(surgeonsList || []).length} total surgeons | ${zeroCaseCount} with 0 active cases in scope.`);
      lines.push(`Top 5 Concentration: ${totalRev > 0 ? round1((top5Rev / totalRev) * 100) : 0}% of total revenue (${fmtUsd(top5Rev)}/${fmtUsd(totalRev)}).`);
      if (topNames) lines.push(`Scorecard Leaders: ${topNames}.`);
      if (resolvedKey === 'surgeon_credentialing') {
        const privList = Array.isArray(surgeonPrivileges) ? surgeonPrivileges : [];
        if (privList.length > 0) {
          const exp60 = addDaysIso(cleanToday, 60);
          const expiringPrivs = privList.filter((p) => p.expiration_date && String(p.expiration_date).slice(0, 10) <= exp60).length;
          const restrictedPrivs = privList.filter((p) => /proctor|restrict|suspend|revok/i.test(String(p.privilege_status || p.privilege_scope || ''))).length;
          lines.push(`Live Surgeon Privileges: ${privList.length} records | ${expiringPrivs} expiring within 60d | ${restrictedPrivs} restricted/proctored.`);
        }
        const g = opsInputs.governance || {};
        if (g.pendingCredentialingCount !== '' || g.expiringCredentialsCount !== '' || g.restrictedSurgeonsCount !== '') {
          lines.push(`Credentialing Tracker: ${g.pendingCredentialingCount || 0} in progress | ${g.expiringCredentialsCount || 0} expiring | ${g.restrictedSurgeonsCount || 0} restricted.`);
        } else if (privList.length === 0) {
          dataCaveats.push('Enter credentialing counts in Home → Targets & Quality Hub to track pending/expiring credentials live.');
        }
      }
      break;
    }

    case 'staff_workforce': {
      const activeStaff = (staffList || []).filter((s) => s.is_active !== false);
      const laborPerCase = active.length > 0 ? round2(totalLabor / active.length) : 0;
      const laborPerOrHr = totalInRoomHrs > 0 ? round2(totalLabor / totalInRoomHrs) : 0;
      lines.push(`Workforce: ${activeStaff.length} active staff records (${(staffList || []).length} total).`);
      lines.push(`Labor Cost: ${fmtUsd(totalLabor)} total | ${fmtUsd2(laborPerCase)}/case | ${fmtUsd2(laborPerOrHr)}/in-room OR hour.`);
      const shiftList = Array.isArray(staffShifts) ? staffShifts.filter((sh) => !sh?.is_cancelled) : [];
      if (shiftList.length > 0) {
        const shiftHrs = round1(shiftList.reduce((sum, sh) => {
          const [shH = 0, shM = 0] = String(sh.start_time || '07:00').split(':').map(Number);
          const [ehH = 0, ehM = 0] = String(sh.end_time || '15:00').split(':').map(Number);
          const diff = (ehH * 60 + ehM) - (shH * 60 + shM);
          return sum + (diff > 0 ? diff / 60 : 0);
        }, 0));
        lines.push(`Live Staff Shifts: ${shiftList.length} active shifts (${shiftHrs}h scheduled).`);
      }
      const credList = Array.isArray(staffCredentials) ? staffCredentials : [];
      if (credList.length > 0) {
        const exp60 = addDaysIso(cleanToday, 60);
        const expCount = credList.filter((c) => c.expiration_date && String(c.expiration_date).slice(0, 10) <= exp60).length;
        const flaggedCount = credList.filter((c) => /expired|suspended|revoked|pending/i.test(String(c.verification_status || ''))).length;
        lines.push(`Live Staff Credentials: ${credList.length} tracked | ${expCount} expiring within 60d | ${flaggedCount} expired/pending.`);
      }
      if (opsInputs.governance?.expiringStaffLicensesCount !== '') {
        lines.push(`Expiring Staff Licenses: ${opsInputs.governance.expiringStaffLicensesCount}.`);
      }
      if (opsInputs.targets?.monthlyLaborBudget !== '') {
        const b = toNum(opsInputs.targets.monthlyLaborBudget);
        lines.push(`Labor Budget Variance: ${fmtUsd(totalLabor - b)} vs ${fmtUsd(b)} monthly budget.`);
      }
      if (shiftList.length === 0) {
        dataCaveats.push('Daily shift rosters and overtime hours require a live scheduling/HR feed.');
      }
      break;
    }

    case 'financial_performance':
    case 'case_economics':
    case 'case_mix':
    case 'cost_management': {
      const selfPay = active.filter((c) => /self|cash|cosmetic/i.test(String(c.payment_model || '')));
      const insCasesList = active.filter((c) => !/self|cash|cosmetic/i.test(String(c.payment_model || '')));
      const spRev = round2(selfPay.reduce((s, c) => s + getCaseRev(c), 0));
      const spMargin = round2(spRev - selfPay.reduce((s, c) => s + getCaseDirectCost(c), 0));
      const insRev = round2(insCasesList.reduce((s, c) => s + getCaseRev(c), 0));
      const insMargin = round2(insRev - insCasesList.reduce((s, c) => s + getCaseDirectCost(c), 0));
      const negCount = active.filter((c) => getCaseRev(c) > 0 && getCaseRev(c) - getCaseDirectCost(c) < 0).length;
      const grossSum = round2(toNum(enterprise.summary?.totalGrossCharges));
      const writeOffSum = round2(toNum(enterprise.summary?.totalWriteOffs));
      const discountSum = round2(active.reduce((s, c) => s + toNum(c.discount_amount ?? c.discount), 0));
      lines.push(`P&L Summary: ${fmtUsd(grossSum)} gross billed | ${fmtUsd(writeOffSum)} write-offs | ${fmtUsd(discountSum)} discounts | ${fmtUsd(totalRev)} net revenue (avg ${fmtUsd2(avgRevPerCase)}/case) | ${fmtUsd(totalDirectCost)} direct costs (implants ${fmtUsd(totalImplants)}, supplies ${fmtUsd(totalSupplies)}, labor ${fmtUsd(totalLabor)}) | ${fmtUsd(totalMargin)} direct margin (${totalRev > 0 ? round1((totalMargin / totalRev) * 100) : 0}%).`);
      lines.push(`Unit Economics: ${fmtUsd2(avgDirectCostPerCase)} avg direct cost/case | ${fmtUsd2(avgMarginPerCase)} avg margin/case | ${fmtUsd(revPerOrHr)}/OR hr rev | ${fmtUsd(marginPerOrHr)}/OR hr margin | ${negCount} negative-margin priced cases.`);
      lines.push(`Case Mix: ${insCasesList.length} insurance (${active.length > 0 ? round1((insCasesList.length / active.length) * 100) : 0}%, ${fmtUsd(insRev)} rev, ${fmtUsd(insMargin)} CM) vs ${selfPay.length} self-pay/cosmetic (${active.length > 0 ? round1((selfPay.length / active.length) * 100) : 0}%, ${fmtUsd(spRev)} rev, ${fmtUsd(spMargin)} CM).`);
      if (enterprise.monthlyCfo) {
        const fixedOp = toNum(enterprise.monthlyCfo.totalFixedOverhead ?? enterprise.monthlyCfo.totalOperatingExpenses ?? 0);
        lines.push(`Latest CFO Period (${enterprise.monthlyCfo.monthKey || 'Current'}): EBITDA ${fmtUsd(enterprise.monthlyCfo.ebitda)} | Fixed OpEx ${fmtUsd(fixedOp)}.`);
      }
      break;
    }

    case 'budget_breakeven': {
      const beModel = pnlBundle?.breakEven?.model || {};
      const t = opsInputs.targets || {};
      const monthlyBudgetRev = toNum(t.monthlyNetRevenue);
      const revVar = monthlyBudgetRev > 0 ? round2(totalRev - monthlyBudgetRev) : null;
      const fixedOp = toNum(beModel.fixedOverheadCosts ?? enterprise.monthlyCfo?.totalFixedOverhead ?? 0);
      const beCases = toNum(beModel.breakEvenCases ?? pnlBundle?.breakEven?.breakEvenCases ?? 0);
      const beRev = toNum(beModel.breakEvenRevenue ?? 0);
      lines.push(`Break-Even Engine: Fixed Overhead ${fmtUsd(fixedOp)}/mo | Break-Even Volume ${beCases} cases/mo | Break-Even Revenue ${fmtUsd(beRev)}/mo | Actual ${active.length} cases / ${fmtUsd(totalRev)} rev.`);
      const latestBv = Array.isArray(pnlBundle?.budgetVariances) ? pnlBundle.budgetVariances[0] : null;
      if (latestBv?.summary) {
        lines.push(`Budget Variance Engine (${latestBv.monthKey || 'Latest'}): Rev Var ${fmtUsd(latestBv.summary.revenueVariance ?? latestBv.revenueVariance ?? 0)} | Direct Cost Var ${fmtUsd(latestBv.summary.costVariance ?? latestBv.costVariance ?? 0)}.`);
      }
      if (revVar !== null) {
        lines.push(`Budget Variance vs Target: ${fmtUsd(revVar)} (${revVar >= 0 ? 'ABOVE' : 'BELOW'} ${fmtUsd(monthlyBudgetRev)} target).`);
      } else {
        dataCaveats.push('Set monthly revenue/labor budgets in Home → Targets & Quality Hub for live budget variance.');
      }
      break;
    }

    case 'cash_flow': {
      const collected = round2(totalInsPaid + totalPatPaid);
      const pendingAr = round2(totalInsPend + totalPatBal);
      lines.push(`Collections: ${fmtUsd(collected)} received (${fmtUsd(totalInsPaid)} insurance + ${fmtUsd(totalPatPaid)} patient).`);
      lines.push(`Uncollected AR (case-level): ${fmtUsd(pendingAr)} (${fmtUsd(totalInsPend)} insurance pending + ${fmtUsd(totalPatBal)} patient balance).`);
      const cfTel = pnlBundle?.cashForecast?.telemetry;
      if (cfTel && (cfTel.total13wReceipts > 0 || cfTel.total13wDisbursements > 0)) {
        lines.push(`13-Week Cash Forecast Engine: Receipts ${fmtUsd(cfTel.total13wReceipts)} | Disbursements ${fmtUsd(cfTel.total13wDisbursements)} | Net ${fmtUsd(cfTel.net13wCashFlow)} | Ending Cash ${fmtUsd(cfTel.projectedEndingCash)} (min ${fmtUsd(cfTel.lowestProjectedCash)}, covenant: ${cfTel.overallSeverity || 'OK'}).`);
      }
      if (opsInputs.cashAndDebt?.verifiedCashBalance !== '') {
        lines.push(`Verified Bank Cash Balance: ${fmtUsd(opsInputs.cashAndDebt.verifiedCashBalance)}${opsInputs.cashAndDebt.lastBankReconciledDate ? ` (reconciled ${opsInputs.cashAndDebt.lastBankReconciledDate})` : ''}.`);
      } else {
        dataCaveats.push('Enter verified bank cash balance in Home → Targets & Quality Hub for live cash-runway checks.');
      }
      break;
    }

    case 'five_year_forecast': {
      const growthRates = [0.06, 0.06, 0.05, 0.05, 0.04];
      let c = annualizedCases;
      let r = annualizedRev;
      let m = annualizedMargin;
      const proj = [2027, 2028, 2029, 2030, 2031].map((yr, i) => {
        c = Math.round(c * (1 + growthRates[i]));
        r = round2(r * (1 + growthRates[i]));
        m = round2(m * (1 + growthRates[i]));
        return `${yr}: ${c} cases, ${fmtUsd(r)} rev, ${fmtUsd(m)} margin`;
      });
      lines.push(`Baseline Annualized Run-Rate (${monthCount} mo): ${annualizedCases} cases | ${fmtUsd(annualizedRev)} rev | ${fmtUsd(annualizedMargin)} direct margin.`);
      const rfTel = pnlBundle?.rollingForecast?.telemetry;
      if (rfTel && rfTel.projected12mCases > 0) {
        lines.push(`12-Mo Capacity-Constrained Rolling Forecast: ${rfTel.projected12mCases} cases | ${fmtUsd(rfTel.projected12mNpr)} NPR | ${fmtUsd(rfTel.projected12mEbitda)} EBITDA (${round1(rfTel.utilizedMinutesPercent)}% suite utilization, ${round1(rfTel.capacityHeadroomPercent)}% headroom).`);
      }
      lines.push(`5-Yr Illustrative Forecast (6%/6%/5%/5%/4% growth): ${proj.join(' | ')}.`);
      dataCaveats.push('Assumes flat payer reimbursement & case mix; validate against approved growth budget.');
      break;
    }

    case 'what_if_scenarios': {
      const baseUtil = Math.max(1, orUtilWithToPct);
      const utilRows = [53, 60, 65, 72].map((target) => {
        const mult = target / baseUtil;
        return `${target}% util → ~${Math.round(annualizedCases * mult)} cases/yr, ~${fmtUsd(annualizedRev * mult)} rev`;
      });
      const casesFor95m = avgRevPerCase > 0 ? Math.ceil(9500000 / avgRevPerCase) : 0;
      lines.push(`Utilization Scenarios (vs current ${orUtilWithToPct}%): ${utilRows.join(' | ')}.`);
      lines.push(`Sensitivity: $9.5M rev target needs ~${casesFor95m} cases/yr (at ${fmtUsd2(avgRevPerCase)}/case) | -20% vol: ${fmtUsd(annualizedRev * 0.8)} rev | -10% avg rev/case: ${fmtUsd(annualizedRev * 0.9)} rev | +10% implant cost: -${fmtUsd((totalImplants / monthCount) * 12 * 0.1)}/yr margin.`);
      lines.push(`Baseline Annualized Cost: ${fmtUsd(annualizedCost)} direct variable cost/yr.`);
      break;
    }

    case 'debt_valuation': {
      const ebitdaBase = toNum(enterprise.monthlyCfo?.ebitda) * 12 || annualizedMargin;
      const calcDcf = (rate) => {
        let pv = 0;
        for (let t = 1; t <= 5; t += 1) pv += (ebitdaBase * (1.05 ** t)) / ((1 + rate) ** t);
        const tv = ((ebitdaBase * (1.05 ** 5)) * 1.02) / (rate - 0.02);
        return round2(pv + tv / ((1 + rate) ** 5));
      };
      lines.push(`Illustrative DCF (from annualized margin/EBITDA proxy ${fmtUsd(ebitdaBase)}/yr, 5% growth, 2% terminal): @10% discount = ${fmtUsd(calcDcf(0.10))} | @15% discount = ${fmtUsd(calcDcf(0.15))}.`);
      const cd = opsInputs.cashAndDebt || {};
      if (cd.outstandingDebt !== '' || cd.monthlyDebtPayment !== '') {
        const annDebtSvc = toNum(cd.monthlyDebtPayment) * 12;
        const dscr = annDebtSvc > 0 ? round2(ebitdaBase / annDebtSvc) : 0;
        const minCov = toNum(cd.minDscrCovenant || 1.25);
        lines.push(`Debt & Covenants: ${fmtUsd(cd.outstandingDebt || 0)} outstanding | ${fmtUsd(cd.monthlyDebtPayment || 0)}/mo payment | DSCR ${dscr}x vs ${minCov}x covenant (${dscr >= minCov ? 'PASSING' : 'BELOW COVENANT'}).`);
      } else {
        dataCaveats.push('Enter debt balance and monthly payment in Home → Targets & Quality Hub to compute exact DSCR & covenant status.');
      }
      break;
    }

    case 'pre_billing':
    case 'revenue_leakage': {
      const opps = (enterprise.weeklyLeakage?.opportunities || []).filter((o) => {
        const dos = String(o?.dos || '').slice(0, 10);
        return !(/^\d{4}-\d{2}-\d{2}$/.test(dos) && dos > cleanToday);
      });
      const leakUsd = round2(opps.reduce((s, o) => s + toNum(o.potential_recovery_amount), 0));
      lines.push(`Past/Current Unbilled ($0 rev): ${pastUnbilled.length} case(s) (${futureScheduled.length} future scheduled excluded).`);
      lines.push(`Past-Date Leakage Opportunities: ${opps.length} item(s) | ${fmtUsd(leakUsd)} potential recovery (zero PHI displayed).`);
      break;
    }

    case 'claims_837':
    case 'payments_835':
    case 'denials_appeals': {
      const claimList = Array.isArray(claims) ? claims : [];
      const deniedClaims = claimList.filter((c) => /denied/i.test(String(c.status || c.claim_status || '')));
      const pendingClaims = claimList.filter((c) => /pending|draft|ready/i.test(String(c.status || c.claim_status || '')));
      lines.push(`Claims Table: ${claimList.length} claims loaded | ${pendingClaims.length} pending/ready | ${deniedClaims.length} denied.`);
      lines.push(`Payments Collected (case-level): ${fmtUsd(totalInsPaid)} insurance + ${fmtUsd(totalPatPaid)} patient.`);
      const eraList = Array.isArray(edi835Batches) ? edi835Batches : [];
      if (eraList.length > 0) {
        const eraPending = eraList.filter((b) => /pending|exception|error/i.test(String(b.status || ''))).length;
        lines.push(`Live EDI 835 ERA Batches: ${eraList.length} batches (${eraPending} pending/exception).`);
      }
      const payBatches = Array.isArray(rcmPaymentBatches) ? rcmPaymentBatches : [];
      if (payBatches.length > 0) {
        const postedSum = round2(payBatches.reduce((s, b) => s + toNum(b.posted_amount), 0));
        const unappSum = round2(payBatches.reduce((s, b) => s + toNum(b.unapplied_amount), 0));
        lines.push(`Live Payment Batches: ${payBatches.length} batches | ${fmtUsd(postedSum)} posted | ${fmtUsd(unappSum)} unapplied.`);
      }
      if (eraList.length === 0) {
        dataCaveats.push('Clearinghouse 837 acknowledgements, 835 ERA remittance files, and appeal overturn rates require live EDI gateway ingestion.');
      }
      break;
    }

    case 'ar_collections': {
      const arBuckets = enterprise.denialArReport?.arBuckets || {};
      lines.push(`AR Balance (case-level): ${fmtUsd(totalInsPend + totalPatBal)} total (${fmtUsd(totalInsPend)} insurance pending + ${fmtUsd(totalPatBal)} patient balance).`);
      lines.push(`Aging Buckets: 0–30d ${fmtUsd(arBuckets.arCurrent30 || 0)} | 31–60d ${fmtUsd(arBuckets.ar31To60 || 0)} | 61–90d ${fmtUsd(arBuckets.ar61To90 || 0)} | >90d ${fmtUsd((arBuckets.ar91To120 || 0) + (arBuckets.arOver120 || 0))}.`);
      const balList = Array.isArray(rcmPatientBalances) ? rcmPatientBalances : [];
      if (balList.length > 0) {
        const openBal = round2(balList.reduce((s, b) => s + Math.max(0, toNum(b.current_balance_amount ?? (toNum(b.original_balance_amount) - toNum(b.adjustments_amount) - toNum(b.paid_amount)))), 0));
        lines.push(`Live Patient Balance Ledger: ${balList.length} accounts | ${fmtUsd(openBal)} open patient responsibility.`);
      }
      break;
    }

    case 'payer_contracts': {
      const pList = (enterprise.payerScorecard || []).slice(0, 6);
      const pSummary = pList.map((p) => `${p.payerName}: ${p.claimsCount} claims, ${round1(p.realizationRatePct)}% realization, ${fmtUsd(p.totalUnderpaymentVariance)} var`).join(' | ');
      lines.push(`Active Payers: ${(payers || []).length} contracted payers | ${pList.length} with live claims in scope.`);
      if (pSummary) lines.push(`Top Payer Performance: ${pSummary}.`);
      break;
    }

    case 'cpt_economics': {
      const cpts = (enterprise.cptEconomics || []).slice(0, 6);
      const cSummary = cpts.map((c) => `CPT ${c.cptCode}: ${c.annualCaseVolume} cases, ${fmtUsd(c.avgNetCollections)}/case, ${fmtUsd(c.marginPerOrHour)}/OR hr`).join(' | ');
      lines.push(`CPT Catalog: ${(cptCodes || []).length} codes configured | ${enterprise.cptEconomics?.length || 0} active in scope.`);
      if (cSummary) lines.push(`Top CPT Economics: ${cSummary}.`);
      const cptVersionIdx = buildCptVersionIndex(cptCodes);
      const multiCptCases = active.filter((s) => Array.isArray(s.cpt_codes) && s.cpt_codes.length >= 2);
      if (multiCptCases.length > 0) {
        let totalMpprSavings = 0;
        let evaluated = 0;
        for (const s of multiCptCases) {
          const procLines = s.cpt_codes
            .map((code) => {
              const ver = resolveCptVersionForDate(cptVersionIdx, code, s.date);
              return { code: String(code || '').trim(), national_unadjusted_rate: extractCptVersionRate(ver) };
            })
            .filter((l) => l.code && l.national_unadjusted_rate > 0);
          if (procLines.length >= 2) {
            const mppr = mpprService.calculateEncounterMppr({ procedureLines: procLines });
            totalMpprSavings = round2(totalMpprSavings + toNum(mppr?.totalMpprSavings));
            evaluated += 1;
          }
        }
        if (evaluated > 0) {
          lines.push(`MPPR Engine (42 CFR § 416.172): ${evaluated}/${multiCptCases.length} multi-CPT cases evaluated | Est. multiple-procedure reduction ${fmtUsd(totalMpprSavings)}.`);
        }
      }
      break;
    }

    case 'implants_vendors': {
      const highImp = active.filter((c) => {
        const rev = getCaseRev(c);
        return rev > 0 && toNum(c.implants_cost ?? c.implants) / rev > 0.35;
      }).length;
      lines.push(`Implant & Supply Spend: ${fmtUsd(totalImplants)} implants + ${fmtUsd(totalSupplies)} supplies (${totalRev > 0 ? round1(((totalImplants + totalSupplies) / totalRev) * 100) : 0}% of revenue) | ${highImp} case(s) with implants >35% of revenue.`);
      if (opsInputs.governance?.openPurchaseOrdersCount !== '') {
        lines.push(`Open Purchase Orders: ${opsInputs.governance.openPurchaseOrdersCount}.`);
      }
      dataCaveats.push('Line-item vendor invoice variance, reorder alerts, and expiration tracking require a live procurement/inventory feed.');
      break;
    }

    case 'clinical_quality': {
      lines.push(`Clinical Quality Scope: ${active.length} active cases (${completed.length} completed, ${cancelled.length} cancelled).`);
      const cq = opsInputs.clinicalQuality || {};
      const hasAnyCq = [
        cq.unplannedHospitalTransfers, cq.patientSafetyIncidents, cq.unresolvedIncidents,
        cq.surgicalSiteInfections, cq.postopComplications, cq.patientSatisfactionPct
      ].some((v) => v !== '');
      if (hasAnyCq) {
        const transferRate = completed.length > 0 && cq.unplannedHospitalTransfers !== ''
          ? `${round2((toNum(cq.unplannedHospitalTransfers) / completed.length) * 100)}%`
          : 'N/A';
        lines.push(`Entered Quality Log: ${cq.unplannedHospitalTransfers || 0} unplanned transfers (${transferRate}) | ${cq.surgicalSiteInfections || 0} SSIs | ${cq.postopComplications || 0} complications | ${cq.patientSafetyIncidents || 0} incidents (${cq.unresolvedIncidents || 0} unresolved) | Patient satisfaction: ${cq.patientSatisfactionPct !== '' ? `${cq.patientSatisfactionPct}%` : 'N/A'} | CMS ASCQR: ${cq.cmsAscqrStatus}.`);
      } else {
        dataCaveats.push('Unplanned hospital transfers, SSIs, postoperative complications, patient satisfaction, and CMS ASCQR readiness require validated clinical quality records — enter them in Home → Targets & Quality Hub or connect a clinical quality feed.');
      }
      break;
    }

    case 'data_quality_sis': {
      const dq = buildLiveDataQualityAudit(scopedSurgeries, patients, surgeonsList, cptCodes, [], { todayIso: cleanToday });
      lines.push(`Data Quality Index (DQI): ${dq.overallDqi}/100 | Open Exceptions: ${dq.exceptionTickets.length} | Suspected Duplicates: ${dq.duplicateCandidates.length} | Future Scheduled Excluded: ${dq.futureScheduledExcludedCount}.`);
      lines.push(`Domain Scores: ${dq.domainScores.map((d) => `${d.domain}: ${d.score}%`).join(' | ')}.`);
      break;
    }

    case 'enterprise_reporting': {
      const sys = buildSystemWideAnalysis({
        surgeries: scopedSurgeries, surgeonsList, operatingRooms, orBlockSchedule: scopedBlocks,
        blockDefinitions, roomStaffingWindows, payers, cptCodes, staffList, patients, otExtraCosts, claims,
        facilityOpexConfig, activeFacility, hiddenSurgeons: hiddenNames, year, month,
        includeRecommendations: false, todayIso: cleanToday,
        precomputed: { orUtil, enterprise }
      });
      lines.push(`Executive Reporting Snapshot (${facilityName}): System Health ${sys.overallHealthScore}/100 | Revenue ${fmtUsd(totalRev)} | Margin ${fmtUsd(totalMargin)} | OR Util (w/ TO) ${orUtilWithToPct}% | Past Leakage ${fmtUsd(enterprise.weeklyLeakage?.totalLeakageDollars || 0)}.`);
      lines.push(`Available Scorecards: Daily Brief, Weekly Leakage, Monthly CFO, Surgeon, Payer, CPT Economics, OR/Block, Denial/AR, and Board Package.`);
      break;
    }

    case 'system_governance': {
      lines.push(`Facility Governance: ${facilityName} | ${(staffList || []).length} staff | ${(surgeonsList || []).length} surgeons | ${(operatingRooms || []).length} OR suites | ${scopedSurgeries.length} cases in scope.`);
      const logs = Array.isArray(auditLogs) ? auditLogs : [];
      if (logs.length > 0) {
        const actionCounts = new Map();
        logs.forEach((l) => {
          const act = String(l.action || l.event_type || 'UPDATE');
          actionCounts.set(act, (actionCounts.get(act) || 0) + 1);
        });
        const topActs = Array.from(actionCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(', ');
        const latestAt = logs[0]?.created_at ? String(logs[0].created_at).slice(0, 19).replace('T', ' ') : 'N/A';
        lines.push(`Live Audit Log: ${logs.length} recent events | Latest: ${latestAt} | Top actions: ${topActs}.`);
      }
      const g = opsInputs.governance || {};
      if (g.lastBackupRestoreTestDate || g.backupRestoreStatus !== 'Not Verified' || g.lastAccessReviewDate || g.unresolvedSecurityIncidents !== '') {
        lines.push(`QA & Security Log: Backup/Restore = ${g.backupRestoreStatus}${g.lastBackupRestoreTestDate ? ` (${g.lastBackupRestoreTestDate})` : ''} | Last Access Review = ${g.lastAccessReviewDate || 'Not Recorded'} | Unresolved Security Incidents = ${g.unresolvedSecurityIncidents !== '' ? g.unresolvedSecurityIncidents : 'Not Recorded'}.`);
      } else {
        dataCaveats.push('Record backup/restore tests, access reviews, and security incidents in Home → Targets & Quality Hub.');
      }
      break;
    }

    default: {
      lines.push(`Active Scope (${facilityName}): ${active.length} active cases | ${fmtUsd(totalRev)} revenue | ${fmtUsd(totalMargin)} direct margin | ${orUtilWithToPct}% OR util (w/ TO).`);
    }
  }

  const drilldownLines = buildEntityDrilldownLines({
    question,
    active,
    cancelled,
    surgeonsList,
    ledgers,
    cptCodes,
    payers,
    refDos: parsedFilters?.startDate || cleanToday || null
  });
  if (drilldownLines.length > 0) {
    lines.push(...drilldownLines);
  }

  // US Federal Holiday Memory check for holiday questions, today, tomorrow, or next 7 days
  const asksHoliday = /\b(?:holiday|holidays|thanksgiving|christmas|xmas|juneteenth|independence\s+day|july\s*4|labor\s+day|memorial\s+day|mlk|martin\s+luther\s+king|president'?s?\s+day|veteran'?s?\s+day|columbus\s+day|indigenous\s+peoples|new\s+year)\b/i.test(String(question || ''));
  const namedHoliday = findUsHolidayByNameOrMonth(question, Number(cleanToday.slice(0, 4)));
  const todayHoliday = getUsHolidayInfo(cleanToday);
  const tomorrowHoliday = getUsHolidayInfo(tomorrowIso);
  if (asksHoliday || todayHoliday || tomorrowHoliday) {
    const closureDates = new Set(
      (Array.isArray(roomClosureEvents) ? roomClosureEvents : [])
        .map((ev) => String(ev?.closure_date || '').slice(0, 10))
        .filter(Boolean)
    );
    if (namedHoliday) {
      const targetIso = namedHoliday.observedDate;
      const bookedCount = active.filter((s) => String(s.date || '').slice(0, 10) === targetIso || String(s.date || '').slice(0, 10) === namedHoliday.actualDate).length;
      const hasClosure = closureDates.has(targetIso) || closureDates.has(namedHoliday.actualDate);
      lines.push(`US Holiday: ${namedHoliday.name} falls on ${namedHoliday.actualDate}${namedHoliday.isObservedDifferent ? ` (observed ${namedHoliday.observedDate})` : ''} | Scheduled active cases: ${bookedCount} | Facility closure configured: ${hasClosure ? 'Yes' : 'Not yet recorded in room_closure_events'}.`);
    } else {
      const nextHols = getUpcomingUsHolidays(cleanToday, 90).slice(0, 4);
      const holSummary = nextHols.length > 0
        ? nextHols.map((h) => {
          const booked = active.filter((s) => String(s.date || '').slice(0, 10) === h.matchedDate).length;
          return `${h.label} (${h.matchedDate}, ${booked} booked, closure: ${closureDates.has(h.matchedDate) ? 'Yes' : 'No'})`;
        }).join(' | ')
        : 'None in the next 90 days';
      lines.push(`US Holiday Check (today ${cleanToday}${todayHoliday ? ` IS ${todayHoliday.label}` : ''}): Upcoming → ${holSummary}.`);
    }
  }

  const summary = deidentifyTextForAI([
    `[${categoryMeta.sectionId}.${categoryMeta.id} ${categoryMeta.title} — ${facilityName}${parsedFilters.label ? ` | ${parsedFilters.label}` : ''} | Status: ${categoryMeta.dataStatus.toUpperCase()}]`,
    question ? `Question: ${question}` : '',
    ...lines,
    ...dataCaveats.map((c) => `Note: ${c}`)
  ].filter(Boolean).join('\n'));

  return {
    sectionId: categoryMeta.sectionId,
    categoryId: categoryMeta.id,
    categoryTitle: categoryMeta.title,
    domainKey: resolvedKey,
    dataStatus: categoryMeta.dataStatus,
    facilityName,
    facts: lines,
    caveats: dataCaveats,
    summary
  };
}
