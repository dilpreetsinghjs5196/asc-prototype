import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_FCFG_DOMAINS,
  VALID_FCFG_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeFcfgProvenanceSeal,
  maskFcfgSecret,
  evaluateFacilityIdentityNpi,
  evaluateFinancialAssumptions,
  evaluateOrRoomCapacityConfig,
  evaluateUserRbacProvisioning,
  evaluatePayerVendorReadiness,
  getFcfgProfile,
  updateFcfgProfile,
  getFcfgTelemetry,
  getFcfgDomains,
  getFcfgItems,
  getFcfgChangeLogs,
  getFcfgRuns,
  getFcfgSignoffs,
  executeFcfgValidationRun,
  injectFcfgDriftProbe,
  approveFcfgSignoff,
} from '../src/services/facilityConfigurationService.js';

test('J1.1 — Facility normalization & 5 canonical configuration domains', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000044'), '00000000-0000-0000-0000-000000000044');
  assert.equal(CANONICAL_FCFG_DOMAINS.length, 5);
  assert.deepEqual(VALID_FCFG_SIGNOFF_TRANSITIONS.PENDING, ['FACILITY_ADMIN_VERIFIED']);
  assert.deepEqual(VALID_FCFG_SIGNOFF_TRANSITIONS.FACILITY_ADMIN_VERIFIED, ['CFO_CONFIG_APPROVED']);
  assert.deepEqual(VALID_FCFG_SIGNOFF_TRANSITIONS.CFO_CONFIG_APPROVED, []);
});

