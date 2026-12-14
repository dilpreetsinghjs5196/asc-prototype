// Writes docs/reporting-phase2/PRIORITY_REPORT_TEMPLATES.md from the registry (single source).
import fs from 'node:fs';
import { getPriorityReports as all } from '../../src/reporting/registry/reportRegistry.js';

const getPriorityReports = () => all().sort((a, b) => a.reportId.localeCompare(b.reportId));

const L = ['# Priority Report Templates (PR-01 .. PR-25)', '', 'Generated from `src/reporting/registry/priorityReports.js` by `scripts/reporting/build-template-doc.mjs`. Do not edit by hand.', ''];
L.push('| ID | Report | Inventory | Access | Implementation | Validation | Provider |', '|---|---|---|---|---|---|---|');
for (const r of getPriorityReports()) L.push(`| ${r.reportId} | ${r.name} | ${r.inventoryId} | ${r.accessLevel} | ${r.implementationStatus} | ${r.validationStatus} | \`${r.datasetProvider}\` |`);
for (const r of getPriorityReports()) {
  L.push('', `## ${r.reportId} ${r.name}`, '', r.description || '', '');
  L.push(`- Inventory: ${r.inventoryId}${r.relatedInventoryIds?.length ? ` (also covers ${r.relatedInventoryIds.join(', ')})` : ''}`);
  L.push(`- Category / access: ${r.category} / ${r.accessLevel}${r.requiredPermissions?.patientLevelDetail ? ' / patient-level rows (PHI rules of migration 178 apply)' : ''}`);
  L.push(`- Periods: ${r.periods.join(', ')}`, `- Filters: ${r.filters.join(', ')}`);
  L.push(`- Summary metrics: ${(r.summaryMetrics || []).join(', ')}`, `- Tables: ${(r.tables || []).join(', ')} · Charts: ${(r.charts || []).join(', ')}`);
  L.push(`- Methodology: ${r.methodology}`);
  const deps = r.sourceData || r.dataAvailability?.requirements || [];
  if (Array.isArray(deps) && deps.length) L.push('- Data dependencies:', ...deps.map((d) => `  - ${d.name} — \`${d.field}\` — ${d.status}`));
}
fs.writeFileSync('docs/reporting-phase2/PRIORITY_REPORT_TEMPLATES.md', `${L.join('\n')}\n`);
console.log('PRIORITY_REPORT_TEMPLATES.md written');
