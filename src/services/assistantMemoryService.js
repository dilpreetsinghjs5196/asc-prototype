/**
 * src/services/assistantMemoryService.js
 * Persistent, facility-scoped, strictly Zero-PHI procedural memory for Assistant SHA.
 *
 * Stores reusable SIS extraction playbooks, workflows, facility rules, and preferences
 * in localStorage (with an in-memory fallback for Node tests/restricted contexts).
 * Never persists patient names, MRNs, DOBs, SSNs, phones, emails, or raw PHI records.
 */
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import { buildUsHolidayContextBlock } from '../utils/usHolidays.js';

export const MEMORY_STORAGE_PREFIX = 'asc_assistant_sha_memory_v1:';
export const MAX_MEMORY_ENTRIES = 60;
export const MAX_MEMORY_CONTEXT_CHARS = 3200;

export const VALID_MEMORY_CATEGORIES = Object.freeze([
  'sis_extraction',
  'workflow',
  'facility_rule',
  'preference',
  'general'
]);

const DEFAULT_PLAYBOOK_TIMESTAMP = '2026-12-22T00:00:00.000Z';

export const DEFAULT_SIS_EXTRACTION_PLAYBOOKS = Object.freeze([
  {
    id: 'builtin:sis_coding_op_note',
    memoryKey: 'sis_coding_op_note',
    title: 'SIS Coding Tab & Op Note Extraction',
    category: 'sis_extraction',
    builtIn: true,
    steps: [
      'Navigate to SIS Complete Schedule Grid (open_sis_portal_for_date or click Schedule Grid via click_sis_safe_element) and select the target surgery date.',
      'Call inspect_sis_screen_visual and click the specific Surgery Card via click_sis_safe_element to open Case Details.',
      'Inspect again and click the Coding tab (read-only) to view CPT/ICD-10 coding and the Op Note, staging extracted details locally into ASC Staging Preview (Zero-PHI summary only to AI).'
    ],
    notes: 'Read-only navigation only. Never edit or submit codes inside SIS; stage locally for human review.',
    tags: ['sis', 'coding', 'op note', 'cpt', 'icd-10', 'schedule grid'],
    updatedAt: DEFAULT_PLAYBOOK_TIMESTAMP
  },
  {
    id: 'builtin:sis_case_details',
    memoryKey: 'sis_case_details',
    title: 'SIS Case Details Review & Extraction',
    category: 'sis_extraction',
    builtIn: true,
    steps: [
      'Navigate to Case Details by clicking a colored Surgery Card on the SIS Schedule Grid (or selecting Case Details from the SIS sidebar).',
      'Extract locally into ASC Staging Preview: patient name and MRN (kept strictly local in browser staging, never sent to AI), surgeon, scheduled date and start time, operation type and procedure name, Operating Room, estimated duration / OR time booked, anesthesia type, primary insurance, and deposit.',
      'Report only Zero-PHI operational fields and staging match status back to the user.'
    ],
    notes: 'Surgery cards stay redacted in screenshots; full Case Details fields are matched locally against ASC records.',
    tags: ['sis', 'case details', 'schedule grid', 'surgery card', 'anesthesia', 'or room'],
    updatedAt: DEFAULT_PLAYBOOK_TIMESTAMP
  },
  {
    id: 'builtin:sis_inventory_implants_supplies_meds',
    memoryKey: 'sis_inventory_implants_supplies_meds',
    title: 'SIS Inventory (Implants, Supplies & Medications) Extraction',
    category: 'sis_extraction',
    builtIn: true,
    steps: [
      'Click the Inventory or Inventory Reconciliation link on the SIS left sidebar (click_sis_safe_element or capture_sis_tracker("inventory_queue")).',
      'Visually extract all 3 tables — Implants, Supplies, and Medications — via inspect_sis_screen_visual(extractVisibleData: true) or click_sis_safe_element(..., extractAfterClick: true), recording item/SKU, unit cost, billable status, and quantities used per item.',
      'Stage all extracted tables locally into ASC Staging Preview for human review (report Zero-PHI counts only).'
    ],
    notes: 'Multi-table capture preserves Implants, Supplies, and Medications separately in rawTables.',
    tags: ['sis', 'inventory', 'implants', 'supplies', 'medications', 'cost', 'billable'],
    updatedAt: DEFAULT_PLAYBOOK_TIMESTAMP
  },
  {
    id: 'builtin:sis_patient_ledger_financials',
    memoryKey: 'sis_patient_ledger_financials',
    title: 'SIS Patient Ledger & Financials Extraction',
    category: 'sis_extraction',
    builtIn: true,
    steps: [
      'Visually inspect the Ledger / Schedule Grid screen (inspect_sis_screen_visual) to map key read-only controls and verify the active date.',
      'Start automated read-only Case & Patient Ledger extraction via extract_sis_case_ledgers(date) (Facesheet -> Print -> Patient Ledger -> Preview) and monitor progress via get_sis_extraction_status("status") -> get_sis_extraction_status("stage_completed").',
      'Verify pulled dates, transactions, charges, payments, adjustments/write-offs, CPT/Dx codes, physicians, and insurance/patient balances against ASC Surgical Cases using verify_surgical_cases_against_sis.'
    ],
    notes: 'All ledger records stage locally as human-reviewable diffs; never auto-commit to public.surgeries.',
    tags: ['sis', 'ledger', 'financials', 'transactions', 'charges', 'payments', 'billing'],
    updatedAt: DEFAULT_PLAYBOOK_TIMESTAMP
  },
  {
    id: 'builtin:sis_block_schedule_sync',
    memoryKey: 'sis_block_schedule_sync',
    title: 'SIS Block Schedule Extraction (Day / Week / Month) & 1-Click Calendar Load',
    category: 'sis_extraction',
    builtIn: true,
    steps: [
      'Call extract_sis_block_schedule with period ("day", "week", or "month"), date/year/month, or startDate/endDate (max 31 days). The connector navigates to SIS Block Schedule (/BlockSchedule) and extracts each surgeon block card with OR room, surgeon name, and exact start/end time from the 15-min FullCalendar slot lanes.',
      'Surgeon surnames (e.g., BASILE, BURCHHARDT, McGee) are automatically matched against ASC surgeons, deduplicated against or_block_schedule, and staged locally (Zero-PHI: surgeon names, rooms, and times only).',
      'Open the Block Calendar (OR Block Schedule) page so the user can review any unmatched names and click "Load N Matched Blocks into Block Calendar" for a 1-click commit.'
    ],
    notes: 'Never auto-commit blocks to the database; always stage and guide the user to click Load into Block Calendar.',
    tags: ['sis', 'block schedule', 'block calendar', 'or blocks', 'month', 'week', 'day', 'surgeon match'],
    updatedAt: DEFAULT_PLAYBOOK_TIMESTAMP
  },
  {
    id: 'builtin:sis_navigation_routing',
    memoryKey: 'sis_navigation_routing',
    title: 'SIS Navigation Rule: Surgical Cases vs Block Schedule',
    category: 'sis_extraction',
    builtIn: true,
    steps: [
      'For Surgical Cases (surgery times, case logs, case details, coding, Op Notes, or verifying surgical cases), ALWAYS open Schedule Grid on SIS (use open_sis_portal_for_date, check_sis_date_data, compare_sis_vs_asc_date, or click "Schedule Grid" in the SIS sidebar).',
      'For Block Schedule (surgeon blocks, OR block times, block calendar loading, or day/week/month block extraction), ALWAYS open Block Schedule (/BlockSchedule) on SIS (use extract_sis_block_schedule or click "Block Schedule" in the SIS sidebar).',
      'Never open Schedule Grid when asked for Block Schedule, and never open Block Schedule when asked for Surgical Cases.'
    ],
    notes: 'Mandatory SIS screen routing rule: Surgical Cases -> Schedule Grid | Block Schedule -> Block Schedule.',
    tags: ['sis', 'routing', 'surgical cases', 'schedule grid', 'block schedule', 'navigation'],
    updatedAt: DEFAULT_PLAYBOOK_TIMESTAMP
  }
]);

