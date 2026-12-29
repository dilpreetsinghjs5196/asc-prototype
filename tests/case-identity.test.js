import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPatientLookup,
  formatSurgeonLabel,
  resolveCaseIdentity
} from '../src/utils/caseIdentity.js';

describe('buildPatientLookup', () => {
  it('keys patients by String(id) and skips entries without ids', () => {
    const map = buildPatientLookup([
      { id: 10, mrn: '884920', name: 'Alice Patel' },
      { id: '20', mrn: '991234', name: 'Bob Lin' },
      null,
      { mrn: '000000' }
    ]);
    assert.equal(map.size, 2);
    assert.equal(map.get('10')?.mrn, '884920');
    assert.equal(map.get('20')?.name, 'Bob Lin');
  });

  it('returns existing Map unchanged and handles non-arrays safely', () => {
    const existing = new Map([['1', { id: 1, mrn: 'A-1' }]]);
    assert.equal(buildPatientLookup(existing), existing);
    assert.equal(buildPatientLookup(null).size, 0);
  });
});

describe('formatSurgeonLabel', () => {
  it('prefixes Dr. once without doubling', () => {
    assert.equal(formatSurgeonLabel('Jane Smith'), 'Dr. Jane Smith');
    assert.equal(formatSurgeonLabel('Dr. Jane Smith'), 'Dr. Jane Smith');
    assert.equal(formatSurgeonLabel('Dr Jane Smith'), 'Dr. Jane Smith');
    assert.equal(formatSurgeonLabel('Dr. Dr. Jane Smith'), 'Dr. Jane Smith');
    assert.equal(formatSurgeonLabel('dr.  dr.   Raj Mehta'), 'Dr. Raj Mehta');
  });

  it('returns Unassigned for empty or unknown values', () => {
    assert.equal(formatSurgeonLabel(''), 'Unassigned');
    assert.equal(formatSurgeonLabel(null), 'Unassigned');
    assert.equal(formatSurgeonLabel('   '), 'Unassigned');
    assert.equal(formatSurgeonLabel('Unassigned'), 'Unassigned');
    assert.equal(formatSurgeonLabel('Unknown Surgeon'), 'Unassigned');
  });
});

describe('resolveCaseIdentity', () => {
  it('resolves from joined surgery.patients', () => {
    const res = resolveCaseIdentity({
      id: 42,
      case_number: 'ASC-42',
      patients: { mrn: '884920', name: 'Elena Gomez' },
      doctor_name: 'Dr. Dr. Marcus Vance'
    });
    assert.equal(res.rawMrn, '884920');
    assert.equal(res.mrn, '884920');
    assert.equal(res.hasRealMrn, true);
    assert.equal(res.rawPatientName, 'Elena Gomez');
    assert.equal(res.patientName, 'Elena Gomez');
    assert.equal(res.hasRealPatientName, true);
    assert.equal(res.surgeonName, 'Dr. Marcus Vance');
    assert.equal(res.displayTitle, 'MRN 884920 · Elena Gomez');
    assert.equal(res.displaySub, 'Dr. Marcus Vance');
  });

  it('resolves from patients array lookup including first_name/last_name', () => {
    const patients = [{ id: 7, mrn: '770123', first_name: 'Noah', last_name: 'Kim' }];
    const res = resolveCaseIdentity(
      { id: 9, patient_id: 7, surgeons: { firstname: 'Sara', lastname: 'Lee' } },
      patients
    );
    assert.equal(res.mrn, '770123');
    assert.equal(res.patientName, 'Noah Kim');
    assert.equal(res.surgeonName, 'Dr. Sara Lee');
    assert.equal(res.displayTitle, 'MRN 770123 · Noah Kim');
  });

  it('resolves from patient Map and prefers real MRN over synthetic MRN-1', () => {
    const map = buildPatientLookup([{ id: '3', mrn: '551290', name: 'Priya Nair' }]);
    const res = resolveCaseIdentity(
      { id: 1, patient_id: 3, patient_mrn: 'MRN-1', surgeon_name: 'Devon Brooks' },
      map
    );
    assert.equal(res.rawMrn, '551290');
    assert.equal(res.hasRealMrn, true);
    assert.equal(res.displayTitle, 'MRN 551290 · Priya Nair');

    const realOverride = resolveCaseIdentity({
      id: 2,
      patients: { mrn: 'MRN-1' },
      patient_mrn: '900455',
      patient_name: 'Sam Rivera'
    });
    assert.equal(realOverride.rawMrn, '900455');
  });

  it('never invents synthetic MRNs when MRN and name are missing', () => {
    const res = resolveCaseIdentity({ id: 55, case_number: 'C-55' });
    assert.equal(res.rawMrn, '');
    assert.equal(res.mrn, 'MRN Missing');
    assert.equal(res.hasRealMrn, false);
    assert.equal(res.rawPatientName, '');
    assert.equal(res.patientName, 'Unknown Patient');
    assert.equal(res.hasRealPatientName, false);
    assert.equal(res.surgeonName, 'Unassigned');
    assert.equal(res.displayTitle, 'Case #C-55');
    assert.equal(res.displaySub, 'Unassigned');
  });

  it('handles only MRN or only patient name cleanly', () => {
    const onlyMrn = resolveCaseIdentity({ id: 1, patient_mrn: '445566' });
    assert.equal(onlyMrn.displayTitle, 'MRN 445566');
    assert.equal(onlyMrn.hasRealPatientName, false);

    const onlyName = resolveCaseIdentity({ id: 2, patient_name: 'Maya Chen' });
    assert.equal(onlyName.displayTitle, 'Maya Chen');
    assert.equal(onlyName.mrn, 'MRN Missing');
    assert.equal(onlyName.hasRealMrn, false);
  });

  it('handles null/undefined surgery safely', () => {
    const res = resolveCaseIdentity(null);
    assert.equal(res.mrn, 'MRN Missing');
    assert.equal(res.patientName, 'Unknown Patient');
    assert.equal(res.surgeonName, 'Unassigned');
    assert.equal(res.displayTitle, 'Case #—');
  });
});
