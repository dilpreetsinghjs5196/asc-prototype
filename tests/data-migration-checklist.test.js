import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_DMIG_DOMAINS,
  VALID_DMIG_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeDmigProvenanceSeal,
  maskDmigSecret,
  evaluateRowCountParity,
  evaluateFinancialTieOut,
  evaluateDuplicateAndFkIntegrity,
  evaluateMatchRateThreshold,
  evaluateMigrationCutoverReadiness,
  getDmigConfig,
  updateDmigConfig,
  getDmigTelemetry,
  getDmigDomains,
  getDmigItems,
  getDmigExceptions,
  getDmigRuns,
  getDmigSignoffs,
  executeDmigReconciliationRun,
  injectDmigVarianceProbe,
  approveDmigSignoff,
} from '../src/services/dataMigrationChecklistService.js';

test('J2.1 — Facility normalization & 5 canonical migration domains', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000033'), '00000000-0000-0000-0000-000000000033');
  assert.equal(CANONICAL_DMIG_DOMAINS.length, 5);
  assert.deepEqual(VALID_DMIG_SIGNOFF_TRANSITIONS.PENDING, ['DATA_ENG_RECONCILED']);
  assert.deepEqual(VALID_DMIG_SIGNOFF_TRANSITIONS.DATA_ENG_RECONCILED, ['CFO_MIGRATION_APPROVED']);
  assert.deepEqual(VALID_DMIG_SIGNOFF_TRANSITIONS.CFO_MIGRATION_APPROVED, []);
});