// In-memory fallback map for environments without localStorage (e.g., Node tests)
const memoryStoreFallback = new Map();

function normalizeFacilityKey(facilityId) {
  const raw = String(facilityId || '').trim();
  return raw ? raw.toLowerCase().replace(/[^a-z0-9_-]/g, '_') : 'default';
}

function getStorageKey(facilityId) {
  return `${MEMORY_STORAGE_PREFIX}${normalizeFacilityKey(facilityId)}`;
}

function hasLocalStorage() {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null && typeof localStorage.getItem === 'function';
  } catch {
    return false;
  }
}

export function sanitizeMemoryText(raw, maxLen = 280) {
  let s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.replace(/\bMRN\s*[:#-]?\s*\d{2,15}\b/gi, 'MRN [REDACTED]');
  s = s.replace(/\bDOB\s*[:#-]?\s*\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b/gi, 'DOB [REDACTED]');
  s = deidentifyTextForAI(s);
  return s.slice(0, maxLen).trim();
}

function normalizeCategory(category) {
  const raw = String(category || '').trim().toLowerCase();
  if (VALID_MEMORY_CATEGORIES.includes(raw)) return raw;
  return 'workflow';
}

function sanitizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps
    .map((s) => sanitizeMemoryText(s, 320))
    .filter(Boolean)
    .slice(0, 12);
}

function sanitizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const out = [];
  for (const tag of tags) {
    const cleaned = sanitizeMemoryText(tag, 32).toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 12) break;
  }
  return out;
}

function slugifyKey(raw) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || `mem_${Date.now()}`;
}

