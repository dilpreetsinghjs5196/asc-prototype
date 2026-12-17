// The row the implant service writes must be accepted by the real migrated schema.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import {
  caseImplantUsageService as service, createScanDraft, buildScanPayload, toCaseDeviceRow
} from '../../src/lib/caseImplantUsageService.js';

test('scanned, re-balanced and wasted implant rows satisfy case_devices', async () => {
  const db = await createDb();
  assert.equal((await applyAllMigrations(db)).failed.length, 0);
  await db.exec(renderSeedSql(5));
  const { rows: [surgery] } = await db.query('SELECT id FROM public.surgeries WHERE facility_id=$1 LIMIT 1', [SEED.FAC_A]);

  const upsert = async (record) => {
    const row = toCaseDeviceRow(record);
    const columns = Object.keys(row);
    const { rows } = await db.query(
      `INSERT INTO public.case_devices (${columns.join(',')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(',')})
       ON CONFLICT (id) DO UPDATE SET ${columns.map((c) => `${c}=EXCLUDED.${c}`).join(',')} RETURNING *`,
      Object.values(row));
    return rows[0];
  };

  const code = '(01)00888888123475(17)280400(10)L1';
  const draft = {
    ...createScanDraft(service.parseUdiBarcode(code), code, surgery.id),
    device_name: 'Synthetic Insert', sourcing_channel: 'FACILITY_OWNED'
  };
  const record = await service.recordImplantUsage({ ...buildScanPayload(draft), facility_id: SEED.FAC_A });
  const saved = await upsert(record);
  assert.equal(saved.lot_number, 'L1');
  assert.equal(saved.serial_number, null);
  assert.equal(saved.verified_acquisition_cost, null);

  // Editing spreads the stored row, which includes the generated totals.
  const wasted = await service.recordImplantUsage({
    ...saved, quantity_implanted: 0, quantity_wasted: 1, waste_reason: 'DROPPED_ON_FIELD'
  });
  assert.equal((await upsert(wasted)).usage_status, 'CONTAMINATED_WASTED');
  await db.close();
});
