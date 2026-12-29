import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { formatCurrency as formatHospitalCurrency } from '../src/utils/hospitalUtils.js';
import {
  formatCurrency as formatKpiCurrency,
  formatSignedCurrency as formatKpiSignedCurrency,
  buildDynamicCptRows,
  buildDynamicSupplySummary
} from '../src/utils/executiveKpiBreakdowns.js';
import { formatMoney } from '../src/services/moduleAnalysis/analysisHelpers.js';

test('Shared currency formatters preserve exact 2 decimal places (1580.97 -> $1,580.97)', () => {
  assert.equal(formatHospitalCurrency(1580.97), '$1,580.97');
  assert.equal(formatHospitalCurrency(4100), '$4,100.00');
  assert.equal(formatHospitalCurrency(0), '$0.00');

  assert.equal(formatKpiCurrency(1580.97), '$1,580.97');
  assert.equal(formatKpiCurrency(4100), '$4,100.00');
  assert.equal(formatKpiSignedCurrency(-1580.97), '-$1,580.97');
  assert.equal(formatKpiSignedCurrency(1580.97), '$1,580.97');

  assert.equal(formatMoney(1580.97), '$1,580.97');
  assert.equal(formatMoney(-1580.97), '-$1,580.97');
  assert.equal(formatMoney(4100), '$4,100.00');
});

test('executiveKpiBreakdowns dynamic calculations preserve cents without Math.round truncation', () => {
  const surgeries = [
    {
      id: 2391,
      cpt_codes: ['28122'],
      procedure_name: 'Partial Excision Bone',
      doctor_name: 'Dr. Burmeister William',
      expected_reimbursement: 1580.97,
      duration_minutes: 30,
      turnover_time: 25,
      supplies_cost: 120.45,
      implants_cost: 300.55,
      actual_labor_cost: 210.12,
      status: 'Completed'
    }
  ];

  const cptRows = buildDynamicCptRows(surgeries, [], '', 'Month');
  assert.equal(cptRows.length, 1);
  assert.equal(cptRows[0].fee, 1580.97);
  assert.equal(cptRows[0].labor, 210.12);
  assert.equal(cptRows[0].supply, 421);
  assert.equal(cptRows[0].margin, 949.85);

  const supply = buildDynamicSupplySummary(surgeries);
  assert.equal(supply.totalSpend, 421);
  assert.equal(supply.suppliesTotal, 120.45);
  assert.equal(supply.implantsTotal, 300.55);
});

test('SurgeryScheduler.jsx and all 18 report/finance formatters enforce 2 decimal digits', () => {
  const files = [
    'src/components/SurgeryScheduler.jsx',
    'src/components/BoardPackageReportView.jsx',
    'src/components/BreakEvenView.jsx',
    'src/components/BudgetVarianceView.jsx',
    'src/components/CashForecastView.jsx',
    'src/components/CptEconomicsReportView.jsx',
    'src/components/CptEconomicsView.jsx',
    'src/components/CptIntelligenceView.jsx',
    'src/components/CustomerSuccessRoiView.jsx',
    'src/components/DenialArReportView.jsx',
    'src/components/ManagementPnlView.jsx',
    'src/components/OrBlockReportView.jsx',
    'src/components/PayerContractPerformanceView.jsx',
    'src/components/PayerIntelligenceView.jsx',
    'src/components/PayerScorecardReportView.jsx',
    'src/components/RealizedValueCalculationView.jsx',
    'src/components/RollingForecastView.jsx',
    'src/components/ScenarioModelingView.jsx',
    'src/components/SurgeonScorecardReportView.jsx'
  ];

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(
      /maximumFractionDigits:\s*0\b/.test(src),
      false,
      `${file} should not round currency to 0 decimal digits`
    );
  }
});