function cloneEntry(entry) {
  return {
    ...entry,
    steps: Array.isArray(entry.steps) ? [...entry.steps] : [],
    tags: Array.isArray(entry.tags) ? [...entry.tags] : []
  };
}

function readRawState(facilityId) {
  const key = getStorageKey(facilityId);
  try {
    const raw = hasLocalStorage() ? localStorage.getItem(key) : memoryStoreFallback.get(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.entries)) {
        return {
          entries: parsed.entries,
          deletedBuiltIns: Array.isArray(parsed.deletedBuiltIns) ? parsed.deletedBuiltIns : []
        };
      }
    }
  } catch {
    // Corrupted storage falls back cleanly to defaults
  }
  return {
    entries: [],
    deletedBuiltIns: []
  };
}

function writeRawState(facilityId, state) {
  const key = getStorageKey(facilityId);
  const serialized = JSON.stringify({
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: Array.isArray(state.entries) ? state.entries.slice(0, MAX_MEMORY_ENTRIES) : [],
    deletedBuiltIns: Array.isArray(state.deletedBuiltIns) ? [...new Set(state.deletedBuiltIns)] : []
  });
  try {
    if (hasLocalStorage()) {
      localStorage.setItem(key, serialized);
    } else {
      memoryStoreFallback.set(key, serialized);
    }
  } catch {
    memoryStoreFallback.set(key, serialized);
  }
}

function ensureSeededState(facilityId) {
  const state = readRawState(facilityId);
  const deletedSet = new Set(state.deletedBuiltIns || []);
  const existingKeys = new Set(state.entries.map((e) => e.memoryKey || e.id));
  let changed = false;

  for (const playbook of DEFAULT_SIS_EXTRACTION_PLAYBOOKS) {
    if (deletedSet.has(playbook.memoryKey)) continue;
    if (!existingKeys.has(playbook.memoryKey)) {
      state.entries.unshift(cloneEntry(playbook));
      existingKeys.add(playbook.memoryKey);
      changed = true;
    }
  }

  if (state.entries.length > MAX_MEMORY_ENTRIES) {
    state.entries = state.entries.slice(0, MAX_MEMORY_ENTRIES);
    changed = true;
  }

  if (changed) {
    writeRawState(facilityId, state);
  }
  return state;
}

export function getAssistantMemories(facilityId = 'default', { category = null, query = '' } = {}) {
  const state = ensureSeededState(facilityId);
  let list = state.entries.map(cloneEntry);

  if (category) {
    const catNorm = String(category).trim().toLowerCase();
    list = list.filter((m) => String(m.category || '').toLowerCase() === catNorm);
  }

  const q = String(query || '').trim().toLowerCase();
  if (q) {
    const tokens = q.split(/[^a-z0-9-]+/).filter((t) => t.length >= 2);
    list = list.filter((m) => {
      const hay = [
        m.title,
        m.category,
        m.notes,
        ...(m.steps || []),
        ...(m.tags || [])
      ].join(' ').toLowerCase();
      if (hay.includes(q)) return true;
      return tokens.length > 0 && tokens.some((tok) => hay.includes(tok));
    });
  }

  return list;
}

