import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ASC_TERM_GLOSSARY, lookupGlossaryTerm, matchGlossaryTermFromText } from '../src/data/ascGlossary.js';
import {
  buildLiveDashboardInsights,
  buildCommandCenterMetricPayload,
  buildExecutiveSummaryMetricPayload
} from '../src/utils/executiveKpiBreakdowns.js';

const ROOT = process.cwd();

const SAMPLE_SURGERIES = [
  {
    id: 'c1',
    date: '2026-12-02',
    or: 'OR 1',
    doctor_name: 'Dr. Alice Patel',
    specialty: 'Orthopedics',
    procedure_name: 'Knee Arthroscopy',
    duration_minutes: 60,
    actual_duration_minutes: 65,
    turnover_time: 18,
    expected_reimbursement: 8500,
    write_off: 500,
    supplies_cost: 1200,
    implants_cost: 900,
    status: 'Completed'
  },
  {
    id: 'c2',
    date: '2026-12-03',
    or: 'OR 2',
    doctor_name: 'Dr. Brian Lee',
    specialty: 'Ophthalmology',
    procedure_name: 'Cataract Extraction',
    duration_minutes: 45,
    actual_duration_minutes: 40,
    turnover_time: 28,
    expected_reimbursement: 4200,
    write_off: 200,
    supplies_cost: 650,
    status: 'Completed'
  },
  {
    id: 'c3',
    date: '2026-12-04',
    or: 'OR 1',
    doctor_name: 'Dr. Alice Patel',
    specialty: 'Orthopedics',
    procedure_name: 'Shoulder Arthroscopy',
    duration_minutes: 90,
    actual_duration_minutes: 90,
    expected_reimbursement: 6400,
    write_off: 0,
    supplies_cost: 900,
    status: 'Cancelled',
    cancellation_reason: 'Patient refused surgery morning of DOS'
  },
  {
    id: 'c4',
    date: '2026-12-05',
    or: 'OR 2',
    doctor_name: 'Dr. Carla Gomez',
    specialty: 'GI Endoscopy',
    procedure_name: 'Colonoscopy Screening',
    duration_minutes: 30,
    actual_duration_minutes: 30,
    expected_reimbursement: 1900,
    write_off: 0,
    supplies_cost: 2200,
    status: 'Cancelled',
    cancellation_reason: 'Insurance prior auth denied'
  }
];

test('ASC_TERM_GLOSSARY resolves core KPIs and ASC acronyms case-insensitively', () => {
  const requiredTerms = [
    'OR Utilization',
    'Profitable OR Utilization',
    'Revenue per OR Hour',
    'Net Margin per OR Hour',
    'Average Turnover Time',
    'Net Revenue',
    'Cash Collected',
    'Operating Margin',
    'Avg Contribution / Case',
    'SBPI',
    'MPPR',
    'DSO',
    'CARC',
    'RARC',
    'COB',
    'ROPS',
    'CPT',
    'NOI',
    'UDI-DI',
    'EDI 837',
    'EDI 835',
    'FCOTS',
    'CP-SAT',
    'MEC',
    'SNIP',
    'RPO',
    'RTO'
  ];

  for (const term of requiredTerms) {
    assert.ok(ASC_TERM_GLOSSARY[term], `Missing glossary entry for ${term}`);
    const resolved = lookupGlossaryTerm(term.toLowerCase());
    assert.ok(resolved?.definition?.length > 15, `Expected clear definition for ${term}`);
  }
});

