#!/usr/bin/env node
// Deterministic SYNTHETIC seed for the isolated test backend (local Supabase or a dedicated
// staging project). No real patients, surgeons, payers or facilities. Output:
//   supabase/seed/synthetic_seed.sql
// Usage: node scripts/test-backend/generate-synthetic-seed.mjs [--cases 2600] [--out path]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};

// Fixed identifiers so tests and docs can reference them.
export const SEED = {
  ORG: 'f0000000-0000-4000-8000-000000000001',
  FAC_A: 'f0000000-0000-4000-8000-0000000000a1', // America/New_York (observes DST)
  FAC_B: 'f0000000-0000-4000-8000-0000000000b1', // America/Phoenix (no DST)
  AS_OF: '2026-12-12',
  USERS: {
    superAdmin: { id: 'f1000000-0000-4000-8000-000000000001', email: 'super.admin@synthetic.test', fac: null, role: 'super_admin' },
    adminA: { id: 'f1000000-0000-4000-8000-0000000000a1', email: 'admin.a@synthetic.test', fac: 'FAC_A', role: 'facility_admin' },
    billerA: { id: 'f1000000-0000-4000-8000-0000000000a2', email: 'biller.a@synthetic.test', fac: 'FAC_A', role: 'biller' },
    viewerA: { id: 'f1000000-0000-4000-8000-0000000000a3', email: 'viewer.a@synthetic.test', fac: 'FAC_A', role: 'viewer' },
    adminB: { id: 'f1000000-0000-4000-8000-0000000000b1', email: 'admin.b@synthetic.test', fac: 'FAC_B', role: 'facility_admin' },
    billerB: { id: 'f1000000-0000-4000-8000-0000000000b2', email: 'biller.b@synthetic.test', fac: 'FAC_B', role: 'biller' },
    outsider: { id: 'f1000000-0000-4000-8000-0000000000ff', email: 'outsider@synthetic.test', fac: null, role: null },
  },
};

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const iso = (d) => d.toISOString().slice(0, 10);
const money = (n) => Math.round(n * 100) / 100;

// Boundary / timezone dates every facility receives cases on (DST starts 2026-03-08, ends 2026-11-01).
const EDGE_DATES = ['2026-03-08', '2026-03-09', '2026-11-01', '2026-11-02', '2026-01-31', '2026-02-28', '2026-03-01',
  '2026-06-30', '2026-07-01', '2026-12-31', '2027-01-01', SEED.AS_OF];
const PAYERS = [
  { name: 'Synthetic Commercial Payer', type: 'Commercial', rate: 0.62 },
  { name: 'Synthetic Medicare', type: 'Medicare', rate: 0.41 },
  { name: 'Synthetic Medicaid', type: 'Medicaid', rate: 0.33 },
  { name: 'Synthetic Self-Pay', type: 'Self-Pay', rate: 1.0 },
];
const SPECIALTIES = ['Orthopedics', 'Ophthalmology', 'GI', 'ENT', 'Pain', 'Plastics'];

