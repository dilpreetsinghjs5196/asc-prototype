import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Globe,
  Upload,
  ClipboardPaste,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  Database,
  Download,
  SlidersHorizontal,
  Lock
} from 'lucide-react';
import { db } from '../lib/supabase';
import { preferenceCardService } from '../lib/preferenceCardService';
import TermTooltip from './TermTooltip';
import {
  SIS_DATASETS,
  ALIGNMENT_STATUSES,
  parseSisCompleteRawPayload,
  decryptAscAnalystEncryptedPayload,
  computeSisStagingDiff,
  buildAlignmentAuditTable,
  commitApprovedSisSync
} from '../services/sisChromeExtractorService';
import './SisChromeExtractorPanel.css';
import { secureLegacyCsvExport } from '../utils/secureExport';

const STAGED_STORAGE_KEY = 'asc_sis_staged_payload';

const DEFAULT_SCOPES = {
  blocks: true,
  cases: true,
  preferenceCards: true,
  billingAndClearance: true,
  insuranceBilling: true,
  remittancePosting: true,
  patientStatements: true,
  balanceReconciliation: true,
  financialClearance: true
};

const BILLING_SUB_SCOPES = [
  { key: 'insuranceBilling', label: 'Insurance Billing', tip: 'Primary/secondary claim status, billed charges, and submission tracking.' },
  { key: 'remittancePosting', label: 'Remittance Posting (835)', tip: 'ERA 835 payer payments, remittance dates, and CARC adjustment codes.' },
  { key: 'patientStatements', label: 'Patient Statements', tip: 'Patient responsibility balances, copay payments, and statement dates.' },
  { key: 'balanceReconciliation', label: 'Balance Reconciliation', tip: 'Pending insurance AR vs. patient balance reconciliation.' },
  { key: 'financialClearance', label: 'Financial Clearance', tip: 'Pre-op H&P clearance, lab clearance, and prior authorization status.' }
];

const isRlsPermissionMessage = (msg) =>
  /42501|row-level security|permission denied|administrator/i.test(String(msg || ''));

const formatStagingMoney = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};

const formatDiffDisplayValue = (field, val) => {
  if (val === null || val === undefined || val === '') return '—';
  if (Array.isArray(val)) return val.length > 0 ? val.join(', ') : '—';
  if (typeof val === 'boolean') return val ? 'Cleared' : 'Pending';
  if (['billed_amount', 'insurance_paid', 'insurance_pending', 'patient_paid', 'patient_balance', 'expected_reimbursement', 'write_off', 'supplies_cost', 'implants_cost', 'medications_cost', 'tray_cost', 'actual_labor_cost', 'actual_room_cost'].includes(field)) {
    const formatted = formatStagingMoney(val);
    if (formatted) return formatted;
  }
  return String(val);
};

const extractRawMetaAndApplyScopes = (rawInput, activeScopes) => {
  let parsedJson = null;
  if (rawInput && typeof rawInput === 'object') {
    parsedJson = rawInput;
  } else if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsedJson = JSON.parse(trimmed);
      } catch {
        parsedJson = null;
      }
    }
  }

  const detectedTracker = parsedJson && !Array.isArray(parsedJson)
    ? (parsedJson.detectedTracker || (Array.isArray(parsedJson.tables) ? parsedJson.tables.find((t) => t?.detectedTracker)?.detectedTracker : null) || null)
    : null;
  const pagination = parsedJson && !Array.isArray(parsedJson) ? (parsedJson.pagination || null) : null;

  let normalized;
  if (parsedJson && !Array.isArray(parsedJson) && typeof parsedJson === 'object') {
    normalized = parseSisCompleteRawPayload({
      ...parsedJson,
      requestedScopes: activeScopes || parsedJson.requestedScopes
    });
  } else {
    const initial = parseSisCompleteRawPayload(rawInput);
    normalized = activeScopes
      ? parseSisCompleteRawPayload({ ...initial, requestedScopes: activeScopes })
      : initial;
  }

  return {
    normalized,
    meta: {
      detectedTracker: normalized.detectedTracker || detectedTracker || null,
      pagination,
      sourceUrl: normalized.sourceUrl,
      capturedAt: normalized.capturedAt
    }
  };
};