export function saveAssistantMemory(
  facilityId = 'default',
  { id = null, memoryKey = null, title = '', category = 'workflow', steps = [], notes = '', tags = [] } = {}
) {
  const cleanTitle = sanitizeMemoryText(title, 100);
  if (!cleanTitle) {
    return { ok: false, error: 'A non-empty memory title is required.' };
  }
  const cleanSteps = sanitizeSteps(steps);
  const cleanNotes = sanitizeMemoryText(notes, 480);
  if (cleanSteps.length === 0 && !cleanNotes) {
    return { ok: false, error: 'Provide at least one step or note to save in memory.' };
  }

  const state = ensureSeededState(facilityId);
  const cleanCategory = normalizeCategory(category);
  const cleanTags = sanitizeTags(tags);
  const resolvedKey = memoryKey ? slugifyKey(memoryKey) : slugifyKey(cleanTitle);
  const existingIdx = state.entries.findIndex(
    (e) => (id && e.id === id) || (resolvedKey && e.memoryKey === resolvedKey)
  );

  const now = new Date().toISOString();
  let saved;
  if (existingIdx >= 0) {
    const prev = state.entries[existingIdx];
    saved = {
      ...prev,
      title: cleanTitle,
      category: cleanCategory,
      steps: cleanSteps.length > 0 ? cleanSteps : (prev.steps || []),
      notes: cleanNotes,
      tags: cleanTags.length > 0 ? cleanTags : (prev.tags || []),
      updatedAt: now
    };
    state.entries[existingIdx] = saved;
  } else {
    saved = {
      id: id || `mem:${resolvedKey}:${Date.now().toString(36)}`,
      memoryKey: resolvedKey,
      title: cleanTitle,
      category: cleanCategory,
      builtIn: false,
      steps: cleanSteps,
      notes: cleanNotes,
      tags: cleanTags,
      updatedAt: now
    };
    state.entries.push(saved);
    if (state.entries.length > MAX_MEMORY_ENTRIES) {
      // Evict oldest non-built-in memory first
      const evictIdx = state.entries.findIndex((e) => !e.builtIn);
      state.entries.splice(evictIdx >= 0 ? evictIdx : 0, 1);
    }
  }

  state.deletedBuiltIns = (state.deletedBuiltIns || []).filter((k) => k !== resolvedKey);
  writeRawState(facilityId, state);
  return { ok: true, memory: cloneEntry(saved), totalCount: state.entries.length };
}

export function deleteAssistantMemory(facilityId = 'default', memoryId) {
  const target = String(memoryId || '').trim();
  if (!target) {
    return { ok: false, error: 'memoryId is required.', totalCount: ensureSeededState(facilityId).entries.length };
  }
  const state = ensureSeededState(facilityId);
  const idx = state.entries.findIndex((e) => e.id === target || e.memoryKey === target);
  if (idx < 0) {
    return { ok: false, error: `Memory "${sanitizeMemoryText(target, 40)}" not found.`, totalCount: state.entries.length };
  }
  const [removed] = state.entries.splice(idx, 1);
  if (removed?.builtIn && removed?.memoryKey) {
    state.deletedBuiltIns = [...new Set([...(state.deletedBuiltIns || []), removed.memoryKey])];
  }
  writeRawState(facilityId, state);
  return { ok: true, removedId: removed.id, removedKey: removed.memoryKey, totalCount: state.entries.length };
}

export function resetAssistantMemoryDefaults(facilityId = 'default') {
  const state = readRawState(facilityId);
  const customEntries = state.entries.filter((e) => !e.builtIn);
  const nextEntries = [
    ...DEFAULT_SIS_EXTRACTION_PLAYBOOKS.map(cloneEntry),
    ...customEntries
  ].slice(0, MAX_MEMORY_ENTRIES);
  const nextState = {
    entries: nextEntries,
    deletedBuiltIns: []
  };
  writeRawState(facilityId, nextState);
  return { ok: true, memories: nextEntries.map(cloneEntry), totalCount: nextEntries.length };
}

export function buildAssistantMemoryContextBlock(
  facilityId = 'default',
  { query = '', maxChars = MAX_MEMORY_CONTEXT_CHARS } = {}
) {
  const all = getAssistantMemories(facilityId);
  if (!all.length) return '';

  const qTokens = String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 2);

  const ranked = all
    .map((m, idx) => {
      const hay = [m.title, m.notes, ...(m.steps || []), ...(m.tags || [])].join(' ').toLowerCase();
      let score = m.category === 'sis_extraction' ? 10 : 0;
      for (const tok of qTokens) {
        if (hay.includes(tok)) score += 3;
      }
      return { m, score, idx };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .map((x) => x.m);

  const header = '--- ASSISTANT SHA PERSISTENT MEMORY & SIS EXTRACTION PLAYBOOKS (ZERO-PHI) ---\nFollow these saved procedures whenever asked to extract, review, or verify SIS surgery data. Store newly taught workflows with save_assistant_memory.';
  const sections = [header];
  let len = header.length;

  for (const m of ranked) {
    const stepLines = (m.steps || []).map((s, i) => `  ${i + 1}. ${s}`).join('\n');
    const block = [
      `[${m.category}] ${m.title} (key: ${m.memoryKey})`,
      stepLines,
      m.notes ? `  Note: ${m.notes}` : ''
    ].filter(Boolean).join('\n');

    if (len + block.length + 2 > maxChars) break;
    sections.push(block);
    len += block.length + 2;
  }

  const holidayBlock = buildUsHolidayContextBlock(new Date().toISOString().slice(0, 10), { daysAhead: 60 });
  if (holidayBlock) {
    sections.push(holidayBlock);
  }

  return deidentifyTextForAI(sections.join('\n\n'));
}
