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
import './SisIntegrationView.css';
import {
  SIS_DATASETS,
  ALIGNMENT_STATUSES,
  parseSisCompleteRawPayload,
  decryptAscAnalystEncryptedPayload,
  computeSisStagingDiff,
  extractStagingExceptions,
  runAutoMatchOnStagedPayload,
  setSisFacilityTimeZone,
  buildDatasetAuditTable,
  commitApprovedSisSync
} from '../services/sisChromeExtractorService';
import {
  listCloudStagedBatches,
  getCloudStagedBatch,
  recordCloudBatchReconciliation,
  resolveStagingException,
  recordManualSisSyncBatch
} from '../services/sisStagingService';
import {
  pingSisLiveBridge,
  requestSisVisualInspection,
  requestSisDateExtract,
  requestSisBlockScheduleExtract,
  normalizeSisBlockDateRange,
  stageSisBlocksForCalendar,
  requestSisTrackerCapture,
  VALID_SIS_TRACKERS
} from '../services/sisLiveAgentBridge';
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

export default function SisChromeExtractorPanel({ facilityId, activeFacility = null, onSyncCommitted }) {
  const [extensionOnline, setExtensionOnline] = useState(false);
  const [bridgeInfo, setBridgeInfo] = useState({
    version: null,
    bound: false,
    facility: null,
    tabConnected: false,
    gridIso: null,
    localAgentConnected: false
  });
  const [liveDate, setLiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [liveTracker, setLiveTracker] = useState('financial_clearance');
  const [liveActionBusy, setLiveActionBusy] = useState(null);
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
  const [panelNotice, setPanelNotice] = useState('');
  const [pendingEncryptedEnvelope, setPendingEncryptedEnvelope] = useState(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [cloudBatches, setCloudBatches] = useState([]);
  const [isLoadingCloudBatches, setIsLoadingCloudBatches] = useState(false);
  const [cloudMigrationPending, setCloudMigrationPending] = useState(false);
  const [activeCloudBatch, setActiveCloudBatch] = useState(null);
  const [loadingCloudBatchId, setLoadingCloudBatchId] = useState(null);
  const [localExceptionOverrides, setLocalExceptionOverrides] = useState({});
  const [resolvingExceptionKey, setResolvingExceptionKey] = useState(null);
  const fileInputRef = useRef(null);
  const requestedScopesRef = useRef(requestedScopes);
  const skipNextAutoSelectRef = useRef(false);

  useEffect(() => {
    const tz =
      (typeof activeFacility === 'object' ? activeFacility?.timezone : null) ||
      db.getActiveFacility()?.timezone ||
      'America/New_York';
    setSisFacilityTimeZone(tz);
  }, [activeFacility, facilityId]);

  const loadCloudQueue = useCallback(async () => {
    const targetFac = facilityId || db.getActiveFacility()?.id;
    if (!targetFac) return;
    setIsLoadingCloudBatches(true);
    try {
      const res = await listCloudStagedBatches(targetFac, { limit: 25 });
      if (res.migrationPending) {
        setCloudMigrationPending(true);
        setCloudBatches([]);
      } else {
        setCloudMigrationPending(false);
        setCloudBatches(res.data || []);
      }
    } finally {
      setIsLoadingCloudBatches(false);
    }
  }, [facilityId]);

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

  const ingestPayload = useCallback((rawInput, scopesOverride = null, cloudBatchMeta = null) => {
    setPanelError('');
    setPanelNotice('');
    setCommitReceipt(null);
    if (!cloudBatchMeta) {
      setActiveCloudBatch(null);
    }
    setLocalExceptionOverrides({});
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

  const handleLoadCloudBatch = useCallback(async (batchId) => {
    const targetFac = facilityId || db.getActiveFacility()?.id;
    if (!targetFac || !batchId) return;
    setLoadingCloudBatchId(batchId);
    setPanelError('');
    setPanelNotice('');
    try {
      const res = await getCloudStagedBatch(targetFac, batchId);
      if (!res.ok || !res.data) {
        setPanelError(res.error || `Unable to load staged batch ${batchId}.`);
        return;
      }
      const batch = res.data;
      const autoMatch = runAutoMatchOnStagedPayload(batch.payload, existingData, requestedScopesRef.current);
      const reconRes = await recordCloudBatchReconciliation(targetFac, batchId, {
        reviewStatus: batch.review_status === 'COMMITTED' || batch.review_status === 'COMMITTED_WITH_EXCEPTIONS'
          ? batch.review_status
          : 'MATCHED',
        matchSummary: autoMatch.summary,
        exceptions: autoMatch.exceptions
      });
      const refreshed = reconRes.ok ? await getCloudStagedBatch(targetFac, batchId) : null;
      const latestBatch = refreshed?.ok && refreshed.data ? refreshed.data : batch;
      setActiveCloudBatch(latestBatch);
      skipNextAutoSelectRef.current = true;
      ingestPayload(latestBatch.payload, requestedScopesRef.current, latestBatch);
      setSelectedIds(new Set(autoMatch.cleanMatchIds));
      setPanelNotice(
        `Cloud batch ${String(batchId).slice(0, 8)} auto-matched: ${autoMatch.summary.cleanMatchCount} clean match(es), ${autoMatch.summary.exceptionCount} exception(s).`
      );
      await loadCloudQueue();
    } finally {
      setLoadingCloudBatchId(null);
    }
  }, [facilityId, existingData, ingestPayload, loadCloudQueue]);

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

  const handlePingLiveBridge = useCallback(async () => {
    setLiveActionBusy('ping');
    try {
      const res = await pingSisLiveBridge({ deep: false });
      const ext = res?.extension || {};
      const local = res?.localAgent || {};
      setExtensionOnline(Boolean(ext.connected || local.connected));
      setBridgeInfo({
        version: ext.version || null,
        bound: Boolean(ext.bound),
        facility: ext.facility || null,
        tabConnected: Boolean(ext.tabConnected),
        gridIso: ext.gridIso || null,
        localAgentConnected: Boolean(local.connected)
      });
      if (ext.connected) {
        setPanelNotice(
          `Connected to ASCANALYST v${ext.version || '6.5.1'}${ext.bound ? ` · Facility: ${ext.facility}` : ' · Not bound yet (bind in extension popup)'}${ext.tabConnected ? ' · SIS tab ready.' : ' · Open your SIS tab.'}`
        );
        setPanelError('');
      } else if (local.connected) {
        setPanelNotice('Connected to Local Playwright Chrome Agent.');
        setPanelError('');
      } else if (ext.error) {
        setPanelNotice(ext.error);
      }
    } finally {
      setLiveActionBusy(null);
    }
  }, []);

  const handleVisualExtractLive = useCallback(async () => {
    setLiveActionBusy('visual');
    setPanelError('');
    setPanelNotice('');
    try {
      const res = await requestSisVisualInspection({ includeScreenshot: false, extractVisibleData: true });
      if (!res?.ok) {
        setPanelError(res?.error || 'Visual SIS extraction failed.');
        return;
      }
      if (res.rawPayload) {
        ingestPayload(res.rawPayload);
        setPanelNotice(
          `Visually extracted ${Number(res.rowCount || 0)} row(s) (${res.extractionKind || 'visual'}) from SIS via ${res.source} — review diffs below; nothing committed.`
        );
      } else {
        setPanelNotice(
          `Visual screen inspected (${res.visualSnapshot?.routePath || '/'}): ${res.visualSnapshot?.safeElements?.length || 0} safe control(s) mapped. Open a Case Details popup, Schedule Grid with cases, or Inventory/tracker table to extract rows.`
        );
      }
    } finally {
      setLiveActionBusy(null);
    }
  }, [ingestPayload]);

  const handlePullDateGridLive = useCallback(async () => {
    if (!liveDate) return;
    setLiveActionBusy('date');
    setPanelError('');
    setPanelNotice('');
    try {
      const targetFac = facilityId || db.getActiveFacility()?.id || null;
      const res = await requestSisDateExtract(liveDate, liveDate, { facilityId: targetFac });
      if (!res?.ok) {
        setPanelError(res?.error || `Could not extract Schedule Grid for ${liveDate}.`);
        return;
      }
      if (res.rawPayload) {
        ingestPayload(res.rawPayload);
        const total = Array.isArray(res.dayResults)
          ? res.dayResults.reduce((acc, d) => acc + Number(d.rowCount || 0), 0)
          : 0;
        setPanelNotice(`Extracted ${total} scheduled surgery row(s) for ${liveDate} via ${res.source} — review diffs below.`);
      } else {
        setPanelNotice(res.message || `No live Schedule Grid rows returned for ${liveDate}.`);
      }
    } finally {
      setLiveActionBusy(null);
    }
  }, [liveDate, facilityId, ingestPayload]);

  const handlePullMonthDateGridLive = useCallback(async () => {
    if (!liveDate) return;
    setLiveActionBusy('date_month');
    setPanelError('');
    setPanelNotice('');
    try {
      const range = normalizeSisBlockDateRange({ period: 'month', date: liveDate });
      const targetFac = facilityId || db.getActiveFacility()?.id || null;
      const res = await requestSisDateExtract(range.startDate, range.endDate, { facilityId: targetFac });
      if (!res?.ok) {
        setPanelError(res?.error || `Could not extract full-month Schedule Grid (${range.startDate} to ${range.endDate}).`);
        return;
      }
      if (res.rawPayload) {
        ingestPayload(res.rawPayload);
        const total = Array.isArray(res.dayResults)
          ? res.dayResults.reduce((acc, d) => acc + Number(d.rowCount || 0), 0)
          : 0;
        setPanelNotice(`Extracted ${total} scheduled surgery row(s) & times for ${range.startDate} to ${range.endDate} via ${res.source} — review diffs below.`);
      } else {
        setPanelNotice(res.message || `No live Schedule Grid rows returned for ${range.startDate} to ${range.endDate}.`);
      }
    } finally {
      setLiveActionBusy(null);
    }
  }, [liveDate, facilityId, ingestPayload]);

  const handlePullTrackerLive = useCallback(async () => {
    setLiveActionBusy('tracker');
    setPanelError('');
    setPanelNotice('');
    try {
      if (liveTracker === 'block_schedule') {
        const range = normalizeSisBlockDateRange({ period: 'month', date: liveDate });
        const targetFac = facilityId || db.getActiveFacility()?.id || null;
        const res = await requestSisBlockScheduleExtract(range.startDate, range.endDate, { facilityId: targetFac });
        if (!res?.ok) {
          setPanelError(res?.error || 'Could not extract Block Schedule from SIS.');
          return;
        }
        if (res.rawPayload) {
          stageSisBlocksForCalendar(res.rawPayload, {
            source: res.source,
            period: 'month',
            startDate: range.startDate,
            endDate: range.endDate,
            facilityId: targetFac
          });
          ingestPayload(res.rawPayload);
          setPanelNotice(
            `Extracted ${Number(res.blockCount || 0)} surgeon block(s) for ${range.startDate} to ${range.endDate} — review below or open Block Calendar for 1-click Load.`
          );
        } else {
          setPanelNotice(`No blocks detected on SIS Block Schedule for ${range.startDate} to ${range.endDate}.`);
        }
        return;
      }
      const res = await requestSisTrackerCapture(liveTracker, { maxPages: 5 });
      if (!res?.ok) {
        setPanelError(res?.error || `Could not capture ${liveTracker}.`);
        return;
      }
      if (res.rawPayload) {
        ingestPayload(res.rawPayload);
        setPanelNotice(
          `Captured ${Number(res.rowCount || 0)} row(s) across ${Number(res.pagesCaptured || 0)} page(s) from ${liveTracker} — review diffs below.`
        );
      } else {
        setPanelNotice(`Tracker ${liveTracker} opened, but 0 table rows were detected.`);
      }
    } finally {
      setLiveActionBusy(null);
    }
  }, [liveTracker, liveDate, facilityId, ingestPayload]);

  useEffect(() => {
    loadExistingFacilityContext();
    loadCloudQueue();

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
      if (event.data?.type === 'ASC_SIS_EXTENSION_PONG' && event.data?.bridgeKind !== 'v1_legacy') {
        if (event.data?.ok) {
          setExtensionOnline(true);
          setBridgeInfo((prev) => ({
            ...prev,
            version: event.data?.version || prev.version,
            bound: Boolean(event.data?.data?.bound ?? prev.bound),
            facility: event.data?.data?.facility ?? prev.facility,
            tabConnected: Boolean(event.data?.data?.tabConnected ?? prev.tabConnected),
            gridIso: event.data?.data?.gridIso ?? prev.gridIso
          }));
        }
      }
      if (event.data?.type === 'ASC_SIS_EXTRACTION_ACK') {
        setExtensionOnline(true);
        setPanelNotice(
          event.data.message ||
            'Click the ASCANALYST extension icon on your open SIS Complete tab to scan and push the active page.'
        );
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
    void handlePingLiveBridge();
    return () => window.removeEventListener('message', handleMessage);
  }, [loadExistingFacilityContext, loadCloudQueue, ingestPayload, handlePingLiveBridge]);

  const stagedDiff = useMemo(() => {
    if (!extractedPayload) return null;
    return computeSisStagingDiff(extractedPayload, existingData);
  }, [extractedPayload, existingData]);

  const stagingExceptions = useMemo(() => {
    if (!stagedDiff) return [];
    const base = extractStagingExceptions(stagedDiff);
    const dbMap = new Map();
    for (const exc of activeCloudBatch?.exceptions || []) {
      dbMap.set(`${exc.staging_row_id}::${exc.exception_code}`, exc);
    }
    return base.map((item) => {
      const key = `${item.stagingRowId}::${item.exceptionCode}`;
      const dbExc = dbMap.get(key);
      const localOvr = localExceptionOverrides[key];
      return {
        ...item,
        key,
        id: dbExc?.id || null,
        status: localOvr?.status || dbExc?.status || 'OPEN',
        resolutionNote: localOvr?.resolutionNote ?? dbExc?.resolution_note ?? ''
      };
    });
  }, [stagedDiff, activeCloudBatch, localExceptionOverrides]);

  const cleanMatchIds = useMemo(() => {
    if (!stagedDiff) return new Set();
    const highExcRowIds = new Set(
      stagingExceptions.filter((e) => e.severity === 'HIGH' && e.status === 'OPEN').map((e) => e.stagingRowId)
    );
    const ids = new Set();
    [
      ...(stagedDiff.blocks || []),
      ...(stagedDiff.cases || []),
      ...(stagedDiff.preferenceCards || []),
      ...(stagedDiff.billingAndClearance || [])
    ].forEach((row) => {
      if (row.dataset === SIS_DATASETS.BLOCKS && !row.resolvedSurgeon && !row.resolvedSurgeonName && !row.overrideSurgeonName) {
        return;
      }
      if ((row.status === 'NEW' || row.status === 'UPDATE') && !highExcRowIds.has(row.stagingId)) {
        ids.add(row.stagingId);
      }
    });
    return ids;
  }, [stagedDiff, stagingExceptions]);

  const matchedBlockConflictIds = useMemo(() => {
    if (!stagedDiff?.blocks) return [];
    return stagedDiff.blocks
      .filter((row) => row.status === 'CONFLICT' && (row.resolvedSurgeon || row.resolvedSurgeonName || row.overrideSurgeonName))
      .map((row) => row.stagingId);
  }, [stagedDiff]);

  const handleSelectBlockConflicts = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      matchedBlockConflictIds.forEach((id) => next.add(id));
      return next;
    });
  };

  useEffect(() => {
    if (!stagedDiff) {
      skipNextAutoSelectRef.current = false;
      setSelectedIds(new Set());
      return;
    }
    if (skipNextAutoSelectRef.current) {
      skipNextAutoSelectRef.current = false;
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

  const handleSelectCleanMatches = () => {
    setSelectedIds(new Set(cleanMatchIds));
  };

  const handleResolveExceptionItem = async (exc, nextStatus) => {
    setResolvingExceptionKey(exc.key);
    try {
      const targetFac = facilityId || db.getActiveFacility()?.id;
      if (activeCloudBatch && exc.id && targetFac) {
        const res = await resolveStagingException(targetFac, exc.id, {
          status: nextStatus,
          resolutionNote: `${nextStatus} from Exception Queue`
        });
        if (!res.ok) {
          setPanelError(res.error || 'Failed to update exception status.');
          return;
        }
        setActiveCloudBatch((prev) =>
          prev
            ? {
                ...prev,
                exceptions: (prev.exceptions || []).map((e) =>
                  e.id === exc.id ? { ...e, status: nextStatus } : e
                )
              }
            : prev
        );
        await loadCloudQueue();
      } else {
        setLocalExceptionOverrides((prev) => ({
          ...prev,
          [exc.key]: { status: nextStatus, resolutionNote: `${nextStatus} in session` }
        }));
      }
    } finally {
      setResolvingExceptionKey(null);
    }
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
    const { headers, rows, fileSlug, tableName, phiHeaders } = buildDatasetAuditTable(
      stagedDiff,
      activeDatasetTab,
      stagingExceptions
    );
    secureLegacyCsvExport({
      fileName: `${fileSlug || 'sis-alignment-audit'}-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows,
      tableName: tableName || 'sis_case_alignment_audit',
      phiHeaders: Array.isArray(phiHeaders) ? phiHeaders : [],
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
        preferenceCardService,
        existingData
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
        const openExceptions = stagingExceptions.filter((e) => e.status === 'OPEN');
        const openHighOrMedium = openExceptions.filter((e) => e.severity === 'HIGH' || e.severity === 'MEDIUM').length;
        if (activeCloudBatch?.batch_id && targetFac) {
          await recordCloudBatchReconciliation(targetFac, activeCloudBatch.batch_id, {
            reviewStatus: openHighOrMedium > 0 ? 'COMMITTED_WITH_EXCEPTIONS' : 'COMMITTED',
            matchSummary: {
              totalExtracted: stagedDiff.summary?.total || 0,
              cleanMatchCount: cleanMatchIds.size,
              exceptionCount: stagingExceptions.length,
              openExceptionsCount: openExceptions.length,
              inserted: receipt.inserted,
              updated: receipt.updated
            },
            exceptions: stagingExceptions.map((e) => ({
              stagingRowId: e.stagingRowId,
              dataset: e.dataset,
              exceptionCode: e.exceptionCode,
              severity: e.severity,
              summary: e.summary,
              details: e.details
            })),
            syncReceipt: {
              inserted: receipt.inserted,
              updated: receipt.updated,
              casesRetrieved: stagedDiff.summary?.total || receipt.inserted + receipt.updated,
              provenanceSeal: receipt.provenanceSeal
            }
          }).catch(() => {});
          await loadCloudQueue();
        } else if (targetFac) {
          await recordManualSisSyncBatch(targetFac, {
            syncType: 'MANUAL_TRIGGER',
            casesRetrieved: stagedDiff.summary?.total || receipt.inserted + receipt.updated,
            casesInserted: receipt.inserted,
            casesUpdated: receipt.updated,
            exceptionsFlagged: openExceptions.length,
            sha256Seal: receipt.provenanceSeal,
            metadata: {
              sourceUrl: payloadMeta.sourceUrl || '',
              detectedTracker: payloadMeta.detectedTracker || null
            }
          }).catch(() => {});
        }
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
              {extensionOnline
                ? `Extension v${bridgeInfo.version || '6.5.1'} Connected`
                : 'Live DB Reconciliation Ready'}
            </span>
            {bridgeInfo.bound && bridgeInfo.facility && (
              <span className="sce-status-pill sce-pill-online" style={{ fontSize: '0.75rem' }}>
                Bound: {bridgeInfo.facility}
              </span>
            )}
          </h3>
          <p>
            Zero-PHI Vision · Safe Click · Schedule Grid · Coding/Op Note · Inventory Multi-Table (Implants/Supplies/Meds) · Case Ledgers. Read-only audit until approved; 0 existing cases deleted.
          </p>
        </div>

        <div className="sce-bridge-actions">
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={handlePingLiveBridge}
            disabled={liveActionBusy !== null}
          >
            <RefreshCw size={14} />
            <span>{liveActionBusy === 'ping' ? 'Pinging...' : 'Ping Extension'}</span>
          </button>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={handleVisualExtractLive}
            disabled={liveActionBusy !== null}
            title="Extract the currently visible SIS Case Details popup, Schedule Grid, or Inventory/tracker tables via Zero-PHI bridge"
          >
            <Globe size={14} />
            <span>{liveActionBusy === 'visual' ? 'Extracting...' : 'Visual Extract SIS Screen'}</span>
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

      {/* Live v6.5.1 Direct Pull Strip */}
      <div
        className="sce-card"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px 18px',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderColor: '#0d9488',
          background: 'rgba(13, 148, 136, 0.04)'
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#0f766e' }}>
            Live Date Grid:
          </span>
          <input
            type="date"
            value={liveDate}
            onChange={(e) => setLiveDate(e.target.value)}
            aria-label="SIS extraction date"
            style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', fontSize: '0.8125rem' }}
          />
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={handlePullDateGridLive}
            disabled={liveActionBusy !== null || !liveDate}
          >
            <Globe size={13} />
            <span>{liveActionBusy === 'date' ? 'Pulling Grid...' : 'Pull Schedule Grid'}</span>
          </button>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={handlePullMonthDateGridLive}
            disabled={liveActionBusy !== null || !liveDate}
            title="Extract scheduled surgery times (start, end, duration) for the entire selected month (up to 31 days)"
          >
            <Globe size={13} />
            <span>{liveActionBusy === 'date_month' ? 'Pulling Month...' : 'Pull Full Month'}</span>
          </button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#0f766e' }}>
            Live Tracker:
          </span>
          <select
            value={liveTracker}
            onChange={(e) => setLiveTracker(e.target.value)}
            aria-label="SIS tracker module"
            style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', fontSize: '0.8125rem' }}
          >
            {VALID_SIS_TRACKERS.map((t) => (
              <option key={t} value={t}>
                {t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={handlePullTrackerLive}
            disabled={liveActionBusy !== null}
          >
            <RefreshCw size={13} />
            <span>{liveActionBusy === 'tracker' ? 'Capturing...' : 'Pull Tracker'}</span>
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
        <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center', fontSize: '0.8125rem' }}>
          <span style={{ fontWeight: 700, color: 'var(--text-secondary, #475569)', textTransform: 'uppercase', fontSize: '0.78rem', letterSpacing: '0.04em' }}>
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

      {/* Automated Cloud Staging Queue (v6.5 Extension -> sis_staging.batches) */}
      <div className="sce-card" style={{ marginBottom: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
          <h4 className="sce-card-title" style={{ margin: 0 }}>
            <Database size={15} className="text-teal" />
            <span>Automated Cloud Staging Queue (SIS Connector v6.5)</span>
          </h4>
          <button
            type="button"
            className="sis-btn-secondary"
            onClick={loadCloudQueue}
            disabled={isLoadingCloudBatches}
          >
            <RefreshCw size={13} className={isLoadingCloudBatches ? 'sis-spin' : ''} />
            <span>{isLoadingCloudBatches ? 'Refreshing Queue...' : 'Refresh Cloud Queue'}</span>
          </button>
        </div>

        {cloudMigrationPending ? (
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #475569)', background: 'rgba(14, 165, 233, 0.08)', border: '1px solid rgba(14, 165, 233, 0.25)', borderRadius: '8px', padding: '10px 12px' }}>
            Cloud Staging Queue activates automatically once Migration 196 and Edge Function <code>ingest-sis-staging</code> are deployed. Live extension push, clipboard paste, and encrypted file upload remain ready below.
          </div>
        ) : cloudBatches.length === 0 ? (
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)', padding: '6px 0' }}>
            No cloud-staged SIS batches queued for this facility yet. Automated connector uploads appear here with status <code>PENDING_MATCH</code>.
          </div>
        ) : (
          <div className="sce-table-wrap">
            <table className="sce-table">
              <thead>
                <tr>
                  <th>Batch ID</th>
                  <th>Received</th>
                  <th>Sources / Rows</th>
                  <th>Review Status</th>
                  <th>Open Exceptions</th>
                  <th>SHA-256 Digest</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {cloudBatches.map((cb) => {
                  const isActive = activeCloudBatch?.batch_id === cb.batch_id;
                  const statusColor =
                    cb.review_status === 'COMMITTED'
                      ? '#059669'
                      : cb.review_status === 'COMMITTED_WITH_EXCEPTIONS'
                        ? '#d97706'
                        : cb.review_status === 'MATCHED'
                          ? '#0284c7'
                          : '#475569';
                  return (
                    <tr key={cb.batch_id} style={isActive ? { background: 'rgba(13, 148, 136, 0.06)' } : undefined}>
                      <td><code>{String(cb.batch_id).slice(0, 8)}</code></td>
                      <td>{cb.received_at ? new Date(cb.received_at).toLocaleString() : '—'}</td>
                      <td>
                        <div>{(Array.isArray(cb.sources) && cb.sources.length > 0) ? cb.sources.join(', ') : 'tracker batch'}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #64748b)' }}>{cb.row_count ?? 0} rows ({cb.record_count ?? 0} module(s))</div>
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, fontSize: '0.78rem', color: statusColor }}>
                          {cb.review_status || 'PENDING_MATCH'}
                        </span>
                      </td>
                      <td>
                        {cb.open_exceptions_count > 0 ? (
                          <span style={{ color: '#dc2626', fontWeight: 700 }}>{cb.open_exceptions_count} OPEN</span>
                        ) : (
                          <span style={{ color: '#059669', fontWeight: 600 }}>0</span>
                        )}
                      </td>
                      <td><code>{cb.sha256 ? `${String(cb.sha256).slice(0, 12)}...` : '—'}</code></td>
                      <td>
                        <button
                          type="button"
                          className={isActive ? 'sis-btn-primary' : 'sis-btn-secondary'}
                          disabled={loadingCloudBatchId === cb.batch_id}
                          onClick={() => handleLoadCloudBatch(cb.batch_id)}
                        >
                          {loadingCloudBatchId === cb.batch_id ? 'Auto-Matching...' : isActive ? 'Re-Run Auto-Match' : 'Load & Auto-Match'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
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

      {panelNotice && (
        <div className="sis-banner" style={{ background: 'rgba(14, 165, 233, 0.1)', border: '1px solid rgba(14, 165, 233, 0.35)', color: 'var(--text-primary, #0f172a)', borderRadius: '8px', padding: '10px 14px', marginBottom: '10px' }}>
          <div className="sis-banner-content">
            <CheckCircle2 size={16} className="text-sky" />
            <span>{panelNotice}</span>
          </div>
        </div>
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
              Non-Destructive Sync Committed: {commitReceipt.inserted} inserted, {commitReceipt.updated} updated{commitReceipt.conflictsResolved > 0 ? ` (${commitReceipt.conflictsResolved} conflict${commitReceipt.conflictsResolved === 1 ? '' : 's'} replaced)` : ''}, {commitReceipt.skipped} skipped (0 cases deleted)
            </span>
          </div>
          <div>Provenance Seal: <code>{commitReceipt.provenanceSeal}</code></div>
          {commitReceipt.errors?.length > 0 && (
            <div style={{ color: 'var(--warning-color, #b45309)' }}>Warnings: {commitReceipt.errors.join(' | ')}</div>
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
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted, #64748b)' }}>
                  Captured: {new Date(payloadMeta.capturedAt).toLocaleString()}
                </span>
              )}
            </div>
          )}

          {hasMorePages && (
            <div className="sis-banner" style={{ background: 'var(--status-warning-bg, rgba(217, 119, 6, 0.1))', border: '1px solid var(--status-warning-border, rgba(217, 119, 6, 0.3))', color: 'var(--warning-color, #b45309)', borderRadius: '8px', padding: '10px 14px' }}>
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
              <button
                type="button"
                className={`sce-tab-pill ${activeDatasetTab === 'exceptions' ? 'active' : ''}`}
                onClick={() => setActiveDatasetTab('exceptions')}
              >
                Exception Queue ({stagingExceptions.filter((e) => e.status === 'OPEN').length}/{stagingExceptions.length})
              </button>
            </div>

            <div className="sce-bridge-actions">
              <button type="button" className="sis-btn-secondary" onClick={handleExportAuditCsv}>
                <Download size={14} />
                <span>Export Audit CSV</span>
              </button>
              <button type="button" className="sis-btn-secondary" onClick={handleSelectCleanMatches}>
                Select Clean Matches ({cleanMatchIds.size})
              </button>
              {activeDatasetTab === SIS_DATASETS.BLOCKS && matchedBlockConflictIds.length > 0 && (
                <button
                  type="button"
                  className="sis-btn-secondary"
                  onClick={handleSelectBlockConflicts}
                  style={{ borderColor: 'rgba(245, 158, 11, 0.55)', color: '#b45309' }}
                >
                  Select Conflicts to Replace ({matchedBlockConflictIds.length})
                </button>
              )}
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
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #64748b)' }}>
                  Date Window: {alignSum.dateWindow.minDate} to {alignSum.dateWindow.maxDate}
                </span>
              )}
            </div>
          )}

          {activeDatasetTab === 'exceptions' ? (
            <div className="sce-table-wrap">
              <table className="sce-table">
                <thead>
                  <tr>
                    <th>Severity</th>
                    <th>Exception Code</th>
                    <th>Dataset</th>
                    <th>Summary</th>
                    <th>Status</th>
                    <th>Resolution Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {stagingExceptions.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: '#059669', padding: '24px', fontWeight: 600 }}>
                        Zero exceptions detected — all extracted records matched cleanly.
                      </td>
                    </tr>
                  ) : stagingExceptions.map((exc) => {
                    const sevColor =
                      exc.severity === 'HIGH' ? '#dc2626' : exc.severity === 'MEDIUM' ? '#d97706' : '#0284c7';
                    const isOpen = exc.status === 'OPEN';
                    return (
                      <tr key={exc.key}>
                        <td>
                          <span style={{ fontWeight: 700, fontSize: '0.78rem', color: sevColor }}>
                            {exc.severity}
                          </span>
                        </td>
                        <td><code>{exc.exceptionCode}</code></td>
                        <td>{exc.dataset}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{exc.summary}</div>
                          {exc.resolutionNote && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #64748b)' }}>Note: {exc.resolutionNote}</div>
                          )}
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, fontSize: '0.78rem', color: isOpen ? '#dc2626' : '#059669' }}>
                            {exc.status}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {isOpen ? (
                              <>
                                <button
                                  type="button"
                                  className="sis-btn-secondary"
                                  disabled={resolvingExceptionKey === exc.key}
                                  onClick={() => handleResolveExceptionItem(exc, 'RESOLVED')}
                                >
                                  Resolve
                                </button>
                                <button
                                  type="button"
                                  className="sis-btn-secondary"
                                  disabled={resolvingExceptionKey === exc.key}
                                  onClick={() => handleResolveExceptionItem(exc, 'DISMISSED')}
                                >
                                  Dismiss
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="sis-btn-secondary"
                                disabled={resolvingExceptionKey === exc.key}
                                onClick={() => handleResolveExceptionItem(exc, 'OPEN')}
                              >
                                Reopen
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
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
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted, #64748b)', padding: '24px' }}>
                      No records match this dataset or alignment filter.
                    </td>
                  </tr>
                ) : currentRows.map((row) => {
                  const r = row.raw || {};
                  const statusKey = row.alignmentStatus || row.status;
                  const isMissingInSis = statusKey === ALIGNMENT_STATUSES.MISSING_IN_SIS;
                  const isSkippedNonBlock = statusKey === 'SKIPPED_NON_BLOCK';
                  const isUnmatchedBlock =
                    activeDatasetTab === SIS_DATASETS.BLOCKS &&
                    !row.resolvedSurgeon &&
                    !row.resolvedSurgeonName &&
                    !row.overrideSurgeonName;

                  const title = activeDatasetTab === SIS_DATASETS.BLOCKS
                    ? (isSkippedNonBlock
                      ? `${r.ownerName} — Skipped (vacation/non-block)`
                      : row.resolvedSurgeonName
                        ? `${row.resolvedSurgeonName} [SIS: ${r.ownerName}] (${r.startTime || '—'} - ${r.endTime || '—'})`
                        : `${r.ownerName} (Unmatched — skipped) (${r.startTime || '—'} - ${r.endTime || '—'})`)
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
                          disabled={isMissingInSis || isSkippedNonBlock || isUnmatchedBlock}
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
                                  fontSize: '0.75rem',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: 'var(--bg-main, #f1f5f9)',
                                  color: '#334155',
                                  border: '1px solid var(--border-color, #cbd5e1)',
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
                          <span style={{ color: 'var(--text-muted, #64748b)' }}>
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
          )}
        </>
        );
      })()}
    </div>
  );
}