const DRY_RUN_SAMPLE = {
  sourceUrl: 'sis-complete://dry-run-preview',
  detectedTracker: 'INSURANCE_BILLING',
  pagination: {
    currentPage: 1,
    totalPages: 2,
    totalRecords: 24,
    hasNextPage: true
  },
  capturedAt: new Date().toISOString(),
  blocks: [
    {
      roomName: 'OR 2',
      ownerName: 'Dr. George Arcos',
      date: new Date().toISOString().slice(0, 10),
      startTime: '08:00',
      endTime: '14:00',
      specialty: 'ORTHOPEDICS'
    }
  ],
  cases: [
    {
      caseNumber: 'SIS-PREVIEW-904',
      date: new Date().toISOString().slice(0, 10),
      orRoom: 'OR 2',
      surgeonName: 'Thompson, Scott',
      procedureName: 'Right Shoulder Arthroscopy',
      cptCodes: ['29827'],
      specialty: 'Orthopedics',
      durationMinutes: 65,
      startTime: '08:15',
      status: 'Scheduled',
      expectedReimbursement: 4850,
      suppliesCost: 620,
      billedAmount: 9800,
      claimStatus: 'PARTIALLY_PAID',
      paymentStatus: 'PARTIAL',
      insurancePaid: 3650,
      insurancePending: 600,
      patientPaid: 400,
      patientBalance: 200,
      remittanceDate: new Date().toISOString().slice(0, 10),
      carcCodes: ['CO-45', 'PR-2'],
      statementDate: new Date().toISOString().slice(0, 10),
      hpCleared: true,
      labsCleared: true
    }
  ],
  preferenceCards: [
    {
      surgeonName: 'Thompson, Scott',
      procedureName: 'Right Shoulder Arthroscopy',
      cptCode: '29827',
      itemName: 'Arthroscopic Shaver Blade 4.5mm',
      category: 'STERILE_DISPOSABLE',
      sku: 'SIS-SHV-45',
      quantity: 2,
      unitCost: 145,
      stagingBehavior: 'OPEN'
    }
  ],
  billingAndClearance: [
    {
      caseNumber: 'SIS-PREVIEW-904',
      date: new Date().toISOString().slice(0, 10),
      surgeonName: 'Thompson, Scott',
      payerName: 'Blue Cross PPO',
      priorAuthStatus: 'APPROVED',
      hpCleared: true,
      labsCleared: true,
      billedAmount: 9800,
      expectedReimbursement: 4850,
      suppliesCost: 620,
      implantsCost: 0,
      claimStatus: 'PARTIALLY_PAID',
      paymentStatus: 'PARTIAL',
      insurancePaid: 3650,
      insurancePending: 600,
      patientPaid: 400,
      patientBalance: 200,
      remittanceDate: new Date().toISOString().slice(0, 10),
      carcCodes: ['CO-45', 'PR-2'],
      statementDate: new Date().toISOString().slice(0, 10)
    }
  ]
};