test('matchGlossaryTermFromText accurately matches module headings/acronyms without false positives', () => {
  assert.equal(matchGlossaryTermFromText('835 ERA Remittance & CARC Codes')?.key, 'CARC');
  assert.equal(matchGlossaryTermFromText('Surgeon SBPI Score')?.key, 'SBPI');
  assert.equal(matchGlossaryTermFromText('Clean Claim Rate %')?.key, 'Clean Claim Rate');
  assert.equal(matchGlossaryTermFromText('Adjusted Block Util %')?.key, 'Adjusted Block Util');
  assert.equal(matchGlossaryTermFromText('Days Sales Outstanding (DSO)')?.key, 'DSO');
  assert.equal(matchGlossaryTermFromText('Active Block Allocations')?.key, 'Active Block Allocations');
  assert.equal(matchGlossaryTermFromText('Avg Release Lead Time')?.key, 'Release Lead Time');

  // Strict uppercase acronym checks prevent matching everyday words
  // Phase 1B: a 'Variance' glossary entry exists, so this phrase legitimately resolves to it.
  // The requirement is that lowercase 'cm' never resolves to the CM acronym.
  assert.notEqual(matchGlossaryTermFromText('cm margin variance')?.key, 'CM');
  assert.equal(matchGlossaryTermFromText('per cm'), null);
  assert.equal(matchGlossaryTermFromText('per CM')?.key, 'CM');
  assert.equal(matchGlossaryTermFromText('or room schedule'), null);
  assert.equal(matchGlossaryTermFromText('ar balance'), null);
  assert.equal(matchGlossaryTermFromText('Total AR > 90 Days')?.key, 'AR');

  // Verify 100% of all *View.jsx modules have at least 1 glossary term or native help tooltip
  const viewsDir = path.join(ROOT, 'src/components');
  const viewFiles = fs.readdirSync(viewsDir).filter((f) => f.endsWith('View.jsx'));
  const uncovered = [];
  for (const vf of viewFiles) {
    const content = fs.readFileSync(path.join(viewsDir, vf), 'utf8').replace(/^import .*$/gm, '');
    let matched = false;
    for (const m of content.matchAll(/>([^<>{}\n]{2,95})</g)) {
      if (matchGlossaryTermFromText(m[1].trim())) {
        matched = true;
        break;
      }
    }
    if (!matched && /title=["'][^"']{19,220}["']/.test(content)) matched = true;
    if (!matched) uncovered.push(vf);
  }
  assert.equal(uncovered.length, 0, `Uncovered module views without tooltip terms: ${uncovered.join(', ')}`);
});

test('buildLiveDashboardInsights calculates real cancellations & live recommendations without dummy constants', () => {
  const insights = buildLiveDashboardInsights({
    filteredSurgeries: SAMPLE_SURGERIES,
    executiveOverviewMetrics: {
      operatingMargin: 13850,
      avgContribution: 3463,
      costRatioPct: '32.0'
    },
    timeframe: 'Month',
    includeAdvancedCosts: false
  });

  assert.equal(insights.cancelledCount, 2);
  assert.equal(insights.totalCancelledRevenue, 8300);
  const totalRowCounts = insights.cancellationRows.reduce((sum, r) => sum + r.count, 0);
  assert.equal(totalRowCounts, 2);
  assert.equal(insights.recommendations.length, 3);
  assert.ok(insights.recommendations[2].estImpact.includes('$8,300'));
});

test('buildCommandCenterMetricPayload builds complete breakdown formulas for all KPIs and charts', () => {
  const kpis = {
    totalRevenue: 19900,
    totalCosts: 5850,
    ebitda: 14050,
    ebitdaPercent: '70.6',
    orUtil: 2,
    profitableUtil: 2,
    revPerHour: 5307,
    marginPerHour: 3747,
    avgTurnover: 23,
    totalDurationMins: 225,
    totalAvailableMins: 19200,
    profitableMins: 195,
    profitableCaseCount: 3,
    totalTurnoverMins: 46,
    turnoverCount: 2
  };
  const keys = [
    'or_util',
    'profitable_util',
    'rev_per_hour',
    'margin_per_hour',
    'avg_turnover',
    'or_util_trend',
    'surgeon_perf_chart',
    'case_profitability_chart'
  ];

  for (const key of keys) {
    const payload = buildCommandCenterMetricPayload({
      key,
      kpis,
      timeframe: 'Month',
      includeAdvancedCosts: false,
      filteredSurgeries: SAMPLE_SURGERIES,
      orUtilTrend: [{ name: 'Dec', util: 68, profUtil: 54 }],
      surgeonPerf: [{ name: 'Dr. Alice Patel', netMargin: 11400 }],
      caseProfitability: [
        { name: 'Highly Profitable (>$1.5k)', value: 3 },
        { name: 'Unprofitable (<$0)', value: 1 }
      ]
    });
    assert.ok(payload, `Expected payload for key=${key}`);
    assert.ok(payload.formula, `Expected formula for key=${key}`);
    assert.ok(Array.isArray(payload.steps) && payload.steps.length > 0, `Expected steps for key=${key}`);
    assert.ok(payload.actionTab, `Expected actionTab for key=${key}`);
  }
});