/** Build the synthetic case list (pure, deterministic). Exported for tests. */
export function buildSyntheticCases(total = 2600) {
  let s = 0xa5c2026;
  const rand = () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const START = Date.UTC(2026, 0, 1);
  const END = Date.UTC(2027, 1, 28);
  const cases = [];
  const perFacility = Math.ceil(total / 2);
  for (const fac of ['A', 'B']) {
    for (let i = 0; i < perFacility && cases.length < total; i++) {
      const date = i < EDGE_DATES.length ? EDGE_DATES[i] : iso(new Date(START + Math.floor(rand() * ((END - START) / 86400000 + 1)) * 86400000));
      const future = date > SEED.AS_OF;
      const payer = pick(PAYERS);
      const billed = money(1500 + rand() * 18000);
      const expected = money(billed * payer.rate);
      const c = {
        fac, date, surgeon: `Synthetic${fac}${1 + Math.floor(rand() * 6)}`, payerType: payer.type,
        status: future ? 'Scheduled' : 'Completed', cancelled_at: null,
        billed_amount: billed, expected_reimbursement: expected,
        write_off: payer.type === 'Self-Pay' ? 0 : money(billed - expected),
        insurance_paid: null, patient_paid: null, patient_prepayment: null, claim_status: null, payment_status: null,
        insurance_pending: null, patient_balance: null, remittance_date: null,
        supplies_cost: money(80 + rand() * 900), implants_cost: rand() < 0.3 ? money(400 + rand() * 4000) : 0,
        actual_labor_cost: money(150 + rand() * 600), actual_room_cost: money(100 + rand() * 500),
        duration_minutes: pick([30, 45, 60, 90, 120]), actual_duration_minutes: null, turnover_time: null,
        start_time: `${String(7 + Math.floor(rand() * 9)).padStart(2, '0')}:${pick(['00', '15', '30', '45'])}`,
        or_room: 1 + Math.floor(rand() * 4), is_probono: rand() < 0.01,
      };
      const roll = rand();
      if (roll < 0.05) { c.status = 'Cancelled'; c.cancelled_at = `${date}T09:00:00Z`; }
      else if (roll < 0.07 && !future) { c.cancelled_at = `${date}T07:30:00Z`; }
      if (!future && c.status === 'Completed') {
        const p = rand();
        const patientShare = payer.type === 'Self-Pay' ? expected : money(expected * 0.15);
        const insShare = money(expected - patientShare);
        if (p < 0.45) {
          Object.assign(c, { insurance_paid: insShare, patient_paid: patientShare, claim_status: 'PAID', payment_status: 'PAID', insurance_pending: 0, patient_balance: 0,
            remittance_date: iso(new Date(Date.parse(date) + (20 + Math.floor(rand() * 40)) * 86400000)) });
        } else if (p < 0.65) {
          const ip = money(insShare * 0.6);
          Object.assign(c, { insurance_paid: ip, patient_paid: 0, claim_status: 'PARTIALLY_PAID', payment_status: 'PARTIAL', insurance_pending: money(insShare - ip), patient_balance: patientShare });
        } else if (p < 0.75) {
          Object.assign(c, { insurance_paid: 0, claim_status: 'DENIED', payment_status: 'DENIED', insurance_pending: insShare, patient_balance: patientShare });
        } else if (p < 0.82) {
          const pre = money(patientShare * 0.5);
          Object.assign(c, { patient_prepayment: pre, patient_paid: pre, claim_status: 'SUBMITTED', payment_status: 'PENDING_INSURANCE', insurance_pending: insShare, patient_balance: money(patientShare - pre) });
        } else if (p < 0.88) {
          Object.assign(c, { billed_amount: null, expected_reimbursement: null, write_off: null }); // missing financial data
        } else {
          Object.assign(c, { claim_status: 'SUBMITTED', payment_status: 'UNPAID', insurance_pending: insShare, patient_balance: patientShare });
        }
        if (rand() < 0.7) {
          c.actual_duration_minutes = Math.max(15, Math.round(c.duration_minutes + (rand() - 0.4) * 40));
          c.turnover_time = 10 + Math.floor(rand() * 25);
        }
      }
      cases.push(c);
    }
  }
  return cases;
}

const CASE_COLS = ['date', 'status', 'cancelled_at', 'billed_amount', 'expected_reimbursement', 'write_off', 'insurance_paid', 'patient_paid',
  'patient_prepayment', 'claim_status', 'payment_status', 'insurance_pending', 'patient_balance', 'remittance_date', 'supplies_cost',
  'implants_cost', 'actual_labor_cost', 'actual_room_cost', 'duration_minutes', 'actual_duration_minutes', 'turnover_time', 'start_time', 'or_room', 'is_probono'];

// NOT NULL columns with a 0.00 default in public.surgeries: unrecorded values use DEFAULT.
const NOT_NULL_WITH_DEFAULT = new Set(['insurance_paid', 'patient_paid', 'patient_balance', 'patient_prepayment']);