export default function SisChromeExtractorPanel({ facilityId, onSyncCommitted }) {
  const [extensionOnline, setExtensionOnline] = useState(false);
  const [rawText, setRawText] = useState('');
  const [lastRawInput, setLastRawInput] = useState(null);
  const [requestedScopes, setRequestedScopes] = useState(DEFAULT_SCOPES);
  const [extractedPayload, setExtractedPayload] = useState(null);
  const [payloadMeta, setPayloadMeta] = useState({ detectedTracker: null, pagination: null, sourceUrl: '', capturedAt: '' });
  const [existingData, setExistingData] = useState({
    orBlockDefinitions: [],
    orBlockSchedule: [],
    surgeries: [],
    operatingRooms: [],
    surgeons: [],
    patients: [],
    payers: []
  });
  const [activeDatasetTab, setActiveDatasetTab] = useState(SIS_DATASETS.CASES);
  const [alignmentFilter, setAlignmentFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isLoadingContext, setIsLoadingContext] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitReceipt, setCommitReceipt] = useState(null);
  const [panelError, setPanelError] = useState('');
  const [pendingEncryptedEnvelope, setPendingEncryptedEnvelope] = useState(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [isDecrypting, setIsDecrypting] = useState(false);
  const fileInputRef = useRef(null);
  const requestedScopesRef = useRef(requestedScopes);

  useEffect(() => {
    requestedScopesRef.current = requestedScopes;
  }, [requestedScopes]);

  const loadExistingFacilityContext = useCallback(async () => {
    setIsLoadingContext(true);
    try {
      const targetFac = facilityId || db.getActiveFacility()?.id;
      const [defs, sched, surg, rooms, surgeons, patients, payers] = await Promise.all([
        db.getORBlockDefinitions(targetFac).catch(() => []),
        db.getORBlockSchedule(targetFac).catch(() => []),
        db.getSurgeries(targetFac).catch(() => []),
        db.getOperatingRooms(targetFac).catch(() => []),
        db.getSurgeons(targetFac).catch(() => []),
        db.getPatients(targetFac).catch(() => []),
        db.getPayers(targetFac).catch(() => [])
      ]);
      setExistingData({
        orBlockDefinitions: defs || [],
        orBlockSchedule: sched || [],
        surgeries: surg || [],
        operatingRooms: rooms || [],
        surgeons: surgeons || [],
        patients: patients || [],
        payers: payers || []
      });
    } finally {
      setIsLoadingContext(false);
    }
  }, [facilityId]);

  const ingestPayload = useCallback((rawInput, scopesOverride = null) => {
    setPanelError('');
    setCommitReceipt(null);
    const activeScopes = scopesOverride || requestedScopesRef.current;
    const { normalized, meta } = extractRawMetaAndApplyScopes(rawInput, activeScopes);
    if (normalized.isEncryptedV1 && normalized.encryptedEnvelope) {
      setPendingEncryptedEnvelope(normalized.encryptedEnvelope);
      setDecryptPassphrase('');
      return;
    }
    setPendingEncryptedEnvelope(null);
    const total =
      normalized.blocks.length +
      normalized.cases.length +
      normalized.preferenceCards.length +
      normalized.billingAndClearance.length;
    if (total === 0) {
      setPanelError('Could not detect block schedules, cases, preference cards, or billing rows matching the selected SIS scopes in that payload.');
      return;
    }
    setLastRawInput(rawInput);
    setPayloadMeta(meta);
    setExtractedPayload(normalized);
    setAlignmentFilter('ALL');
    if (normalized.cases.length > 0) setActiveDatasetTab(SIS_DATASETS.CASES);
    else if (normalized.blocks.length > 0) setActiveDatasetTab(SIS_DATASETS.BLOCKS);
    else if (normalized.preferenceCards.length > 0) setActiveDatasetTab(SIS_DATASETS.PREFERENCE_CARDS);
    else setActiveDatasetTab(SIS_DATASETS.BILLING);
  }, []);

  const handleDecryptEnvelope = async (e) => {
    e?.preventDefault();
    if (!pendingEncryptedEnvelope) return;
    setIsDecrypting(true);
    setPanelError('');
    try {
      const decryptedObj = await decryptAscAnalystEncryptedPayload(pendingEncryptedEnvelope, decryptPassphrase);
      setDecryptPassphrase('');
      setPendingEncryptedEnvelope(null);
      ingestPayload(decryptedObj);
    } catch (err) {
      setPanelError(`Decryption failed: ${err?.message || 'Verify the >=16 character passphrase used in ASCANALYST v6.5.'}`);
    } finally {
      setIsDecrypting(false);
    }
  };

  const handleToggleScope = (scopeKey) => {
    setRequestedScopes((prev) => {
      let next;
      if (scopeKey === 'billingAndClearance') {
        const nextVal = !prev.billingAndClearance;
        next = {
          ...prev,
          billingAndClearance: nextVal,
          insuranceBilling: nextVal,
          remittancePosting: nextVal,
          patientStatements: nextVal,
          balanceReconciliation: nextVal,
          financialClearance: nextVal
        };
      } else if (BILLING_SUB_SCOPES.some((s) => s.key === scopeKey)) {
        const updated = { ...prev, [scopeKey]: !prev[scopeKey] };
        const anySubTrue = BILLING_SUB_SCOPES.some((s) => updated[s.key]);
        next = { ...updated, billingAndClearance: anySubTrue };
      } else {
        next = { ...prev, [scopeKey]: !prev[scopeKey] };
      }

      if (lastRawInput) {
        setTimeout(() => ingestPayload(lastRawInput, next), 0);
      }
      return next;
    });
  };

  useEffect(() => {
    loadExistingFacilityContext();

    try {
      const cached = window.sessionStorage.getItem(STAGED_STORAGE_KEY);
      if (cached) {
        ingestPayload(cached);
        setExtensionOnline(true);
      }
    } catch {
      // Ignore storage access errors
    }

    const handleMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'ASC_SIS_EXTENSION_PONG') {
        setExtensionOnline(true);
      }
      if (event.data?.type === 'ASC_SIS_EXTENSION_PAYLOAD' && event.data.payload) {
        setExtensionOnline(true);
        const incomingScopes = event.data.payload?.requestedScopes;
        if (incomingScopes && typeof incomingScopes === 'object') {
          setRequestedScopes((prev) => ({ ...prev, ...incomingScopes }));
          ingestPayload(event.data.payload, { ...requestedScopesRef.current, ...incomingScopes });
        } else {
          ingestPayload(event.data.payload);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    window.postMessage(
      { type: 'ASC_SIS_EXTENSION_PING', requestedScopes: requestedScopesRef.current },
      window.location.origin
    );
    return () => window.removeEventListener('message', handleMessage);
  }, [loadExistingFacilityContext, ingestPayload]);

  const stagedDiff = useMemo(() => {
    if (!extractedPayload) return null;
    return computeSisStagingDiff(extractedPayload, existingData);
  }, [extractedPayload, existingData]);

  useEffect(() => {
    if (!stagedDiff) {
      setSelectedIds(new Set());
      return;
    }
    const defaults = new Set();
    [
      ...(stagedDiff.blocks || []),
      ...(stagedDiff.cases || []),
      ...(stagedDiff.preferenceCards || []),
      ...(stagedDiff.billingAndClearance || [])
    ].forEach((row) => {
      if (row.selected) defaults.add(row.stagingId);
    });
    setSelectedIds(defaults);
  }, [stagedDiff]);

  const toggleRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectSafe = () => {
    if (!stagedDiff) return;
    const safe = new Set();
    [
      ...(stagedDiff.blocks || []),
      ...(stagedDiff.cases || []),
      ...(stagedDiff.preferenceCards || []),
      ...(stagedDiff.billingAndClearance || [])
    ].forEach((row) => {
      if (row.status === 'NEW' || row.status === 'UPDATE') safe.add(row.stagingId);
    });
    setSelectedIds(safe);
  };

  const handlePasteClipboard = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      setRawText(txt);
      ingestPayload(txt);
    } catch {
      if (rawText.trim()) {
        ingestPayload(rawText);
      } else {
        setPanelError('Clipboard read blocked — paste your SIS table, CSV, or JSON directly into the box below and click Parse.');
      }
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setRawText(content.slice(0, 4000));
      ingestPayload(content);
    };
    reader.readAsText(file);
  };

  const handleExportAuditCsv = () => {
    if (!stagedDiff) return;
    const { headers, rows } = buildAlignmentAuditTable(stagedDiff);
    // Field diffs can contain any changed SIS field (including patient identifiers): treated as PHI.
    secureLegacyCsvExport({
      fileName: `sis-case-alignment-audit-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows,
      tableName: 'sis_case_alignment_audit',
      phiHeaders: ['Field Diffs'],
    });
  };

  const handleApproveSync = async () => {
    if (!stagedDiff || selectedIds.size === 0) return;
    setIsCommitting(true);
    setPanelError('');
    try {
      const targetFac = facilityId || db.getActiveFacility()?.id;
      const receipt = await commitApprovedSisSync({
        stagedDiff,
        selectedIds,
        db,
        facilityId: targetFac,
        preferenceCardService
      });
      setCommitReceipt(receipt);
      if (receipt.errors?.length > 0) {
        const hasRlsErr = receipt.errors.some(isRlsPermissionMessage);
        setPanelError(
          hasRlsErr
            ? 'Permission denied (RLS 42501): Syncing billing/payment or case updates requires an administrator or billing role for this facility.'
            : `Some staged rows encountered sync errors: ${receipt.errors.join(' | ')}`
        );
      } else {
        try {
          window.sessionStorage.removeItem(STAGED_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      if (receipt.inserted > 0 || receipt.updated > 0) {
        await loadExistingFacilityContext();
        onSyncCommitted?.(receipt);
      }
    } catch (err) {
      const msg = err?.message || 'Commit failed while syncing to Supabase.';
      setPanelError(
        err?.code === '42501' || isRlsPermissionMessage(msg)
          ? 'Permission denied (RLS 42501): Syncing billing/payment or case updates requires an administrator or billing role for this facility.'
          : msg
      );
    } finally {
      setIsCommitting(false);
    }
  };

  const currentRows = useMemo(() => {
    if (!stagedDiff) return [];
    if (activeDatasetTab === SIS_DATASETS.CASES) {
      const combined = [
        ...(stagedDiff.cases || []),
        ...(stagedDiff.missingInSis || [])
      ];
      if (alignmentFilter === 'ALL') return combined;
      if (alignmentFilter === 'NEEDS_ALIGNMENT') {
        return combined.filter((r) => r.alignmentStatus !== ALIGNMENT_STATUSES.ALIGNED);
      }
      return combined.filter((r) => r.alignmentStatus === alignmentFilter);
    }
    return stagedDiff[activeDatasetTab] || [];
  }, [stagedDiff, activeDatasetTab, alignmentFilter]);

  const alignSum = stagedDiff?.alignmentSummary || {
    alignedCount: 0,
    mismatchCount: 0,
    missingCompletenessCount: 0,
    missingInAscCount: 0,
    missingInSisCount: 0,
    alignedPct: 0,
    dateWindow: null
  };

  return (
    <div className="sce-panel">
      {/* Bridge Status & Controls */}
      <div className="sce-bridge-bar">
        <div className="sce-bridge-info">
          <h3>
            <Globe size={18} className="text-teal" />
            <span>SIS Complete Live Chrome Extractor &amp; Case Alignment Bridge</span>
            <span className={`sce-status-pill ${extensionOnline ? 'sce-pill-online' : 'sce-pill-standby'}`}>
              {extensionOnline ? 'Extension Bridge Connected' : 'Live DB Reconciliation Ready'}
            </span>
          </h3>
          <p>
            Compares live SIS Complete Schedule Grid, Blocks, Preference Cards, and Billing against your ASC database across 29 clinical/cost/timestamp fields (read-only audit until approved; 0 existing cases deleted).
          </p>
        </div>

        <div className="sce-bridge-actions">
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={() => window.postMessage({ type: 'ASC_SIS_EXTENSION_PING', requestedScopes }, window.location.origin)}
          >
            <RefreshCw size={14} />
            <span>Ping Extension</span>
          </button>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={() => window.postMessage({ type: 'ASC_SIS_REQUEST_EXTRACTION', requestedScopes }, window.location.origin)}
            title="Send active scope filter to the Chrome Extension for live SIS extraction"
          >
            <Globe size={14} />
            <span>Trigger Live Scan</span>
          </button>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={loadExistingFacilityContext}
            disabled={isLoadingContext}
          >
            <Database size={14} />
            <span>{isLoadingContext ? 'Refreshing DB...' : 'Refresh Existing DB'}</span>
          </button>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={() => ingestPayload(DRY_RUN_SAMPLE)}
          >
            <span>Preview Diff Format (Dry-Run)</span>
          </button>
        </div>
      </div>

      {/* SIS Extraction & Billing/Payment Scopes */}
      <div className="sce-card">
        <h4 className="sce-card-title">
          <SlidersHorizontal size={15} className="text-teal" />
          <span>Extraction Scopes &amp; SIS Billing / Payment Trackers</span>
        </h4>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 18px', alignItems: 'center', fontSize: '0.8rem' }}>
          {[
            { key: 'cases', label: 'Surgical Cases' },
            { key: 'blocks', label: 'OR Block Schedules' },
            { key: 'preferenceCards', label: 'Preference Cards' },
            { key: 'billingAndClearance', label: 'All Billing & Clearance Trackers' }
          ].map((scope) => (
            <label key={scope.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600, color: 'var(--text-primary, #0f172a)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(requestedScopes[scope.key])}
                onChange={() => handleToggleScope(scope.key)}
              />
              <span>{scope.label}</span>
            </label>
          ))}
        </div>
        <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center', fontSize: '0.78rem' }}>
          <span style={{ fontWeight: 700, color: '#475569', textTransform: 'uppercase', fontSize: '0.7rem', letterSpacing: '0.04em' }}>
            Billing Trackers:
          </span>
          {BILLING_SUB_SCOPES.map((sub) => (
            <label key={sub.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--text-secondary, #334155)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(requestedScopes[sub.key])}
                onChange={() => handleToggleScope(sub.key)}
              />
              <TermTooltip term={sub.label} definition={sub.tip}>
                <span>{sub.label}</span>
              </TermTooltip>
            </label>
          ))}
        </div>
      </div>

      {/* Ingest Controls + 30-Second Install Guide */}
      <div className="sce-ingest-grid">
        <div className="sce-card">
          <h4 className="sce-card-title">
            <ClipboardPaste size={15} className="text-teal" />
            <span>Paste SIS Schedule Table / CSV / Extension JSON or Upload Export</span>
          </h4>
          <textarea
            className="sce-textarea"
            placeholder="Scan your open e05.siscomplete.cloud tab with the Chrome Extension, OR paste a SIS export table/CSV/JSON here for read-only alignment checking..."
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />
          <div className="sce-input-actions">
            <button type="button" className="sis-btn-primary" onClick={handlePasteClipboard}>
              <ClipboardPaste size={14} />
              <span>Paste Clipboard &amp; Check Alignment</span>
            </button>
            <button
              type="button"
              className="sis-btn-secondary"
              disabled={!rawText.trim()}
              onClick={() => ingestPayload(rawText)}
            >
              <span>Check Input Alignment</span>
            </button>
            <button
              type="button"
              className="sis-btn-secondary"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} />
              <span>Upload .json / .csv / .html</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,.tsv,.html,.htm,.txt"
              style={{ display: 'none' }}
              onChange={handleFileUpload}
            />
          </div>
        </div>

        <div className="sce-card">
          <h4 className="sce-card-title">
            <ShieldCheck size={15} className="text-emerald" />
            <span>Companion Chrome Extensions (Live Bridge &amp; v6.5 Desktop Hotfix)</span>
          </h4>
          <ol className="sce-setup-steps">
            <li>For one-click localhost live push, load <span className="sce-code-path">chrome-extension/</span> via <span className="sce-code-path">chrome://extensions</span> (Developer mode).</li>
            <li>Using your existing <strong>ASCANALYST v6.5 Desktop Hotfix</strong> (<span className="sce-code-path">ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix</span>)? Export a Case Ledger CSV, <span className="sce-code-path">6.0-batch</span> JSON, or <span className="sce-code-path">.encrypted.json</span> bundle and drop/upload it here.</li>
            <li>Every extracted case, billing status, insurance payment, and patient balance stages read-only for approval before updating Supabase.</li>
          </ol>
        </div>
      </div>

      {pendingEncryptedEnvelope && (
        <form
          onSubmit={handleDecryptEnvelope}
          style={{
            marginBottom: '12px',
            padding: '12px 14px',
            borderRadius: '10px',
            border: '1px solid #0284c7',
            background: 'rgba(2, 132, 199, 0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap'
          }}
        >
          <Lock size={16} style={{ color: '#0284c7' }} />
          <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Encrypted v6.5 Bundle Detected (`ASCANALYST_ENCRYPTED_V1` · PBKDF2-SHA256):
          </div>
          <input
            type="password"
            value={decryptPassphrase}
            onChange={(e) => setDecryptPassphrase(e.target.value)}
            placeholder="Enter export passphrase (min 16 chars)..."
            minLength={16}
            required
            style={{
              flex: '1 1 240px',
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-card)',
              color: 'var(--text-primary)',
              fontSize: '0.82rem'
            }}
          />
          <button type="submit" className="sis-btn-primary" disabled={isDecrypting || decryptPassphrase.length < 16}>
            {isDecrypting ? 'Decrypting...' : 'Decrypt & Stage Batch'}
          </button>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={() => { setPendingEncryptedEnvelope(null); setDecryptPassphrase(''); }}
          >
            Cancel
          </button>
        </form>
      )}

      {panelError && (
        <div className="sis-banner sis-banner-error">
          <div className="sis-banner-content">
            <AlertTriangle size={16} />
            <span>{panelError}</span>
          </div>
        </div>
      )}

      {commitReceipt && (
        <div className="sce-commit-receipt">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
            <CheckCircle2 size={16} />
            <span>
              Non-Destructive Sync Committed: {commitReceipt.inserted} inserted, {commitReceipt.updated} updated, {commitReceipt.skipped} skipped (0 cases deleted)
            </span>
          </div>
          <div>Provenance Seal: <code>{commitReceipt.provenanceSeal}</code></div>
          {commitReceipt.errors?.length > 0 && (
            <div style={{ color: '#92400e' }}>Warnings: {commitReceipt.errors.join(' | ')}</div>
          )}
        </div>
      )}

      {/* Bidirectional Case-Log Alignment Scorecard & Staging Diff */}
      {stagedDiff && (() => {
        const pg = payloadMeta.pagination;
        const hasMorePages = Boolean(
          pg?.hasNextPage ||
          (pg?.currentPage && pg?.totalPages && Number(pg.currentPage) < Number(pg.totalPages))
        );
        return (
        <>
          {(payloadMeta.detectedTracker || pg) && (
            <div className="sce-alignment-bar">
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                {payloadMeta.detectedTracker && (
                  <span className="sce-badge-status sce-status-MISSING_IN_ASC">
                    <TermTooltip
                      term="Detected SIS Tracker"
                      definition="SIS Complete view or billing tracker automatically identified from DOM headers and URL context."
                    >
                      Tracker: {String(payloadMeta.detectedTracker).replace(/_/g, ' ')}
                    </TermTooltip>
                  </span>
                )}
                {pg && (
                  <span className="sce-badge-status sce-status-UPDATE">
                    {pg.currentPage && pg.totalPages
                      ? `Page ${pg.currentPage} of ${pg.totalPages}`
                      : (pg.summary || `Page ${pg.currentPage || 1}`)}
                    {pg.totalRecords != null ? ` (${pg.totalRecords} total records)` : ''}
                  </span>
                )}
              </div>
              {payloadMeta.capturedAt && (
                <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                  Captured: {new Date(payloadMeta.capturedAt).toLocaleString()}
                </span>
              )}
            </div>
          )}

          {hasMorePages && (
            <div className="sis-banner" style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', borderRadius: '8px', padding: '10px 14px' }}>
              <div className="sis-banner-content" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', fontWeight: 600 }}>
                <AlertTriangle size={16} />
                <span>
                  More pages exist in SIS Complete ({pg?.currentPage && pg?.totalPages ? `Page ${pg.currentPage} of ${pg.totalPages}` : 'Next page available'}). Navigate to the remaining page(s) in SIS and re-scan so no cases or billing rows are missed.
                </span>
              </div>
            </div>
          )}

          <div className="sce-diff-summary">
            <div className="sce-sum-box">
              <div className="sce-sum-val" style={{ color: '#0d9488' }}>{alignSum.alignedPct}%</div>
              <div className="sce-sum-lbl">Case Alignment ({alignSum.alignedCount} Aligned)</div>
            </div>
            <div className="sce-sum-box">
              <div className="sce-sum-val" style={{ color: '#2563eb' }}>{alignSum.mismatchCount}</div>
              <div className="sce-sum-lbl">Field Mismatches</div>
            </div>
            <div className="sce-sum-box">
              <div className="sce-sum-val" style={{ color: '#d97706' }}>{alignSum.missingCompletenessCount}</div>
              <div className="sce-sum-lbl">Missing Costs / Times</div>
            </div>
            <div className="sce-sum-box">
              <div className="sce-sum-val" style={{ color: '#059669' }}>{alignSum.missingInAscCount}</div>
              <div className="sce-sum-lbl">New in SIS (Missing ASC)</div>
            </div>
            <div className="sce-sum-box">
              <div className="sce-sum-val" style={{ color: '#dc2626' }}>{alignSum.missingInSisCount}</div>
              <div className="sce-sum-lbl">In ASC Only (Missing SIS)</div>
            </div>
          </div>

          <div className="sce-dataset-tabs">
            <div className="sce-tab-group">
              <button
                type="button"
                className={`sce-tab-pill ${activeDatasetTab === SIS_DATASETS.CASES ? 'active' : ''}`}
                onClick={() => setActiveDatasetTab(SIS_DATASETS.CASES)}
              >
                Surgical Cases ({(stagedDiff.cases?.length || 0) + (stagedDiff.missingInSis?.length || 0)})
              </button>
              <button
                type="button"
                className={`sce-tab-pill ${activeDatasetTab === SIS_DATASETS.BLOCKS ? 'active' : ''}`}
                onClick={() => setActiveDatasetTab(SIS_DATASETS.BLOCKS)}
              >
                OR Block Schedules ({stagedDiff.summary.byDataset.blocks})
              </button>
              <button
                type="button"
                className={`sce-tab-pill ${activeDatasetTab === SIS_DATASETS.PREFERENCE_CARDS ? 'active' : ''}`}
                onClick={() => setActiveDatasetTab(SIS_DATASETS.PREFERENCE_CARDS)}
              >
                Preference Cards ({stagedDiff.summary.byDataset.preferenceCards})
              </button>
              <button
                type="button"
                className={`sce-tab-pill ${activeDatasetTab === SIS_DATASETS.BILLING ? 'active' : ''}`}
                onClick={() => setActiveDatasetTab(SIS_DATASETS.BILLING)}
              >
                Standalone Billing ({stagedDiff.summary.byDataset.billingAndClearance})
              </button>
            </div>

            <div className="sce-bridge-actions">
              <button type="button" className="sis-btn-secondary" onClick={handleExportAuditCsv}>
                <Download size={14} />
                <span>Export Audit CSV</span>
              </button>
              <button type="button" className="sis-btn-secondary" onClick={handleSelectSafe}>
                Select Safe Inserts/Updates
              </button>
              <button type="button" className="sis-btn-secondary" onClick={() => setSelectedIds(new Set())}>
                Clear
              </button>
              <button
                type="button"
                className="sis-btn-primary"
                disabled={selectedIds.size === 0 || isCommitting}
                onClick={handleApproveSync}
                title="Read-only inspection until you explicitly approve writing selected diffs to DB"
              >
                <CheckCircle2 size={14} />
                <span>{isCommitting ? 'Syncing...' : `Approve & Sync Selected (${selectedIds.size})`}</span>
              </button>
            </div>
          </div>

          {activeDatasetTab === SIS_DATASETS.CASES && (
            <div className="sce-alignment-bar">
              <div className="sce-tab-group">
                {[
                  { key: 'ALL', label: 'All Cases' },
                  { key: 'NEEDS_ALIGNMENT', label: 'Needs Alignment' },
                  { key: ALIGNMENT_STATUSES.FIELD_MISMATCH, label: 'Field Mismatch' },
                  { key: ALIGNMENT_STATUSES.MISSING_COSTS_OR_TIMESTAMPS, label: 'Missing Costs/Times' },
                  { key: ALIGNMENT_STATUSES.MISSING_IN_ASC, label: 'Missing in ASC' },
                  { key: ALIGNMENT_STATUSES.MISSING_IN_SIS, label: 'Missing in SIS' },
                  { key: ALIGNMENT_STATUSES.ALIGNED, label: 'Aligned' }
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className={`sce-tab-pill ${alignmentFilter === f.key ? 'active' : ''}`}
                    onClick={() => setAlignmentFilter(f.key)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {alignSum.dateWindow?.minDate && (
                <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                  Date Window: {alignSum.dateWindow.minDate} to {alignSum.dateWindow.maxDate}
                </span>
              )}
            </div>
          )}

          <div className="sce-table-wrap">
            <table className="sce-table">
              <thead>
                <tr>
                  <th style={{ width: '42px' }}>Sync</th>
                  <th>Alignment / Diff Status</th>
                  <th>Summary</th>
                  <th>Room / Surgeon / Date</th>
                  <th>Field Alignment &amp; Completeness Gaps</th>
                </tr>
              </thead>
              <tbody>
                {currentRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: '#64748b', padding: '24px' }}>
                      No records match this dataset or alignment filter.
                    </td>
                  </tr>
                ) : currentRows.map((row) => {
                  const r = row.raw || {};
                  const statusKey = row.alignmentStatus || row.status;
                  const isMissingInSis = statusKey === ALIGNMENT_STATUSES.MISSING_IN_SIS;

                  const title = activeDatasetTab === SIS_DATASETS.BLOCKS
                    ? `${r.ownerName} (${r.startTime || '—'} - ${r.endTime || '—'})`
                    : activeDatasetTab === SIS_DATASETS.CASES
                      ? `${r.caseNumber || 'Case'} — ${r.procedureName || r.specialty || 'Procedure'}`
                      : activeDatasetTab === SIS_DATASETS.PREFERENCE_CARDS
                        ? `${r.itemName} (Qty ${r.quantity})`
                        : `${r.caseNumber || r.patientName || 'Encounter'} — ${r.payerName || 'Payer'}`;

                  const meta = activeDatasetTab === SIS_DATASETS.BLOCKS
                    ? `${r.roomName} • ${r.date || r.recurrence}`
                    : activeDatasetTab === SIS_DATASETS.CASES
                      ? `${r.orRoom || '—'} • ${r.surgeonName || '—'} • ${r.date || '—'}${r.durationMinutes ? ` (${r.durationMinutes}m)` : ''}`
                      : activeDatasetTab === SIS_DATASETS.PREFERENCE_CARDS
                        ? `${r.surgeonName} • CPT ${r.cptCode || '—'} • ${r.stagingBehavior} ($${r.unitCost})`
                        : `Auth: ${r.priorAuthStatus || '—'} • Reimb ${formatStagingMoney(r.expectedReimbursement) || '$0'} • Supplies ${formatStagingMoney(r.suppliesCost) || '$0'}`;

                  const migration174Badges = (activeDatasetTab === SIS_DATASETS.CASES || activeDatasetTab === SIS_DATASETS.BILLING)
                    ? [
                        r.claimStatus ? { label: 'Claim', val: r.claimStatus, tip: 'Claim Lifecycle Status (Migration 174)' } : null,
                        r.paymentStatus ? { label: 'Pay', val: r.paymentStatus, tip: 'Payment Settlement Status (Migration 174)' } : null,
                        r.billedAmount != null ? { label: 'Billed', val: formatStagingMoney(r.billedAmount) } : null,
                        r.insurancePaid != null ? { label: 'Ins Paid', val: formatStagingMoney(r.insurancePaid) } : null,
                        r.insurancePending != null ? { label: 'Ins Pend', val: formatStagingMoney(r.insurancePending), tip: 'Pending Insurance Receivable' } : null,
                        r.patientPaid != null ? { label: 'Pat Paid', val: formatStagingMoney(r.patientPaid) } : null,
                        r.patientBalance != null ? { label: 'Pat Bal', val: formatStagingMoney(r.patientBalance), tip: 'Patient Responsibility Balance' } : null,
                        r.remittanceDate ? { label: 'Remit', val: r.remittanceDate, tip: 'ERA 835 Remittance Date' } : null,
                        Array.isArray(r.carcCodes) && r.carcCodes.length > 0 ? { label: 'CARC', val: r.carcCodes.join(', '), tip: 'Claim Adjustment Reason Codes' } : null,
                        r.statementDate ? { label: 'Stmt', val: r.statementDate } : null,
                        r.hpCleared != null ? { label: 'H&P', val: r.hpCleared ? 'Cleared' : 'Pending' } : null,
                        r.labsCleared != null ? { label: 'Labs', val: r.labsCleared ? 'Cleared' : 'Pending' } : null
                      ].filter(Boolean)
                    : [];

                  return (
                    <tr key={row.stagingId}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={isMissingInSis}
                          checked={selectedIds.has(row.stagingId)}
                          onChange={() => toggleRow(row.stagingId)}
                          aria-label={`Select ${title}`}
                        />
                      </td>
                      <td>
                        <span className={`sce-badge-status sce-status-${statusKey}`}>
                          {String(statusKey).replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{title}</td>
                      <td>
                        <div>{meta}</div>
                        {migration174Badges.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '5px' }}>
                            {migration174Badges.map((b, bIdx) => (
                              <span
                                key={bIdx}
                                style={{
                                  fontSize: '0.68rem',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: '#f1f5f9',
                                  color: '#334155',
                                  border: '1px solid #cbd5e1',
                                  fontWeight: 600
                                }}
                              >
                                {b.tip ? (
                                  <TermTooltip term={b.label} definition={b.tip}>
                                    <span>{b.label}: {b.val}</span>
                                  </TermTooltip>
                                ) : (
                                  <span>{b.label}: {b.val}</span>
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        {row.diffs && row.diffs.length > 0 ? (
                          row.diffs.map((d, idx) => (
                            <span key={idx} className="sce-diff-chip">
                              <strong>{d.field}:</strong>
                              <span className="sce-diff-old">{formatDiffDisplayValue(d.field, d.oldVal)}</span>
                              <span>→</span>
                              <span className="sce-diff-new">{formatDiffDisplayValue(d.field, d.newVal)}</span>
                            </span>
                          ))
                        ) : (
                          <span style={{ color: '#64748b' }}>
                            {isMissingInSis
                              ? 'Exists in ASC DB within date window; not present in SIS scan (never auto-deleted)'
                              : statusKey === ALIGNMENT_STATUSES.MISSING_IN_ASC || statusKey === 'NEW'
                                ? 'Not in ASC DB — ready for clean insert'
                                : 'Core SIS fields match ASC DB'}
                          </span>
                        )}
                        {Array.isArray(row.completenessGaps) && row.completenessGaps.length > 0 && (
                          <div className="sce-gap-list">
                            {row.completenessGaps.map((gap, gIdx) => (
                              <span key={gIdx} className="sce-gap-pill">Missing: {gap}</span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
        );
      })()}
    </div>
  );
}
