import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODULE_CATALOG,
  isModuleAnalysisEligible,
  analyzeModule,
  buildGeminiDeepDivePrompt
} from '../src/services/moduleAnalysis/index.js';
import { EXCLUDED_UTILITY_TABS } from '../src/services/moduleAnalysis/analysisHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SAMPLE_CONTEXT = {
  activeFacility: { id: '00000000-0000-0000-0000-000000000002', name: 'Naples Surgery Center' },
  surgeries: [
    {
      id: 1,
      or: 'OR 1',
      doctor: 'Dr. Vance Marcus',
      code: '27130',
      cpt_codes: '27130',
      date: '2026-02-23',
      duration_minutes: 115,
      turnover_time: 28,
      revenue: 16250,
      supplies: 2200,
      implants: 6400,
      labor: 1400,
      roomCost: 900,
      margin: 5350,
      status: 'completed',
      patient_id: 10
    },
    {
      id: 2,
      or: 'OR 2',
      doctor: 'Dr. Jacobs Aaron',
      code: '29827',
      cpt_codes: '29827',
      date: '2026-02-23',
      duration_minutes: 70,
      turnover_time: 18,
      revenue: 9800,
      supplies: 1600,
      implants: 1900,
      labor: 850,
      roomCost: 600,
      margin: 4850,
      status: 'completed',
      patient_id: 11
    },
    {
      id: 3,
      or: 'OR 2',
      doctor: 'Dr. Jacobs Aaron',
      code: '27447',
      cpt_codes: '27447',
      date: '2026-02-24',
      duration_minutes: 60,
      turnover_time: 22,
      revenue: 4200,
      supplies: 1400,
      implants: 2900,
      labor: 700,
      roomCost: 500,
      margin: -1300,
      status: 'scheduled',
      patient_id: 12
    },
    {
      id: 4,
      or: 'OR 3',
      doctor: 'Dr. Vance Marcus',
      code: '63030',
      cpt_codes: '63030',
      date: '2026-02-25',
      duration_minutes: 55,
      turnover_time: 20,
      revenue: 3800,
      supplies: 650,
      implants: 0,
      labor: 550,
      roomCost: 450,
      margin: 2150,
      status: 'cancelled',
      cancellation_reason: 'Missing insurance authorization',
      patient_id: 13
    }
  ],
  surgeonsList: [
    { id: 1, firstname: 'Marcus', lastname: 'Vance', specialty: 'Orthopedics' },
    { id: 2, firstname: 'Aaron', lastname: 'Jacobs', specialty: 'Sports Medicine' }
  ],
  patients: [
    { id: 10, mrn: 'MRN-1001', insurance: 'Aetna PPO' },
    { id: 11, mrn: 'MRN-1002', insurance: 'Medicare' },
    { id: 12, mrn: 'MRN-1003', insurance: '' }
  ],
  cptCodesList: [
    { code: '27130', description: 'Total Hip Arthroplasty', estimated_reimbursement: 16250 },
    { code: '29827', description: 'Arthroscopy Shoulder', estimated_reimbursement: 9800 }
  ],
  cptTableData: [
    { code: '27130', desc: 'Total Hip Arthroplasty', time: 115, fee: 16250, supply: 8600, margin: 5350 }
  ],
  waitlist: [
    { id: 101, code: '29827', desc: 'Shoulder Scope', duration: 60, margin: 4850 },
    { id: 102, code: '63030', desc: 'Lumbar Discectomy', duration: 75, margin: 5200 }
  ]
};

