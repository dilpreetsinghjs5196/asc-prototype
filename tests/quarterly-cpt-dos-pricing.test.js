import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  getQuarterDateBounds,
  getQuarterForDate,
  getDayBeforeIso,
  formatCptVersionBadge,
  buildCptVersionIndex,
  resolveCptVersionForDate,
  getCptRateForDate,
  selectActiveCptsForDate
} from '../src/utils/cptPricingVersion.js';

import { buildLivePayerContractPerformance } from '../src/services/liveCaseLogAnalyticsService.js';
import { answerDomainQuestion } from '../src/services/assistantDomainQueryService.js';
import { detectCptHeaderAndColumns, parseCptRowsWithMapping } from '../src/utils/cptFileParser.js';

const readText = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

const SAMPLE_QUARTERLY_CPTS = [
  { id: 1, code: '29881', facility_id: null, reimbursement: 1200, gross_charge: 4200, effective_date: '2026-01-01', termination_date: '2026-03-31', description: 'Knee arthroscopy' },
  { id: 2, code: '29881', facility_id: null, reimbursement: 1350, gross_charge: 4725, effective_date: '2026-04-01', termination_date: '2026-06-30', description: 'Knee arthroscopy' },
  { id: 3, code: '29881', facility_id: 'fac-1', reimbursement: 1450, gross_charge: 5075, effective_date: '2026-04-01', termination_date: '2026-06-30', description: 'Knee arthroscopy (fac override)' },
  { id: 4, code: '29881', facility_id: null, reimbursement: 1500, gross_charge: 5250, effective_date: '2026-10-01', termination_date: '2026-12-31', description: 'Knee arthroscopy' }
];

