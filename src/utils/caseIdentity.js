const SYNTHETIC_MRN_RE = /^MRN-\d+$/i;
const PLACEHOLDER_NAME_RE = /^(unknown patient|recorded patient|patient\s*#\S+)$/i;
const EMPTY_SURGEON_RE = /^(unassigned|unknown(\s+surgeon)?|n\/a|—|-)$/i;
const LEADING_DR_RE = /^(?:dr\.?\s+)+/i;

function cleanText(value) {
  const s = String(value ?? '').trim();
  if (!s || s.toUpperCase() === 'N/A' || s === '—' || s === '-') return '';
  return s;
}

/**
 * Builds a patient lookup Map keyed by String(patient.id).
 * @param {Array<object>} patients
 * @returns {Map<string, object>}
 */
export function buildPatientLookup(patients = []) {
  const map = new Map();
  if (patients instanceof Map) return patients;
  if (!Array.isArray(patients)) return map;
  for (const p of patients) {
    if (p && p.id != null) {
      map.set(String(p.id), p);
    }
  }
  return map;
}

/**
 * Normalizes a surgeon label to start with a single "Dr. " prefix,
 * or returns "Unassigned" when empty/unknown.
 * @param {string} name
 * @returns {string}
 */
export function formatSurgeonLabel(name = '') {
  const raw = String(name ?? '').trim();
  if (!raw || EMPTY_SURGEON_RE.test(raw)) return 'Unassigned';
  const stripped = raw.replace(LEADING_DR_RE, '').replace(/\s+/g, ' ').trim();
  if (!stripped || EMPTY_SURGEON_RE.test(stripped)) return 'Unassigned';
  return `Dr. ${stripped}`;
}

/**
 * Resolves canonical MRN, patient name, surgeon label, and display strings
 * for a surgical case without inventing synthetic MRNs.
 * @param {object} surgery
 * @param {Array<object>|Map<string, object>} patientsOrMap
 */
export function resolveCaseIdentity(surgery, patientsOrMap = []) {
  let pat = null;
  if (surgery?.patient_id != null) {
    const key = String(surgery.patient_id);
    if (patientsOrMap instanceof Map) {
      pat = patientsOrMap.get(key) || null;
    } else if (Array.isArray(patientsOrMap)) {
      pat = patientsOrMap.find((p) => p && p.id != null && String(p.id) === key) || null;
    }
  }

  const mrnCandidates = [
    pat?.mrn,
    surgery?.patients?.mrn,
    surgery?.patient_mrn,
    surgery?.patientMrn,
    surgery?.mrn
  ]
    .map(cleanText)
    .filter((v) => v && v.toLowerCase() !== 'mrn missing');

  const rawMrn = mrnCandidates.find((v) => !SYNTHETIC_MRN_RE.test(v)) || mrnCandidates[0] || '';
  const hasRealMrn = Boolean(rawMrn);
  const mrn = hasRealMrn ? rawMrn : 'MRN Missing';

  const patFullName = [pat?.first_name, pat?.last_name].filter(Boolean).join(' ');
  const nameCandidates = [
    pat?.name,
    patFullName,
    surgery?.patients?.name,
    surgery?.patient_name,
    surgery?.patientName,
    surgery?.patient
  ].map(cleanText).filter(Boolean);

  const rawPatientName = nameCandidates.find((v) => !PLACEHOLDER_NAME_RE.test(v)) || '';
  const hasRealPatientName = Boolean(rawPatientName);
  const patientName = hasRealPatientName ? rawPatientName : 'Unknown Patient';

  const surgeonFullName = [surgery?.surgeons?.firstname, surgery?.surgeons?.lastname]
    .filter(Boolean)
    .join(' ');
  const surgeonName = formatSurgeonLabel(
    surgery?.doctor_name ||
    surgery?.surgeon_name ||
    surgery?.surgeonName ||
    surgery?.surgeons?.name ||
    surgeonFullName
  );

  let displayTitle;
  if (hasRealMrn && hasRealPatientName) {
    displayTitle = `MRN ${rawMrn} · ${rawPatientName}`;
  } else if (hasRealMrn) {
    displayTitle = `MRN ${rawMrn}`;
  } else if (hasRealPatientName) {
    displayTitle = rawPatientName;
  } else {
    displayTitle = `Case #${surgery?.case_number || surgery?.id || '—'}`;
  }

  return {
    mrn,
    rawMrn,
    patientName,
    rawPatientName,
    surgeonName,
    hasRealMrn,
    hasRealPatientName,
    displayTitle,
    displaySub: surgeonName
  };
}
