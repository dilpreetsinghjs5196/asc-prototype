import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const PHI_KEYS = [
  'patientName',
  'patient_name',
  'mrn',
  'ssn',
  'dob',
  'dateOfService',
  'surgeonName',
  'notes',
];

const PROHIBITED_COLOR_TOKENS = [
  '#8b5cf6',
  '#7c3aed',
  '#6366f1',
  '#a855f7',
  '#4f46e5',
  '#9333ea',
  '#c084fc',
  '#e879f9',
  '#d946ef',
  'purple',
  'violet',
  'indigo',
  'fuchsia',
  'magenta',
];

const getCode = (entry) => String(entry?.cptCode ?? entry?.cpt_code ?? entry?.code ?? '').trim().toUpperCase();

const getPatchObject = (result) => (result?.patch && typeof result.patch === 'object' ? result.patch : result);

const getEstimatedValue = (entry) => (
  entry?.estimatedTrayCost ?? entry?.estimated_tray_cost ?? entry?.trayCost ?? entry?.tray_cost
);

const extractMethodBlock = (source, marker) => {
  const start = source.indexOf(marker);
  if (start === -1) return '';
  const openBrace = source.indexOf('{', start);
  if (openBrace === -1) return '';
  let depth = 0;
  for (let i = openBrace; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return source.slice(start);
};

describe('Gemini AI Tray Cost Estimation — Contract, Security & Zero-PHI Suite', () => {
  const servicePath = path.join(rootDir, 'src', 'services', 'trayCostEstimateService.js');
  let service = null;
  let loadError = null;

  before(async () => {
    try {
      service = await import('../src/services/trayCostEstimateService.js');
    } catch (err) {
      loadError = err;
    }
  });

  const requireService = (exportName) => {
    assert.ok(
      service && !loadError,
      `Expected ${servicePath} to exist and load cleanly: ${loadError?.message || 'missing module'}`
    );
    assert.equal(
      typeof service[exportName],
      'function',
      `trayCostEstimateService.js must export function "${exportName}"`
    );
    return service[exportName];
  };

  describe('1. validateZeroPhiCptPayload — Zero-PHI & CPT Allowlist', () => {
    it('accepts valid 4–5 char alphanumeric CPT/HCPCS codes and preserves ONLY { cptCode, description, specialty }', () => {
      const validateZeroPhiCptPayload = requireService('validateZeroPhiCptPayload');
      const input = [
        {
          cptCode: '29881',
          description: 'Knee arthroscopy with meniscectomy',
          specialty: 'Orthopedics',
          patientName: 'Jane Doe',
          patient_name: 'Jane Doe',
          mrn: 'MRN-998877',
          ssn: '123-45-6789',
          dob: '1980-05-12',
          dateOfService: '2026-12-10',
          surgeonName: 'Dr. Smith',
          notes: 'Right knee medial tear',
        },
        { cptCode: '66984', description: 'Cataract surgery with IOL', specialty: 'Ophthalmology', mrn: '123456' },
        { cptCode: '0199T', description: 'Category III procedure', specialty: 'Pain Management', dob: '1975-01-01' },
        { cptCode: 'G0463', description: 'Hospital outpatient clinic visit', specialty: 'General', ssn: '987-65-4321' },
      ];

      const sanitized = validateZeroPhiCptPayload(input);
      assert.ok(Array.isArray(sanitized?.valid), 'Sanitized valid payload must be an array');
      assert.equal(sanitized.valid.length, 4, 'All 4 valid CPT/HCPCS codes must be accepted');
      assert.equal(sanitized.rejected.length, 0);

      const allowedKeys = new Set(['cptCode', 'description', 'specialty']);
      sanitized.valid.forEach((item, idx) => {
        const keys = Object.keys(item);
        for (const key of keys) {
          assert.ok(allowedKeys.has(key), `Unexpected non-allowlisted key "${key}" at index ${idx}`);
        }
        for (const phiKey of PHI_KEYS) {
          assert.equal(phiKey in item, false, `PHI key "${phiKey}" must be stripped at index ${idx}`);
        }
        assert.equal(item.cptCode, input[idx].cptCode);
        assert.equal(item.description, input[idx].description);
        assert.equal(item.specialty, input[idx].specialty);
      });
    });

    it('rejects invalid CPT codes (too short, too long, SQL injection, empty)', () => {
      const validateZeroPhiCptPayload = requireService('validateZeroPhiCptPayload');
      const invalidCodes = ['ABC', '123456', '29881; DROP TABLE', ''];

      for (const badCode of invalidCodes) {
        let threw = false;
        let result = null;
        try {
          result = validateZeroPhiCptPayload([
            { cptCode: badCode, description: 'Invalid test procedure', specialty: 'General' },
          ]);
        } catch {
          threw = true;
        }
        assert.ok(
          threw || (Array.isArray(result?.valid) && result.valid.length === 0 && result.rejected.length === 1),
          `Invalid CPT code "${badCode}" must be rejected (thrown or excluded)`
        );
      }
    });
  });

  describe('2. deduplicateMissingTrayCpts — Hierarchy & Deduplication', () => {
    it('keeps actuals first, matches ot_extra_cost second, skips cancelled cases, and deduplicates 40 cases sharing 5 CPTs', () => {
      const deduplicateMissingTrayCpts = requireService('deduplicateMissingTrayCpts');

      const cptCodes = [
        { code: '29881', description: 'Knee arthroscopy meniscectomy', specialty: 'Orthopedics' },
        { code: '29880', description: 'Knee arthroscopy medial & lateral', specialty: 'Orthopedics' },
        { code: '29882', description: 'Knee arthroscopy meniscus repair', specialty: 'Orthopedics' },
        { code: '29877', description: 'Knee arthroscopy chondroplasty', specialty: 'Orthopedics' },
        { code: '27447', description: 'Total knee arthroplasty', specialty: 'Orthopedics' },
        { code: '45380', description: 'Colonoscopy with biopsy', specialty: 'GI' },
        { code: '66984', description: 'Cataract extraction with IOL', specialty: 'Ophthalmology' },
        { code: '64483', description: 'Epidural steroid injection', specialty: 'Pain' },
      ];

      const otExtraCosts = [
        { cpt_codes: '45380', tray_cost: 110.5 },
        { cpt_codes: '66984', tray_cost: 225.0 },
        { cpt_codes: '29881', tray_cost: 0 }, // Zero-cost catalog entry must NOT suppress AI estimate
      ];

      const sharedMissingCpts = ['29881', '29880', '29882', '29877', '27447'];
      const surgeries = [
        // 3 cases with direct tray_cost > 0
        { id: 1, status: 'completed', tray_cost: 250, cpt_codes: ['29881'] },
        { id: 2, status: 'completed', tray_cost: 125.5, cpt_codes: ['29880'] },
        { id: 3, status: 'scheduled', tray_cost: 90, cpt_codes: ['45380'] },
        // 2 cases with [Tray Cost: X] embedded in notes
        { id: 4, status: 'completed', tray_cost: 0, cpt_codes: ['29882'], notes: 'Standard setup [Tray Cost: 175.25]' },
        { id: 5, status: 'completed', tray_cost: 0, cpt_codes: ['29877'], notes: '[Tray Cost: 88.00] verified' },
        // 2 cancelled cases (must be ignored entirely)
        { id: 6, status: 'cancelled', tray_cost: 0, cpt_codes: ['64483'] },
        { id: 7, status: 'Cancelled', tray_cost: 200, cpt_codes: ['45380'] },
        // 2 cases matching non-zero ot_extra_cost catalog rows
        { id: 8, status: 'completed', tray_cost: 0, cpt_codes: ['45380'] },
        { id: 9, status: 'scheduled', tray_cost: 0, cpt_codes: ['66984'] },
      ];

      // 40 surgeries sharing exactly 5 missing CPT codes (8 cases per CPT)
      for (let i = 0; i < 40; i++) {
        surgeries.push({
          id: 100 + i,
          status: 'scheduled',
          tray_cost: 0,
          cpt_codes: [sharedMissingCpts[i % sharedMissingCpts.length]],
        });
      }

      const result = deduplicateMissingTrayCpts(surgeries, cptCodes, otExtraCosts);
      assert.ok(result && typeof result === 'object', 'Must return result object');
      assert.equal(result.actualKeptCount, 5, 'Should count 3 tray_cost > 0 + 2 [Tray Cost: X] notes (excluding cancelled)');

      const catalogList = Array.isArray(result.catalogMatches) ? result.catalogMatches : [];
      assert.equal(catalogList.length, 2, 'Should match the 2 non-cancelled cases with ot_extra_cost.tray_cost > 0');

      assert.ok(Array.isArray(result.missingCpts), 'missingCpts must be an array');
      assert.equal(result.missingCpts.length, 5, '40 cases sharing 5 CPTs must deduplicate to exactly 5 missingCpts');

      const missingCodes = result.missingCpts.map(getCode).sort();
      assert.deepEqual(missingCodes, [...sharedMissingCpts].sort());
      assert.equal(missingCodes.includes('64483'), false, 'Cancelled case CPT must not appear in missingCpts');
      assert.equal(missingCodes.includes('45380'), false, 'Catalog-matched CPT must not appear in missingCpts');
      assert.equal(missingCodes.includes('66984'), false, 'Catalog-matched CPT must not appear in missingCpts');
    });
  });

  describe('3. buildApprovedTrayCostPatch — No Silent Overwrite, Clamping & Provenance', () => {
    it('refuses to overwrite non-zero actual tray_cost when allowOverride is false', () => {
      const buildApprovedTrayCostPatch = requireService('buildApprovedTrayCostPatch');
      const surgery = {
        id: 42,
        tray_cost: 350.0,
        cpt_expenses: { '29881': { supply_cost: 50 } },
      };
      const estimate = { cptCode: '29881', estimatedTrayCost: 195.0, lowEstimate: 150, highEstimate: 240, confidence: 'HIGH' };

      const result = buildApprovedTrayCostPatch(surgery, estimate, {
        actor: 'admin@asc.org',
        allowOverride: false,
      });

      assert.equal(result.skipped, true, 'Must skip overwriting non-zero actual tray_cost when allowOverride is false');
    });

    it('allows explicit override when allowOverride is true and preserves existing cpt_expenses keys', () => {
      const buildApprovedTrayCostPatch = requireService('buildApprovedTrayCostPatch');
      const surgery = {
        id: 42,
        tray_cost: 350.0,
        cpt_expenses: {
          '29881': { supply_cost: 50, implant_cost: 0 },
          custom_note: 'keep-me',
        },
      };
      const estimate = {
        cptCode: '29881',
        trayCost: 189.456,
        lowEstimate: 150,
        highEstimate: 230,
        confidence: 'MEDIUM',
        rationale: 'Benchmark ortho tray reprocessing',
      };

      const result = buildApprovedTrayCostPatch(surgery, estimate, {
        actor: 'cfo@asc.org',
        allowOverride: true,
      });
      const patch = getPatchObject(result);

      assert.ok(!result.skipped, 'Explicit allowOverride: true must not skip');
      assert.equal(patch.tray_cost, 189.46, 'Must round estimated tray cost to 2 decimals');
      assert.deepEqual(patch.cpt_expenses['29881'], { supply_cost: 50, implant_cost: 0 });
      assert.equal(patch.cpt_expenses.custom_note, 'keep-me');
      assert.equal(patch.cpt_expenses._cost_provenance?.source, 'AI_ESTIMATED');
      assert.equal(patch.cpt_expenses._cost_provenance?.approvedBy, 'cfo@asc.org');
      assert.ok(patch.cpt_expenses._cost_provenance?.approvedAt, 'Must stamp approvedAt timestamp');
    });

    it('clamps negative, NaN, and Infinity estimates to 0 and rounds valid decimals to 2dp', () => {
      const buildApprovedTrayCostPatch = requireService('buildApprovedTrayCostPatch');
      const baseSurgery = { id: 99, tray_cost: 0, cpt_expenses: { existing: 12 } };

      for (const badVal of [-42.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const res = buildApprovedTrayCostPatch(
          baseSurgery,
          { cptCode: '29881', trayCost: badVal },
          { actor: 'tester@asc.org' }
        );
        const patch = getPatchObject(res);
        assert.equal(patch.tray_cost, 0, `Estimate ${String(badVal)} must clamp to 0`);
        assert.equal(patch.cpt_expenses.existing, 12, 'Must keep existing cpt_expenses keys');
        assert.equal(patch.cpt_expenses._cost_provenance?.source, 'AI_ESTIMATED');
      }

      const rounded = buildApprovedTrayCostPatch(
        baseSurgery,
        { cptCode: '29881', trayCost: 214.6789 },
        { actor: 'tester@asc.org' }
      );
      assert.equal(getPatchObject(rounded).tray_cost, 214.68);
    });
  });

  describe('4. getTrayCostProvenance — Safe Parsing', () => {
    it('reads object and JSON-string cpt_expenses._cost_provenance and returns null when absent or malformed', () => {
      const getTrayCostProvenance = requireService('getTrayCostProvenance');
      const sample = {
        source: 'AI_ESTIMATED',
        lowEstimate: 120,
        highEstimate: 210,
        confidence: 'MEDIUM',
        approvedBy: 'admin@asc.org',
        approvedAt: '2026-12-29T10:00:00.000Z',
      };

      const fromObject = getTrayCostProvenance({ cpt_expenses: { _cost_provenance: sample } });
      assert.deepEqual(fromObject, sample);

      const fromJsonString = getTrayCostProvenance({
        cpt_expenses: JSON.stringify({ '29881': { supply: 40 }, _cost_provenance: sample }),
      });
      assert.deepEqual(fromJsonString, sample);

      assert.equal(getTrayCostProvenance({ cpt_expenses: null }), null);
      assert.equal(getTrayCostProvenance({ cpt_expenses: {} }), null);
      assert.equal(getTrayCostProvenance({ cpt_expenses: '{malformed json' }), null);
      assert.equal(getTrayCostProvenance({}), null);
      assert.equal(getTrayCostProvenance(null), null);
    });
  });

  describe('5. estimateCptTrayCosts — Zero-PHI Wire Payload, Batching & Normalization', () => {
    it('sends ONLY { mode, facilityId, procedures } with zero PHI, batches >15 CPTs into <=15-item calls, and normalizes output', async () => {
      const estimateCptTrayCosts = requireService('estimateCptTrayCosts');

      const procedures = Array.from({ length: 18 }, (_, i) => ({
        cptCode: String(29800 + i),
        description: `Orthopedic procedure ${i}`,
        specialty: 'Orthopedics',
        patientName: `Patient ${i}`,
        mrn: `MRN-${i}`,
        ssn: `000-00-${String(i).padStart(4, '0')}`,
        dob: '1985-04-01',
        dateOfService: '2026-12-15',
        surgeonName: 'Dr. Secret',
        notes: 'Sensitive op note',
      }));

      const recordedBodies = [];
      const mockInvokeFn = async (fnNameOrBody, maybeOptions) => {
        const body = typeof fnNameOrBody === 'string'
          ? (maybeOptions?.body ?? maybeOptions)
          : fnNameOrBody;
        recordedBodies.push(body);

        const estimates = body.procedures.map((p, idx) => ({
          cptCode: p.cptCode,
          trayCost: idx === 0 ? -15 : 120.345 + idx,
          lowEstimate: 95,
          highEstimate: 185,
          confidence: 'MEDIUM',
          rationale: 'National ASC benchmark',
        }));
        return { data: { success: true, estimates }, error: null };
      };

      const res = await estimateCptTrayCosts(procedures, {
        facilityId: 'fac-001',
        invokeFn: mockInvokeFn,
      });

      assert.ok(recordedBodies.length >= 2, '18 unique CPTs must batch into at least 2 calls of <=15 items');
      let totalSent = 0;

      for (const body of recordedBodies) {
        assert.deepEqual(
          Object.keys(body).sort(),
          ['facilityId', 'mode', 'procedures'],
          'Outbound body must contain ONLY mode, facilityId, procedures'
        );
        assert.equal(body.mode, 'cpt-tray-cost-estimate');
        assert.equal(body.facilityId, 'fac-001');
        assert.ok(Array.isArray(body.procedures), 'body.procedures must be an array');
        assert.ok(body.procedures.length > 0 && body.procedures.length <= 15, 'Each batch must contain <=15 CPTs');
        totalSent += body.procedures.length;

        for (const p of body.procedures) {
          assert.deepEqual(Object.keys(p).sort(), ['cptCode', 'description', 'specialty']);
          for (const phiKey of PHI_KEYS) {
            assert.equal(phiKey in p, false, `Outbound procedure must not contain PHI key "${phiKey}"`);
          }
        }
      }
      assert.equal(totalSent, 18, 'All 18 unique CPTs must be sent across batches');

      const returnedEstimates = Array.isArray(res) ? res : (res?.estimates ?? []);
      assert.equal(returnedEstimates.length, 18, 'Must return normalized estimates for all 18 CPTs');

      for (const est of returnedEstimates) {
        const val = Number(getEstimatedValue(est));
        assert.ok(Number.isFinite(val) && val >= 0, `Estimated tray cost must be finite and >= 0, got ${val}`);
        assert.equal(est.source, 'AI_ESTIMATED', 'Normalized estimate must be stamped with source AI_ESTIMATED');
      }
    });
  });

  describe('6. Static Security, Tenant Isolation & Zero-Purple Compliance', () => {
    it('src/lib/supabase.js upsertOTExtraCosts scopes lookup by facility_id', () => {
      const supabasePath = path.join(rootDir, 'src', 'lib', 'supabase.js');
      const content = fs.readFileSync(supabasePath, 'utf8');
      const fnBlock = extractMethodBlock(content, 'async upsertOTExtraCosts(records)');

      assert.ok(fnBlock.length > 0, 'upsertOTExtraCosts must exist in src/lib/supabase.js');
      assert.ok(
        fnBlock.includes(".eq('facility_id'") || fnBlock.includes('.eq("facility_id"'),
        'upsertOTExtraCosts lookup must scope by facility_id to prevent cross-tenant collisions'
      );
      assert.ok(
        fnBlock.includes(".eq('cpt_codes'") || fnBlock.includes('.eq("cpt_codes"'),
        'upsertOTExtraCosts lookup must filter by cpt_codes'
      );
    });

    it('supabase/functions/gemini-proxy/index.ts preserves cpt-coding-assistant and enforces cpt-tray-cost-estimate JSON & Zero-PHI', () => {
      const proxyPath = path.join(rootDir, 'supabase', 'functions', 'gemini-proxy', 'index.ts');
      const content = fs.readFileSync(proxyPath, 'utf8');

      assert.ok(content.includes('cpt-coding-assistant'), 'Must preserve existing cpt-coding-assistant mode');
      assert.ok(content.includes('cpt-tray-cost-estimate'), 'Must implement cpt-tray-cost-estimate mode');
      assert.ok(content.includes('responseMimeType'), 'Must configure responseMimeType for structured JSON output');
      assert.ok(content.includes('application/json'), 'responseMimeType must request application/json');
      assert.ok(
        /\[A-Z0-9\]\{4,5\}/.test(content),
        'Must validate CPT codes with 4–5 char alphanumeric allowlist regex'
      );
      assert.ok(content.includes('AI_ESTIMATED'), 'Must force source AI_ESTIMATED server-side');
    });

    it('TrayCostEstimateModal.jsx and TrayCostEstimateModal.css contain ZERO prohibited purple/violet/indigo tokens', () => {
      const modalJsxPath = path.join(rootDir, 'src', 'components', 'TrayCostEstimateModal.jsx');
      const modalCssPath = path.join(rootDir, 'src', 'components', 'TrayCostEstimateModal.css');

      assert.ok(fs.existsSync(modalJsxPath), 'TrayCostEstimateModal.jsx must exist');
      assert.ok(fs.existsSync(modalCssPath), 'TrayCostEstimateModal.css must exist');

      const jsxContent = fs.readFileSync(modalJsxPath, 'utf8').toLowerCase();
      const cssContent = fs.readFileSync(modalCssPath, 'utf8').toLowerCase();

      for (const token of PROHIBITED_COLOR_TOKENS) {
        assert.equal(jsxContent.includes(token), false, `TrayCostEstimateModal.jsx must NOT contain "${token}"`);
        assert.equal(cssContent.includes(token), false, `TrayCostEstimateModal.css must NOT contain "${token}"`);
      }
    });
  });
});