describe('Quarterly CPT Date-of-Service (DOS) Pricing Across Entire System', () => {
  it('computes exact Q1-Q4 date bounds, leap-safe end dates, and day-before helper', () => {
    assert.deepEqual(getQuarterDateBounds(2026, 'Q1'), {
      year: 2026, quarter: 'Q1', label: '2026 Q1', effectiveDate: '2026-01-01', terminationDate: '2026-03-31'
    });
    assert.deepEqual(getQuarterDateBounds(2026, 'Q2'), {
      year: 2026, quarter: 'Q2', label: '2026 Q2', effectiveDate: '2026-04-01', terminationDate: '2026-06-30'
    });
    assert.deepEqual(getQuarterDateBounds(2026, 'Q3'), {
      year: 2026, quarter: 'Q3', label: '2026 Q3', effectiveDate: '2026-07-01', terminationDate: '2026-09-30'
    });
    assert.deepEqual(getQuarterDateBounds(2026, 'Q4'), {
      year: 2026, quarter: 'Q4', label: '2026 Q4', effectiveDate: '2026-10-01', terminationDate: '2026-12-31'
    });
    assert.equal(getQuarterForDate('2026-02-15')?.label, '2026 Q1');
    assert.equal(getQuarterForDate('2026-05-10')?.label, '2026 Q2');
    assert.equal(getQuarterForDate('2026-08-01')?.label, '2026 Q3');
    assert.equal(getQuarterForDate('2026-12-24')?.label, '2026 Q4');
    assert.equal(getDayBeforeIso('2026-04-01'), '2026-03-31');
    assert.equal(getDayBeforeIso('2027-01-01'), '2026-12-31');
  });

  it('resolves exact quarterly version by DOS, prefers facility override, and fails closed on uncovered dates', () => {
    const idx = buildCptVersionIndex(SAMPLE_QUARTERLY_CPTS);

    const q1 = getCptRateForDate(idx, '29881', '2026-02-15', 'fac-1');
    assert.equal(q1.rate, 1200);
    assert.equal(q1.quarterLabel, '2026 Q1');
    assert.equal(q1.matchedByDos, true);

    const q2Global = getCptRateForDate(idx, '29881', '2026-05-10', 'fac-other');
    assert.equal(q2Global.rate, 1350);

    const q2Fac = getCptRateForDate(idx, '29881', '2026-05-10', 'fac-1');
    assert.equal(q2Fac.rate, 1450);

    const q4 = getCptRateForDate(idx, '29881', '2026-12-21', 'fac-1');
    assert.equal(q4.rate, 1500);
    assert.equal(q4.quarterLabel, '2026 Q4');

    // Q3 (July-Sept) has NO row — must fail closed (null / 0) instead of returning Q2 or Q4 price!
    const q3Gap = resolveCptVersionForDate(idx, '29881', '2026-08-15', 'fac-1');
    assert.equal(q3Gap, null);

    // Dropdown dedup returns exactly 1 active row per CPT code for the selected DOS
    const q2List = selectActiveCptsForDate(SAMPLE_QUARTERLY_CPTS, '2026-05-10', 'fac-1');
    assert.equal(q2List.length, 1);
    assert.equal(q2List[0].reimbursement, 1450);
    assert.equal(formatCptVersionBadge(q2List[0]), '2026 Q2');
  });

  it('liveCaseLogAnalyticsService payer performance benchmarks Q1 and Q2 cases against their respective quarterly CPT rates', () => {
    const perf = buildLivePayerContractPerformance(
      [
        { id: 'c1', date: '2026-02-15', status: 'Completed', primary_payer_id: 'p1', payer_name: 'Aetna', cpt_codes: ['29881'], expected_reimbursement: 1200 },
        { id: 'c2', date: '2026-05-10', status: 'Completed', primary_payer_id: 'p1', payer_name: 'Aetna', cpt_codes: ['29881'], expected_reimbursement: 1350 }
      ],
      [{ id: 'p1', name: 'Aetna' }],
      [{ payer_id: 'p1', payer_name: 'Aetna', medicare_multiplier: 1.0 }],
      SAMPLE_QUARTERLY_CPTS.filter((c) => !c.facility_id) // Q1=1200, Q2=1350, Q4=1500
    );
    assert.equal(perf.length, 1);
    // Expected allowed = Q1 (1200) + Q2 (1350) = 2550 (NOT 2*1200=2400 and NOT 2*1500=3000!)
    assert.equal(perf[0].contractExpectedAllowed, 2550);
  });

  it('Assistant SHA parses explicit Q1-Q4 quarters and reports the DOS-matching quarterly CPT rate', () => {
    const ansQ1 = answerDomainQuestion({
      question: 'What is the CPT 29881 rate in Q1 2026?',
      cptCodes: SAMPLE_QUARTERLY_CPTS.filter((c) => !c.facility_id),
      surgeries: [{ id: 'c1', date: '2026-02-15', status: 'Completed', cpt_codes: ['29881'], expected_reimbursement: 1200 }]
    });
    assert.match(ansQ1.summary, /2026 Q1/);
    assert.match(ansQ1.summary, /1,200\.00/);

    const ansQ4 = answerDomainQuestion({
      question: 'What is the CPT 29881 rate in Q4 2026?',
      cptCodes: SAMPLE_QUARTERLY_CPTS.filter((c) => !c.facility_id),
      surgeries: [{ id: 'c4', date: '2026-12-21', status: 'Completed', cpt_codes: ['29881'], expected_reimbursement: 1500 }]
    });
    assert.match(ansQ4.summary, /2026 Q4/);
    assert.match(ansQ4.summary, /1,500\.00/);
  });

  it('supabase.js, migration 199, App.jsx, SurgeryScheduler, CPTManagement, and CPTUpload enforce non-clobbering quarterly versioning', () => {
    const supa = readText('src/lib/supabase.js');
    assert.match(supa, /legacy_cpt_id/);
    assert.match(supa, /NEVER overwrites Q1/);

    const mig199 = readText('supabase/migrations/199_fix_cpt_version_date_matching.sql');
    assert.match(mig199, /fn_update_or_override_cpt_code/);
    assert.match(mig199, /legacy_cpt_id = v_result\.id/);
    assert.match(mig199, /effective_date = v_existing\.effective_date/);

    const app = readText('src/App.jsx');
    assert.match(app, /db\.getCPTCodes\(currentFacId,\s*\{\s*includeTerminated:\s*true\s*\}\)/);

    const sched = readText('src/components/SurgeryScheduler.jsx');
    assert.match(sched, /resolveCptVersionForDate/);
    assert.match(sched, /selectActiveCptsForDate/);
    assert.match(sched, /formatCptVersionBadge/);

    const mgr = readText('src/components/CPTManagement.jsx');
    assert.match(mgr, /handleOpenNewQuarterVersion/);
    assert.match(mgr, /Quick Quarter Preset/);

    const upload = readText('src/components/CPTUpload.jsx');
    assert.match(upload, /Quarter Preset/);
    assert.match(upload, /\.xlsx, \.xls, \.csv/);

    // Batch Set End Date converts an ACTIVE CODES group -> HISTORICAL CODES and syncs cpt_code_versions
    assert.match(supa, /async setCPTBatchEndDate\(/);
    assert.match(mgr, /Set End Date & Move to Historical/);
    assert.match(mgr, /Reopen as Active/);
    assert.match(mgr, /handleOpenBatchEndDateModal/);
  });

  it('detectCptHeaderAndColumns auto-detects Short Descriptor even when Column B is blank or shifted', () => {
    const mockSheet = [
      ['CMS ASC Addendum BB — October 2026'],
      [],
      ['HCPCS Code', '', 'Short Descriptor', 'Subject to Multiple Procedure Discounting', 'Payment Indicator', 'Payment Rate'],
      ['0101T', '', 'Extracorporeal shock wave therapy', 'Y', 'A2', '$2.41'],
      ['0102T', '', 'Extracorporeal shock wave tx, anesth', 'Y', 'A2', '$29.20'],
      ['0184T', '', 'Excision of rectal tumor', 'Y', 'A2', '$50.06']
    ];
    const detected = detectCptHeaderAndColumns(mockSheet);
    assert.equal(detected.headerRowIndex, 2);
    assert.equal(detected.mapping.codeCol, 0);
    assert.equal(detected.mapping.descriptionCol, 2);
    assert.equal(detected.mapping.reimbursementCol, 5);

    const rows = parseCptRowsWithMapping(mockSheet, {
      dataStartRow: detected.dataStartRow,
      mapping: detected.mapping,
      effectiveDate: '2026-10-01',
      terminationDate: '2026-12-31'
    });
    assert.equal(rows.length, 3);
    assert.equal(rows[0].code, '0101T');
    assert.equal(rows[0].description, 'Extracorporeal shock wave therapy');
    assert.equal(rows[0].reimbursement, 2.41);
    assert.equal(rows[0].gross_charge, 8);
    assert.equal(rows[1].description, 'Extracorporeal shock wave tx, anesth');
  });
});
