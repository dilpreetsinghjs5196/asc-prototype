// The Report Center inside the real application shell (src/App.jsx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');

test('Report Center is in the app navigation and rendered for its tab', () => {
  assert.match(app, /setActiveTab\('report_center'\)/);
  assert.match(app, /activeTab === 'report_center' && \(\s*<ReportCenterView/);
});

test('Report Center receives all facility cases, not the global timeframe subset', () => {
  // Reports choose their own period and compare/forecast across periods; a pre-filtered list understates them.
  const el = app.match(/<ReportCenterView[\s\S]*?\/>/)[0];
  assert.match(el, /surgeries=\{surgeries\}/);
  assert.doesNotMatch(el, /filteredSurgeries/);
});

test('Report Center integrates FinancialInputsCenter and Data Readiness Center', () => {
  const rc = fs.readFileSync(new URL('../../src/components/ReportCenterView.jsx', import.meta.url), 'utf8');
  assert.match(rc, /FinancialInputsCenter/);
  assert.match(rc, /buildDataReadinessSummary/);
  assert.match(rc, /Data Readiness Center/);
});
