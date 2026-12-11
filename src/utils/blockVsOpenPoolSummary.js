/**
 * Per-surgeon Block vs Open-Pool (non-block) summary built from
 * buildLiveOrAndBlockUtilization().surgeonLedgers.
 */
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const hrs = (mins) => r1((Number(mins) || 0) / 60);

export function buildBlockVsOpenPoolSummary(ledgers = []) {
  const rows = (Array.isArray(ledgers) ? ledgers : []).map((l) => {
    const isBlockHolder = l.allocation_mode === 'BLOCK_HOLDER';
    const allocatedMins = isBlockHolder ? Number(l.allocated_minutes) || 0 : 0;
    const inBlockMins = isBlockHolder ? Number(l.in_block_minutes) || 0 : 0;
    const outBlockMins = Number(l.out_of_block_minutes) || 0;
    const unusedMins = isBlockHolder ? Number(l.unused_block_minutes) || 0 : 0;
    const totalCases = Number(l.case_count) || 0;
    const inBlockCases = Number(l.in_block_case_count ?? (isBlockHolder ? totalCases : 0)) || 0;
    const outBlockCases = Number(l.out_of_block_case_count ?? (isBlockHolder ? 0 : totalCases)) || 0;
    const workedMins = inBlockMins + outBlockMins;
    return {
      id: l.id,
      surgeon_name: l.surgeon_name || l.owner_name || 'Unknown Surgeon',
      allocation_mode: isBlockHolder ? 'BLOCK_HOLDER' : 'OPEN_POOL',
      block_hours_allocated: hrs(allocatedMins),
      block_hours_used: hrs(inBlockMins),
      block_hours_unused: hrs(unusedMins),
      non_block_hours_used: hrs(outBlockMins),
      cases_in_block: inBlockCases,
      cases_out_of_block: outBlockCases,
      total_cases: inBlockCases + outBlockCases,
      out_of_block_pct: workedMins > 0 ? r1((outBlockMins / workedMins) * 100) : 0
    };
  }).sort((a, b) => (b.block_hours_used + b.non_block_hours_used) - (a.block_hours_used + a.non_block_hours_used));

  const sum = (k) => r1(rows.reduce((acc, r) => acc + r[k], 0));
  const blockUsed = sum('block_hours_used');
  const nonBlockUsed = sum('non_block_hours_used');
  const totals = {
    surgeon_count: rows.length,
    block_holder_count: rows.filter((r) => r.allocation_mode === 'BLOCK_HOLDER').length,
    block_hours_allocated: sum('block_hours_allocated'),
    block_hours_used: blockUsed,
    block_hours_unused: sum('block_hours_unused'),
    non_block_hours_used: nonBlockUsed,
    cases_in_block: rows.reduce((a, r) => a + r.cases_in_block, 0),
    cases_out_of_block: rows.reduce((a, r) => a + r.cases_out_of_block, 0),
    total_cases: rows.reduce((a, r) => a + r.total_cases, 0),
    out_of_block_pct: blockUsed + nonBlockUsed > 0 ? r1((nonBlockUsed / (blockUsed + nonBlockUsed)) * 100) : 0
  };
  return { rows, totals };
}

const CSV_COLUMNS = [
  ['surgeon_name', 'Surgeon'],
  ['allocation_mode', 'Mode'],
  ['block_hours_allocated', 'Block Hrs Allocated'],
  ['block_hours_used', 'Block Hrs Used'],
  ['block_hours_unused', 'Block Hrs Unused'],
  ['non_block_hours_used', 'Non-Block Hrs Used'],
  ['cases_in_block', 'Cases In Block'],
  ['cases_out_of_block', 'Cases Out of Block'],
  ['total_cases', 'Total Cases'],
  ['out_of_block_pct', '% Work Out of Block']
];

export function blockVsOpenPoolSummaryToCsv({ rows = [], totals = null } = {}) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [CSV_COLUMNS.map(([, h]) => esc(h)).join(',')];
  rows.forEach((r) => lines.push(CSV_COLUMNS.map(([k]) => esc(r[k])).join(',')));
  if (totals) {
    lines.push(CSV_COLUMNS.map(([k]) => esc(k === 'surgeon_name' ? 'FACILITY TOTAL' : k === 'allocation_mode' ? '' : totals[k])).join(','));
  }
  return lines.join('\n');
}
