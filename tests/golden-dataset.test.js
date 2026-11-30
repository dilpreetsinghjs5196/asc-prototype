/**
 * ==============================================================================
 * Test Suite: golden-dataset.test.js
 * Module 18: QA & Production Readiness (Phase I1)
 * Tests: Telemetry & Provenance Seal, Facility Alias Normalization,
 *        Config Tolerance Guard, HIPAA Safe Harbor 18-Identifier Auditor,
 *        MPPR/Carve-Out/NOI Case Economics Precision, Assertion Drift Engine,
 *        Reproducible Deterministic Fixture Generation, Scenario/Domain Filters,
 *        Drift Blocks Manifest Freeze + Recovery, Replay Run Audit,
 *        Dual Facade Parity, Migration 150 UP/DOWN SQL, and Static CSS/UI Hygiene.
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import service, {
  NAPLES_FACILITY_ID,
  normalizeFacilityId,
  computeGdsProvenanceSeal,
  maskGdsSecret,
  auditSafeHarborCompliance,
  computeExpectedCaseEconomics,
  evaluateAssertionDrift,
  generateSyntheticFixtureBundle,
  getGdsConfig,
  updateGdsConfig,
  getGdsTelemetry,
  getGdsManifests,
  getGdsCases,
  getGdsAssertions,
  runGoldenVerification,
  verifyAssertionAgainstActual,
  promoteDatasetManifest,
  exportGoldenBundleJson
} from '../src/services/goldenDatasetService.js';

import * as facade from '../src/lib/goldenDatasetService.js';

describe('Phase I1: Golden Dataset Spec & Canonical Synthetic Fixture', () => {

  test('1. Telemetry returns accurate Naples synthetic manifest metrics, zero PHI violations, and sha256_gds_ seal', async () => {
    const telemetry = await getGdsTelemetry(NAPLES_FACILITY_ID);
    assert.ok(telemetry);
    assert.equal(telemetry.facility_id, NAPLES_FACILITY_ID);
    assert.equal(telemetry.active_manifest_code, 'GDS-MAN-2026Q4-V1');
    assert.equal(telemetry.entity_count, 14);
    assert.equal(telemetry.case_count, 8);
    assert.equal(telemetry.assertions_total, 12);
    assert.equal(telemetry.assertions_passing, 12);
    assert.equal(telemetry.phi_violations_count, 0);
    assert.equal(telemetry.hipaa_safe_harbor_compliant, true);
    assert.equal(telemetry.health_status, 'HEALTHY');
    assert.ok(telemetry.latest_manifest_seal.startsWith('sha256_gds_'));
    assert.equal(telemetry.latest_manifest_seal.length, 64);
  });

  test('2. Facility alias resolution normalizes Naples strings and facility objects', () => {
    assert.equal(normalizeFacilityId('fac-naples-01'), NAPLES_FACILITY_ID);
    assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
    assert.equal(normalizeFacilityId({ id: 'fac-naples-01' }), NAPLES_FACILITY_ID);
    assert.equal(normalizeFacilityId({ uuid: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  });

  test('3. Config retrieval, masked secret, and invalid USD/PCT tolerance bounds guard', async () => {
    const cfg = await getGdsConfig('fac-naples-01');
    assert.ok(cfg.client_secret_encrypted.startsWith('gds_sec_****_'));
    assert.equal(maskGdsSecret('raw_secret_1810'), 'gds_sec_****_1810');

    await assert.rejects(
      () => updateGdsConfig(NAPLES_FACILITY_ID, { tolerance_usd: 25.00 }),
      /ERR_GDS_INVALID_CONFIG/
    );
    await assert.rejects(
      () => updateGdsConfig(NAPLES_FACILITY_ID, { tolerance_pct: -1 }),
      /ERR_GDS_INVALID_CONFIG/
    );
  });

  test('4. HIPAA Safe Harbor scanner detects unmasked SSN, DOB, phone, and non-synthetic MRN/email', () => {
    const badEntities = [
      {
        entity_code: 'BAD-PAT-1',
        entity_type: 'PATIENT',
        synthetic_identifier: '99123456',
        masked_dob: '1975-08-19',
        masked_contact: '(239) 555-8291',
        notes: 'SSN 123-45-6789'
      },
      {
        entity_code: 'BAD-PAT-2',
        entity_type: 'PATIENT',
        synthetic_identifier: 'GDS-PAT-009',
        masked_dob: '**/**/1980',
        masked_contact: 'jane.doe@gmail.com'
      }
    ];

    const audit = auditSafeHarborCompliance(badEntities);
    assert.equal(audit.compliant, false);
    assert.ok(audit.violations.some(v => v.rule === 'HIPAA_SH_SSN'));
    assert.ok(audit.violations.some(v => v.rule === 'HIPAA_SH_MRN'));
    assert.ok(audit.violations.some(v => v.rule === 'HIPAA_SH_DOB'));
    assert.ok(audit.violations.some(v => v.rule === 'HIPAA_SH_PHONE'));
    assert.ok(audit.violations.some(v => v.rule === 'HIPAA_SH_EMAIL'));
  });

  test('5. computeExpectedCaseEconomics enforces penny-exact MPPR 50%, implant carve-out, overhead & NOI', () => {
    const mpprCase = computeExpectedCaseEconomics({
      gross_charge_usd: 16200,
      primary_allowed_usd: 4800,
      secondary_allowed_usd: 2200,
      apply_mppr_50: true,
      carveout_reimbursement_usd: 0,
      actual_paid_usd: 5900,
      implant_cost_usd: 1650,
      supply_cost_usd: 480,
      labor_cost_usd: 640,
      actual_or_minutes: 105
    }, 450);

    assert.equal(mpprCase.expected_allowed_usd, 5900.00);
    assert.equal(mpprCase.expected_allowance_usd, 10300.00);
    assert.equal(mpprCase.expected_underpayment_usd, 0.00);
    assert.equal(mpprCase.direct_cost_usd, 2770.00);
    assert.equal(mpprCase.allocated_overhead_usd, 787.50);
    assert.equal(mpprCase.expected_contribution_margin_usd, 3130.00);
    assert.equal(mpprCase.expected_net_operating_income_usd, 2342.50);
  });

  test('6. evaluateAssertionDrift strictly enforces tolerance bounds', () => {
    const ok = evaluateAssertionDrift(36690.00, 36690.01, 0.01);
    assert.equal(ok.assertion_status, 'PASS');
    assert.equal(ok.drift_abs, 0.01);

    const fail = evaluateAssertionDrift(36690.00, 36690.05, 0.01);
    assert.equal(fail.assertion_status, 'DRIFT_FAIL');
    assert.equal(fail.drift_abs, 0.05);
  });

  test('7. Deterministic fixture generator produces identical bundles & SHA-256 seals across invocations', async () => {
    const b1 = generateSyntheticFixtureBundle('v1.0.0-naples-gold', 'NAPLES_ASC_SEED_2026Q4');
    const b2 = generateSyntheticFixtureBundle('v1.0.0-naples-gold', 'NAPLES_ASC_SEED_2026Q4');
    assert.equal(b1.sha256_bundle_seal, b2.sha256_bundle_seal);
    assert.deepEqual(b1.summary, b2.summary);

    const exported = await exportGoldenBundleJson(NAPLES_FACILITY_ID);
    assert.equal(exported.summary.hipaa_safe_harbor_compliant, true);
    assert.equal(exported.sha256_bundle_seal, b1.sha256_bundle_seal);
  });

  test('8. Scenario & domain filters return exact fixture and assertion subsets', async () => {
    const mpprCases = await getGdsCases(NAPLES_FACILITY_ID, { scenario_tag: 'MPPR_50_BILATERAL' });
    assert.equal(mpprCases.length, 1);
    assert.equal(mpprCases[0].case_code, 'GDS-CASE-02');

    const h6Assertions = await getGdsAssertions(NAPLES_FACILITY_ID, { domain_ref: 'H6' });
    assert.equal(h6Assertions.length, 3);
  });

  test('9. Assertion drift blocks manifest promotion; restoring expected unblocks sequential promotion', async () => {
    const manifests = await getGdsManifests(NAPLES_FACILITY_ID);
    const candidate = manifests.find(m => m.validation_status === 'DRAFT');
    assert.ok(candidate);

    const ast = (await getGdsAssertions(NAPLES_FACILITY_ID))[0];
    const drifted = await verifyAssertionAgainstActual(NAPLES_FACILITY_ID, ast.id, Number(ast.expected_value) + 12.50);
    assert.equal(drifted.assertion_status, 'DRIFT_FAIL');

    await assert.rejects(
      () => promoteDatasetManifest(NAPLES_FACILITY_ID, candidate.id, 'VALIDATED', { notes: 'Attempt during drift' }),
      /ERR_GDS_BLOCKED_BY_DRIFT/
    );

    await verifyAssertionAgainstActual(NAPLES_FACILITY_ID, ast.id, ast.expected_value);

    await assert.rejects(
      () => promoteDatasetManifest(NAPLES_FACILITY_ID, candidate.id, 'FROZEN_GOLDEN', { notes: 'Skipping VALIDATED state' }),
      /ERR_GDS_INVALID_TRANSITION/
    );
    await assert.rejects(
      () => promoteDatasetManifest(NAPLES_FACILITY_ID, candidate.id, 'VALIDATED', { notes: 'ok' }),
      /ERR_GDS_NOTE_REQUIRED/
    );

    const validated = await promoteDatasetManifest(NAPLES_FACILITY_ID, candidate.id, 'VALIDATED', {
      notes: 'All 12 ground-truth assertions reconciled to zero drift.'
    });
    assert.equal(validated.validation_status, 'VALIDATED');

    const frozen = await promoteDatasetManifest(NAPLES_FACILITY_ID, candidate.id, 'FROZEN_GOLDEN', {
      notes: 'Freezing v1.1.0-naples-rc after Safe Harbor compliance pass.'
    });
    assert.equal(frozen.validation_status, 'FROZEN_GOLDEN');
    assert.ok(frozen.sha256_manifest_seal.startsWith('sha256_gds_'));

    const replayRun = await runGoldenVerification(NAPLES_FACILITY_ID, { run_code: 'GDS-RUN-VERIFY-02' });
    assert.equal(replayRun.run_status, 'PASS');
    assert.equal(replayRun.assertions_failed, 0);
  });

  test('10. Dual facade parity between src/services and src/lib', () => {
    assert.equal(facade.NAPLES_FACILITY_ID, service.NAPLES_FACILITY_ID);
    assert.equal(typeof facade.auditSafeHarborCompliance, 'function');
    assert.equal(typeof facade.computeExpectedCaseEconomics, 'function');
    assert.equal(typeof facade.promoteDatasetManifest, 'function');
    assert.equal(computeGdsProvenanceSeal({ test: 1 }), facade.computeGdsProvenanceSeal({ test: 1 }));
  });

  test('11. Migration 150 UP/DOWN SQL files contain required 6 tables, view, RLS, and seeds', () => {
    const upSql = fs.readFileSync(path.resolve('supabase/migrations/150_golden_dataset.sql'), 'utf8');
    const downSql = fs.readFileSync(path.resolve('supabase/migrations/150_golden_dataset_down.sql'), 'utf8');

    [
      'gds_configs',
      'gds_dataset_manifests',
      'gds_golden_entities',
      'gds_golden_cases',
      'gds_expected_assertions',
      'gds_verification_runs',
      'vw_gds_telemetry',
      'chk_gds_tolerances'
    ].forEach(token => {
      assert.ok(upSql.includes(token), `Missing ${token} in 150_golden_dataset.sql`);
    });
    assert.ok(upSql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(downSql.includes('DROP TABLE IF EXISTS public.gds_configs CASCADE'));
  });

  test('12. Zero prohibited color tokens, dark dropdown + anti-clipping CSS, browser-safe crypto & App.jsx wiring', () => {
    const filesToInspect = [
      'src/services/goldenDatasetService.js',
      'src/components/GoldenDatasetView.jsx',
      'src/components/GoldenDatasetView.css'
    ];
    const forbidden = /\b(purple|violet|indigo|magenta|fuchsia)\b/i;

    filesToInspect.forEach(file => {
      const content = fs.readFileSync(path.resolve(file), 'utf8');
      assert.equal(forbidden.test(content), false, `Found forbidden color token in ${file}`);
      assert.equal(content.includes("from 'crypto'"), false, `Found unsafe Node crypto import in ${file}`);
    });

    const css = fs.readFileSync(path.resolve('src/components/GoldenDatasetView.css'), 'utf8');
    assert.ok(css.includes('[data-theme="dark"] .gds-select option'));
    assert.ok(css.includes('minmax(0, 1.45fr)'));

    const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
    assert.ok(appJsx.includes('GoldenDatasetView'));
    assert.ok(appJsx.includes("activeTab === 'golden_dataset'"));
  });
});