test('J1.2 — Deterministic configuration provenance seal & secret masking', () => {
  const sealA = computeFcfgProvenanceSeal({ item_code: 'FCFG-SET-01', status: 'VALID' });
  const sealB = computeFcfgProvenanceSeal({ item_code: 'FCFG-SET-01', status: 'VALID' });
  const sealC = computeFcfgProvenanceSeal({ item_code: 'FCFG-SET-01', status: 'INVALID' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_fcfg_[0-9a-f]{52}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskFcfgSecret('fcfg_prod_token_6e9c'), /^fcfg_sec_\*\*\*\*_6e9c$/);
  assert.equal(maskFcfgSecret(''), 'fcfg_sec_****_unset');
});

test('J1.3 — evaluateFacilityIdentityNpi & evaluateFinancialAssumptions', () => {
  const idOk = evaluateFacilityIdentityNpi({
    npi_number: '1234567893',
    ccn_number: '10C0001001',
    timezone: 'America/New_York',
  });
  assert.equal(idOk.valid, true);
  assert.equal(idOk.outcome, 'IDENTITY_VALID');

  const idBad = evaluateFacilityIdentityNpi({
    npi_number: '12345',
    ccn_number: '10C0001001',
    timezone: 'America/New_York',
  });
  assert.equal(idBad.valid, false);
  assert.equal(idBad.outcome, 'ERR_FCFG_INVALID_IDENTITY');

  const finOk = evaluateFinancialAssumptions({
    or_overhead_per_min_usd: 28.5,
    labor_burden_pct: 24,
    target_net_margin_pct: 22,
    target_dso_days: 32,
  });
  assert.equal(finOk.valid, true);
  assert.equal(finOk.outcome, 'FINANCIAL_ASSUMPTIONS_VALID');

  const finBad = evaluateFinancialAssumptions({
    or_overhead_per_min_usd: 0,
    labor_burden_pct: 24,
    target_net_margin_pct: 22,
    target_dso_days: 32,
  });
  assert.equal(finBad.valid, false);
  assert.equal(finBad.outcome, 'ERR_FCFG_INVALID_ASSUMPTION');
});

test('J1.4 — evaluateOrRoomCapacityConfig & evaluateUserRbacProvisioning', () => {
  const orOk = evaluateOrRoomCapacityConfig({ active_or_count: 4, default_turnover_min: 15 });
  assert.equal(orOk.valid, true);
  assert.equal(orOk.outcome, 'OR_CONFIG_VALID');

  const orBad = evaluateOrRoomCapacityConfig({ active_or_count: 0, default_turnover_min: 15 });
  assert.equal(orBad.valid, false);
  assert.equal(orBad.outcome, 'ERR_FCFG_INVALID_OR_CONFIG');

  const rbacOk = evaluateUserRbacProvisioning({ active_admins: 2, mfa_enforced: true });
  assert.equal(rbacOk.valid, true);
  assert.equal(rbacOk.outcome, 'RBAC_PROVISIONING_VALID');

  const rbacBad = evaluateUserRbacProvisioning({ active_admins: 2, mfa_enforced: false });
  assert.equal(rbacBad.valid, false);
  assert.equal(rbacBad.outcome, 'ERR_FCFG_RBAC_UNSAFE');
});

test('J1.5 — evaluatePayerVendorReadiness rejects unmapped payers', () => {
  const ok = evaluatePayerVendorReadiness({ active_payers: 12, active_vendors: 14, unmapped_payers: 0 });
  assert.equal(ok.valid, true);
  assert.equal(ok.outcome, 'PAYER_VENDOR_READY');

  const bad = evaluatePayerVendorReadiness({ active_payers: 12, active_vendors: 14, unmapped_payers: 2 });
  assert.equal(bad.valid, false);
  assert.equal(bad.outcome, 'ERR_FCFG_UNMAPPED_PAYER_VENDOR');
});

test('J1.6 — Profile update validates bounds & writes immutable audit change log', async () => {
  const prof = await getFcfgProfile(NAPLES_FACILITY_ID);
  assert.equal(prof.facility_id, NAPLES_FACILITY_ID);
  assert.equal(prof.or_overhead_per_min_usd, 28.5);

  await assert.rejects(
    () => updateFcfgProfile(NAPLES_FACILITY_ID, { or_overhead_per_min_usd: -5 }),
    /ERR_FCFG_INVALID_PROFILE/,
  );

  await assert.rejects(
    () => updateFcfgProfile(NAPLES_FACILITY_ID, { default_turnover_min: 2 }),
    /ERR_FCFG_INVALID_PROFILE/,
  );

  const beforeLogs = await getFcfgChangeLogs(NAPLES_FACILITY_ID);
  const updated = await updateFcfgProfile(NAPLES_FACILITY_ID, { or_overhead_per_min_usd: 30 }, 'cfo@naplessurgery.com');
  assert.equal(updated.or_overhead_per_min_usd, 30);

  const afterLogs = await getFcfgChangeLogs(NAPLES_FACILITY_ID);
  assert.equal(afterLogs.length, beforeLogs.length + 1);
  assert.match(afterLogs[0].sha256_change_seal, /^sha256_fcfg_[0-9a-f]{52}$/);

  await updateFcfgProfile(NAPLES_FACILITY_ID, { or_overhead_per_min_usd: 28.5 }, 'cfo@naplessurgery.com');
});

test('J1.7 — executeFcfgValidationRun verifies 5 domains, 10 items, and sealed PASS telemetry', async () => {
  const run = await executeFcfgValidationRun(NAPLES_FACILITY_ID, {
    executed_by: 'admin@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.items_checked, 10);
  assert.equal(run.items_valid, 10);
  assert.equal(run.items_invalid, 0);
  assert.match(run.sha256_run_seal, /^sha256_fcfg_[0-9a-f]{52}$/);

  const telemetry = await getFcfgTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.domains_valid, 5);
  assert.equal(telemetry.domains_total, 5);
  assert.equal(telemetry.items_valid, 10);
  assert.equal(telemetry.items_total, 10);
  assert.equal(telemetry.gate_result, 'PASS');

  const domains = await getFcfgDomains(NAPLES_FACILITY_ID);
  const items = await getFcfgItems(NAPLES_FACILITY_ID);
  const runs = await getFcfgRuns(NAPLES_FACILITY_ID);

  assert.equal(domains.length, 5);
  assert.equal(items.length, 10);
  assert.ok(runs.length >= 1);
});

test('J1.8 — Domain & status filters return accurate config item subsets', async () => {
  const orItems = await getFcfgItems(NAPLES_FACILITY_ID, {
    domain_code: 'DOMAIN_OPERATING_ROOMS',
  });
  assert.equal(orItems.length, 2);
  assert.ok(orItems.every((i) => i.domain_code === 'DOMAIN_OPERATING_ROOMS'));
});

test('J1.9 — injectFcfgDriftProbe flags drift, blocks CFO signoff, and restores cleanly', async () => {
  const drifted = await injectFcfgDriftProbe(
    NAPLES_FACILITY_ID,
    'FCFG-PVN-01',
    'INVALID',
    'Unmapped 835 payer detected in facility payer master.',
  );
  assert.equal(drifted.item_status, 'INVALID');

  const runBlocked = await executeFcfgValidationRun(NAPLES_FACILITY_ID, {
    executed_by: 'admin@naplessurgery.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveFcfgSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'FACILITY_ADMIN_VERIFIED', {
      notes: 'Attempting config signoff with unmapped payer drift',
    }),
    /ERR_FCFG_BLOCKED_BY_INVALID_ITEM/,
  );

  const restored = await injectFcfgDriftProbe(NAPLES_FACILITY_ID, 'FCFG-PVN-01', 'VALID');
  assert.equal(restored.item_status, 'VALID');
});

test('J1.10 — Sequential signoff FSM (PENDING -> FACILITY_ADMIN_VERIFIED -> CFO_CONFIG_APPROVED)', async () => {
  const cleanRun = await executeFcfgValidationRun(NAPLES_FACILITY_ID, {
    executed_by: 'admin@naplessurgery.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveFcfgSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CFO_CONFIG_APPROVED', {
      notes: 'Skipping Facility Admin verification step',
    }),
    /ERR_FCFG_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveFcfgSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'FACILITY_ADMIN_VERIFIED', {
      notes: 'ok',
    }),
    /ERR_FCFG_NOTE_REQUIRED/,
  );

  const step1 = await approveFcfgSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'FACILITY_ADMIN_VERIFIED', {
    actor_email: 'admin@naplessurgery.com',
    notes: 'Verified facility NPI/CCN, 4 ORs, RBAC MFA, 12 payers & 14 vendors.',
  });
  assert.equal(step1.approval_stage, 'FACILITY_ADMIN_VERIFIED');

  const step2 = await approveFcfgSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CFO_CONFIG_APPROVED', {
    actor_email: 'cfo@naplessurgery.com',
    notes: 'CFO approved financial assumptions ($28.50/min OR overhead, 24% burden).',
  });
  assert.equal(step2.approval_stage, 'CFO_CONFIG_APPROVED');

  const signoffs = await getFcfgSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('J1.11 — Multi-tenant facility isolation keeps separate store states per facility UUID', async () => {
  const otherFacility = '00000000-0000-0000-0000-000000000099';
  const updated = await updateFcfgProfile(otherFacility, { active_or_count: 8, or_overhead_per_min_usd: 35 });
  assert.equal(updated.active_or_count, 8);
  assert.equal(updated.or_overhead_per_min_usd, 35);

  const naples = await getFcfgProfile(NAPLES_FACILITY_ID);
  assert.equal(naples.active_or_count, 4);
  assert.equal(naples.or_overhead_per_min_usd, 28.5);
});

test('J1.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/164_facility_configuration.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/164_facility_configuration_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/facilityConfigurationService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/FacilityConfigurationView.css'), 'utf8');

  for (const tbl of [
    'fcfg_profiles',
    'fcfg_domain_audits',
    'fcfg_config_items',
    'fcfg_change_logs',
    'fcfg_validation_runs',
    'fcfg_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_fcfg_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.fcfg-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});