test('J2.2 — Deterministic migration provenance seal & secret masking', () => {
  const sealA = computeDmigProvenanceSeal({ item_code: 'DMIG-RCM-01', status: 'PASS' });
  const sealB = computeDmigProvenanceSeal({ item_code: 'DMIG-RCM-01', status: 'PASS' });
  const sealC = computeDmigProvenanceSeal({ item_code: 'DMIG-RCM-01', status: 'FAIL' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_dmig_[0-9a-f]{52}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskDmigSecret('dmig_prod_etl_3b7f'), /^dmig_sec_\*\*\*\*_3b7f$/);
  assert.equal(maskDmigSecret(''), 'dmig_sec_****_unset');
});

test('J2.3 — evaluateRowCountParity & evaluateFinancialTieOut', () => {
  const rowOk = evaluateRowCountParity({ source_count: 1420, target_count: 1420, max_variance: 0 });
  assert.equal(rowOk.passed, true);
  assert.equal(rowOk.outcome, 'ROW_COUNT_PARITY_OK');

  const rowBad = evaluateRowCountParity({ source_count: 1420, target_count: 1418, max_variance: 0 });
  assert.equal(rowBad.passed, false);
  assert.equal(rowBad.outcome, 'ERR_DMIG_ROW_COUNT_MISMATCH');

  const finOk = evaluateFinancialTieOut({
    source_total_usd: 1254320.5,
    target_total_usd: 1254320.5,
    max_variance_usd: 0.01,
  });
  assert.equal(finOk.passed, true);
  assert.equal(finOk.outcome, 'FINANCIAL_TIE_OUT_OK');

  const finBad = evaluateFinancialTieOut({
    source_total_usd: 1254320.5,
    target_total_usd: 1254195.0,
    max_variance_usd: 0.01,
  });
  assert.equal(finBad.passed, false);
  assert.equal(finBad.outcome, 'ERR_DMIG_FINANCIAL_VARIANCE');
});

test('J2.4 — evaluateDuplicateAndFkIntegrity & evaluateMatchRateThreshold', () => {
  const fkOk = evaluateDuplicateAndFkIntegrity({ duplicate_keys: 0, orphan_fks: 0 });
  assert.equal(fkOk.passed, true);
  assert.equal(fkOk.outcome, 'REFERENTIAL_INTEGRITY_OK');

  const fkBad = evaluateDuplicateAndFkIntegrity({ duplicate_keys: 0, orphan_fks: 3 });
  assert.equal(fkBad.passed, false);
  assert.equal(fkBad.outcome, 'ERR_DMIG_INTEGRITY_VIOLATION');

  const matchOk = evaluateMatchRateThreshold({ matched_records: 998, total_records: 1000, min_match_rate_pct: 99.5 });
  assert.equal(matchOk.passed, true);
  assert.equal(matchOk.outcome, 'MATCH_RATE_OK');

  const matchBad = evaluateMatchRateThreshold({ matched_records: 950, total_records: 1000, min_match_rate_pct: 99.5 });
  assert.equal(matchBad.passed, false);
  assert.equal(matchBad.outcome, 'ERR_DMIG_LOW_MATCH_RATE');
});

test('J2.5 — evaluateMigrationCutoverReadiness enforces zero exceptions & <= $0.01 variance', () => {
  const ready = evaluateMigrationCutoverReadiness({
    all_items_pass: true,
    open_exceptions: 0,
    net_variance_usd: 0,
    max_variance_usd: 0.01,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'CUTOVER_RECONCILED');

  const blocked = evaluateMigrationCutoverReadiness({
    all_items_pass: true,
    open_exceptions: 1,
    net_variance_usd: 0,
    max_variance_usd: 0.01,
  });
  assert.equal(blocked.ready, false);
  assert.equal(blocked.outcome, 'ERR_DMIG_CUTOVER_BLOCKED');
});

test('J2.6 — Config retrieval & validation rejects negative variance or invalid match rate', async () => {
  const cfg = await getDmigConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.max_financial_variance_usd, 0.01);

  await assert.rejects(
    () => updateDmigConfig(NAPLES_FACILITY_ID, { max_financial_variance_usd: -1 }),
    /ERR_DMIG_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateDmigConfig(NAPLES_FACILITY_ID, { min_match_rate_pct: 101 }),
    /ERR_DMIG_INVALID_CONFIG/,
  );

  const updated = await updateDmigConfig(NAPLES_FACILITY_ID, { min_match_rate_pct: 99.9 });
  assert.equal(updated.min_match_rate_pct, 99.9);
  await updateDmigConfig(NAPLES_FACILITY_ID, { min_match_rate_pct: 99.5 });
});

test('J2.7 — executeDmigReconciliationRun verifies 5 domains, 10 checks, and $0.00 variance telemetry', async () => {
  const run = await executeDmigReconciliationRun(NAPLES_FACILITY_ID, {
    executed_by: 'data_eng@ascanalyst.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.items_checked, 10);
  assert.equal(run.items_passed, 10);
  assert.equal(run.net_variance_usd, 0);
  assert.match(run.sha256_run_seal, /^sha256_dmig_[0-9a-f]{52}$/);

  const telemetry = await getDmigTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.domains_reconciled, 5);
  assert.equal(telemetry.domains_total, 5);
  assert.equal(telemetry.items_passed, 10);
  assert.equal(telemetry.items_total, 10);
  assert.equal(telemetry.net_variance_usd, 0);
  assert.equal(telemetry.gate_result, 'PASS');

  const domains = await getDmigDomains(NAPLES_FACILITY_ID);
  const items = await getDmigItems(NAPLES_FACILITY_ID);
  const exceptions = await getDmigExceptions(NAPLES_FACILITY_ID);
  const runs = await getDmigRuns(NAPLES_FACILITY_ID);

  assert.equal(domains.length, 5);
  assert.equal(items.length, 10);
  assert.ok(exceptions.length >= 1);
  assert.ok(runs.length >= 1);
});

test('J2.8 — Domain & status filters return accurate reconciliation item subsets', async () => {
  const rcmItems = await getDmigItems(NAPLES_FACILITY_ID, {
    domain_code: 'MIG_CLAIMS_REMITTANCE_AR',
  });
  assert.equal(rcmItems.length, 2);
  assert.ok(rcmItems.every((i) => i.domain_code === 'MIG_CLAIMS_REMITTANCE_AR'));
});

test('J2.9 — injectDmigVarianceProbe creates open exception, blocks CFO signoff, and reconciles cleanly', async () => {
  const probed = await injectDmigVarianceProbe(NAPLES_FACILITY_ID, 'DMIG-RCM-01', 'FAIL', 125.5);
  assert.equal(probed.item_status, 'FAIL');
  assert.equal(probed.financial_variance_usd, 125.5);

  const runBlocked = await executeDmigReconciliationRun(NAPLES_FACILITY_ID, {
    executed_by: 'data_eng@ascanalyst.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveDmigSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'DATA_ENG_RECONCILED', {
      notes: 'Attempting signoff with $125.50 reconciliation variance',
    }),
    /ERR_DMIG_BLOCKED_BY_VARIANCE/,
  );

  const reconciled = await injectDmigVarianceProbe(NAPLES_FACILITY_ID, 'DMIG-RCM-01', 'PASS', 0);
  assert.equal(reconciled.item_status, 'PASS');
  assert.equal(reconciled.financial_variance_usd, 0);
});

test('J2.10 — Sequential signoff FSM (PENDING -> DATA_ENG_RECONCILED -> CFO_MIGRATION_APPROVED)', async () => {
  const cleanRun = await executeDmigReconciliationRun(NAPLES_FACILITY_ID, {
    executed_by: 'data_eng@ascanalyst.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveDmigSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CFO_MIGRATION_APPROVED', {
      notes: 'Skipping Data Engineer reconciliation step',
    }),
    /ERR_DMIG_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveDmigSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'DATA_ENG_RECONCILED', {
      notes: 'ok',
    }),
    /ERR_DMIG_NOTE_REQUIRED/,
  );

  const step1 = await approveDmigSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'DATA_ENG_RECONCILED', {
    actor_email: 'data_eng@ascanalyst.com',
    notes: 'Verified 100% row-count parity and $0.00 variance across all 5 migration domains.',
  });
  assert.equal(step1.approval_stage, 'DATA_ENG_RECONCILED');

  const step2 = await approveDmigSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CFO_MIGRATION_APPROVED', {
    actor_email: 'cfo@naplessurgery.com',
    notes: 'CFO approved historical ledger & opening A/R balance migration cutover.',
  });
  assert.equal(step2.approval_stage, 'CFO_MIGRATION_APPROVED');

  const signoffs = await getDmigSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('J2.11 — Multi-tenant facility isolation keeps separate migration states per facility UUID', async () => {
  const otherFacility = '00000000-0000-0000-0000-000000000088';
  await injectDmigVarianceProbe(otherFacility, 'DMIG-PAT-01', 'FAIL', 50);
  const otherTel = await getDmigTelemetry(otherFacility);
  assert.equal(otherTel.gate_result, 'FAIL_BLOCKED');

  const naplesTel = await getDmigTelemetry(NAPLES_FACILITY_ID);
  assert.equal(naplesTel.gate_result, 'PASS');
});

test('J2.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/165_data_migration_checklist.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/165_data_migration_checklist_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/dataMigrationChecklistService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/DataMigrationChecklistView.css'), 'utf8');

  for (const tbl of [
    'dmig_configs',
    'dmig_domain_tracks',
    'dmig_checklist_items',
    'dmig_exception_logs',
    'dmig_execution_runs',
    'dmig_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_dmig_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.dmig-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});