test('buildExecutiveSummaryMetricPayload builds complete breakdowns for Executive Summary cards and scorecard', () => {
  const executiveOverviewMetrics = {
    netRevenue: 19900,
    cashCollected: 11200,
    insurancePaid: 10000,
    patientPaid: 1200,
    cashCollectedCases: 2,
    insurancePending: 4500,
    insurancePendingCases: 1,
    operatingMargin: 14050,
    totalDirectCost: 5850,
    avgContribution: 3513,
    ebitdaPct: '70.6',
    costRatioPct: '29.4',
    profitableCases: 3,
    totalCases: 4,
    topSpecialty: { name: 'Orthopedics', value: 2, revenue: 14400 },
    topFacility: { name: 'OR 1', util: 88, netMargin: 11400 },
    dynamicSupplyBreakdown: [{ name: 'Medical Supplies', value: 4950, percentage: 85 }],
    financialsTrend: [{ name: 'Week 1', revenue: 19900, cost: 5850, margin: 14050 }],
    specialtyDist: [{ name: 'Orthopedics', value: 2, percentage: 50, revenue: 14400, margin: 11400 }],
    facilityComparative: [{ name: 'OR 1', cases: 2, util: 88, profitUtil: 88, revenue: 14400, directCost: 3000, netMargin: 11400, cancellations: 1 }]
  };

  const keys = [
    'net_revenue',
    'cash_collected',
    'insurance_pending',
    'operating_margin',
    'avg_contribution',
    'weekly_financials',
    'case_distribution',
    'executive_insights',
    'supply_cost_mtd',
    'cancellation_impact',
    'ai_recommendations'
  ];

  for (const key of keys) {
    const payload = buildExecutiveSummaryMetricPayload({
      key,
      executiveOverviewMetrics,
      filteredSurgeries: SAMPLE_SURGERIES,
      timeframe: 'Month',
      includeAdvancedCosts: false
    });
    assert.ok(payload?.formula, `Expected formula for ${key}`);
    assert.ok(payload?.steps?.length > 0, `Expected steps for ${key}`);
  }

  const rowPayload = buildExecutiveSummaryMetricPayload({
    key: 'facility_scorecard_row',
    executiveOverviewMetrics,
    filteredSurgeries: SAMPLE_SURGERIES,
    facilityRow: executiveOverviewMetrics.facilityComparative[0]
  });
  assert.equal(rowPayload.title, 'OR 1 — Performance Calculation');
});

test('Maestro Zero-Purple & regression checks hold across new and modified modules', () => {
  const newFiles = [
    'src/data/ascGlossary.js',
    'src/components/TermTooltip.jsx',
    'src/components/TermTooltip.css',
    'src/components/MetricCalculationModal.jsx',
    'src/components/MetricCalculationModal.css',
    'src/components/GlobalGlossaryTooltipManager.jsx',
    'src/components/GlobalGlossaryTooltipManager.css',
    'src/utils/executiveKpiBreakdowns.js'
  ];
  const purplePattern = /#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|\bpurple\b|\bindigo\b|\bviolet\b|\bmagenta\b|\bfuchsia\b/i;

  for (const relPath of newFiles) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.equal(purplePattern.test(content), false, `Purple token found in ${relPath}`);
  }

  const commandCenterSrc = fs.readFileSync(path.join(ROOT, 'src/components/CommandCenter.jsx'), 'utf8');
  assert.ok(
    commandCenterSrc.includes('isDateInFilter') && commandCenterSrc.includes('filterDate'),
    'CommandCenter filter must use isDateInFilter with filterDate'
  );
  assert.equal(/onTabChange\(['"]ai['"]\)/.test(commandCenterSrc), false, 'Dead ai route remains in CommandCenter.jsx');

  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
  assert.equal(/setActiveTab\(['"]ai['"]\)/.test(appSrc), false, 'Dead ai route remains in App.jsx');

  const orBlockSrc = fs.readFileSync(path.join(ROOT, 'src/components/ORBlockSchedule.jsx'), 'utf8');
  assert.ok(orBlockSrc.includes('activeRooms.map('), 'ORBlockSchedule must render multi-room columns dynamically');
});