/** Render the seed SQL. Exported for tests. */
export function renderSeedSql(total = 2600) {
  const L = [];
  L.push('-- SYNTHETIC TEST DATA ONLY. Generated by scripts/test-backend/generate-synthetic-seed.mjs.');
  L.push('-- Never load into production. Contains no real patient, surgeon, payer or facility data.');
  L.push(`-- Cases: ${total}; facilities: 2; as-of reference date: ${SEED.AS_OF}.`);
  L.push('BEGIN;');
  L.push(`INSERT INTO public.organizations (id, name) VALUES (${q(SEED.ORG)}, 'Synthetic Test Health Org') ON CONFLICT (id) DO NOTHING;`);
  L.push(`INSERT INTO public.facilities (id, organization_id, name, timezone) VALUES
  (${q(SEED.FAC_A)}, ${q(SEED.ORG)}, 'Synthetic Eastern ASC', 'America/New_York'),
  (${q(SEED.FAC_B)}, ${q(SEED.ORG)}, 'Synthetic Desert ASC', 'America/Phoenix') ON CONFLICT (id) DO NOTHING;`);
  const users = Object.values(SEED.USERS);
  L.push(`INSERT INTO auth.users (id, email) VALUES\n${users.map((u) => `  (${q(u.id)}, ${q(u.email)})`).join(',\n')}\nON CONFLICT (id) DO NOTHING;`);
  L.push(`-- Local Supabase only (setup script sets app.seed_local_passwords=on): lets synthetic users sign in with a
-- documented local-only password. Staging projects must create users/passwords via the Auth Admin API instead.
DO $$
BEGIN
  IF current_setting('app.seed_local_passwords', true) = 'on'
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='auth' AND table_name='users' AND column_name='encrypted_password') THEN
    EXECUTE $q$UPDATE auth.users SET encrypted_password = extensions.crypt('LocalSynthetic-ChangeMe-2026', extensions.gen_salt('bf')),
      email_confirmed_at = COALESCE(email_confirmed_at, now()), aud = 'authenticated', role = 'authenticated',
      instance_id = '00000000-0000-0000-0000-000000000000' WHERE email LIKE '%@synthetic.test'$q$;
  END IF;
END $$;`);
  L.push(`INSERT INTO public.facility_memberships (facility_id, user_id, role, is_active) VALUES\n${users.filter((u) => u.fac)
    .map((u) => `  (${q(SEED[u.fac])}, ${q(u.id)}, ${q(u.role)}, true)`).join(',\n')}\nON CONFLICT DO NOTHING;`);
  for (const [fk, f] of [['FAC_A', 'A'], ['FAC_B', 'B']]) {
    L.push(`INSERT INTO public.surgeons (facility_id, firstname, lastname, specialty) VALUES\n${[1, 2, 3, 4, 5, 6]
      .map((i) => `  (${q(SEED[fk])}, 'Synthetic', ${q(`Synthetic${f}${i}`)}, ${q(SPECIALTIES[i - 1])})`).join(',\n')};`);
    L.push(`INSERT INTO public.payers (facility_id, name, payer_type) VALUES\n${PAYERS.map((p) => `  (${q(SEED[fk])}, ${q(p.name)}, ${q(p.type)})`).join(',\n')};`);
  }
  const cases = buildSyntheticCases(total);
  for (const fac of ['A', 'B']) {
    const fid = fac === 'A' ? SEED.FAC_A : SEED.FAC_B;
    const rows = cases.filter((c) => c.fac === fac).map((c) => `  (${q(fid)}, (SELECT id FROM public.surgeons WHERE facility_id=${q(fid)} AND lastname=${q(c.surgeon)} LIMIT 1), ${q(`Dr. ${c.surgeon}`)}, ${CASE_COLS.map((k) => (k === 'is_probono' ? String(Boolean(c[k])) : (c[k] === null && NOT_NULL_WITH_DEFAULT.has(k) ? 'DEFAULT' : q(c[k])))).join(', ')})`);
    for (let i = 0; i < rows.length; i += 250) {
      L.push(`INSERT INTO public.surgeries (facility_id, surgeon_id, doctor_name, ${CASE_COLS.join(', ')}) VALUES\n${rows.slice(i, i + 250).join(',\n')};`);
    }
  }
  L.push('COMMIT;');
  return `${L.join('\n\n')}\n`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const total = Number(arg('cases', 2600));
  const out = path.resolve(ROOT, arg('out', 'supabase/seed/synthetic_seed.sql'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, renderSeedSql(total));
  console.log(`wrote ${path.relative(ROOT, out)} (${total} synthetic cases)`);
}
