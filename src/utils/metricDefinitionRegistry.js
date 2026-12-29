/**
 * Canonical Metric Definition Registry backed by ASC_TERM_GLOSSARY.
 */
import { ASC_TERM_GLOSSARY } from '../data/ascGlossary.js';

function inferCategory(key, entry) {
  if (entry.category) return entry.category;
  const hay = `${key} ${entry.title || ''} ${entry.definition || ''}`.toLowerCase();
  if (/(\bor\b|block|turnover|fcots|utilization|schedule|cancellation|room|duration)/.test(hay)) {
    return 'OR & Scheduling';
  }
  if (/(claim|denial|carc|rarc|835|837|ar\b|dso|rcm|payer|underpayment|mppr|billing|charge|leakage)/.test(hay)) {
    return 'Revenue Cycle & Billing';
  }
  if (/(implant|vendor|sku|preference card|carve-out|supply)/.test(hay)) {
    return 'Implants & Supply Chain';
  }
  if (/(margin|ebitda|revenue|cost|pnl|p&l|break-even|npv|roi|cash|budget|variance|forecast)/.test(hay)) {
    return 'Financial & Margin';
  }
  if (/(surgeon|provider|staff|workforce)/.test(hay)) {
    return 'Surgeons & Workforce';
  }
  if (/(completeness|provenance|quality|audit|rls|hipaa|import)/.test(hay)) {
    return 'Data Quality & Governance';
  }
  return 'General ASC';
}

function inferDataSource(category) {
  switch (category) {
    case 'OR & Scheduling':
      return 'Supabase (surgeries / or_block_definitions / fn_ops_schedule)';
    case 'Revenue Cycle & Billing':
      return 'Supabase (claims / edi_835_remittances / denials / surgeries)';
    case 'Implants & Supply Chain':
      return 'Supabase (case_implant_usage / implant_skus / facility_vendor_contracts)';
    case 'Financial & Margin':
      return 'Supabase (case_financial_ledger_entries / surgeries / facility_financial_settings)';
    case 'Surgeons & Workforce':
      return 'Supabase (surgeons / surgeries / staff_members)';
    case 'Data Quality & Governance':
      return 'Supabase (import_batches / data_quality_audits / audit_logs)';
    default:
      return 'Supabase (surgeries / case_financial_ledger_entries / fn_ops_schedule)';
  }
}

function inferUnit(entry) {
  if (entry.unit) return entry.unit;
  const hay = `${entry.formula || ''} ${entry.benchmark || ''} ${entry.title || ''}`.toLowerCase();
  if (/(%|× 100|percent|rate|ratio|utilization)/.test(hay)) return 'percent';
  if (/(\$|usd|revenue|margin|cost|ebitda|npv|balance|price)/.test(hay)) return 'USD';
  if (/(minute|mins|turnover|duration)/.test(hay)) return 'minutes';
  if (/(days|dso|lead time)/.test(hay)) return 'days';
  return 'count/text';
}

function findGlossaryMatch(termOrKey) {
  const raw = String(termOrKey || '').trim();
  if (!raw) return null;

  if (Object.prototype.hasOwnProperty.call(ASC_TERM_GLOSSARY, raw)) {
    return { key: raw, entry: ASC_TERM_GLOSSARY[raw] };
  }

  const normalized = raw.toLowerCase().replace(/\s+/g, ' ');
  for (const [key, entry] of Object.entries(ASC_TERM_GLOSSARY)) {
    if (key.toLowerCase() === normalized) {
      return { key, entry };
    }
    if (entry?.title && entry.title.toLowerCase().replace(/\s+/g, ' ') === normalized) {
      return { key, entry };
    }
  }
  return null;
}

export function getMetricDefinition(termOrKey) {
  const match = findGlossaryMatch(termOrKey);
  if (!match) return null;

  const { key, entry } = match;
  const category = inferCategory(key, entry);

  return {
    term: key,
    category,
    plainEnglishMeaning: entry.definition || '',
    calculationFormula: entry.formula || '',
    dataSource: entry.dataSource || inferDataSource(category),
    unit: inferUnit(entry),
    valueType: entry.valueType || (/forecast|project|scenario|model/i.test(`${key} ${entry.definition || ''}`) ? 'forecast' : (/estimate|default|benchmark|target|expected|modeled/i.test(`${key} ${entry.definition || ''}`) ? 'estimated' : 'actual')),
    includedRecords: entry.includedRecords || 'Active non-cancelled surgical cases scoped to selected facility and reporting period.',
    reportingPeriod: entry.reportingPeriod || 'Follows active global facility & date-range filter.',
    interpretation: entry.interpretation || entry.benchmark || '',
    benchmarkOrTarget: entry.benchmark || '',
    limitations:
      entry.limitations ||
      'Requires non-cancelled, validated source records; missing upstream fields remain UNAVAILABLE.'
  };
}

export function listMetricDefinitions() {
  return Object.keys(ASC_TERM_GLOSSARY).map((key) => getMetricDefinition(key));
}