describe('In-Depth Module Overview & AI Analysis Suite', () => {
  it('registers every operational/analytical activeTab route from App.jsx in MODULE_CATALOG', () => {
    const appSource = fs.readFileSync(path.join(ROOT, 'src', 'App.jsx'), 'utf8');
    const tabMatches = [...appSource.matchAll(/activeTab === '([^']+)'/g)].map((m) => m[1]);
    const uniqueTabs = [...new Set(tabMatches)];

    assert.ok(uniqueTabs.length >= 160, `Expected >=160 tabs in App.jsx, got ${uniqueTabs.length}`);

    const missing = uniqueTabs.filter((tab) => !EXCLUDED_UTILITY_TABS.has(tab) && !MODULE_CATALOG[tab]);
    assert.deepEqual(missing, [], `Operational tabs missing from MODULE_CATALOG: ${missing.join(', ')}`);

    for (const excluded of EXCLUDED_UTILITY_TABS) {
      assert.equal(isModuleAnalysisEligible(excluded), false, `Utility tab ${excluded} should be excluded`);
    }
  });

  it('produces deep deterministic diagnostics, benchmarks, and >=3 playbook recommendations for every cataloged module', () => {
    const catalogIds = Object.keys(MODULE_CATALOG);
    assert.ok(catalogIds.length >= 155, `Expected >=155 cataloged modules, got ${catalogIds.length}`);

    for (const tabId of catalogIds) {
      const res = analyzeModule(tabId, SAMPLE_CONTEXT);
      assert.ok(res, `analyzeModule returned null for ${tabId}`);
      assert.ok(res.healthScore >= 0 && res.healthScore <= 100, `Invalid healthScore for ${tabId}: ${res.healthScore}`);
      assert.ok(res.executiveThesis && res.executiveThesis.length > 40, `Missing thesis for ${tabId}`);
      assert.ok(Array.isArray(res.kpis) && res.kpis.length >= 4, `Expected >=4 KPIs for ${tabId}`);
      assert.ok(Array.isArray(res.rootCauses) && res.rootCauses.length >= 2, `Expected >=2 root causes for ${tabId}`);
      assert.ok(Array.isArray(res.outliersAndAnomalies) && res.outliersAndAnomalies.length >= 1, `Expected >=1 outlier for ${tabId}`);
      assert.ok(Array.isArray(res.benchmarkVariances) && res.benchmarkVariances.length >= 2, `Expected >=2 benchmarks for ${tabId}`);
      assert.ok(Array.isArray(res.recommendations) && res.recommendations.length >= 3, `Expected >=3 recommendations for ${tabId}`);

      for (const rec of res.recommendations) {
        assert.ok(['P0', 'P1', 'P2'].includes(rec.priority), `Invalid priority ${rec.priority} in ${tabId}`);
        assert.ok(rec.title && rec.rationale && rec.quantifiedImpact, `Incomplete recommendation fields in ${tabId}`);
        assert.ok(Array.isArray(rec.playbookSteps) && rec.playbookSteps.length >= 3, `Expected >=3 playbook steps in ${tabId}`);
        if (rec.action?.targetTab) {
          assert.ok(MODULE_CATALOG[rec.action.targetTab], `Invalid targetTab "${rec.action.targetTab}" in ${tabId}`);
        }
      }
    }
  });

  it('handles empty facility state gracefully without NaN or crashes', () => {
    const catalogIds = Object.keys(MODULE_CATALOG);
    for (const tabId of catalogIds) {
      const res = analyzeModule(tabId, {});
      assert.ok(res && Number.isFinite(res.healthScore), `Non-finite healthScore on empty context for ${tabId}`);
      assert.ok(!res.executiveThesis.includes('NaN'), `NaN leaked into thesis for ${tabId}`);
    }
  });

  it('builds a grounded PHI-safe Gemini Deep Dive prompt with zero-arithmetic rules', () => {
    const analysis = analyzeModule('cancellations', SAMPLE_CONTEXT);
    const prompt = buildGeminiDeepDivePrompt(analysis);
    assert.match(prompt, /Do NOT invent or recalculate numbers/i);
    assert.match(prompt, /Naples Surgery Center/);
    assert.match(prompt, /Cancellation Rate/i);
  });

  it('wires ModuleOverviewAnalysisView cleanly in App.jsx and adheres to Maestro Zero-Purple policy', () => {
    const appSource = fs.readFileSync(path.join(ROOT, 'src', 'App.jsx'), 'utf8');
    assert.match(appSource, /import ModuleOverviewAnalysisView from '\.\/components\/ModuleOverviewAnalysisView'/);
    assert.match(appSource, /overviewAnalysisTab === activeTab/);
    assert.match(appSource, /isModuleAnalysisEligible\(activeTab\)/);

    const filesToCheckNoPurple = [
      'src/components/ModuleOverviewAnalysisView.jsx',
      'src/components/ModuleOverviewAnalysisView.css',
      'src/components/BlockReleaseEventsView.jsx',
      'src/components/BlockScheduleModelView.jsx',
      'src/components/BlockUtilizationMetricsView.jsx',
      'src/components/BookingAccuracyView.jsx',
      'src/components/CaseLogScheduler.jsx',
      'src/components/OperatingRoomModelView.jsx',
      'src/components/ORBlockSchedule.jsx',
      'src/components/OrUtilizationMetricsView.jsx',
      'src/components/RoomStaffingWindowsView.jsx',
      'src/components/SurgeryScheduler.jsx'
    ];

    const purplePattern = /(#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|purple|indigo|violet|magenta|fuchsia)/i;
    for (const rel of filesToCheckNoPurple) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.equal(purplePattern.test(content), false, `Prohibited purple/indigo token found in ${rel}`);
    }
  });

  it('produces tab-specific theses/KPIs across same-group modules and removes duplicate inline Overview buttons', () => {
    const pairs = [
      ['or_utilization', 'turnover_metrics'],
      ['cash_forecast', 'break_even'],
      ['management_pnl', 'case_ledger'],
      ['cpt_economics', 'vendor_cost_comparison'],
      ['denials_model', 'ar_aging'],
      ['surgeon_financial_scorecard', 'staff_manage']
    ];
    for (const [tabA, tabB] of pairs) {
      const a = analyzeModule(tabA, SAMPLE_CONTEXT);
      const b = analyzeModule(tabB, SAMPLE_CONTEXT);
      assert.notEqual(a.executiveThesis, b.executiveThesis, `Expected distinct thesis for ${tabA} vs ${tabB}`);
    }

    const appSource = fs.readFileSync(path.join(ROOT, 'src', 'App.jsx'), 'utf8');
    assert.equal(appSource.includes('setShowPerformanceOverview(true)'), false, 'Duplicate inline Surgeon Overview button must be removed');
    assert.equal(appSource.includes('setShowCancellationsOverview(true)'), false, 'Duplicate inline Cancellations Overview button must be removed');
  });
});
