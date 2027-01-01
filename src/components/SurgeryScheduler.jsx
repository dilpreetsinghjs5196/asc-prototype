import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Swal from 'sweetalert2';
import { db } from '../lib/supabase';
import jsPDF from 'jspdf';
import {
    Search, Edit, Trash2, Clock,
    DollarSign, AlertCircle, Check, ChevronDown, ChevronUp, Wand2, MessageSquare,
    ArrowUp, ArrowDown, Tag, Star, Users, ShieldCheck, CreditCard, X, LayoutGrid, List, Calendar,
    RefreshCw, Download, CheckCircle2, Loader2, Sparkles
} from 'lucide-react';
import ModuleOverviewAnalysisView from './ModuleOverviewAnalysisView';
import { validateProcedureLineClient, computeEndTime } from '../utils/hospitalUtils';
import ORBlockSchedule from './ORBlockSchedule';
import {
    findBlockScheduleWarnings,
    surgeonHasBlockOnDate,
    surgeonHoldsAnyBlock
} from '../utils/blockScheduleGuard';
import {
    buildSurgeonPattern,
    evaluateCaseAgainstPattern,
    isCaseForSurgeon,
    localIsoDate,
    suggestDurationFromPattern
} from '../services/surgeonPatternService';
import { extractSurgeryCptCodes, isCancelledSurgery, parseTimeToMinutes } from '../agents/agentHelpers';
import CaseTimelineModal from './CaseTimelineModal';
import CodingAssistantModal from './CodingAssistantModal';
import PrebillCompletenessModal from './PrebillCompletenessModal';
import TrayCostEstimateModal from './TrayCostEstimateModal';
import SearchableSelect from './SearchableSelect';
import TermTooltip from './TermTooltip';
import {
    deduplicateMissingTrayCpts,
    getTrayCostProvenance,
    buildApprovedTrayCostPatch
} from '../services/trayCostEstimateService';
import { getCaseBillingPaymentBreakdown, buildCaseTurnoverSourceMap } from '../services/liveCaseLogAnalyticsService';
import { secureCsvExport, describeExportDenial } from '../utils/secureExport';
import {
    PREPAYMENT_METHOD_OPTIONS,
    reconcilePrepaymentWithBilling
} from '../utils/patientPrepaymentUtils';
import { getUsHolidayInfo } from '../utils/usHolidays';
import {
    buildCptVersionIndex,
    resolveCptVersionForDate,
    selectActiveCptsForDate,
    formatCptVersionBadge
} from '../utils/cptPricingVersion';
import {
    normalizeSisBlockDateRange,
    requestSisDateExtract,
    stageSisCasesForScheduler,
    readStagedSisCasesForScheduler,
    clearStagedSisCasesForScheduler
} from '../services/sisLiveAgentBridge';
import {
    parseSisCompleteRawPayload,
    computeSisStagingDiff,
    commitApprovedSisSync
} from '../services/sisChromeExtractorService';
import { buildPatientLookup, resolveCaseIdentity } from '../utils/caseIdentity.js';
import './SurgeryScheduler.css';

const getBillingStatusPillStyle = (status) => {
    const s = String(status || '').toUpperCase();
    if (s === 'SELF_PAY' || s === 'SELF-PAY') {
        return { background: 'var(--status-info-bg, rgba(13, 148, 136, 0.12))', color: 'var(--color-teal, #0f766e)', border: '1px solid var(--status-info-border, rgba(13, 148, 136, 0.4))' };
    }
    if (s === 'PAID' || s === 'CLOSED' || s === 'CLOSED_BALANCED') {
        return { background: 'var(--status-success-bg, rgba(21, 128, 61, 0.1))', color: 'var(--success-color, #15803d)', border: '1px solid var(--status-success-border, rgba(21, 128, 61, 0.3))' };
    }
    if (s === 'PARTIAL' || s === 'PARTIALLY_PAID' || s === 'SUBMITTED' || s === 'BILLED') {
        return { background: 'rgba(2, 132, 199, 0.12)', color: 'var(--color-sky, #0284c7)', border: '1px solid rgba(2, 132, 199, 0.32)' };
    }
    if (s === 'DENIED') {
        return { background: 'var(--status-danger-bg, rgba(185, 28, 28, 0.1))', color: 'var(--danger-color, #b91c1c)', border: '1px solid var(--status-danger-border, rgba(185, 28, 28, 0.3))' };
    }
    if (s === 'PENDING_INSURANCE' || s === 'PENDING_PATIENT' || s === 'IN_ADJUDICATION' || s === 'READY_TO_BILL' || s === 'ON_HOLD' || s === 'APPEALED') {
        return { background: 'var(--status-warning-bg, rgba(217, 119, 6, 0.1))', color: 'var(--warning-color, #b45309)', border: '1px solid var(--status-warning-border, rgba(217, 119, 6, 0.3))' };
    }
    return { background: 'var(--bg-card-subtle, #f1f5f9)', color: 'var(--text-secondary, #475569)', border: '1px solid var(--border-color, #cbd5e1)' };
};

const isSelfPaySurgery = (surgery) => {
    if (!surgery) return false;
    const pm = String(surgery.payment_model || '').trim().toLowerCase();
    if (pm.includes('self') || pm.includes('cosmetic')) return true;
    return Boolean(surgery.notes && String(surgery.notes).includes('Fixed Facility Fee Case'));
};

const isBillingRlsError = (err) => {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    return code === '42501' || /42501|row-level security|permission denied|administrator/i.test(msg);
};

// Format currency helper
const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(Number(amount) || 0);
};

// Safe credentials formatter
const formatCredentials = (creds, fallback = '') => {
    if (!creds) return fallback;
    if (typeof creds === 'string') return creds;
    if (Array.isArray(creds)) {
        return creds.map(c => (typeof c === 'string' ? c : (c.credential_number || c.credential_type || ''))).filter(Boolean).join(', ') || fallback;
    }
    if (typeof creds === 'object') {
        const val = creds.credential_number || creds.credential_type;
        return val ? String(val).replace(/_/g, ' ') : fallback;
    }
    return String(creds);
};

// Round up helper for time display
const formatTimeForInput = (time) => {
    if (!time) return '';
    const t = String(time);
    if (t.includes(':')) {
        const parts = t.split(':');
        return parts[0].padStart(2, '0') + ':' + parts[1].padStart(2, '0');
    }
    return t;
};

// Cosmetic fee calculator based on duration
const calculateCosmeticFees = (durationMinutes) => {
    const facilityRates = {
        30: 750, 60: 1500, 90: 1800, 120: 2100, 150: 2500,
        180: 2900, 210: 3300, 240: 3700, 270: 4100, 300: 4500,
        330: 4900, 360: 5300, 390: 5700, 420: 6100, 480: 6500, 540: 6900
    };
    const anesthesiaRates = {
        30: 600, 60: 750, 90: 900, 120: 1050, 150: 1200,
        180: 1350, 210: 1500, 240: 1650, 270: 1800, 300: 1950,
        330: 2100, 360: 2250, 390: 2400, 420: 2550, 480: 2700, 540: 2850
    };
    const lookupDuration = Math.ceil(durationMinutes / 30) * 30;
    return {
        facilityFee: facilityRates[lookupDuration] || 0,
        anesthesiaFee: anesthesiaRates[lookupDuration] || 0
    };
};

const findSurgeonByFormName = (surgeons, doctorName) => surgeons.find(s =>
    s.name === doctorName ||
    `${s.lastname} ${s.firstname}`.trim() === doctorName.replace(/^Dr\.\s*/i, '').trim()
);

const SurgeryScheduler = ({
    patients = [],
    surgeons = [],
    payers = [],
    cptCodes = [],
    surgeries = [],
    historySurgeries = surgeries,
    activeFacility,
    facilities = [],
    isSuperAdmin: propIsSuperAdmin,
    onSchedule,
    onUpdate,
    onDelete,
    onRefreshSurgeries
}) => {
    // ----- State -----------------------------------------------------------
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [showSchedule, setShowSchedule] = useState(false);
    const [showOverview, setShowOverview] = useState(false);
    const [editingSurgery, setEditingSurgery] = useState(null);
    const [exportMessage, setExportMessage] = useState(null);
    const [expandedMonths, setExpandedMonths] = useState(new Set());
    const [monthPages, setMonthPages] = useState({});
    const [cptSearchQuery, setCptSearchQuery] = useState('');
    const [selectedBodyPart, setSelectedBodyPart] = useState('');
    const [includeLaborSupplies, setIncludeLaborSupplies] = useState(false);
    const [monthSearchQueries, setMonthSearchQueries] = useState({});
    const [monthSurgeriesPerPage, setMonthSurgeriesPerPage] = useState({});
    const [otExtraCosts, setOtExtraCosts] = useState([]);
    const [orBlocks, setOrBlocks] = useState([]);
    const [orBlockDefinitions, setOrBlockDefinitions] = useState([]);
    const [staffList, setStaffList] = useState([]);
    const [operatingRoomsList, setOperatingRoomsList] = useState([]);
    const [facilitiesList, setFacilitiesList] = useState(facilities || []);
    const [timelineSurgery, setTimelineSurgery] = useState(null);
    const [prebillSurgery, setPrebillSurgery] = useState(null);
    const [codingAssistantOpen, setCodingAssistantOpen] = useState(false);
    const [billingModalSurgery, setBillingModalSurgery] = useState(null);
    const [estimateModalData, setEstimateModalData] = useState(null);
    const [trayEstimateModal, setTrayEstimateModal] = useState(null);
    const [pendingTrayProvenance, setPendingTrayProvenance] = useState(null);
    const [billingForm, setBillingForm] = useState({
        claim_status: 'READY_TO_BILL',
        payment_status: 'UNPAID',
        billed_amount: '',
        insurance_paid: '',
        insurance_pending: '',
        patient_paid: '',
        patient_balance: '',
        discount_amount: '',
        patient_prepayment: '',
        prepayment_date: '',
        prepayment_method: 'CARD',
        prepayment_reference: '',
        remittance_date: '',
        statement_date: '',
        carc_codes: '',
        hp_cleared: false,
        labs_cleared: false
    });
    const [billingSaving, setBillingSaving] = useState(false);
    const [billingError, setBillingError] = useState('');
    const [billingToast, setBillingToast] = useState(null);
    const billingBackdropMouseDownRef = useRef(false);
    const billingBaseRef = useRef({ prepay: 0, paid: 0, balance: null });
    // SIS Surgery Sync (mirrors ORBlockSchedule 1-click staging & review UX)
    const [stagedSisCases, setStagedSisCases] = useState(() => readStagedSisCasesForScheduler());
    const [sisCasePeriod, setSisCasePeriod] = useState('day');
    const [sisCaseAnchorDate, setSisCaseAnchorDate] = useState(() => localIsoDate());
    const [sisCasePullBusy, setSisCasePullBusy] = useState(false);
    const [sisCaseCommitBusy, setSisCaseCommitBusy] = useState(false);
    const [sisCaseError, setSisCaseError] = useState('');
    const [sisCaseNotice, setSisCaseNotice] = useState('');
    const [showSisCasePreview, setShowSisCasePreview] = useState(false);
    const [sisCaseSurgeonOverrides, setSisCaseSurgeonOverrides] = useState({});
    const [localPayers, setLocalPayers] = useState([]);

    useEffect(() => {
        if (Array.isArray(payers) && payers.length > 0) return undefined;
        let cancelled = false;
        const targetFac = activeFacility?.id || db.getActiveFacility()?.id;
        if (typeof db.getPayers !== 'function') return undefined;
        db.getPayers(targetFac)
            .then((res) => {
                if (!cancelled && Array.isArray(res)) setLocalPayers(res);
            })
            .catch(() => {
                if (!cancelled) setLocalPayers([]);
            });
        return () => {
            cancelled = true;
        };
    }, [payers, activeFacility?.id]);

    const effectivePayers = useMemo(
        () => (Array.isArray(payers) && payers.length > 0 ? payers : localPayers),
        [payers, localPayers]
    );
    // Listen for SIS surgical cases staged by Assistant SHA or the Pull SIS Surgeries toolbar
    useEffect(() => {
        const onCasesStaged = (event) => {
            const next = event?.detail ?? readStagedSisCasesForScheduler();
            setStagedSisCases(next || null);
            setSisCaseSurgeonOverrides({});
            setSisCaseError('');
            const start = next?.stagedMeta?.startDate || next?.dateRange?.startDate;
            if (start && /^\d{4}-\d{2}/.test(start)) {
                const mk = start.slice(0, 7);
                setExpandedMonths((prev) => {
                    const s = new Set(prev);
                    s.add(mk);
                    return s;
                });
            }
        };
        window.addEventListener('asc_sis_cases_staged', onCasesStaged);
        return () => window.removeEventListener('asc_sis_cases_staged', onCasesStaged);
    }, []);

    const sisCaseDiff = useMemo(() => {
        if (!stagedSisCases) return null;
        const normalized = parseSisCompleteRawPayload(stagedSisCases);
        if (!Array.isArray(normalized.cases) || normalized.cases.length === 0) return null;
        const diff = computeSisStagingDiff(normalized, {
            surgeries: historySurgeries.length > 0 ? historySurgeries : surgeries,
            operatingRooms: operatingRoomsList,
            surgeons,
            patients,
            payers: effectivePayers,
            dateRange: stagedSisCases.stagedMeta || stagedSisCases.dateRange || null
        });
        const surgeonLabel = (s) => `${s.firstname || ''} ${s.lastname || ''}`.trim() || s.name || '';
        const rows = (diff.cases || []).map((item) => {
            const overrideName = sisCaseSurgeonOverrides[item.stagingId] || '';
            const resolvedName = item.resolvedSurgeon ? surgeonLabel(item.resolvedSurgeon) : '';
            const effectiveName = overrideName || resolvedName || item.raw?.surgeonName || '';
            const isSkipped = item.status === 'SKIPPED_NON_CASE';
            const isMatched = !isSkipped && Boolean(overrideName || resolvedName || item.matchedExistingId);
            return {
                ...item,
                overrideSurgeonName: overrideName,
                resolvedSurgeonName: resolvedName,
                effectiveSurgeonName: effectiveName,
                isSkipped,
                isMatched
            };
        });
        const loadableRows = rows.filter(
            (r) => r.isMatched && (r.status === 'NEW' || r.status === 'UPDATE')
        );
        return {
            diff: { ...diff, cases: rows },
            rows,
            loadableRows,
            newCount: rows.filter((r) => r.status === 'NEW').length,
            updateCount: rows.filter((r) => r.status === 'UPDATE').length,
            unchangedCount: rows.filter((r) => r.status === 'UNCHANGED').length,
            skippedCount: rows.filter((r) => r.isSkipped).length,
            unmatchedSurgeonCount: rows.filter((r) => !r.isMatched && !r.isSkipped).length,
            startDate: stagedSisCases.stagedMeta?.startDate || stagedSisCases.dateRange?.startDate || rows[0]?.raw?.date || '',
            endDate: stagedSisCases.stagedMeta?.endDate || stagedSisCases.dateRange?.endDate || rows[rows.length - 1]?.raw?.date || ''
        };
    }, [stagedSisCases, historySurgeries, surgeries, operatingRoomsList, surgeons, patients, effectivePayers, sisCaseSurgeonOverrides]);

    const handlePullSisCases = async () => {
        setSisCasePullBusy(true);
        setSisCaseError('');
        setSisCaseNotice('');
        try {
            const rawAnchor = /^\d{4}-\d{2}-\d{2}$/.test(sisCaseAnchorDate) ? sisCaseAnchorDate : localIsoDate();
            // SIS Schedule Grid disables weekends (Sat/Sun) — snap weekend anchor dates to next Monday
            const anchorDateObj = new Date(`${rawAnchor}T00:00:00`);
            if (!Number.isNaN(anchorDateObj.getTime())) {
                if (anchorDateObj.getDay() === 6) anchorDateObj.setDate(anchorDateObj.getDate() + 2);
                else if (anchorDateObj.getDay() === 0) anchorDateObj.setDate(anchorDateObj.getDate() + 1);
            }
            const anchor = Number.isNaN(anchorDateObj.getTime())
                ? rawAnchor
                : `${anchorDateObj.getFullYear()}-${String(anchorDateObj.getMonth() + 1).padStart(2, '0')}-${String(anchorDateObj.getDate()).padStart(2, '0')}`;
            const [y, m] = anchor.split('-').map(Number);
            const range = normalizeSisBlockDateRange(
                sisCasePeriod === 'month'
                    ? { period: 'month', year: y, month: m }
                    : { period: sisCasePeriod, date: anchor }
            );
            if (!range.ok) {
                setSisCaseError(range.error);
                return;
            }
            const facId = activeFacility?.id || db.getActiveFacility()?.id || null;
            const res = await requestSisDateExtract(range.startDate, range.endDate, { facilityId: facId });
            if (!res?.ok || !res.rawPayload) {
                setSisCaseError(res?.error || 'Could not extract surgeries from SIS. Ensure SIS Schedule Grid is open and the v6.5.1 extension is active.');
                return;
            }
            const staged = stageSisCasesForScheduler(res.rawPayload, {
                stagedBy: 'surgery_scheduler',
                source: res.source,
                period: sisCasePeriod,
                startDate: res.startDate || range.startDate,
                endDate: res.endDate || range.endDate,
                facilityId: facId
            });
            if (staged.ok) {
                setStagedSisCases(staged.envelope);
                setShowSisCasePreview(true);
                setSisCaseNotice(`Pulled ${(res.rawPayload.cases || []).length} surgical case(s) from SIS (${range.startDate} to ${range.endDate}). Review below before loading.`);
            } else {
                setSisCaseError(staged.error || 'Could not stage pulled surgeries.');
            }
        } catch (err) {
            setSisCaseError(err?.message || 'Failed to pull surgical cases from SIS.');
        } finally {
            setSisCasePullBusy(false);
        }
    };

    const handleOneClickLoadSisCases = async () => {
        if (!sisCaseDiff || sisCaseDiff.loadableRows.length === 0) return;
        setSisCaseCommitBusy(true);
        setSisCaseError('');
        setSisCaseNotice('');
        try {
            const facId = activeFacility?.id || db.getActiveFacility()?.id || null;
            const selectedIds = new Set(sisCaseDiff.loadableRows.map((r) => r.stagingId));
            const receipt = await commitApprovedSisSync({
                stagedDiff: sisCaseDiff.diff,
                selectedIds,
                db,
                facilityId: facId,
                existingData: { surgeons }
            });
            if (receipt.errors.length > 0) {
                setSisCaseError(`Loaded with ${receipt.errors.length} error(s): ${receipt.errors.slice(0, 3).join(' | ')}`);
                setSisCaseNotice(`Partial sync: ${receipt.inserted} new & ${receipt.updated} updated (${receipt.skipped} skipped). Staged rows kept for review.`);
                return;
            }
            clearStagedSisCasesForScheduler();
            setStagedSisCases(null);
            setShowSisCasePreview(false);
            setSisCaseSurgeonOverrides({});
            if (typeof onRefreshSurgeries === 'function') {
                await onRefreshSurgeries();
            }
            setSisCaseNotice(`Loaded ${receipt.inserted} new & updated ${receipt.updated} surgical case(s) from SIS (${receipt.skipped} skipped).`);
        } catch (err) {
            setSisCaseError(err?.message || 'Failed to load matched surgeries into Case Log.');
        } finally {
            setSisCaseCommitBusy(false);
        }
    };

    const handleClearStagedSisCases = () => {
        clearStagedSisCasesForScheduler();
        setStagedSisCases(null);
        setShowSisCasePreview(false);
        setSisCaseSurgeonOverrides({});
        setSisCaseError('');
        setSisCaseNotice('');
    };

    const [caseLogViewMode, setCaseLogViewMode] = useState(() => {
        try {
            const saved = localStorage.getItem('asc_case_log_view_mode');
            return saved === 'cards' || saved === 'matrix' ? saved : 'list';
        } catch {
            return 'list';
        }
    });
    const [previewMatrixCase, setPreviewMatrixCase] = useState(null);
    const updateCaseLogViewMode = useCallback((mode) => {
        const next = mode === 'cards' || mode === 'matrix' ? mode : 'list';
        setCaseLogViewMode(next);
        try {
            localStorage.setItem('asc_case_log_view_mode', next);
        } catch {
            // ignore storage quota / privacy errors
        }
    }, []);

    const session = db.getSession();
    const isSuperAdmin = propIsSuperAdmin !== undefined ? propIsSuperAdmin : (session?.role === 'super_admin');

    useEffect(() => {
        if (facilities && facilities.length > 0) {
            setFacilitiesList(facilities);
        } else {
            db.getFacilities().then(res => {
                if (res && res.length > 0) setFacilitiesList(res);
            }).catch(console.error);
        }
    }, [facilities]);

    const refreshOrBlocks = useCallback((facilityIdOverride = null) => {
        const targetFac = facilityIdOverride || activeFacility?.id || db.getActiveFacility()?.id;
        db.getORBlockSchedule(targetFac).then(res => setOrBlocks(Array.isArray(res) ? res : [])).catch(console.error);
        if (db.getORBlockDefinitions) {
            db.getORBlockDefinitions(targetFac).then(res => setOrBlockDefinitions(Array.isArray(res) ? res : [])).catch(() => {});
        }
    }, [activeFacility?.id]);

    useEffect(() => {
        const targetFac = activeFacility?.id || db.getActiveFacility()?.id;
        db.getOTExtraCosts(targetFac).then(setOtExtraCosts).catch(console.error);
        refreshOrBlocks(targetFac);
        db.getStaff(targetFac).then(setStaffList).catch(console.error);
        db.getOperatingRooms(targetFac).then(rooms => {
            if (Array.isArray(rooms)) setOperatingRoomsList(rooms);
        }).catch(console.error);
    }, [activeFacility?.id, refreshOrBlocks]);

    useEffect(() => {
        const onBlocksUpdated = () => refreshOrBlocks();
        window.addEventListener('asc_or_blocks_updated', onBlocksUpdated);
        return () => window.removeEventListener('asc_or_blocks_updated', onBlocksUpdated);
    }, [refreshOrBlocks]);

    const getOperatingRoomOptionValue = (room) => {
        if (!room) return '';
        const rawName = room.name || room.room_name;
        const rawNum = room.room_number != null ? String(room.room_number).trim() : '';
        return rawName || (rawNum ? (rawNum.toUpperCase().startsWith('OR') ? rawNum : `OR ${rawNum}`) : '');
    };

    const orRoomOptions = useMemo(() => {
        const seen = new Set();
        const options = [];
        const addOption = (value, label = value) => {
            const key = String(value || '').trim();
            if (!key || seen.has(key.toLowerCase())) return;
            seen.add(key.toLowerCase());
            options.push({ value: key, label: label || key });
        };

        // 1. Rooms from Supabase operating_rooms / facility master (exclude decommissioned)
        const activeDbRooms = (operatingRoomsList || []).filter(
            (room) => String(room.operating_status || 'OPERATIONAL').toUpperCase() !== 'DECOMMISSIONED'
        );

        activeDbRooms.forEach((room) => {
            const rawName = room.name || room.room_name;
            const rawNum = room.room_number != null ? String(room.room_number).trim() : '';
            const value = getOperatingRoomOptionValue(room);
            if (value) {
                addOption(value, rawName && rawNum && !rawName.includes(rawNum) ? `${rawName} (Room ${rawNum})` : value);
            }
        });

        // 2. Fallback only when no DB operating rooms exist for the facility
        if (options.length === 0) {
            ['OR 1', 'OR 2', 'OR 3', 'OR 4'].forEach((fallbackName) => {
                addOption(fallbackName, fallbackName);
            });
        }

        return options;
    }, [operatingRoomsList]);

    const [actualTimingManuallyEdited, setActualTimingManuallyEdited] = useState(false);
    const [formData, setFormData] = useState({
        facilityId: activeFacility?.id || '',
        patientId: '',
        doctorName: '',
        date: new Date().toISOString().split('T')[0],
        startTime: '08:00',
        durationMinutes: 60,
        turnoverTime: 20,
        selectedCptCodes: [],
        procedureLines: [],
        trayCost: 0,
        paymentModel: 'Insurance',
        caseClassification: 'Elective',
        status: 'Scheduled',
        selfPayAnesthesiaFee: 0,
        preOpDiagnosis: '',
        clinicalNotes: '',
        suppliesCost: 0,
        implantsCost: 0,
        medicationsCost: 0,
        labourCost: 0,
        orRoomCost: 0,
        actualStartTime: '08:00',
        actualEndTime: computeEndTime('08:00', 60),
        actualDurationMinutes: 60,
        writeOff: 0,
        discountAmount: 0,
        isProbono: false,
        orRoom: 'OR 1',
        cptExpenses: {},
        applyFixedCosmeticFee: false,
        cosmeticFacilityFee: calculateCosmeticFees(60).facilityFee,
        cosmeticAnesthesiaFee: 0,
        patientPrepayment: 0,
        prepaymentMethod: 'CARD',
        prepaymentDate: '',
        prepaymentReference: '',
        circulatorStaffId: '',
        scrubStaffId: '',
        anesthesiaStaffId: '',
        asaStatus: 'ASA_II',
        anesthesiaTechnique: 'General_GETA',
        orStaffIds: [],
        calculateStaffFee: false
    });

    const targetDate = formData?.date;
    const availableSurgeons = useMemo(() => {
        if (!targetDate || !surgeons || surgeons.length === 0) return surgeons;
        return surgeons.filter(surgeon =>
            surgeonHasBlockOnDate(surgeon, targetDate, orBlocks, orBlockDefinitions)
        );
    }, [targetDate, surgeons, orBlocks, orBlockDefinitions]);

    // Classify every surgeon as Block Holder (today vs other day) or Open-Pool / Non-Block
    const selectableSurgeons = useMemo(() => {
        if (!surgeons || surgeons.length === 0) return [];
        const blockTodayIds = new Set((availableSurgeons || []).map(s => s.id));
        const withBlockToday = [];
        const blockHoldersOtherDay = [];
        const openPool = [];

        surgeons.forEach(s => {
            const hasBlock = blockTodayIds.has(s.id);
            const isBlockHolder = hasBlock || surgeonHoldsAnyBlock(s, orBlocks, orBlockDefinitions);
            const entry = { ...s, hasBlock, isBlockHolder };
            if (hasBlock) {
                withBlockToday.push(entry);
            } else if (isBlockHolder) {
                blockHoldersOtherDay.push(entry);
            } else {
                openPool.push(entry);
            }
        });

        return [...withBlockToday, ...blockHoldersOtherDay, ...openPool];
    }, [surgeons, availableSurgeons, orBlocks, orBlockDefinitions]);

    const selectedSurgeonMeta = useMemo(() => {
        if (!formData.doctorName || selectableSurgeons.length === 0) return null;
        const cleanInput = String(formData.doctorName).replace(/^Dr\.\s*/i, '').trim().toLowerCase();
        return selectableSurgeons.find(s => {
            const label1 = `Dr. ${s.lastname} ${s.firstname}`.trim().toLowerCase();
            const label2 = `${s.lastname} ${s.firstname}`.trim().toLowerCase();
            const label3 = `${s.firstname} ${s.lastname}`.trim().toLowerCase();
            return (
                s.name === formData.doctorName ||
                label1 === String(formData.doctorName).trim().toLowerCase() ||
                label2 === cleanInput ||
                label3 === cleanInput
            );
        }) || null;
    }, [formData.doctorName, selectableSurgeons]);

    // Typical time for the selected procedures, from this surgeon's own completed cases
    const surgeonDurationHint = useMemo(() => {
        if (!isFormOpen || !formData.doctorName || formData.selectedCptCodes.length === 0) return null;
        const surgeon = findSurgeonByFormName(surgeons, formData.doctorName);
        if (!surgeon) return null;
        const suggestion = suggestDurationFromPattern(
            buildSurgeonPattern({ surgeon, surgeries: historySurgeries, excludeSurgeryId: editingSurgery?.id }),
            formData.selectedCptCodes
        );
        // Round up to the 15-minute steps the duration list offers
        return suggestion ? { ...suggestion, bookMinutes: Math.min(600, Math.ceil(suggestion.minutes / 15) * 15) } : null;
    }, [isFormOpen, formData.doctorName, formData.selectedCptCodes, surgeons, historySurgeries, editingSurgery?.id]);

    const applyDuration = (nextDuration) => {
        setFormData(prev => ({
            ...prev,
            durationMinutes: nextDuration,
            ...(!actualTimingManuallyEdited ? {
                actualStartTime: prev.actualStartTime || prev.startTime,
                actualDurationMinutes: nextDuration,
                actualEndTime: computeEndTime(prev.actualStartTime || prev.startTime, nextDuration)
            } : {})
        }));
    };

    // Pagination state used above

    useEffect(() => {
        if (formData.durationMinutes > 0) {
            const fees = calculateCosmeticFees(formData.durationMinutes);
            const timer = setTimeout(() => {
                setFormData(prev => {
                    if (prev.cosmeticFacilityFee === fees.facilityFee) {
                        return prev;
                    }
                    return {
                        ...prev,
                        cosmeticFacilityFee: fees.facilityFee
                    };
                });
            }, 0);
            return () => clearTimeout(timer);
        }
    }, [formData.durationMinutes]);

    // ----- Reset Form -----
    const handleCancelEdit = () => {
        setEditingSurgery(null);
        setPendingTrayProvenance(null);
        setActualTimingManuallyEdited(false);
        setIsFormOpen(false);
        setFormData({
            patientId: '',
            doctorName: '',
            date: new Date().toISOString().split('T')[0],
            startTime: '08:00',
            durationMinutes: 60,
            turnoverTime: 20,
            selectedCptCodes: [],
            procedureLines: [],
            trayCost: 0,
            paymentModel: 'Insurance',
            caseClassification: 'Elective',
            status: 'Scheduled',
            selfPayAnesthesiaFee: 0,
            preOpDiagnosis: '',
            clinicalNotes: '',
            suppliesCost: 0,
            implantsCost: 0,
            medicationsCost: 0,
            labourCost: 0,
            orRoomCost: 0,
            actualStartTime: '08:00',
            actualEndTime: computeEndTime('08:00', 60),
            actualDurationMinutes: 60,
            writeOff: 0,
            discountAmount: 0,
            isProbono: false,
            orRoom: 'OR 1',
            cptExpenses: {},
            applyFixedCosmeticFee: false,
            cosmeticFacilityFee: calculateCosmeticFees(60).facilityFee,
            cosmeticAnesthesiaFee: 0,
            patientPrepayment: 0,
            prepaymentMethod: 'CARD',
            prepaymentDate: '',
            prepaymentReference: '',
            circulatorStaffId: '',
            scrubStaffId: '',
            anesthesiaStaffId: '',
            asaStatus: 'ASA_II',
            anesthesiaTechnique: 'General_GETA',
            orStaffIds: [],
            calculateStaffFee: false,
            facilityId: activeFacility?.id || (facilitiesList[0]?.id || '')
        });
    };

    const selectedSurgeon = useMemo(() => {
        return surgeons.find(s => s.name === formData.doctorName || `${s.lastname} ${s.firstname}`.trim() === formData.doctorName.replace(/^Dr\.\s*/i, '').trim());
    }, [surgeons, formData.doctorName]);

    const isCosmeticSurgeon = selectedSurgeon?.is_cosmetic_surgeon ||
        selectedSurgeon?.specialty?.toLowerCase().includes('plastic') ||
        selectedSurgeon?.specialty?.toLowerCase().includes('cosmetic');

    const toggleForm = () => {
        if (isFormOpen) {
            handleCancelEdit();
        } else {
            setIsFormOpen(true);
        }
    };

    // ----- Edit Surgery -----
    const handleEdit = (surgery) => {
        setEditingSurgery(surgery);
        setPendingTrayProvenance(null);

        // Fetch tray_cost with notes fallback
        let trayCostVal = parseFloat(surgery.tray_cost || 0);
        if (trayCostVal === 0 && surgery.notes) {
            const match = surgery.notes.match(/\[Tray Cost:\s*([\d.]+)\]/);
            if (match) {
                trayCostVal = parseFloat(match[1]);
            }
        }

        // Parse CPT codes array
        let selectedCpts = [];
        if (Array.isArray(surgery.cpt_codes)) {
            selectedCpts = surgery.cpt_codes.map(String);
        } else if (typeof surgery.cpt_codes === 'string') {
            try {
                const parsed = JSON.parse(surgery.cpt_codes);
                if (Array.isArray(parsed)) {
                    selectedCpts = parsed.map(String);
                } else {
                    selectedCpts = [String(parsed)];
                }
            } catch {
                selectedCpts = surgery.cpt_codes.split(',').map(s => s.trim()).filter(Boolean);
            }
        }

        let calcCptExpenses = {};
        let calcSupplies = 0;
        let calcImplants = 0;
        let calcMeds = 0;
        let calcTray = 0;
        let calcLabour = 0;
        let calcOrRoom = 0;

        if (surgery.cpt_expenses && typeof surgery.cpt_expenses === 'object' && Object.keys(surgery.cpt_expenses).length > 0) {
            calcCptExpenses = JSON.parse(JSON.stringify(surgery.cpt_expenses));

            selectedCpts.forEach(code => {
                const exp = calcCptExpenses[code];
                if (exp && typeof exp === 'object') {
                    calcSupplies += parseFloat(exp.suppliesCost || 0);
                    calcImplants += parseFloat(exp.implantsCost || 0);
                    calcMeds += parseFloat(exp.medicationsCost || 0);
                    calcTray += parseFloat(exp.trayCost || 0);
                    calcLabour += parseFloat(exp.labourCost || 0);
                    calcOrRoom += parseFloat(exp.orRoomCost || 0);
                }
            });
        } else {
            selectedCpts.forEach(code => {
                const extraCostData = otExtraCosts.find(c => String(c.cpt_codes) === String(code));

                const exp = {
                    suppliesCost: parseFloat(extraCostData?.supply_cost || 0),
                    implantsCost: parseFloat(extraCostData?.implant_cost || 0),
                    medicationsCost: parseFloat(extraCostData?.medication_cost || 0),
                    trayCost: parseFloat(extraCostData?.tray_cost || 0),
                    labourCost: parseFloat(extraCostData?.labour_cost || 0),
                    orRoomCost: parseFloat(extraCostData?.or_room_cost || 0)
                };
                calcCptExpenses[code] = exp;

                calcSupplies += exp.suppliesCost;
                calcImplants += exp.implantsCost;
                calcMeds += exp.medicationsCost;
                calcTray += exp.trayCost;
                calcLabour += exp.labourCost;
                calcOrRoom += exp.orRoomCost;
            });
        }

        // Distribute any discrepancy (e.g. from past custom edits) to the first selected CPT
        if (selectedCpts.length > 0) {
            const first = selectedCpts[0];
            if (!calcCptExpenses[first] || typeof calcCptExpenses[first] !== 'object' || Array.isArray(calcCptExpenses[first])) {
                calcCptExpenses[first] = {
                    suppliesCost: 0,
                    implantsCost: 0,
                    medicationsCost: 0,
                    trayCost: 0,
                    labourCost: 0,
                    orRoomCost: 0
                };
            }
            const firstExp = calcCptExpenses[first];
            const dbSupplies = parseFloat(surgery.supplies_cost || calcSupplies || 0);
            const dbImplants = parseFloat(surgery.implants_cost || calcImplants || 0);
            const dbMeds = parseFloat(surgery.medications_cost || calcMeds || 0);
            const dbTray = parseFloat(trayCostVal || calcTray || 0);
            const dbLabour = parseFloat(surgery.actual_labor_cost || calcLabour || 0);
            const dbOrRoom = parseFloat(surgery.actual_room_cost || calcOrRoom || 0);

            if (calcSupplies !== dbSupplies) firstExp.suppliesCost = Math.max(0, (parseFloat(firstExp.suppliesCost) || 0) + (dbSupplies - calcSupplies));
            if (calcImplants !== dbImplants) firstExp.implantsCost = Math.max(0, (parseFloat(firstExp.implantsCost) || 0) + (dbImplants - calcImplants));
            if (calcMeds !== dbMeds) firstExp.medicationsCost = Math.max(0, (parseFloat(firstExp.medicationsCost) || 0) + (dbMeds - calcMeds));
            if (calcTray !== dbTray) firstExp.trayCost = Math.max(0, (parseFloat(firstExp.trayCost) || 0) + (dbTray - calcTray));
            if (calcLabour !== dbLabour) firstExp.labourCost = Math.max(0, (parseFloat(firstExp.labourCost) || 0) + (dbLabour - calcLabour));
            if (calcOrRoom !== dbOrRoom) firstExp.orRoomCost = Math.max(0, (parseFloat(firstExp.orRoomCost) || 0) + (dbOrRoom - calcOrRoom));
        }

        // Format the doctorName exactly how the dropdown expects it
        let formattedDoctorName = surgery.doctor_name || '';
        if (formattedDoctorName && surgeons && surgeons.length > 0) {
            const cleanDbName = formattedDoctorName.replace(/^Dr\.\s*/i, '').trim();
            const surgeonObj = surgeons.find(s =>
                s.name === formattedDoctorName ||
                `${s.firstname} ${s.lastname}`.trim() === cleanDbName ||
                `${s.lastname} ${s.firstname}`.trim() === cleanDbName
            );
            if (surgeonObj) {
                formattedDoctorName = `Dr. ${surgeonObj.lastname} ${surgeonObj.firstname}`.trim();
            }
        }

        const editFacId = surgery.facility_id || activeFacility?.id || null;
        const editDos = surgery.date || formData.date || null;
        const initialProcedures = selectedCpts.map((cCode, idx) => {
            const cpt = resolveCptVersionForDate(cptCodes, cCode, editDos, editFacId) ||
                cptCodes.find(c => String(c.code) === String(cCode));
            return {
                code: cCode,
                cpt_code_id: cpt?.id || null,
                procedure_description: cpt?.description || '',
                units: 1,
                modifiers: [],
                laterality: 'NOT_APPLICABLE',
                sequence_rank: idx + 1,
                is_primary: idx === 0,
                coding_status: 'Coded',
                gross_charge: parseFloat(cpt?.gross_charge || 0),
                baseline_charge: parseFloat(cpt?.gross_charge || 0),
                contracted_reimbursement: parseFloat(cpt?.reimbursement || 0)
            };
        });

        const resolvedActualStart = formatTimeForInput(surgery.actual_start_time || surgery.start_time);
        const resolvedActualDur = surgery.actual_duration_minutes || surgery.duration_minutes || 0;
        const resolvedActualEnd = formatTimeForInput(surgery.actual_end_time) || computeEndTime(resolvedActualStart, resolvedActualDur);
        setActualTimingManuallyEdited(Boolean(surgery.actual_end_time));

        setFormData({
            patientId: surgery.patient_id || '',
            doctorName: formattedDoctorName,
            date: surgery.date || '',
            startTime: formatTimeForInput(surgery.start_time),
            durationMinutes: surgery.duration_minutes || 60,
            turnoverTime: surgery.turnover_time ?? 20,
            selectedCptCodes: selectedCpts,
            procedureLines: initialProcedures,
            trayCost: trayCostVal || calcTray || 0,
            paymentModel: surgery.payment_model || (surgery.is_probono ? 'Pro_Bono' : ((surgery.notes && surgery.notes.includes('Fixed Facility Fee Case')) ? 'Cosmetic_Fixed' : 'Insurance')),
            caseClassification: surgery.case_classification || 'Elective',
            status: surgery.status || 'Scheduled',
            selfPayAnesthesiaFee: parseFloat(surgery.self_pay_anesthesia_fee || 0),
            preOpDiagnosis: surgery.pre_op_diagnosis || '',
            clinicalNotes: surgery.clinical_notes || '',
            suppliesCost: surgery.supplies_cost || calcSupplies || 0,
            implantsCost: surgery.implants_cost || calcImplants || 0,
            medicationsCost: surgery.medications_cost || calcMeds || 0,
            labourCost: surgery.actual_labor_cost || calcLabour || 0,
            orRoomCost: surgery.actual_room_cost || calcOrRoom || 0,
            actualStartTime: resolvedActualStart,
            actualEndTime: resolvedActualEnd,
            actualDurationMinutes: resolvedActualDur,
            writeOff: surgery.write_off || 0,
            discountAmount: parseFloat(surgery.discount_amount ?? surgery.discount ?? 0) || 0,
            isProbono: surgery.payment_model === 'Pro_Bono' || !!surgery.is_probono,
            orRoom: (() => {
                const matchedById = surgery.operating_room_id
                    ? operatingRoomsList.find(r => r.id === surgery.operating_room_id)
                    : null;
                if (matchedById) return getOperatingRoomOptionValue(matchedById);
                if (surgery.operating_rooms) {
                    const fromJoined = getOperatingRoomOptionValue(surgery.operating_rooms);
                    if (fromJoined) return fromJoined;
                }
                return surgery.or_room ? (String(surgery.or_room).startsWith('OR') ? surgery.or_room : `OR ${surgery.or_room}`) : (orRoomOptions[0]?.value || 'OR 1');
            })(),
            cptExpenses: calcCptExpenses,
            applyFixedCosmeticFee: surgery.payment_model === 'Cosmetic_Fixed' || parseFloat(surgery.cosmetic_facility_fee || 0) > 0,
            cosmeticFacilityFee: parseFloat(surgery.cosmetic_facility_fee) || calculateCosmeticFees(surgery.duration_minutes || 60).facilityFee,
            cosmeticAnesthesiaFee: parseFloat(surgery.cosmetic_anesthesia_fee || 0),
            patientPrepayment: parseFloat(surgery.patient_prepayment || 0),
            prepaymentMethod: surgery.prepayment_method || 'CARD',
            prepaymentDate: (surgery.prepayment_date || '').slice(0, 10),
            prepaymentReference: surgery.prepayment_reference || '',
            circulatorStaffId: '',
            scrubStaffId: '',
            anesthesiaStaffId: '',
            asaStatus: 'ASA_II',
            anesthesiaTechnique: 'General_GETA',
            orStaffIds: surgery.cpt_expenses?._or_staff_ids || [],
            calculateStaffFee: surgery.cpt_expenses?._calculate_staff_fee || false,
            facilityId: surgery.facility_id || activeFacility?.id || (facilitiesList[0]?.id || '')
        });

        if (surgery.id) {
            // Load 1NF CPT procedure line items
            db.getSurgeryProcedures(surgery.id).then(fetchedProcs => {
                if (fetchedProcs && fetchedProcs.length > 0) {
                    const mapped = fetchedProcs.map((p, idx) => ({
                        id: p.id,
                        code: p.cpt_codes?.code || p.cpt_code || '',
                        cpt_code_id: p.cpt_code_id,
                        procedure_description: p.procedure_description || p.cpt_codes?.description || '',
                        payment_indicator: p.cpt_codes?.payment_indicator || (['A2', 'G2', 'J8', 'N1', 'P3', 'P2', 'R2', 'Z2', 'K2', 'C', 'E5'].includes(p.cpt_codes?.procedure_indicator) ? p.cpt_codes?.procedure_indicator : (p.cpt_codes ? 'A2' : 'N/A')),
                        is_device_intensive: Boolean(p.cpt_codes?.is_device_intensive || p.cpt_codes?.payment_indicator === 'J8' || p.cpt_codes?.procedure_indicator === 'J8'),
                        device_offset_amount: parseFloat(p.cpt_codes?.device_offset_amount || 0),
                        coverage_status: p.cpt_codes?.coverage_status || (p.cpt_codes?.payment_indicator === 'C' ? 'Inpatient_Only' : (p.cpt_codes?.payment_indicator === 'E5' ? 'Non_Covered' : (p.cpt_codes?.payment_indicator === 'N1' ? 'Packaged' : 'Covered_Surgical'))),
                        units: Math.max(1, parseInt(p.units) || 1),
                        modifiers: Array.isArray(p.modifiers) ? p.modifiers : [],
                        laterality: p.laterality || 'NOT_APPLICABLE',
                        sequence_rank: p.sequence_rank || (idx + 1),
                        is_primary: p.is_primary !== undefined ? p.is_primary : (idx === 0),
                        coding_status: p.coding_status || 'Coded',
                        gross_charge: parseFloat(p.line_gross_charge || p.baseline_charge || p.cpt_codes?.gross_charge || 0),
                        baseline_charge: parseFloat(p.baseline_charge || p.cpt_codes?.gross_charge || 0),
                        contracted_reimbursement: parseFloat(p.contracted_reimbursement || p.cpt_codes?.reimbursement || 0)
                    }));
                    setFormData(prev => ({
                        ...prev,
                        procedureLines: mapped
                    }));
                }
            }).catch(console.error);

            // Phase 36: Load 1NF Case Staff Assignments
            db.getCaseStaffAssignments(surgery.id).then(assignments => {
                if (assignments && assignments.length > 0) {
                    const circ = assignments.find(a => a.assigned_role === 'Circulating_Nurse');
                    const scrub = assignments.find(a => a.assigned_role === 'Scrub_Tech' || a.assigned_role === 'Scrub_Nurse');
                    const anes = assignments.find(a => a.assigned_role === 'Anesthesiologist_Attending' || a.assigned_role === 'CRNA_Assigned');
                    setFormData(prev => ({
                        ...prev,
                        circulatorStaffId: circ ? String(circ.staff_id) : prev.circulatorStaffId,
                        scrubStaffId: scrub ? String(scrub.staff_id) : prev.scrubStaffId,
                        anesthesiaStaffId: anes ? String(anes.staff_id) : prev.anesthesiaStaffId
                    }));
                } else if (surgery.cpt_expenses?._or_staff_ids && surgery.cpt_expenses._or_staff_ids.length > 0) {
                    // Fallback to legacy snapshot
                    const legacyIds = surgery.cpt_expenses._or_staff_ids;
                    const circStaff = staffList.find(s => legacyIds.includes(s.id) && s.department === 'Operating Room RN');
                    const scrubStaff = staffList.find(s => legacyIds.includes(s.id) && s.department === 'Scrub Tech');
                    setFormData(prev => ({
                        ...prev,
                        circulatorStaffId: circStaff ? String(circStaff.id) : prev.circulatorStaffId,
                        scrubStaffId: scrubStaff ? String(scrubStaff.id) : prev.scrubStaffId
                    }));
                }
            }).catch(console.error);

            // Phase 36: Load 1NF Clinical Anesthesia Record
            db.getAnesthesiaRecord(surgery.id).then(anesRecord => {
                if (anesRecord) {
                    setFormData(prev => ({
                        ...prev,
                        anesthesiaStaffId: anesRecord.provider_id ? String(anesRecord.provider_id) : prev.anesthesiaStaffId,
                        asaStatus: anesRecord.asa_status || prev.asaStatus,
                        anesthesiaTechnique: anesRecord.anesthesia_technique || prev.anesthesiaTechnique
                    }));
                }
            }).catch(console.error);
        }

        setIsFormOpen(true);
        setTimeout(() => {
            const el = document.getElementById('surgery-form-section');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
        }, 100);
    };

    // ----- PDF Download Helper -----
    const downloadNotesAsPDF = (surgery, preOptNotes, postOptNotes) => {
        try {
            // Create jsPDF instance
            const pdf = new jsPDF({
                orientation: 'p',
                unit: 'mm',
                format: 'a4'
            });

            // Set fonts and colors
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            let yPosition = 20;
            const margin = 15;
            const contentWidth = pageWidth - (margin * 2);

            // Add header
            pdf.setFillColor(59, 130, 246); // Blue background
            pdf.rect(margin - 5, 10, pageWidth - (margin - 5) * 2, 25, 'F');

            pdf.setTextColor(255, 255, 255);
            pdf.setFontSize(24);
            pdf.text('Surgery Notes', margin, 22);

            // Add surgery info
            pdf.setTextColor(0, 0, 0);
            pdf.setFontSize(11);
            yPosition = 40;
            pdf.text(`Patient ID: ${surgery.patient_id || 'N/A'}`, margin, yPosition);
            yPosition += 6;
            pdf.text(`Date: ${surgery.date || 'N/A'}`, margin, yPosition);
            yPosition += 6;
            pdf.text(`Surgeon: ${surgery.doctor_name || 'N/A'}`, margin, yPosition);
            yPosition += 12;

            // Add Pre-Operative section
            pdf.setFillColor(243, 244, 246); // Light gray background
            pdf.rect(margin, yPosition - 5, contentWidth, 8, 'F');
            pdf.setFontSize(13);
            pdf.setFont(undefined, 'bold');
            pdf.setTextColor(59, 130, 246);
            pdf.text('Pre-Operative Findings', margin + 3, yPosition);
            yPosition += 12;

            // Add Pre-Opt content with text wrapping
            pdf.setFont(undefined, 'normal');
            pdf.setFontSize(10);
            pdf.setTextColor(0, 0, 0);
            const preOptText = preOptNotes || 'No pre-operative notes added';
            const preOptLines = pdf.splitTextToSize(preOptText, contentWidth - 2);
            pdf.text(preOptLines, margin + 1, yPosition);
            yPosition += preOptLines.length * 5 + 10;

            // Check if we need a new page
            if (yPosition > pageHeight - 30) {
                pdf.addPage();
                yPosition = 20;
            }

            // Add Post-Operative section
            pdf.setFillColor(243, 244, 246);
            pdf.rect(margin, yPosition - 5, contentWidth, 8, 'F');
            pdf.setFontSize(13);
            pdf.setFont(undefined, 'bold');
            pdf.setTextColor(59, 130, 246);
            pdf.text('Post-Operative Summary', margin + 3, yPosition);
            yPosition += 12;

            // Add Post-Opt content with text wrapping
            pdf.setFont(undefined, 'normal');
            pdf.setFontSize(10);
            pdf.setTextColor(0, 0, 0);
            const postOptText = postOptNotes || 'No post-operative notes added';
            const postOptLines = pdf.splitTextToSize(postOptText, contentWidth - 2);
            pdf.text(postOptLines, margin + 1, yPosition);
            yPosition += postOptLines.length * 5 + 15;

            // Add footer
            pdf.setFontSize(9);
            pdf.setTextColor(153, 153, 153);
            pdf.text(`Generated on: ${new Date().toLocaleString()}`, margin, pageHeight - 15);
            pdf.text('ASC Profitability Platform - Surgery Log & OR Schedule', margin, pageHeight - 10);

            // Download PDF
            const fileName = `Surgery_Notes_${surgery.patient_id}_${surgery.date}.pdf`;
            pdf.save(fileName);

            // Phase 25: Audit Operative Notes PDF Export
            try {
                db.logExportAuditEvent({
                    exportType: 'PDF',
                    tableName: 'surgeries',
                    recordCount: 1,
                    filterMetadata: {
                        surgery_id: surgery.id,
                        patient_id: surgery.patient_id,
                        doctor_name: surgery.doctor_name,
                        date: surgery.date
                    }
                });
            } catch {
                // Non-blocking telemetry
            }

            Swal.fire('Success', 'PDF downloaded successfully!', 'success');
        } catch (error) {
            console.error('Error generating PDF:', error);
            Swal.fire('Error', 'Failed to generate PDF', 'error');
        }
    };

    // ----- Notes Handler -----
    const handleNotes = (surgery) => {
        // Parse existing notes (if stored as JSON)
        let preOptNotes = '';
        let postOptNotes = '';
        let isOldFormat = false;

        try {
            if (surgery.notes && typeof surgery.notes === 'string') {
                // Check if it's JSON format or old text format
                if (surgery.notes.startsWith('{')) {
                    const parsed = JSON.parse(surgery.notes);
                    preOptNotes = parsed.preOpt || '';
                    postOptNotes = parsed.postOpt || '';
                } else {
                    // Old format detected - don't load it automatically
                    isOldFormat = true;
                }
            }
        } catch {
            // If parsing fails, treat as old format
            isOldFormat = true;
        }

        const notesHtml = `
            <div style="text-align: left; width: 100%;">
                <div style="display: flex; gap: 12px; margin-bottom: 16px; border-bottom: 2px solid #e5e7eb;">
                    <button id="tab-preopt" class="notes-tab active" style="flex: 1; padding: 12px; background: #3b82f6; color: white; border: none; border-radius: 4px 4px 0 0; cursor: pointer; font-weight: 600;">
                        Pre-Operative Findings
                    </button>
                    <button id="tab-postopt" class="notes-tab" style="flex: 1; padding: 12px; background: #9ca3af; color: white; border: none; border-radius: 4px 4px 0 0; cursor: pointer; font-weight: 600;">
                        Post-Operative Summary
                    </button>
                </div>
                
                ${isOldFormat ? `<div style="background: #fef3c7; border: 1px solid #f59e0b; padding: 12px; border-radius: 6px; margin-bottom: 12px; font-size: 0.9rem; color: #92400e;">
                    ⚠️ <strong>Note:</strong> Old notes format detected. Starting fresh with empty fields. Previous data will not be loaded.
                </div>` : ''}
                
                <div style="margin-bottom: 12px; padding: 0 8px;">
                    <p style="margin: 0 0 8px 0; font-size: 0.85rem; color: #6b7280;">
                        <strong>Patient:</strong> ${surgery.patient_id || 'N/A'} | 
                        <strong>Date:</strong> ${surgery.date || 'N/A'} | 
                        <strong>Surgeon:</strong> ${surgery.doctor_name || 'N/A'}
                    </p>
                </div>
                
                <div id="tab-content-preopt" style="display: block;">
                    <label style="display: block; font-weight: 600; margin-bottom: 8px; font-size: 0.9rem;">Key Findings & Pre-Operative Notes</label>
                    <textarea id="preOptInput" placeholder="Enter pre-operative findings, key observations, patient assessment, examination findings..." style="width: 100%; height: 250px; border: 1px solid #d1d5db; border-radius: 6px; padding: 12px; font-family: Arial, sans-serif; font-size: 0.9rem; resize: none;">${preOptNotes}</textarea>
                </div>
                
                <div id="tab-content-postopt" style="display: none;">
                    <label style="display: block; font-weight: 600; margin-bottom: 8px; font-size: 0.9rem;">Post-Operative Notes & Summary</label>
                    <textarea id="postOptInput" placeholder="Enter post-operative summary, procedure details, findings during surgery, complications (if any), next steps..." style="width: 100%; height: 250px; border: 1px solid #d1d5db; border-radius: 6px; padding: 12px; font-family: Arial, sans-serif; font-size: 0.9rem; resize: none;">${postOptNotes}</textarea>
                </div>
            </div>
        `;

        Swal.fire({
            title: 'Surgery Notes',
            html: notesHtml,
            icon: 'info',
            width: '700px', maxWidth: '95vw',
            showCancelButton: true,
            confirmButtonText: 'Save Notes',
            cancelButtonText: 'Cancel',
            didOpen: (modal) => {
                const preOptTab = modal.querySelector('#tab-preopt');
                const postOptTab = modal.querySelector('#tab-postopt');
                const preOptContent = modal.querySelector('#tab-content-preopt');
                const postOptContent = modal.querySelector('#tab-content-postopt');
                const preOptInput = modal.querySelector('#preOptInput');
                const postOptInput = modal.querySelector('#postOptInput');

                // Tab switching logic
                preOptTab.addEventListener('click', () => {
                    preOptContent.style.display = 'block';
                    postOptContent.style.display = 'none';
                    preOptTab.style.background = '#3b82f6';
                    postOptTab.style.background = '#9ca3af';
                    preOptInput.focus();
                });

                postOptTab.addEventListener('click', () => {
                    preOptContent.style.display = 'none';
                    postOptContent.style.display = 'block';
                    postOptTab.style.background = '#3b82f6';
                    preOptTab.style.background = '#9ca3af';
                    postOptInput.focus();
                });

                // Add download button to modal
                const modalFooter = modal.querySelector('.swal2-actions');
                if (modalFooter) {
                    const downloadBtn = document.createElement('button');
                    downloadBtn.className = 'swal2-confirm';
                    downloadBtn.style.background = '#10b981';
                    downloadBtn.style.border = 'none';
                    downloadBtn.style.color = 'white';
                    downloadBtn.style.padding = '10px 20px';
                    downloadBtn.style.fontSize = '15px';
                    downloadBtn.style.fontWeight = '600';
                    downloadBtn.style.borderRadius = '6px';
                    downloadBtn.style.cursor = 'pointer';
                    downloadBtn.style.display = 'flex';
                    downloadBtn.style.alignItems = 'center';
                    downloadBtn.style.gap = '8px';
                    downloadBtn.style.transition = 'all 0.3s ease';
                    downloadBtn.innerHTML = '<svg style="width: 18px; height: 18px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg><span>Download PDF</span>';

                    // Hover effect
                    downloadBtn.addEventListener('mouseover', () => {
                        downloadBtn.style.background = '#059669';
                        downloadBtn.style.transform = 'translateY(-2px)';
                        downloadBtn.style.boxShadow = '0 4px 12px rgba(16, 185, 129, 0.4)';
                    });

                    downloadBtn.addEventListener('mouseout', () => {
                        downloadBtn.style.background = '#10b981';
                        downloadBtn.style.transform = 'translateY(0)';
                        downloadBtn.style.boxShadow = 'none';
                    });

                    downloadBtn.onclick = () => {
                        const preOptInp = Swal.getHtmlContainer().querySelector('#preOptInput');
                        const postOptInp = Swal.getHtmlContainer().querySelector('#postOptInput');
                        downloadNotesAsPDF(surgery, preOptInp.value, postOptInp.value);
                    };
                    modalFooter.insertBefore(downloadBtn, modalFooter.firstChild);
                }

                preOptInput.focus();
            }
        }).then(async (result) => {
            if (result.isConfirmed) {
                const preOptInput = Swal.getHtmlContainer().querySelector('#preOptInput');
                const postOptInput = Swal.getHtmlContainer().querySelector('#postOptInput');

                const notesData = {
                    preOpt: preOptInput.value,
                    postOpt: postOptInput.value
                };

                // Update surgery notes in database as JSON
                try {
                    const notesString = JSON.stringify(notesData);
                    await db.updateSurgery(surgery.id, { notes: notesString });

                    // Update the local surgery object so reopening the modal shows updated data
                    surgery.notes = notesString;

                    // Refresh the surgeries list
                    if (onUpdate) onUpdate();
                    Swal.fire('Success', 'Notes saved successfully!', 'success');
                } catch (error) {
                    console.error('Error saving notes:', error);
                    Swal.fire('Error', 'Failed to save notes', 'error');
                }
            }
        });
    };

    // ----- Submit Handler -----
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!formData.patientId || !formData.doctorName || !formData.startTime) {
            Swal.fire({
                title: 'Error',
                text: 'Please select a patient, surgeon, and start time.',
                icon: 'error',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
            return;
        }

        const selectedSurgeonObj = findSurgeonByFormName(surgeons, formData.doctorName);

        // Construct tray cost notes fallback format
        let noteText = '';
        if (formData.trayCost > 0) {
            noteText = `[Tray Cost: ${formData.trayCost}]`;
        }

        const useCosmeticOverride = Boolean(
            formData.applyFixedCosmeticFee ||
            formData.paymentModel === 'Cosmetic_Fixed' ||
            (formData.paymentModel === 'Self_Pay' && parseFloat(formData.cosmeticFacilityFee || 0) > 0)
        );

        // Expected Reimbursement logic.
        // Gross charge (billed) and expected reimbursement (allowable) are tracked separately:
        // gross charge must never be saved as expected reimbursement (see FINANCIAL_METRIC_DICTIONARY).
        let reimbursementSum = 0;
        let grossChargeSum = 0;
        let linesMissingAllowable = 0;
        const hasAllowableRate = (cpt) => [cpt.wage_adjusted_rate, cpt.contracted_reimbursement, cpt.reimbursement]
            .some((v) => v !== null && v !== undefined && v !== '');
        if (useCosmeticOverride) {
            reimbursementSum = parseFloat(formData.cosmeticFacilityFee || 0);
            grossChargeSum = reimbursementSum;
            noteText += (noteText ? '; ' : '') + `Fixed Facility Fee Case - Facility: $${reimbursementSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Anesthesia: $${parseFloat(formData.cosmeticAnesthesiaFee || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        } else if (formData.procedureLines && formData.procedureLines.length > 0) {
            const submitFacId = formData.facilityId || activeFacility?.id || null;
            const dateChanged = Boolean(editingSurgery && String(editingSurgery.date || '').slice(0, 10) !== String(formData.date || '').slice(0, 10));
            formData.procedureLines.forEach(line => {
                const codeKey = line.cpt_code || line.code;
                const cpt = resolveCptVersionForDate(cptCodes, codeKey, formData.date, submitFacId) ||
                    cptCodes.find(c => String(c.code) === String(codeKey));
                const rawUnits = parseFloat(line.units || 1);
                const units = Number.isFinite(rawUnits) && rawUnits > 0 ? rawUnits : 1;
                const snapGross = parseFloat(line.gross_charge ?? line.baseline_charge ?? 0);
                const snapReimb = parseFloat(line.contracted_reimbursement ?? 0);
                const useSnapshot = !dateChanged && (snapReimb > 0 || snapGross > 0);
                if (useSnapshot) {
                    grossChargeSum += (snapGross > 0 ? snapGross : parseFloat(cpt?.gross_charge || 0)) * units;
                    reimbursementSum += snapReimb * units;
                } else if (cpt) {
                    grossChargeSum += parseFloat(cpt.gross_charge || 0) * units;
                    if (!hasAllowableRate(cpt)) linesMissingAllowable += 1;
                    reimbursementSum += parseFloat(cpt.wage_adjusted_rate ?? cpt.contracted_reimbursement ?? cpt.reimbursement ?? 0) * units;
                }
            });
        } else {
            const submitFacId = formData.facilityId || activeFacility?.id || null;
            formData.selectedCptCodes.forEach(code => {
                const cpt = resolveCptVersionForDate(cptCodes, code, formData.date, submitFacId) ||
                    cptCodes.find(c => String(c.code) === String(code));
                if (cpt) {
                    grossChargeSum += parseFloat(cpt.gross_charge || 0);
                    if (!hasAllowableRate(cpt)) linesMissingAllowable += 1;
                    reimbursementSum += parseFloat(cpt.wage_adjusted_rate ?? cpt.contracted_reimbursement ?? cpt.reimbursement ?? 0);
                }
            });
        }
        if (linesMissingAllowable > 0) {
            noteText += (noteText ? '; ' : '') + `Expected reimbursement unavailable for ${linesMissingAllowable} CPT line(s): no contracted/allowable rate`;
        }

        // Room Cost & Labor Cost are now directly mapped from the user-entered CPT expense values
        const roomCost = parseFloat(formData.orRoomCost || 0);
        const laborCost = parseFloat(formData.labourCost || 0);

        const allAssignedStaffIds = [...new Set([
            formData.circulatorStaffId ? parseInt(formData.circulatorStaffId) : null,
            formData.scrubStaffId ? parseInt(formData.scrubStaffId) : null,
            ...(formData.orStaffIds || []).map(id => parseInt(id))
        ].filter(Boolean))];

        // Add calculated staff fees if checkbox is checked
        let calculatedStaffFee = 0;
        if (formData.calculateStaffFee && allAssignedStaffIds.length > 0) {
            let totalHourlyRate = 0;
            allAssignedStaffIds.forEach(staffId => {
                const staff = staffList.find(s => s.id === staffId);
                if (staff && staff.hourly_rate) {
                    totalHourlyRate += parseFloat(staff.hourly_rate);
                }
            });
            const durationInHours = (formData.actualDurationMinutes || formData.durationMinutes || 0) / 60;
            calculatedStaffFee = Number((totalHourlyRate * durationInHours).toFixed(2));
        }

        const suppliesCostTotal = parseFloat(formData.suppliesCost || 0) + parseFloat(formData.implantsCost || 0) + parseFloat(formData.medicationsCost || 0) + parseFloat(formData.trayCost || 0);

        // Calculate Full Total based on current UI toggle state
        const internalCost = (includeLaborSupplies ? (roomCost + laborCost + suppliesCostTotal) : 0) + calculatedStaffFee;
        const writeOff = parseFloat(formData.writeOff || 0);
        const discountAmount = Math.max(0, parseFloat(formData.discountAmount || 0) || 0);

        let patientBillTotal;
        if (formData.isProbono) {
            patientBillTotal = 0;
        } else if (useCosmeticOverride) {
            patientBillTotal = Math.max(0, reimbursementSum + roomCost + laborCost + calculatedStaffFee + suppliesCostTotal - writeOff - discountAmount);
        } else {
            patientBillTotal = Math.max(0, reimbursementSum - writeOff - discountAmount + internalCost);
        }

        let netProfit = reimbursementSum - writeOff - discountAmount - (roomCost + laborCost + calculatedStaffFee + suppliesCostTotal);
        if (formData.isProbono) netProfit = 0;

        // Replace any previous [Full Total: ...] tag so stale totals never stick in notes
        noteText = noteText.replace(/\s*\[Full Total:\s*[\d.]+\]/g, '').trim();
        noteText += (noteText ? ' ' : '') + `[Full Total: ${patientBillTotal}]`;

        let enhancedCptExpenses = {
            ...formData.cptExpenses,
            _full_total: patientBillTotal,
            _net_profit: netProfit,
            _include_labor_supplies: includeLaborSupplies,
            _or_staff_ids: allAssignedStaffIds,
            _circulator_staff_id: formData.circulatorStaffId || null,
            _scrub_staff_id: formData.scrubStaffId || null,
            _anesthesia_staff_id: formData.anesthesiaStaffId || null,
            _asa_status: formData.asaStatus || 'ASA_II',
            _anesthesia_technique: formData.anesthesiaTechnique || 'General_GETA',
            _calculate_staff_fee: formData.calculateStaffFee,
            _staff_fee_total: calculatedStaffFee
        };

        if (pendingTrayProvenance && parseFloat(formData.trayCost || 0) > 0) {
            const actorLabel = session?.email || session?.username || session?.id || 'user';
            if (pendingTrayProvenance.source === 'AI_ESTIMATED' && pendingTrayProvenance.estimate) {
                const patched = buildApprovedTrayCostPatch(
                    { tray_cost: 0, cpt_expenses: enhancedCptExpenses },
                    pendingTrayProvenance.estimate,
                    { actor: actorLabel, allowOverride: true }
                );
                if (!patched.skipped && patched.patch?.cpt_expenses) {
                    enhancedCptExpenses = patched.patch.cpt_expenses;
                }
            } else if (pendingTrayProvenance.source === 'CATALOG') {
                enhancedCptExpenses = {
                    ...enhancedCptExpenses,
                    _cost_provenance: {
                        source: 'CATALOG',
                        trayCost: parseFloat(formData.trayCost || 0),
                        approvedBy: String(actorLabel),
                        approvedAt: new Date().toISOString()
                    }
                };
            }
        }

        const previousPrepayment = editingSurgery ? (Number(editingSurgery.patient_prepayment || 0) || 0) : 0;
        const nextPrepayment = Math.max(0, parseFloat(formData.patientPrepayment || 0) || 0);
        const reconciledPrepay = reconcilePrepaymentWithBilling({
            previousPrepayment,
            nextPrepayment,
            previousPatientPaid: editingSurgery ? (Number(editingSurgery.patient_paid || 0) || 0) : 0,
            previousPatientBalance: editingSurgery?.patient_balance != null ? Number(editingSurgery.patient_balance) : null,
            expectedNet: Math.max(0, reimbursementSum - discountAmount),
            insurancePaid: editingSurgery ? (Number(editingSurgery.insurance_paid || 0) || 0) : 0,
            insurancePending: editingSurgery?.insurance_pending != null ? Number(editingSurgery.insurance_pending) : 0,
            isSelfPayOrCosmetic: useCosmeticOverride || formData.paymentModel === 'Self_Pay',
            isProbono: formData.paymentModel === 'Pro_Bono' || formData.isProbono,
            claimStatus: editingSurgery?.claim_status || null
        });
        const prepaymentChanged = nextPrepayment > 0 || (editingSurgery != null && nextPrepayment !== previousPrepayment);
        const prepaymentPatch = prepaymentChanged ? {
            patient_prepayment: reconciledPrepay.patient_prepayment,
            prepayment_date: nextPrepayment > 0 ? (formData.prepaymentDate || new Date().toISOString().slice(0, 10)) : null,
            prepayment_method: nextPrepayment > 0 ? (formData.prepaymentMethod || 'CARD') : null,
            prepayment_reference: nextPrepayment > 0 && formData.prepaymentReference?.trim() ? formData.prepaymentReference.trim() : null,
            patient_paid: reconciledPrepay.patient_paid,
            ...(reconciledPrepay.patient_balance !== undefined ? { patient_balance: reconciledPrepay.patient_balance } : {}),
            ...(reconciledPrepay.payment_status && (!editingSurgery || !editingSurgery.payment_status || editingSurgery.payment_status === 'UNPAID' || nextPrepayment !== previousPrepayment)
                ? { payment_status: reconciledPrepay.payment_status }
                : {})
        } : {};

        const surgeryData = {
            patient_id: parseInt(formData.patientId),
            surgeon_id: selectedSurgeonObj?.id || null,
            doctor_name: formData.doctorName,
            facility_id: formData.facilityId || editingSurgery?.facility_id || activeFacility?.id || (facilitiesList[0]?.id || null),
            date: formData.date,
            start_time: formData.startTime,
            duration_minutes: parseInt(formData.durationMinutes),
            turnover_time: Number.isFinite(parseInt(formData.turnoverTime, 10)) ? parseInt(formData.turnoverTime, 10) : 0,
            cpt_codes: formData.selectedCptCodes,
            ...(editingSurgery && editingSurgery.status === formData.status
                ? {}
                : { status: formData.status || (editingSurgery ? (editingSurgery.status || 'Scheduled') : 'Scheduled') }),
            payment_model: useCosmeticOverride && formData.paymentModel === 'Insurance' ? 'Cosmetic_Fixed' : (formData.paymentModel || (formData.isProbono ? 'Pro_Bono' : (useCosmeticOverride ? 'Cosmetic_Fixed' : 'Insurance'))),
            case_classification: formData.caseClassification || 'Elective',
            cosmetic_facility_fee: useCosmeticOverride ? parseFloat(formData.cosmeticFacilityFee || 0) : 0,
            cosmetic_anesthesia_fee: useCosmeticOverride ? parseFloat(formData.cosmeticAnesthesiaFee || 0) : 0,
            self_pay_anesthesia_fee: (formData.paymentModel === 'Self_Pay') ? parseFloat(formData.selfPayAnesthesiaFee || formData.cosmeticAnesthesiaFee || 0) : 0,
            tray_cost: parseFloat(formData.trayCost || 0),
            pre_op_diagnosis: formData.preOpDiagnosis || null,
            clinical_notes: formData.clinicalNotes || null,
            scheduled_start_time: formData.startTime || '08:00:00',
            scheduled_duration_minutes: parseInt(formData.durationMinutes || 60),
            scheduled_turnover_minutes: Number.isFinite(parseInt(formData.turnoverTime, 10)) ? parseInt(formData.turnoverTime, 10) : 15,
            supplies_cost: parseFloat(formData.suppliesCost || 0),
            implants_cost: parseFloat(formData.implantsCost || 0),
            medications_cost: parseFloat(formData.medicationsCost || 0),
            notes: (formData.clinicalNotes ? `${formData.clinicalNotes} ` : '') + (noteText || ''),
            actual_start_time: formData.actualStartTime || formData.startTime || null,
            actual_end_time: formData.actualEndTime || null,
            actual_duration_minutes: parseInt(formData.actualDurationMinutes) || null,
            actual_room_cost: parseFloat(roomCost),
            actual_labor_cost: parseFloat(laborCost),
            expected_reimbursement: parseFloat(reimbursementSum),
            // Only seed billed_amount from CPT gross charges when no billed amount was recorded yet;
            // never overwrite a value entered through billing/claim workflows.
            ...((editingSurgery?.billed_amount == null || editingSurgery?.billed_amount === '') && grossChargeSum > 0
                ? { billed_amount: parseFloat(grossChargeSum) }
                : {}),
            write_off: parseFloat(formData.writeOff || 0),
            discount_amount: Math.max(0, parseFloat(formData.discountAmount || 0) || 0),
            is_probono: formData.paymentModel === 'Pro_Bono' || formData.isProbono,
            ...prepaymentPatch,
            or_room: (() => {
                const matched = operatingRoomsList.find(r => getOperatingRoomOptionValue(r) === formData.orRoom);
                if (matched && matched.room_number != null) {
                    const parsed = parseInt(String(matched.room_number).replace(/\D/g, ''), 10);
                    if (Number.isFinite(parsed)) return parsed;
                }
                return formData.orRoom ? parseInt(formData.orRoom.replace(/\D/g, ''), 10) || null : null;
            })(),
            operating_room_id: (() => {
                const matched = operatingRoomsList.find(r => getOperatingRoomOptionValue(r) === formData.orRoom);
                if (matched?.id) return matched.id;
                const num = formData.orRoom ? parseInt(formData.orRoom.replace(/\D/g, ''), 10) : 1;
                const orMap = {
                    1: '10000000-0000-0000-0000-000000000001',
                    2: '10000000-0000-0000-0000-000000000002',
                    3: '10000000-0000-0000-0000-000000000003',
                    4: '10000000-0000-0000-0000-000000000004'
                };
                return orMap[num] || orMap[1];
            })(),
            cpt_expenses: enhancedCptExpenses
        };

        // Block schedule guard: out-of-block booking or another surgeon's block in this room (soft warning)
        const scheduleSlotChanged = !editingSurgery ||
            String(editingSurgery.date || '').slice(0, 10) !== formData.date ||
            String(editingSurgery.doctor_name || '') !== String(formData.doctorName || '') ||
            String(editingSurgery.start_time || '').slice(0, 5) !== String(formData.startTime || '').slice(0, 5) ||
            String(editingSurgery.operating_room_id || '') !== String(surgeryData.operating_room_id || '');
        const bookedCodes = (formData.selectedCptCodes || []).map(String);
        const proceduresChanged = !editingSurgery ||
            [...extractSurgeryCptCodes(editingSurgery)].sort().join() !== [...new Set(bookedCodes)].sort().join();
        if (selectedSurgeonObj && formData.date && (scheduleSlotChanged || proceduresChanged)) {
            const selectedMeta = selectableSurgeons.find(s => s.id === selectedSurgeonObj.id);
            const blockWarnings = !scheduleSlotChanged ? [] : findBlockScheduleWarnings({
                blocks: orBlocks,
                date: formData.date,
                startTime: formData.startTime,
                durationMinutes: parseInt(formData.durationMinutes || 60, 10),
                surgeon: selectedSurgeonObj,
                surgeonHasBlock: (availableSurgeons || []).some(s => s.id === selectedSurgeonObj.id),
                isBlockHolder: selectedMeta ? selectedMeta.isBlockHolder : surgeonHoldsAnyBlock(selectedSurgeonObj, orBlocks, orBlockDefinitions),
                roomId: surgeryData.operating_room_id,
                roomLabel: formData.orRoom
            });

            // Surgeon pattern guard: compare with the surgeon's usual hours, days and procedures
            if (formData.date >= localIsoDate()) {
                const sameDayCases = historySurgeries.filter(s =>
                    isCaseForSurgeon(s, selectedSurgeonObj) && !isCancelledSurgery(s) &&
                    String(s.date || '').slice(0, 10) === formData.date &&
                    String(s.id) !== String(editingSurgery?.id)
                ).length;
                blockWarnings.push(...evaluateCaseAgainstPattern({
                    surgery: { date: formData.date, start_time: formData.startTime, cpt_codes: bookedCodes },
                    pattern: buildSurgeonPattern({
                        surgeon: selectedSurgeonObj,
                        surgeries: historySurgeries,
                        excludeSurgeryId: editingSurgery?.id
                    }),
                    casesThatDay: sameDayCases + 1,
                    privileges: await db.getSurgeonPrivileges(selectedSurgeonObj.id, surgeryData.facility_id),
                    previousSlot: editingSurgery ? {
                        date: String(editingSurgery.date || '').slice(0, 10),
                        start: parseTimeToMinutes(editingSurgery.start_time)
                    } : null
                }));
            }

            if (blockWarnings.length > 0) {
                const esc = (t) => String(t).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
                const proceed = await Swal.fire({
                    title: 'Schedule Warning',
                    html: `${blockWarnings.map(w => `<p style="text-align:left;margin:6px 0;">• ${esc(w.message)}</p>`).join('')}<br/>Do you want to schedule this case anyway?`,
                    icon: 'warning',
                    showCancelButton: true,
                    confirmButtonText: 'Yes, Schedule Anyway',
                    cancelButtonText: 'Cancel',
                    confirmButtonColor: '#f59e0b',
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)'
                });
                if (!proceed.isConfirmed) {
                    return;
                }
            }
        }

        // Pre-Schedule Conflict & Double-Booking Verification (Phase 35)
        if (selectedSurgeonObj?.id && formData.date && formData.startTime) {
            try {
                const startIso = `${formData.date}T${formData.startTime}:00`;
                const durMinutes = parseInt(formData.durationMinutes || 60);
                const endDate = new Date(new Date(startIso).getTime() + durMinutes * 60000);
                const endIso = endDate.toISOString();

                const conflict = await db.validateSurgeonSchedulingConflict({
                    surgeonId: selectedSurgeonObj.id,
                    facilityId: surgeryData.facility_id,
                    startTime: startIso,
                    endTime: endIso,
                    excludeSurgeryId: editingSurgery?.id || null,
                    operatingRoomId: surgeryData.operating_room_id || null
                });

                if (conflict && conflict.has_conflict) {
                    const confirmOverride = await Swal.fire({
                        title: 'Surgeon Schedule Conflict',
                        html: `<b>Warning:</b> ${conflict.conflict_message || 'The selected surgeon has an active conflict or approved leave.'}<br/><br/>Do you want to proceed and override this schedule warning?`,
                        icon: 'warning',
                        showCancelButton: true,
                        confirmButtonText: 'Yes, Override & Schedule',
                        cancelButtonText: 'Cancel',
                        confirmButtonColor: '#f59e0b',
                        background: 'var(--bg-card)',
                        color: 'var(--text-primary)'
                    });
                    if (!confirmOverride.isConfirmed) {
                        return;
                    }
                }
            } catch (confErr) {
                console.warn('Surgeon conflict check notice:', confErr);
            }
        }

        try {
            let savedSurgeryId = null;
            if (editingSurgery) {
                await onUpdate(editingSurgery.id, surgeryData);
                savedSurgeryId = editingSurgery.id;
                Swal.fire({
                    title: 'Updated!',
                    text: 'Surgery details have been updated successfully.',
                    icon: 'success',
                    timer: 1500,
                    showConfirmButton: false,
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)'
                });
            } else {
                const res = await onSchedule(surgeryData);
                savedSurgeryId = res?.id || (Array.isArray(res) ? res[0]?.id : null);
                Swal.fire({
                    title: 'Scheduled!',
                    text: 'Surgery has been scheduled successfully.',
                    icon: 'success',
                    timer: 1500,
                    showConfirmButton: false,
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)'
                });
            }

            // Sync 1NF Case CPT procedure line items to database
            if (savedSurgeryId && formData.procedureLines && formData.procedureLines.length > 0) {
                try {
                    await db.syncSurgeryProcedures(savedSurgeryId, formData.procedureLines, surgeryData.facility_id);
                } catch (procSyncErr) {
                    console.warn('Syncing surgery procedures warning:', procSyncErr);
                }
            }

            // Phase 36: Sync 1NF Case Staff Assignments to database
            if (savedSurgeryId) {
                try {
                    const assignments = [];
                    if (formData.circulatorStaffId) {
                        const staffMember = staffList.find(s => s.id === parseInt(formData.circulatorStaffId));
                        assignments.push({
                            staff_id: parseInt(formData.circulatorStaffId),
                            assigned_role: 'Circulating_Nurse',
                            is_primary: true,
                            hourly_rate_snapshot: staffMember?.hourly_rate || 0
                        });
                    }
                    if (formData.scrubStaffId) {
                        const staffMember = staffList.find(s => s.id === parseInt(formData.scrubStaffId));
                        assignments.push({
                            staff_id: parseInt(formData.scrubStaffId),
                            assigned_role: staffMember?.department === 'Scrub Tech' ? 'Scrub_Tech' : 'Scrub_Nurse',
                            is_primary: true,
                            hourly_rate_snapshot: staffMember?.hourly_rate || 0
                        });
                    }
                    if (formData.anesthesiaStaffId) {
                        const staffMember = staffList.find(s => s.id === parseInt(formData.anesthesiaStaffId));
                        assignments.push({
                            staff_id: parseInt(formData.anesthesiaStaffId),
                            assigned_role: staffMember?.staff_type === 'CRNA' ? 'CRNA_Assigned' : 'Anesthesiologist_Attending',
                            is_primary: true,
                            hourly_rate_snapshot: staffMember?.hourly_rate || 0
                        });
                    }
                    // Additional selected OR staff
                    (formData.orStaffIds || []).forEach(staffId => {
                        const parsedId = parseInt(staffId);
                        if (parsedId !== parseInt(formData.circulatorStaffId) &&
                            parsedId !== parseInt(formData.scrubStaffId) &&
                            parsedId !== parseInt(formData.anesthesiaStaffId)) {
                            const staffMember = staffList.find(s => s.id === parsedId);
                            assignments.push({
                                staff_id: parsedId,
                                assigned_role: staffMember?.department === 'Scrub Tech' ? 'Scrub_Tech' : 'Circulating_Nurse',
                                is_primary: false,
                                hourly_rate_snapshot: staffMember?.hourly_rate || 0
                            });
                        }
                    });

                    await db.syncCaseStaffAssignments(savedSurgeryId, surgeryData.facility_id, assignments);
                } catch (staffSyncErr) {
                    console.warn('Syncing case staff assignments warning:', staffSyncErr);
                }

                // Phase 36: Sync 1NF Clinical Anesthesia Record
                try {
                    await db.saveAnesthesiaRecord({
                        surgery_id: savedSurgeryId,
                        facility_id: surgeryData.facility_id,
                        provider_id: formData.anesthesiaStaffId ? parseInt(formData.anesthesiaStaffId) : null,
                        asa_status: formData.asaStatus || 'ASA_II',
                        anesthesia_technique: formData.anesthesiaTechnique || 'General_GETA',
                        cosmetic_anesthesia_fee: surgeryData.cosmetic_anesthesia_fee || surgeryData.self_pay_anesthesia_fee || null
                    });
                } catch (anesSyncErr) {
                    console.warn('Syncing anesthesia record warning:', anesSyncErr);
                }
            }

            handleCancelEdit();
        } catch (err) {
            console.error(err);
            Swal.fire({
                title: 'Error',
                text: `Failed to save surgery: ${err.message || err.toString()}`,
                icon: 'error',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
        }
    };

    const openBillingModal = (surgery) => {
        if (!surgery) return;
        const b = getCaseBillingPaymentBreakdown(surgery);
        const initPrepay = Number(surgery.patient_prepayment != null ? surgery.patient_prepayment : (b.patientPrepayment || 0)) || 0;
        const initPaid = Number(surgery.patient_paid != null ? surgery.patient_paid : (b.patientPaid || 0)) || 0;
        const initBalRaw = surgery.patient_balance != null ? surgery.patient_balance : b.patientBalance;
        const initBal = initBalRaw !== '' && initBalRaw !== null && initBalRaw !== undefined ? Number(initBalRaw) : null;
        billingBaseRef.current = {
            prepay: initPrepay,
            paid: initPaid,
            balance: Number.isFinite(initBal) ? initBal : null
        };
        setBillingError('');
        setBillingModalSurgery(surgery);
        const isSelfPay = isSelfPaySurgery(surgery);
        setBillingForm({
            claim_status: isSelfPay ? '' : (surgery.claim_status || b.claimStatus || 'READY_TO_BILL'),
            payment_status: isSelfPay && (surgery.payment_status || b.paymentStatus) === 'PENDING_INSURANCE'
                ? ((initBal ?? 0) > 0 ? 'PENDING_PATIENT' : 'UNPAID')
                : (surgery.payment_status || b.paymentStatus || 'UNPAID'),
            billed_amount: surgery.billed_amount != null ? String(surgery.billed_amount) : String(b.billedAmount || 0),
            insurance_paid: surgery.insurance_paid != null ? String(surgery.insurance_paid) : String(b.insurancePaid || 0),
            insurance_pending: surgery.insurance_pending != null ? String(surgery.insurance_pending) : String(b.insurancePending || 0),
            patient_paid: String(initPaid),
            patient_balance: initBal !== null && Number.isFinite(initBal) ? String(initBal) : '0',
            discount_amount: surgery.discount_amount != null ? String(surgery.discount_amount) : String(b.discount || 0),
            patient_prepayment: String(initPrepay),
            prepayment_date: (surgery.prepayment_date || b.prepaymentDate || '').slice(0, 10),
            prepayment_method: surgery.prepayment_method || b.prepaymentMethod || (initPrepay > 0 ? 'CARD' : ''),
            prepayment_reference: surgery.prepayment_reference || b.prepaymentReference || '',
            remittance_date: (surgery.remittance_date || b.remittanceDate || '').slice(0, 10),
            statement_date: (surgery.statement_date || b.statementDate || '').slice(0, 10),
            carc_codes: Array.isArray(surgery.carc_codes)
                ? surgery.carc_codes.join(', ')
                : (surgery.carc_codes || (b.carcCodes?.length ? b.carcCodes.join(', ') : '')),
            hp_cleared: Boolean(surgery.hp_cleared),
            labs_cleared: Boolean(surgery.labs_cleared)
        });
    };

    const handleSaveBillingModal = async (e) => {
        e.preventDefault();
        if (!billingModalSurgery?.id) return;
        setBillingSaving(true);
        setBillingError('');
        try {
            const toNullableNum = (v) => {
                if (v === '' || v === null || v === undefined) return null;
                const n = Number(v);
                return Number.isFinite(n) ? n : null;
            };
            const rawPrepay = toNullableNum(billingForm.patient_prepayment);
            const rawPatPaid = toNullableNum(billingForm.patient_paid);
            const effectivePatPaid = rawPrepay != null && rawPrepay > 0
                ? Math.max(rawPrepay, rawPatPaid ?? 0)
                : rawPatPaid;
            const isSelfPay = isSelfPaySurgery(billingModalSurgery);
            const billingPatch = isSelfPay
                ? {
                    payment_model: billingModalSurgery.payment_model || 'Self_Pay',
                    claim_status: null,
                    payment_status: billingForm.payment_status === 'PENDING_INSURANCE'
                        ? ((toNullableNum(billingForm.patient_balance) ?? 0) > 0 ? 'PENDING_PATIENT' : 'UNPAID')
                        : billingForm.payment_status,
                    billed_amount: toNullableNum(billingForm.billed_amount),
                    insurance_paid: 0,
                    insurance_pending: 0,
                    patient_paid: effectivePatPaid,
                    patient_balance: toNullableNum(billingForm.patient_balance),
                    discount_amount: toNullableNum(billingForm.discount_amount),
                    patient_prepayment: rawPrepay,
                    prepayment_date: billingForm.prepayment_date ? billingForm.prepayment_date.trim() : null,
                    prepayment_method: billingForm.prepayment_method ? billingForm.prepayment_method.trim() : null,
                    prepayment_reference: billingForm.prepayment_reference?.trim() || null,
                    remittance_date: null,
                    statement_date: billingForm.statement_date ? billingForm.statement_date.trim() : null,
                    carc_codes: null,
                    hp_cleared: Boolean(billingForm.hp_cleared),
                    labs_cleared: Boolean(billingForm.labs_cleared)
                }
                : {
                    claim_status: billingForm.claim_status,
                    payment_status: billingForm.payment_status,
                    billed_amount: toNullableNum(billingForm.billed_amount),
                    insurance_paid: toNullableNum(billingForm.insurance_paid),
                    insurance_pending: toNullableNum(billingForm.insurance_pending),
                    patient_paid: effectivePatPaid,
                    patient_balance: toNullableNum(billingForm.patient_balance),
                    discount_amount: toNullableNum(billingForm.discount_amount),
                    patient_prepayment: rawPrepay,
                    prepayment_date: billingForm.prepayment_date ? billingForm.prepayment_date.trim() : null,
                    prepayment_method: billingForm.prepayment_method ? billingForm.prepayment_method.trim() : null,
                    prepayment_reference: billingForm.prepayment_reference?.trim() || null,
                    remittance_date: billingForm.remittance_date ? billingForm.remittance_date.trim() : null,
                    statement_date: billingForm.statement_date ? billingForm.statement_date.trim() : null,
                    carc_codes: billingForm.carc_codes?.trim() || null,
                    hp_cleared: Boolean(billingForm.hp_cleared),
                    labs_cleared: Boolean(billingForm.labs_cleared)
                };

            const updatedRow = await db.updateSurgeryBillingAndPayment(
                billingModalSurgery.id,
                billingPatch,
                { strictColumns: true, isSelfPay }
            );
            if (!updatedRow) {
                throw new Error('Save did not return the updated case from the database. Please refresh and verify your permissions.');
            }
            const normalizedPatch = {
                claim_status: updatedRow.claim_status ?? null,
                payment_status: updatedRow.payment_status ?? null,
                billed_amount: updatedRow.billed_amount ?? null,
                insurance_paid: updatedRow.insurance_paid ?? 0,
                insurance_pending: updatedRow.insurance_pending ?? null,
                patient_paid: updatedRow.patient_paid ?? 0,
                patient_balance: updatedRow.patient_balance ?? 0,
                discount_amount: updatedRow.discount_amount ?? 0,
                patient_prepayment: updatedRow.patient_prepayment ?? 0,
                prepayment_date: updatedRow.prepayment_date ?? null,
                prepayment_method: updatedRow.prepayment_method ?? null,
                prepayment_reference: updatedRow.prepayment_reference ?? null,
                remittance_date: updatedRow.remittance_date ?? null,
                statement_date: updatedRow.statement_date ?? null,
                carc_codes: updatedRow.carc_codes ?? null,
                hp_cleared: Boolean(updatedRow.hp_cleared),
                labs_cleared: Boolean(updatedRow.labs_cleared)
            };

            if (onUpdate) {
                await onUpdate(billingModalSurgery.id, normalizedPatch, { skipPersist: true });
            }
            if (editingSurgery && String(editingSurgery.id) === String(billingModalSurgery.id)) {
                setEditingSurgery((prev) => (prev ? { ...prev, ...normalizedPatch } : prev));
                setFormData((prev) => ({
                    ...prev,
                    discountAmount: Number(normalizedPatch.discount_amount ?? 0) || 0,
                    patientPrepayment: Number(normalizedPatch.patient_prepayment ?? 0) || 0,
                    prepaymentDate: normalizedPatch.prepayment_date ? String(normalizedPatch.prepayment_date).slice(0, 10) : '',
                    prepaymentMethod: normalizedPatch.prepayment_method || '',
                    prepaymentReference: normalizedPatch.prepayment_reference || ''
                }));
            }
            const savedIdentity = resolveCaseIdentity(billingModalSurgery, patientLookup);
            setBillingModalSurgery(null);
            setBillingToast({
                type: 'success',
                message: `Billing & payment saved for ${savedIdentity.displayTitle}.`
            });
            setTimeout(() => setBillingToast(null), 4500);
        } catch (err) {
            const msg = isBillingRlsError(err)
                ? 'Permission denied (RLS 42501): Updating billing & payment fields requires an administrator or billing role for this facility.'
                : (err?.message || 'Failed to update billing & payment details.');
            setBillingError(msg);
            setBillingToast({ type: 'error', message: msg });
        } finally {
            setBillingSaving(false);
        }
    };

    // ----- Cancel/Reschedule/Delete Handlers -----
    const handleCancelSurgery = async (id) => {
        const { value: reason } = await Swal.fire({
            title: 'Cancel Surgery?',
            input: 'text',
            inputLabel: 'Reason for cancellation',
            inputPlaceholder: 'e.g., Patient sick, Surgeon unavailable...',
            showCancelButton: true,
            confirmButtonColor: '#ef4444',
            confirmButtonText: 'Yes, Cancel it',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)',
            inputValidator: (value) => {
                if (!value) return 'You need to write a reason!';
            }
        });

        if (reason) {
            await onUpdate(id, {
                status: 'Cancelled',
                cancellation_reason_code: 'SCHEDULING_ERROR',
                cancellation_reason_text: reason,
                cancelled_at: new Date().toISOString(),
                notes: `Cancelled: ${reason}`
            });
            Swal.fire({
                title: 'Cancelled!',
                text: 'Surgery status set to cancelled.',
                icon: 'success',
                timer: 1500,
                showConfirmButton: false,
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
        }
    };

    const handleCompleteSurgery = async (id) => {
        const confirm = await Swal.fire({
            title: 'Complete Surgery?',
            text: 'Mark this surgery as completed.',
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: 'var(--color-green)',
            confirmButtonText: 'Yes, complete it',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)'
        });

        if (confirm.isConfirmed) {
            await onUpdate(id, { 
                status: 'Completed',
                actual_end_time: new Date().toTimeString().split(' ')[0]
            });
            Swal.fire({
                title: 'Completed!',
                text: 'Surgery marked as completed.',
                icon: 'success',
                timer: 1500,
                showConfirmButton: false,
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
        }
    };

    const handleDeleteSurgery = async (id) => {
        const confirm = await Swal.fire({
            title: 'Delete Surgery?',
            text: 'This operation is permanent and cannot be undone.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#ef4444',
            confirmButtonText: 'Yes, delete',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)'
        });

        if (confirm.isConfirmed) {
            try {
                const res = await onDelete(id);
                const archived = res && res.mode === 'SOFT_ARCHIVED';
                Swal.fire({
                    title: archived ? 'Archived & Removed!' : 'Deleted!',
                    text: archived
                        ? 'Historical case archived (immutable audit trail preserved) and removed from Surgical Case Log.'
                        : 'Surgery removed successfully.',
                    icon: 'success',
                    timer: 1800,
                    showConfirmButton: false,
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)'
                });
            } catch (err) {
                console.error('Failed to delete surgical case:', err);
                Swal.fire({
                    title: 'Delete Failed',
                    text: err?.message || 'Unable to delete surgical case due to database constraints or permissions.',
                    icon: 'error',
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)'
                });
            }
        }
    };

    // ----- CPT Controls -----
    const handleCptChange = (code, action) => {
        setFormData(prev => {
            let newCodes = [...prev.selectedCptCodes];
            let newLines = [...(prev.procedureLines || [])];

            if (action === 'add') {
                newCodes.push(code);
                const pickFacId = prev.facilityId || activeFacility?.id || null;
                const cpt = resolveCptVersionForDate(cptCodes, code, prev.date, pickFacId) ||
                    cptCodes.find(c => String(c.code) === String(code));
                const pi = cpt?.payment_indicator || (['A2', 'G2', 'J8', 'N1', 'P3', 'P2', 'R2', 'Z2', 'K2', 'C', 'E5'].includes(cpt?.procedure_indicator) ? cpt?.procedure_indicator : (cpt ? 'A2' : 'N/A'));
                const isDev = pi === 'J8' || Boolean(cpt?.is_device_intensive);
                const devPct = Number(cpt?.device_offset_percentage || (isDev ? 0.35 : 0));
                const devAmt = Number(cpt?.device_offset_amount || (isDev ? Math.round(parseFloat(cpt?.reimbursement || 0) * devPct * 100) / 100 : 0));

                newLines.push({
                    code: code,
                    cpt_code_id: cpt?.id || null,
                    procedure_description: cpt?.description || '',
                    payment_indicator: pi,
                    is_device_intensive: isDev,
                    device_offset_amount: devAmt,
                    coverage_status: pi === 'C' ? 'Inpatient_Only' : (pi === 'E5' ? 'Non_Covered' : (pi === 'N1' ? 'Packaged' : (pi === 'R2' ? 'Contractor_Priced' : 'Covered_Surgical'))),
                    units: 1,
                    modifiers: [],
                    laterality: 'NOT_APPLICABLE',
                    sequence_rank: newLines.length + 1,
                    is_primary: newLines.length === 0,
                    coding_status: 'Coded',
                    gross_charge: parseFloat(cpt?.gross_charge || 0),
                    baseline_charge: parseFloat(cpt?.gross_charge || 0),
                    contracted_reimbursement: parseFloat(cpt?.reimbursement || 0)
                });
            } else if (action === 'remove') {
                const index = newCodes.lastIndexOf(code);
                if (index > -1) newCodes.splice(index, 1);
                const lineIndex = newLines.map(l => String(l.code)).lastIndexOf(String(code));
                if (lineIndex > -1) {
                    newLines.splice(lineIndex, 1);
                    newLines = newLines.map((l, idx) => ({
                        ...l,
                        sequence_rank: idx + 1,
                        is_primary: idx === 0
                    }));
                }
            }

            // Recalculate duration & turnover averages based on CPT codes
            let totalDuration = 0;
            let totalTurnover = 0;
            newCodes.forEach(cCode => {
                const pickFacId = prev.facilityId || activeFacility?.id || null;
                const cpt = resolveCptVersionForDate(cptCodes, cCode, prev.date, pickFacId) ||
                    cptCodes.find(c => String(c.code) === String(cCode));
                if (cpt) {
                    totalDuration += parseInt(cpt.average_duration || 60);
                    totalTurnover += parseInt(cpt.turnover_time || 20);
                }
            });

            const newCptExpenses = { ...prev.cptExpenses };

            if (!newCodes.includes(code)) {
                if (newCptExpenses[code]) {
                    delete newCptExpenses[code];
                }
            } else if (action === 'add' && !prev.selectedCptCodes.includes(code)) {
                const extraCostData = otExtraCosts.find(c => String(c.cpt_codes) === String(code));
                const exp = includeLaborSupplies ? {
                    suppliesCost: parseFloat(extraCostData?.supply_cost || 0),
                    implantsCost: parseFloat(extraCostData?.implant_cost || 0),
                    medicationsCost: parseFloat(extraCostData?.medication_cost || 0),
                    trayCost: parseFloat(extraCostData?.tray_cost || 0),
                    labourCost: parseFloat(extraCostData?.labour_cost || 0),
                    orRoomCost: parseFloat(extraCostData?.or_room_cost || 0)
                } : {
                    suppliesCost: 0,
                    implantsCost: 0,
                    medicationsCost: 0,
                    trayCost: 0,
                    labourCost: 0,
                    orRoomCost: 0
                };
                newCptExpenses[code] = exp;
            }

            // Calculate total expenses from all selected CPTs directly
            let totalSupplies = 0;
            let totalImplants = 0;
            let totalMeds = 0;
            let totalTray = 0;
            let totalLabour = 0;
            let totalOrRoom = 0;

            if (newCodes.length > 0) {
                newCodes.forEach(cCode => {
                    const exp = newCptExpenses[cCode];
                    if (exp) {
                        totalSupplies += parseFloat(exp.suppliesCost || 0);
                        totalImplants += parseFloat(exp.implantsCost || 0);
                        totalMeds += parseFloat(exp.medicationsCost || 0);
                        totalTray += parseFloat(exp.trayCost || 0);
                        totalLabour += parseFloat(exp.labourCost || 0);
                        totalOrRoom += parseFloat(exp.orRoomCost || 0);
                    }
                });
            } else {
                totalSupplies = parseFloat(prev.suppliesCost || 0);
                totalImplants = parseFloat(prev.implantsCost || 0);
                totalMeds = parseFloat(prev.medicationsCost || 0);
                totalTray = parseFloat(prev.trayCost || 0);
                totalLabour = parseFloat(prev.labourCost || 0);
                totalOrRoom = parseFloat(prev.orRoomCost || 0);
            }

            const nextDuration = totalDuration > 0 ? totalDuration : prev.durationMinutes;
            return {
                ...prev,
                selectedCptCodes: newCodes,
                procedureLines: newLines,
                cptExpenses: newCptExpenses,
                durationMinutes: nextDuration,
                turnoverTime: totalTurnover > 0 ? totalTurnover : prev.turnoverTime,
                ...(!actualTimingManuallyEdited ? {
                    actualDurationMinutes: nextDuration,
                    actualEndTime: computeEndTime(prev.actualStartTime || prev.startTime, nextDuration)
                } : {}),
                suppliesCost: totalSupplies,
                implantsCost: totalImplants,
                medicationsCost: totalMeds,
                trayCost: totalTray,
                labourCost: totalLabour,
                orRoomCost: totalOrRoom
            };
        });
    };

    // ----- Phase 43: AI Coding Assistant Candidate Handler -----
    const handleApplyCandidate = (candidate) => {
        if (!candidate || !candidate.code) return;
        handleCptChange(candidate.code, 'add');
        if ((candidate.modifiers && candidate.modifiers.length > 0) || (candidate.laterality && candidate.laterality !== 'NOT_APPLICABLE')) {
            setFormData(prev => {
                const updatedLines = (prev.procedureLines || []).map(line => {
                    if (String(line.code) === String(candidate.code)) {
                        return {
                            ...line,
                            modifiers: candidate.modifiers?.length ? candidate.modifiers : line.modifiers,
                            laterality: candidate.laterality && candidate.laterality !== 'NOT_APPLICABLE' ? candidate.laterality : line.laterality
                        };
                    }
                    return line;
                });
                return {
                    ...prev,
                    procedureLines: updatedLines
                };
            });
        }
    };

    // ----- Procedure Line Handlers (Phase 32 Canonical 1NF) -----
    const handleProcedureLineChange = (index, field, value) => {
        setFormData(prev => {
            const updated = [...(prev.procedureLines || [])];
            if (!updated[index]) return prev;

            let val = value;
            if (field === 'units') {
                val = Math.min(99, Math.max(1, parseInt(value, 10) || 1));
                // Phase 44: If modifier 50 is present, warn if units > 1
                if (val > 1 && (updated[index].modifiers || []).includes('50')) {
                    Swal.fire({
                        title: 'Bilateral Unit Notice',
                        text: 'Under CMS Medicare ASC rules, modifier 50 must have units = 1 (150% allowable). Units > 1 cause improper billing inflation.',
                        icon: 'warning',
                        timer: 2500,
                        showConfirmButton: false,
                        background: 'var(--bg-card)',
                        color: 'var(--text-primary)'
                    });
                }
            }

            const line = { ...updated[index], [field]: val };

            // Automatic modifier 50 sync if laterality changed to BILATERAL
            if (field === 'laterality' && val === 'BILATERAL') {
                const currentMods = line.modifiers || [];
                if (!currentMods.includes('50') && currentMods.length < 4) {
                    // Remove conflicting unilateral modifiers
                    line.modifiers = currentMods.filter(m => m !== 'RT' && m !== 'LT').concat('50');
                }
            }

            updated[index] = line;
            return {
                ...prev,
                procedureLines: updated
            };
        });
    };

    const handleToggleModifier = (index, modCode) => {
        setFormData(prev => {
            const updated = [...(prev.procedureLines || [])];
            if (!updated[index]) return prev;

            const currentMods = [...(updated[index].modifiers || [])];
            const modIdx = currentMods.indexOf(modCode);

            if (modIdx > -1) {
                currentMods.splice(modIdx, 1);
            } else {
                // Incompatible modifier resolution
                if (modCode === 'RT') {
                    const ltIdx = currentMods.indexOf('LT');
                    if (ltIdx > -1) currentMods.splice(ltIdx, 1);
                    const bIdx = currentMods.indexOf('50');
                    if (bIdx > -1) currentMods.splice(bIdx, 1);
                } else if (modCode === 'LT') {
                    const rtIdx = currentMods.indexOf('RT');
                    if (rtIdx > -1) currentMods.splice(rtIdx, 1);
                    const bIdx = currentMods.indexOf('50');
                    if (bIdx > -1) currentMods.splice(bIdx, 1);
                } else if (modCode === '50') {
                    const rtIdx = currentMods.indexOf('RT');
                    if (rtIdx > -1) currentMods.splice(rtIdx, 1);
                    const ltIdx = currentMods.indexOf('LT');
                    if (ltIdx > -1) currentMods.splice(ltIdx, 1);
                    const dIdx = currentMods.indexOf('73');
                    if (dIdx > -1) currentMods.splice(dIdx, 1);
                    // Single-line bilateral unit clamp
                    if ((updated[index].units || 1) > 1) {
                        updated[index].units = 1;
                    }
                } else if (modCode === '73') {
                    const d74 = currentMods.indexOf('74');
                    if (d74 > -1) currentMods.splice(d74, 1);
                    const b50 = currentMods.indexOf('50');
                    if (b50 > -1) currentMods.splice(b50, 1);
                } else if (modCode === '74') {
                    const d73 = currentMods.indexOf('73');
                    if (d73 > -1) currentMods.splice(d73, 1);
                } else if (modCode === '76') {
                    const m77 = currentMods.indexOf('77');
                    if (m77 > -1) currentMods.splice(m77, 1);
                } else if (modCode === '77') {
                    const m76 = currentMods.indexOf('76');
                    if (m76 > -1) currentMods.splice(m76, 1);
                } else if (modCode === '59') {
                    ['XS', 'XE', 'XP', 'XU'].forEach(x => {
                        const xi = currentMods.indexOf(x);
                        if (xi > -1) currentMods.splice(xi, 1);
                    });
                } else if (['XS', 'XE', 'XP', 'XU'].includes(modCode)) {
                    const m59 = currentMods.indexOf('59');
                    if (m59 > -1) currentMods.splice(m59, 1);
                }

                if (currentMods.length >= 4) {
                    Swal.fire({
                        title: 'Max Modifiers Reached',
                        text: 'A procedure line can have at most 4 modifiers.',
                        icon: 'info',
                        timer: 1500,
                        showConfirmButton: false,
                        background: 'var(--bg-card)',
                        color: 'var(--text-primary)'
                    });
                    return prev;
                }
                currentMods.push(modCode);
            }

            let lat = updated[index].laterality;
            if (modCode === '50') {
                lat = currentMods.includes('50') ? 'BILATERAL' : (lat === 'BILATERAL' ? 'NOT_APPLICABLE' : lat);
            } else if (modCode === 'RT') {
                lat = currentMods.includes('RT') ? 'RIGHT' : (lat === 'RIGHT' ? 'NOT_APPLICABLE' : lat);
            } else if (modCode === 'LT') {
                lat = currentMods.includes('LT') ? 'LEFT' : (lat === 'LEFT' ? 'NOT_APPLICABLE' : lat);
            }

            updated[index] = {
                ...updated[index],
                modifiers: currentMods,
                laterality: lat
            };

            return {
                ...prev,
                procedureLines: updated
            };
        });
    };

    const handleMoveProcedureRank = (index, direction) => {
        setFormData(prev => {
            const lines = [...(prev.procedureLines || [])];
            const targetIdx = direction === 'up' ? index - 1 : index + 1;
            if (targetIdx < 0 || targetIdx >= lines.length) return prev;

            const temp = lines[index];
            lines[index] = lines[targetIdx];
            lines[targetIdx] = temp;

            const reordered = lines.map((l, idx) => ({
                ...l,
                sequence_rank: idx + 1,
                is_primary: idx === 0
            }));

            const newCodes = reordered.map(l => l.code);

            return {
                ...prev,
                procedureLines: reordered,
                selectedCptCodes: newCodes
            };
        });
    };

    const handleRemoveProcedureLine = (index) => {
        setFormData(prev => {
            const lines = [...(prev.procedureLines || [])];
            if (index < 0 || index >= lines.length) return prev;

            const removed = lines.splice(index, 1)[0];
            const reordered = lines.map((l, idx) => ({
                ...l,
                sequence_rank: idx + 1,
                is_primary: idx === 0
            }));

            const newCodes = [...prev.selectedCptCodes];
            const cIdx = newCodes.lastIndexOf(removed.code);
            if (cIdx > -1) newCodes.splice(cIdx, 1);

            return {
                ...prev,
                procedureLines: reordered,
                selectedCptCodes: newCodes
            };
        });
    };

    const handleCptExpenseChange = (cptCode, field, value) => {
        setFormData(prev => {
            const numVal = parseFloat(value) || 0;

            const prevExpenses = prev.cptExpenses && typeof prev.cptExpenses === 'object' ? prev.cptExpenses : {};
            const newCptExpenses = {
                ...prevExpenses,
                [cptCode]: {
                    ...(prevExpenses[cptCode] && typeof prevExpenses[cptCode] === 'object' ? prevExpenses[cptCode] : {}),
                    [field]: numVal
                }
            };

            // Recalculate total for this field based on all selected CPT codes
            let newTotal = 0;
            prev.selectedCptCodes.forEach(code => {
                newTotal += parseFloat(newCptExpenses[code]?.[field] || 0);
            });

            return {
                ...prev,
                cptExpenses: newCptExpenses,
                [field]: newTotal
            };
        });
    };

    // ----- Financials Calculator helper -----
    const calculateSurgeryFinancials = (surgery) => {
        const rawExpected = parseFloat(surgery.expected_reimbursement || 0);
        const cosmeticFeeFallback = parseFloat(surgery.cosmetic_facility_fee || 0);
        const supplies = parseFloat(surgery.supplies_cost || 0);
        const implants = parseFloat(surgery.implants_cost || 0);
        const meds = parseFloat(surgery.medications_cost || 0);
        const labor = parseFloat(surgery.actual_labor_cost || 0);
        const room = parseFloat(surgery.actual_room_cost || 0);

        // Fetch tray_cost with fallback
        let trayCost = parseFloat(surgery.tray_cost || 0);
        if (trayCost === 0 && surgery.notes) {
            const match = surgery.notes.match(/\[Tray Cost:\s*([\d.]+)\]/);
            if (match) {
                trayCost = parseFloat(match[1]);
            }
        }

        // Parse persisted Full Total fallback from cpt_expenses or notes
        const cptFullTotal = parseFloat(surgery.cpt_expenses?._full_total || 0);
        let notesFullTotal = 0;
        if (surgery.notes) {
            const ftMatches = [...surgery.notes.matchAll(/\[Full Total:\s*([\d.]+)\]/g)];
            if (ftMatches.length > 0) {
                notesFullTotal = parseFloat(ftMatches[ftMatches.length - 1][1]);
            }
        }
        const persistedFullTotal = cptFullTotal > 0 ? cptFullTotal : notesFullTotal;

        // Resolve CPT gross charge & reimbursement from catalog when needed
        let cptsArr = [];
        if (Array.isArray(surgery.cpt_codes)) {
            cptsArr = surgery.cpt_codes;
        } else if (typeof surgery.cpt_codes === 'string' && surgery.cpt_codes.trim()) {
            try {
                const parsed = JSON.parse(surgery.cpt_codes);
                cptsArr = Array.isArray(parsed) ? parsed.map(String) : [];
            } catch {
                cptsArr = surgery.cpt_codes.replace(/[[\]"']/g, '').split(',').map(s => s.trim()).filter(Boolean);
            }
        }
        let grossFromCpts = 0;
        let reimbFromCpts = 0;
        const calcFacId = surgery.facility_id || activeFacility?.id || null;
        cptsArr.forEach(code => {
            const cpt = resolveCptVersionForDate(cptCodes, code, surgery.date, calcFacId) ||
                (cptCodes || []).find(c => String(c.code) === String(code));
            if (cpt) {
                grossFromCpts += parseFloat(cpt.gross_charge || 0);
                reimbFromCpts += parseFloat(cpt.reimbursement || 0);
            }
        });

        const cost = supplies + implants + meds + labor + room + trayCost;
        const writeOff = parseFloat(surgery.write_off || 0);
        const discountAmount = Math.max(0, parseFloat(surgery.discount_amount ?? surgery.discount ?? 0) || 0);
        const grossRevenue = rawExpected > 0 ? rawExpected : (cosmeticFeeFallback > 0 ? cosmeticFeeFallback : grossFromCpts);

        let netRev = 0;
        let estimateSource;
        let estimateFormula;
        if (!surgery.is_probono) {
            if (persistedFullTotal > 0) {
                netRev = persistedFullTotal;
                estimateSource = cptFullTotal > 0
                    ? 'Saved cpt_expenses._full_total (Step 1)'
                    : 'Saved [Full Total: X] in notes (Step 2)';
                estimateFormula = `${formatCurrency(persistedFullTotal)} (persisted full total from Edit Case save)`;
            } else if (writeOff > 0 && rawExpected > 0 && rawExpected <= writeOff) {
                const base = grossFromCpts > writeOff ? (grossFromCpts - writeOff) : rawExpected;
                netRev = Math.max(0, base - discountAmount);
                estimateSource = 'Expected Reimbursement (Gross-to-Net safeguard, Step 3)';
                estimateFormula = grossFromCpts > writeOff
                    ? `(${formatCurrency(grossFromCpts)} CPT gross − ${formatCurrency(writeOff)} write-off) − ${formatCurrency(discountAmount)} discount`
                    : `${formatCurrency(rawExpected)} expected − ${formatCurrency(discountAmount)} discount`;
            } else if (grossRevenue > 0) {
                netRev = Math.max(0, grossRevenue - writeOff - discountAmount);
                estimateSource = rawExpected > 0
                    ? 'Expected Reimbursement − Write-Off − Discount (Step 3)'
                    : (cosmeticFeeFallback > 0
                        ? 'Cosmetic Facility Fee − Write-Off − Discount (Step 4)'
                        : 'CPT Catalog Gross Charge − Write-Off − Discount (Step 5)');
                estimateFormula = `${formatCurrency(grossRevenue)} − ${formatCurrency(writeOff)} write-off − ${formatCurrency(discountAmount)} discount`;
            } else if (reimbFromCpts > 0) {
                netRev = Math.max(0, reimbFromCpts - discountAmount);
                estimateSource = 'CPT Catalog Reimbursement − Discount (Step 6)';
                estimateFormula = `${formatCurrency(reimbFromCpts)} CPT reimb − ${formatCurrency(discountAmount)} discount`;
            } else {
                const legacyRev = parseFloat(surgery.revenue || 0);
                netRev = Math.max(0, legacyRev - writeOff - discountAmount);
                estimateSource = 'Legacy surgery.revenue − Write-Off − Discount (Step 7)';
                estimateFormula = `${formatCurrency(legacyRev)} − ${formatCurrency(writeOff)} write-off − ${formatCurrency(discountAmount)} discount`;
            }
        } else {
            estimateSource = 'Pro-Bono Case';
            estimateFormula = '$0.00 (Pro-Bono)';
        }

        let displayProfit = netRev;
        let fullTotal = netRev;
        const expectedTotal = netRev;
        let overpaymentAmount = 0;
        let priceBasis = 'expected';

        const rawBilledAmt = Math.max(0, parseFloat(surgery.billed_amount || 0) || 0);
        const insPaidAmt = Math.max(0, parseFloat(surgery.insurance_paid || 0) || 0);
        const prepayAmt = Math.max(0, parseFloat(surgery.patient_prepayment || 0) || 0);
        const patPaidAmt = Math.max(Math.max(0, parseFloat(surgery.patient_paid || 0) || 0), prepayAmt);
        const totalCollectedAmt = Number((insPaidAmt + patPaidAmt).toFixed(2));

        if (!surgery.is_probono && totalCollectedAmt > fullTotal + 0.009) {
            if (rawBilledAmt >= totalCollectedAmt - 0.009) {
                // Billed & collected agree (e.g. Case #5: billed $1,800, paid $1,800, stale expected $1,258)
                fullTotal = totalCollectedAmt;
                displayProfit = totalCollectedAmt;
                priceBasis = 'collected';
            } else {
                // True overpayment against a lower billed/expected amount
                const targetAmt = rawBilledAmt > 0 ? rawBilledAmt : fullTotal;
                fullTotal = targetAmt;
                overpaymentAmount = Number((totalCollectedAmt - targetAmt).toFixed(2));
            }
        }

        if (surgery.is_probono) {
            displayProfit = 0; // Charity loss
            fullTotal = 0;
            overpaymentAmount = 0;
            priceBasis = 'probono';
        }

        const staffFeeSaved = Math.max(0, parseFloat(surgery.cpt_expenses?._staff_fee_total || 0) || 0);
        const estimateDetails = {
            caseId: surgery.id,
            caseDate: surgery.date || '',
            doctorName: surgery.doctor_name || '',
            cptCodes: cptsArr,
            source: estimateSource,
            formula: estimateFormula,
            cptFullTotal,
            notesFullTotal,
            rawExpected,
            cosmeticFeeFallback,
            grossFromCpts,
            reimbFromCpts,
            writeOff,
            discountAmount,
            supplies,
            implants,
            meds,
            trayCost,
            labor,
            room,
            staffFeeSaved,
            includeLaborSuppliesFlag: surgery.cpt_expenses?._include_labor_supplies,
            rawBilledAmt,
            insPaidAmt,
            patPaidAmt,
            prepayAmt,
            totalCollectedAmt,
            expectedTotal,
            fullTotal,
            overpaymentAmount,
            priceBasis
        };

        return {
            revenue: fullTotal,
            grossRevenue,
            supplies,
            implants,
            meds,
            labor,
            room,
            trayCost,
            totalCost: cost,
            netProfit: displayProfit,
            fullTotal,
            expectedTotal,
            overpaymentAmount,
            priceBasis,
            estimateDetails
        };
    };

    const surgeriesByMonth = useMemo(() => {
        const groups = {};
        surgeries.forEach(surg => {
            if (!surg.date) return;
            const monthKey = surg.date.substring(0, 7); // "YYYY-MM"
            if (!groups[monthKey]) groups[monthKey] = [];
            groups[monthKey].push(surg);
        });
        return groups;
    }, [surgeries]);

    const availableMonths = useMemo(() => {
        return Object.keys(surgeriesByMonth).sort().reverse();
    }, [surgeriesByMonth]);

    // Per-case turnover with source (Manual vs Default 25m rule), same logic as OR Utilization.
    const turnoverSourceMap = useMemo(() => buildCaseTurnoverSourceMap(surgeries), [surgeries]);

    const lookupCatalogTrayCost = useCallback((cptList = []) => {
        if (!Array.isArray(cptList) || cptList.length === 0 || !Array.isArray(otExtraCosts) || otExtraCosts.length === 0) {
            return null;
        }
        const seen = new Set();
        let total = 0;
        const matches = [];
        for (const raw of cptList) {
            const code = String(raw || '').trim().toUpperCase();
            if (!code || seen.has(code)) continue;
            seen.add(code);
            const row = otExtraCosts.find(c => String(c?.cpt_codes || c?.cpt_code || '').trim().toUpperCase() === code && Number(c?.tray_cost) > 0);
            if (row) {
                const cost = Number(row.tray_cost);
                total += cost;
                matches.push({ cptCode: code, trayCost: cost });
            }
        }
        return matches.length > 0 ? { total: Math.round(total * 100) / 100, matches } : null;
    }, [otExtraCosts]);

    const trayEstimateActor = session?.email || session?.username || session?.id || 'user';

    const missingTraySummary = useMemo(() => {
        const activeCases = (surgeries || []).filter(s => !isCancelledSurgery(s));
        return deduplicateMissingTrayCpts(activeCases, cptCodes, otExtraCosts);
    }, [surgeries, cptCodes, otExtraCosts]);

    const openBulkTrayEstimateModal = () => {
        const activeCases = (surgeries || []).filter(s => !isCancelledSurgery(s));
        const dedup = deduplicateMissingTrayCpts(activeCases, cptCodes, otExtraCosts);

        const cptMetaMap = new Map();
        (cptCodes || []).forEach(c => {
            const code = String(c?.code || c?.cpt_code || '').trim().toUpperCase();
            if (code && !cptMetaMap.has(code)) cptMetaMap.set(code, c);
        });

        const groupedCatalogMap = new Map();
        (dedup.catalogMatches || []).forEach(m => {
            const code = String(m.cptCode || '').trim().toUpperCase();
            if (!code) return;
            if (!groupedCatalogMap.has(code)) {
                const meta = cptMetaMap.get(code) || {};
                groupedCatalogMap.set(code, {
                    cptCode: code,
                    description: meta.description || meta.name || '',
                    specialty: meta.specialty || meta.category || '',
                    trayCost: Number(m.trayCost || 0),
                    caseCount: 0,
                    catalogRow: m.catalogRow
                });
            }
            groupedCatalogMap.get(code).caseCount += 1;
        });

        const uniqueCatalogMatches = Array.from(groupedCatalogMap.values());
        const targetSurgeries = [
            ...activeCases.filter(s => (dedup.catalogMatches || []).some(m => String(m.surgeryId) === String(s.id))),
            ...(dedup.casesMissingTray || [])
        ];

        setTrayEstimateModal({
            mode: 'bulk',
            title: 'Estimate Missing Tray Costs (Zero-PHI)',
            subtitle: `${dedup.actualKeptCount} case(s) with recorded tray costs will be preserved. ${uniqueCatalogMatches.length} catalog CPT match(es) and ${dedup.missingCpts.length} missing CPT(s) ready for review.`,
            summary: { actualKeptCount: dedup.actualKeptCount },
            catalogMatches: uniqueCatalogMatches,
            missingCpts: dedup.missingCpts,
            targetSurgeries
        });
    };

    const openSingleTrayEstimateModal = () => {
        const rawCodes = Array.isArray(formData.selectedCptCodes) ? formData.selectedCptCodes : [];
        const uniqueCodes = [...new Set(rawCodes.map(c => String(c || '').trim().toUpperCase()).filter(Boolean))];
        if (uniqueCodes.length === 0) {
            Swal.fire({
                title: 'Select CPT Code(s) First',
                text: 'Add at least one CPT code to this surgery before estimating tray cost.',
                icon: 'info',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
            return;
        }

        const cptMetaMap = new Map();
        (cptCodes || []).forEach(c => {
            const code = String(c?.code || c?.cpt_code || '').trim().toUpperCase();
            if (code && !cptMetaMap.has(code)) cptMetaMap.set(code, c);
        });

        const catalogMatches = [];
        const missingCpts = [];
        uniqueCodes.forEach(code => {
            const meta = cptMetaMap.get(code) || {};
            const extra = (otExtraCosts || []).find(
                c => String(c?.cpt_codes || c?.cpt_code || '').trim().toUpperCase() === code && Number(c?.tray_cost) > 0
            );
            if (extra) {
                catalogMatches.push({
                    cptCode: code,
                    description: meta.description || meta.name || '',
                    specialty: meta.specialty || meta.category || '',
                    trayCost: Number(extra.tray_cost),
                    caseCount: 1
                });
            } else {
                missingCpts.push({
                    cptCode: code,
                    description: meta.description || meta.name || '',
                    specialty: meta.specialty || meta.category || '',
                    count: 1
                });
            }
        });

        setTrayEstimateModal({
            mode: 'single',
            title: `Tray Cost Estimate — CPT ${uniqueCodes.join(', ')}`,
            subtitle: 'Review catalog match or fetch a Zero-PHI Gemini benchmark for this case.',
            summary: { existingManualCost: Number(formData.trayCost || 0) > 0 ? Number(formData.trayCost) : 0 },
            catalogMatches,
            missingCpts,
            targetSurgeries: []
        });
    };

    const combineTrayRows = (rows = []) => {
        if (!rows.length) return null;
        const rank = { LOW: 1, MEDIUM: 2, HIGH: 3 };
        let trayCost = 0;
        let lowEstimate = 0;
        let highEstimate = 0;
        let minRank = 3;
        let hasAi = false;
        const rationales = [];
        const items = [];
        let primaryCode = '';
        let disclaimer = '';
        let estimatedAt = '';

        rows.forEach(row => {
            const code = String(row.cptCode || '').trim().toUpperCase();
            if (!primaryCode && code) primaryCode = code;
            const cost = Number(row.trayCost || 0);
            trayCost += cost;
            if (row.source === 'AI_ESTIMATED' && row.estimate) {
                hasAi = true;
                lowEstimate += Number(row.estimate.lowEstimate ?? cost);
                highEstimate += Number(row.estimate.highEstimate ?? cost);
                const r = rank[String(row.estimate.confidence || 'LOW').toUpperCase()] || 1;
                if (r < minRank) minRank = r;
                if (row.estimate.rationale) rationales.push(`${code}: ${row.estimate.rationale}`);
                if (Array.isArray(row.estimate.items)) items.push(...row.estimate.items);
                if (!disclaimer && row.estimate.disclaimer) disclaimer = row.estimate.disclaimer;
                if (!estimatedAt && row.estimate.estimatedAt) estimatedAt = row.estimate.estimatedAt;
            } else {
                lowEstimate += cost;
                highEstimate += cost;
                rationales.push(`${code}: Matched OT Extra Cost catalog ($${cost.toFixed(2)})`);
            }
        });

        const confidence = minRank === 3 ? 'HIGH' : minRank === 2 ? 'MEDIUM' : 'LOW';
        const round2 = (n) => Math.round(n * 100) / 100;
        return {
            source: hasAi ? 'AI_ESTIMATED' : 'CATALOG',
            cptCode: primaryCode,
            trayCost: round2(trayCost),
            lowEstimate: round2(lowEstimate),
            highEstimate: round2(highEstimate),
            confidence,
            rationale: rationales.join(' | ').slice(0, 500),
            items: items.slice(0, 12),
            disclaimer,
            estimatedAt: estimatedAt || new Date().toISOString()
        };
    };

    const handleApplyTrayEstimates = async ({ selectedRows = [] }) => {
        if (!trayEstimateModal || selectedRows.length === 0) return;

        if (trayEstimateModal.mode === 'single') {
            const combined = combineTrayRows(selectedRows);
            if (!combined) return;
            setFormData(prev => {
                const nextExpenses = { ...(prev.cptExpenses || {}) };
                selectedRows.forEach(row => {
                    const code = String(row.cptCode || '').trim();
                    if (!code) return;
                    const existing = (nextExpenses[code] && typeof nextExpenses[code] === 'object') ? nextExpenses[code] : {};
                    nextExpenses[code] = { ...existing, trayCost: Number(row.trayCost || 0) };
                });
                return {
                    ...prev,
                    trayCost: combined.trayCost,
                    cptExpenses: nextExpenses
                };
            });
            setPendingTrayProvenance({
                source: combined.source,
                estimate: combined.source === 'AI_ESTIMATED' ? combined : null
            });
            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: `Applied ${formatCurrency(combined.trayCost)} (${combined.source === 'AI_ESTIMATED' ? 'AI Est.' : 'Catalog'}) — save case to persist`,
                showConfirmButton: false,
                timer: 3000,
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
            return;
        }

        // Bulk mode: apply only to cases with tray_cost === 0 (never silently overwrite!)
        const selectedByCode = new Map(selectedRows.map(r => [String(r.cptCode || '').trim().toUpperCase(), r]));
        const targets = trayEstimateModal.targetSurgeries || [];
        let updatedCount = 0;
        let skippedCount = 0;

        for (const surgery of targets) {
            const caseCodes = [...new Set(extractSurgeryCptCodes(surgery).map(c => String(c || '').trim().toUpperCase()).filter(Boolean))];
            const matchedRows = caseCodes.map(c => selectedByCode.get(c)).filter(Boolean);
            if (matchedRows.length === 0) {
                skippedCount += 1;
                continue;
            }
            const combined = combineTrayRows(matchedRows);
            if (!combined || combined.trayCost <= 0) {
                skippedCount += 1;
                continue;
            }

            if (combined.source === 'AI_ESTIMATED') {
                const patched = buildApprovedTrayCostPatch(surgery, combined, {
                    actor: trayEstimateActor,
                    allowOverride: false
                });
                if (patched.skipped || !patched.patch) {
                    skippedCount += 1;
                    continue;
                }
                await db.updateSurgery(surgery.id, patched.patch);
                updatedCount += 1;
            } else {
                const existingTray = parseFloat(surgery.tray_cost || 0);
                if (existingTray > 0) {
                    skippedCount += 1;
                    continue;
                }
                const existingExpenses = (surgery.cpt_expenses && typeof surgery.cpt_expenses === 'object' && !Array.isArray(surgery.cpt_expenses))
                    ? { ...surgery.cpt_expenses }
                    : {};
                await db.updateSurgery(surgery.id, {
                    tray_cost: combined.trayCost,
                    cpt_expenses: {
                        ...existingExpenses,
                        _cost_provenance: {
                            source: 'CATALOG',
                            trayCost: combined.trayCost,
                            approvedBy: String(trayEstimateActor),
                            approvedAt: new Date().toISOString()
                        }
                    }
                });
                updatedCount += 1;
            }
        }

        if (typeof onRefreshSurgeries === 'function') {
            await onRefreshSurgeries();
        }
        Swal.fire({
            title: 'Tray Costs Updated',
            text: `Applied tray costs to ${updatedCount} case(s)${skippedCount > 0 ? ` (${skippedCount} skipped)` : ''}.`,
            icon: 'success',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)'
        });
    };
    const patientLookup = useMemo(() => buildPatientLookup(patients), [patients]);

    const formatMonthDisplay = (monthKey) => {
        const [year, month] = monthKey.split('-');
        const date = new Date(year, parseInt(month) - 1);
        return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    };

    const toggleMonth = (monthKey) => {
        setExpandedMonths(prev => {
            const initial = prev.size === 0 && availableMonths.length > 0 ? [availableMonths[0]] : prev;
            const newSet = new Set(initial);
            if (newSet.has(monthKey)) newSet.delete(monthKey);
            else newSet.add(monthKey);
            return newSet;
        });
    };

    // ----- Filtering CPT codes by DOS Quarter, Specialty & Keyword -----
    const cptVersionIndex = useMemo(() => buildCptVersionIndex(cptCodes), [cptCodes]);
    const activeDateCptCodes = useMemo(() => {
        const targetFac = formData.facilityId || activeFacility?.id || null;
        return selectActiveCptsForDate(cptVersionIndex, formData.date, targetFac);
    }, [cptVersionIndex, formData.date, formData.facilityId, activeFacility?.id]);

    const filteredCptCodes = useMemo(() => {
        const surgeonObj = surgeons.find(s => s.name === formData.doctorName || `${s.lastname} ${s.firstname}`.trim() === formData.doctorName.replace(/^Dr\.\s*/i, '').trim());
        const specialty = surgeonObj?.specialty;

        return activeDateCptCodes.filter(cpt => {
            // ALWAYS show selected CPTs so they can be viewed/removed at the top
            if (formData.selectedCptCodes.includes(cpt.code)) {
                return true;
            }

            // Search query filter
            const matchesQuery = !cptSearchQuery ||
                cpt.code.toLowerCase().includes(cptSearchQuery.toLowerCase()) ||
                (cpt.description || '').toLowerCase().includes(cptSearchQuery.toLowerCase());

            // If user is actively searching, bypass the specialty/body part filters to allow finding any CPT
            if (cptSearchQuery) {
                return matchesQuery;
            }

            // Specialty filter
            const matchesSpecialty = !specialty || cpt.category === specialty || cpt.category === 'General' || cpt.category === 'General Surgery';
            // Body part filter (Phase 42 fix: check cpt.body_part with fallback to cpt.details?.body_part)
            const cptPart = cpt.body_part || cpt.details?.body_part;
            const matchesBodyPart = !selectedBodyPart || (cptPart === selectedBodyPart);

            return matchesSpecialty && matchesQuery && matchesBodyPart;
        }).sort((a, b) => {
            const aSelected = formData.selectedCptCodes.includes(a.code);
            const bSelected = formData.selectedCptCodes.includes(b.code);
            if (aSelected && !bSelected) return -1;
            if (!aSelected && bSelected) return 1;
            return 0;
        });
    }, [activeDateCptCodes, formData.doctorName, surgeons, cptSearchQuery, selectedBodyPart, formData.selectedCptCodes]);

    const uniqueSelectedCodes = useMemo(() => {
        const targetFac = formData.facilityId || activeFacility?.id || null;
        return formData.selectedCptCodes.map(code => {
            return resolveCptVersionForDate(cptVersionIndex, code, formData.date, targetFac) ||
                cptCodes.find(c => String(c.code) === String(code)) ||
                { code, description: 'Selected CPT Code', gross_charge: 0 };
        });
    }, [formData.selectedCptCodes, formData.date, formData.facilityId, activeFacility?.id, cptVersionIndex, cptCodes]);

    // Available body parts mapping from CPTs (Phase 42 fix: check cpt.body_part)
    const availableBodyParts = useMemo(() => {
        const parts = new Set();
        (cptCodes || []).forEach(c => {
            const part = c.body_part || c.details?.body_part;
            if (part && typeof part === 'string' && part.trim()) {
                parts.add(part.trim());
            }
        });
        return Array.from(parts).sort();
    }, [cptCodes]);

    if (showOverview) {
        return (
            <ModuleOverviewAnalysisView
                tabId="scheduler"
                appContext={{ surgeries, surgeonsList: surgeons, patients, cptCodesList: cptCodes }}
                onBack={() => setShowOverview(false)}
                backLabel="Back to Surgical Case Log"
            />
        );
    }

    return (
        <div className="management-container fade-in">
            <div className="management-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '16px', marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary, #64748b)', fontSize: '0.85rem', cursor: 'help' }} title="Total Cases: Total number of surgical cases logged in the active facility.">
                        <span style={{ fontWeight: '700', color: 'var(--text-primary, #0f172a)', fontSize: '1.1rem' }}>
                            {surgeries.length}
                        </span>
                        <span>Total Cases</span>
                    </div>
                    <div style={{ width: '1px', height: '16px', backgroundColor: 'var(--border-color, #e2e8f0)' }}></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary, #64748b)', fontSize: '0.85rem', cursor: 'help' }} title="Completed: Number of surgical cases marked as completed.">
                        <span style={{ fontWeight: '700', color: '#059669', fontSize: '1.1rem' }}>
                            {surgeries.filter(s => String(s.status || '').toLowerCase() === 'completed').length}
                        </span>
                        <span>Completed</span>
                    </div>
                    <div style={{ width: '1px', height: '16px', backgroundColor: 'var(--border-color, #e2e8f0)' }}></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary, #64748b)', fontSize: '0.85rem', cursor: 'help' }} title="Scheduled: Number of upcoming surgical cases currently scheduled.">
                        <span style={{ fontWeight: '700', color: '#2563eb', fontSize: '1.1rem' }}>
                            {surgeries.filter(s => String(s.status || '').toLowerCase() === 'scheduled').length}
                        </span>
                        <span>Scheduled</span>
                    </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <button
                        className="btn-add"
                        onClick={() => setShowSchedule(!showSchedule)}
                        style={{
                            backgroundColor: showSchedule ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-card, #ffffff)',
                            color: showSchedule ? '#2563eb' : 'var(--text-secondary, #475569)',
                            borderColor: showSchedule ? 'rgba(59, 130, 246, 0.35)' : 'var(--border-color, #e2e8f0)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontWeight: '600'
                        }}
                    >
                        <Clock size={15} />
                        <span>{showSchedule ? 'Hide Calendar' : 'View OR Calendar'}</span>
                    </button>
                    <button
                        className="btn-save"
                        onClick={toggleForm}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontWeight: '600',
                            padding: '8px 16px'
                        }}
                    >
                        <span>{isFormOpen ? 'Close Form' : '+ Schedule Surgery'}</span>
                    </button>
                </div>
            </div>

            {billingToast && (
                <div
                    role="alert"
                    style={{
                        position: 'fixed',
                        bottom: '20px',
                        right: '20px',
                        zIndex: 1100,
                        maxWidth: 'min(440px, calc(100vw - 32px))',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: '12px 16px',
                        borderRadius: '10px',
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        boxShadow: '0 12px 30px rgba(15, 23, 42, 0.2)',
                        background: billingToast.type === 'error' ? '#fef2f2' : '#ecfdf5',
                        color: billingToast.type === 'error' ? '#b91c1c' : '#047857',
                        border: `1px solid ${billingToast.type === 'error' ? '#fecaca' : '#a7f3d0'}`
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <AlertCircle size={16} />
                        <span>{billingToast.message}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setBillingToast(null)}
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex', alignItems: 'center' }}
                        aria-label="Dismiss billing notification"
                    >
                        <X size={15} />
                    </button>
                </div>
            )}

            {/* Visual calendar block schedule */}
            {showSchedule && (
                <div className="content-card fade-in" style={{ marginBottom: '24px' }}>
                    <ORBlockSchedule
                        surgeons={surgeons}
                        embedded={true}
                        activeFacility={activeFacility}
                        facilities={facilitiesList}
                        isSuperAdmin={isSuperAdmin}
                        onBlocksChange={refreshOrBlocks}
                    />
                </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

                {/* Scheduling Input Form */}
                {isFormOpen && (
                    <div id="surgery-form-section" className="content-card fade-in">
                        <div className="card-header">
                            <div>
                                <h3>{editingSurgery ? 'Edit Surgery Log' : 'Schedule New Surgery'}</h3>
                                <p className="card-subtitle">Complete all surgical parameters, including tray costs and operational durations.</p>
                            </div>
                        </div>

                        <form onSubmit={handleSubmit} className="surgery-form">
                            {isSuperAdmin && (
                                <div className="form-group" style={{ gridColumn: '1 / -1', padding: '12px 14px', background: 'rgba(59, 130, 246, 0.06)', borderRadius: '8px', border: '1px solid rgba(59, 130, 246, 0.2)', marginBottom: '8px' }}>
                                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-blue)', display: 'block', marginBottom: '6px' }}>
                                        Assign Facility <span style={{ color: '#ef4444' }}>*</span>
                                    </label>
                                    <SearchableSelect
                                        options={facilitiesList.map(f => ({ value: f.id, label: f.name }))}
                                        value={formData.facilityId || activeFacility?.id || ''}
                                        onChange={(val) => setFormData({ ...formData, facilityId: val })}
                                        placeholder="-- Select Facility --"
                                        searchPlaceholder="Search facility..."
                                        required
                                    />
                                </div>
                            )}
                            <div className="form-row">
                                <div className="form-group">
                                    <label>Date</label>
                                    <input
                                        type="date"
                                        className="form-input"
                                        required
                                        value={formData.date}
                                        onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                                    />
                                    {(() => {
                                        const holiday = getUsHolidayInfo(formData.date);
                                        if (!holiday) return null;
                                        return (
                                            <div
                                                role="status"
                                                style={{
                                                    marginTop: '6px',
                                                    padding: '6px 10px',
                                                    borderRadius: '6px',
                                                    background: 'var(--status-warning-bg, rgba(217, 119, 6, 0.1))',
                                                    border: '1px solid var(--status-warning-border, rgba(217, 119, 6, 0.3))',
                                                    color: 'var(--warning-color, #b45309)',
                                                    fontSize: '0.8125rem',
                                                    fontWeight: 600,
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px'
                                                }}
                                            >
                                                <AlertCircle size={13} style={{ flexShrink: 0 }} />
                                                <span>US Federal Holiday: {holiday.label} — confirm facility staffing before booking.</span>
                                            </div>
                                        );
                                    })()}
                                </div>

                                <div className="form-group">
                                    <label>Select Patient</label>
                                    <SearchableSelect
                                        options={patients.map(p => ({
                                            value: p.id,
                                            label: `${p.name} (${p.mrn})`,
                                            keywords: `${p.name || ''} ${p.mrn || ''} ${p.phone || ''}`
                                        }))}
                                        value={formData.patientId}
                                        onChange={(val) => setFormData({ ...formData, patientId: val })}
                                        placeholder="-- Select Patient --"
                                        searchPlaceholder="Search patient by name or MRN..."
                                        emptyMessage="No matching patients found"
                                        required
                                        allowClear
                                    />
                                </div>
                            </div>

                            <div className="form-row">
                                <div className="form-group">
                                    <label>Surgeon Name</label>
                                    <SearchableSelect
                                        options={selectableSurgeons.map(s => {
                                            const name = `Dr. ${s.lastname} ${s.firstname}`.trim();
                                            const tag = s.hasBlock
                                                ? ' ★ (Block Today)'
                                                : s.isBlockHolder
                                                    ? ' (Block Holder — Out of Block)'
                                                    : ' (Open-Pool)';
                                            return {
                                                value: name,
                                                label: `${name} - ${s.specialty}${tag}`,
                                                keywords: `${s.firstname || ''} ${s.lastname || ''} ${s.specialty || ''} ${s.isBlockHolder ? 'block holder' : 'open pool non block'}`
                                            };
                                        })}
                                        value={formData.doctorName}
                                        onChange={(val) => {
                                            const pickedSurgeon = selectableSurgeons.find(
                                                (s) => `Dr. ${s.lastname} ${s.firstname}`.trim() === val
                                            );
                                            const pickedIsCosmetic = Boolean(
                                                pickedSurgeon?.is_cosmetic_surgeon ||
                                                pickedSurgeon?.specialty?.toLowerCase().includes('plastic') ||
                                                pickedSurgeon?.specialty?.toLowerCase().includes('cosmetic')
                                            );
                                            setFormData(prev => {
                                                const shouldDefaultCosmetic = pickedIsCosmetic && !editingSurgery && prev.selectedCptCodes.length === 0 && prev.paymentModel === 'Insurance';
                                                return {
                                                    ...prev,
                                                    doctorName: val,
                                                    ...(shouldDefaultCosmetic ? { paymentModel: 'Cosmetic_Fixed', applyFixedCosmeticFee: true } : {})
                                                };
                                            });
                                        }}
                                        placeholder="-- Select Surgeon --"
                                        searchPlaceholder="Search surgeon by name or specialty..."
                                        emptyMessage={selectableSurgeons.length === 0 ? 'No surgeons available for this facility' : 'No matching surgeons found'}
                                        required
                                        allowClear
                                    />
                                    {selectedSurgeonMeta && (
                                        <div
                                            role="status"
                                            style={{
                                                marginTop: '6px',
                                                padding: '6px 10px',
                                                borderRadius: '6px',
                                                fontSize: '0.8125rem',
                                                lineHeight: 1.35,
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px',
                                                border: selectedSurgeonMeta.hasBlock
                                                    ? '1px solid rgba(16, 185, 129, 0.35)'
                                                    : selectedSurgeonMeta.isBlockHolder
                                                        ? '1px solid rgba(245, 158, 11, 0.35)'
                                                        : '1px solid rgba(13, 148, 136, 0.35)',
                                                background: selectedSurgeonMeta.hasBlock
                                                    ? 'rgba(16, 185, 129, 0.08)'
                                                    : selectedSurgeonMeta.isBlockHolder
                                                        ? 'rgba(245, 158, 11, 0.08)'
                                                        : 'rgba(13, 148, 136, 0.08)',
                                                color: 'var(--text-primary)'
                                            }}
                                        >
                                            <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                                                {selectedSurgeonMeta.hasBlock
                                                    ? 'Block Today:'
                                                    : selectedSurgeonMeta.isBlockHolder
                                                        ? 'Out of Block:'
                                                        : 'Open-Pool Booking:'}
                                            </span>
                                            <span style={{ color: 'var(--text-secondary)' }}>
                                                {selectedSurgeonMeta.hasBlock
                                                    ? `Scheduled inside this surgeon's block allocation on ${formData.date}.`
                                                    : selectedSurgeonMeta.isBlockHolder
                                                        ? `No block on ${formData.date}; will save as out-of-block / open-pool time.`
                                                        : `No block time required — room & surgeon conflicts are still checked automatically.`}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                <div className="form-row" style={{ gap: '12px' }}>
                                    <div className="form-group">
                                        <label>Start Time</label>
                                        <input
                                            type="time"
                                            className="form-input"
                                            required
                                            value={formData.startTime}
                                            onChange={(e) => {
                                                const nextStart = e.target.value;
                                                setFormData(prev => ({
                                                    ...prev,
                                                    startTime: nextStart,
                                                    ...(!actualTimingManuallyEdited ? {
                                                        actualStartTime: nextStart,
                                                        actualEndTime: computeEndTime(nextStart, prev.durationMinutes),
                                                        actualDurationMinutes: prev.actualDurationMinutes || prev.durationMinutes
                                                    } : {})
                                                }));
                                            }}
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label>OR Room</label>
                                        <select
                                            className="form-input"
                                            value={formData.orRoom}
                                            onChange={(e) => setFormData({ ...formData, orRoom: e.target.value })}
                                        >
                                            {orRoomOptions.map((opt) => (
                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                            ))}
                                            {formData.orRoom && !orRoomOptions.some(o => o.value === formData.orRoom) && (
                                                <option value={formData.orRoom}>{formData.orRoom}</option>
                                            )}
                                        </select>
                                    </div>
                                </div>
                            </div>

                            <div className="form-row">
                                <div className="form-group">
                                    <label>Estimated Duration (Minutes)</label>
                                    <select
                                        className="form-input"
                                        required
                                        value={formData.durationMinutes}
                                        onChange={(e) => applyDuration(parseInt(e.target.value, 10) || 0)}
                                    >
                                        {Array.from({ length: 40 }, (_, i) => (i + 1) * 15).map(mins => {
                                            const hours = mins / 60;
                                            return (
                                                <option key={mins} value={mins}>
                                                    {hours >= 1 ? `${Math.floor(hours)} hr ` : ''}{mins % 60 > 0 ? `${mins % 60} min` : ''} ({mins} min)
                                                </option>
                                            );
                                        })}
                                    </select>
                                    {surgeonDurationHint && (
                                        <div style={{ marginTop: '6px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                            This surgeon typically takes {surgeonDurationHint.minutes} min ({surgeonDurationHint.sampleSize} completed cases).
                                            {Number(formData.durationMinutes) !== surgeonDurationHint.bookMinutes && (
                                                <button
                                                    type="button"
                                                    onClick={() => applyDuration(surgeonDurationHint.bookMinutes)}
                                                    style={{ marginLeft: '6px', background: 'none', border: 'none', padding: 0, color: 'var(--color-blue)', fontWeight: 600, cursor: 'pointer' }}
                                                >
                                                    Use {surgeonDurationHint.bookMinutes} min
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="form-group">
                                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px' }}>
                                        <span>Turnover Time (min)</span>
                                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '400', textTransform: 'none' }}>avg room-flip time</span>
                                    </label>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        <input
                                            type="number"
                                            className="form-input"
                                            min={0}
                                            max={120}
                                            step={5}
                                            required
                                            placeholder="e.g. 20"
                                            value={formData.turnoverTime ?? ''}
                                            onChange={(e) => {
                                                const raw = e.target.value;
                                                const val = parseInt(raw, 10);
                                                setFormData({ ...formData, turnoverTime: raw === '' ? '' : (isNaN(val) ? 0 : Math.max(0, val)) });
                                            }}
                                            style={{ width: '100%' }}
                                        />
                                        {/* Quick-pick preset buttons */}
                                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                            {[0, 10, 15, 20, 25, 30, 45].map(t => (
                                                <button
                                                    key={t}
                                                    type="button"
                                                    onClick={() => setFormData({ ...formData, turnoverTime: t })}
                                                    style={{
                                                        padding: '2px 8px',
                                                        fontSize: '0.78rem',
                                                        borderRadius: '4px',
                                                        border: '1px solid',
                                                        cursor: 'pointer',
                                                        fontWeight: '600',
                                                        transition: 'all 0.15s',
                                                        borderColor: formData.turnoverTime === t ? 'var(--color-blue)' : 'var(--border-color)',
                                                        background: formData.turnoverTime === t ? 'rgba(59,130,246,0.15)' : 'transparent',
                                                        color: formData.turnoverTime === t ? 'var(--color-blue)' : 'var(--text-secondary)'
                                                    }}
                                                >
                                                    {t}m
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Phase 31 Case Master Parameters */}
                            <div style={{
                                padding: '16px',
                                borderRadius: '10px',
                                background: 'rgba(59, 130, 246, 0.04)',
                                border: '1px solid rgba(59, 130, 246, 0.25)',
                                marginTop: '12px',
                                marginBottom: '16px'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <div style={{
                                            width: '8px',
                                            height: '8px',
                                            borderRadius: '50%',
                                            background: 'var(--color-blue)',
                                            boxShadow: '0 0 8px rgba(59, 130, 246, 0.6)'
                                        }} />
                                        <span style={{ fontSize: '0.85rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--color-blue)' }}>
                                            Case Master Parameters & Billing Model
                                        </span>
                                    </div>
                                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', background: 'rgba(255,255,255,0.04)', padding: '2px 8px', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                                        Phase 31 Master
                                    </span>
                                </div>

                                <div className="form-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px' }}>
                                    <div className="form-group">
                                        <label htmlFor="caseClassification">Case Classification</label>
                                        <select
                                            id="caseClassification"
                                            className="form-input"
                                            value={formData.caseClassification || 'Elective'}
                                            onChange={(e) => setFormData({ ...formData, caseClassification: e.target.value })}
                                        >
                                            <option value="Elective">Elective (Planned Case)</option>
                                            <option value="Urgent">Urgent (Within 24-48h)</option>
                                            <option value="Emergency">Emergency (Immediate)</option>
                                            <option value="Add-On">Add-On (Same-Day Schedule)</option>
                                        </select>
                                    </div>

                                    <div className="form-group">
                                        <label htmlFor="paymentModel">Payment / Reimbursement Model</label>
                                        <select
                                            id="paymentModel"
                                            className="form-input"
                                            value={formData.paymentModel || 'Insurance'}
                                            onChange={(e) => {
                                                const model = e.target.value;
                                                const isCosmetic = model === 'Cosmetic_Fixed';
                                                const isProBono = model === 'Pro_Bono';
                                                setFormData({
                                                    ...formData,
                                                    paymentModel: model,
                                                    applyFixedCosmeticFee: isCosmetic,
                                                    isProbono: isProBono
                                                });
                                            }}
                                        >
                                            <option value="Insurance">Insurance (Fee-for-Service CPT)</option>
                                            <option value="Cosmetic_Fixed">Cosmetic Fixed Fee (Flat Rate)</option>
                                            <option value="Self_Pay">Self-Pay Package</option>
                                            <option value="Pro_Bono">Pro-Bono / Charity (Zero Fee)</option>
                                            <option value="Workers_Comp">Workers' Comp Schedule</option>
                                        </select>
                                    </div>

                                    <div className="form-group">
                                        <label htmlFor="caseStatus">Case Lifecycle Status (FSM)</label>
                                        <select
                                            id="caseStatus"
                                            className="form-input"
                                            value={formData.status || 'Scheduled'}
                                            onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                                        >
                                            <option value="Draft">Draft</option>
                                            <option value="Scheduled">Scheduled</option>
                                            <option value="Pre-Op">Pre-Op</option>
                                            <option value="In-OR">In-OR</option>
                                            <option value="Closing">Closing</option>
                                            <option value="PACU">PACU</option>
                                            <option value="Completed">Completed</option>
                                            <option value="Cancelled">Cancelled</option>
                                            <option value="Billed">Billed</option>
                                            <option value="Void">Void</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="form-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px', marginTop: '12px' }}>
                                    <div className="form-group">
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
                                            <label htmlFor="trayCost" style={{ margin: 0 }}>Sterile Instrument Tray Cost ($)</label>
                                            <button
                                                type="button"
                                                onClick={openSingleTrayEstimateModal}
                                                title="Estimate tray cost using Catalog or Zero-PHI Gemini benchmark"
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    padding: '2px 8px',
                                                    fontSize: '0.78rem',
                                                    fontWeight: '700',
                                                    borderRadius: '6px',
                                                    background: 'rgba(217, 119, 6, 0.12)',
                                                    border: '1px solid rgba(217, 119, 6, 0.42)',
                                                    color: '#b45309',
                                                    cursor: 'pointer',
                                                    whiteSpace: 'nowrap'
                                                }}
                                            >
                                                <Sparkles size={11} aria-hidden="true" />
                                                AI Est.
                                            </button>
                                        </div>
                                        <div style={{ position: 'relative' }}>
                                            <DollarSign size={13} style={{ position: 'absolute', left: '10px', top: '13px', color: 'var(--text-muted)' }} />
                                            <input
                                                id="trayCost"
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                className="form-input"
                                                style={{ paddingLeft: '28px' }}
                                                placeholder="e.g. 150.00"
                                                value={formData.trayCost || ''}
                                                onChange={(e) => {
                                                    setPendingTrayProvenance(null);
                                                    setFormData({ ...formData, trayCost: parseFloat(e.target.value) || 0 });
                                                }}
                                            />
                                        </div>
                                    </div>

                                    <div className="form-group">
                                        <label htmlFor="preOpDiagnosis">Pre-Op Diagnosis / ICD-10</label>
                                        <input
                                            id="preOpDiagnosis"
                                            type="text"
                                            className="form-input"
                                            placeholder="e.g. M17.11 / Osteoarthritis Knee"
                                            value={formData.preOpDiagnosis || ''}
                                            onChange={(e) => setFormData({ ...formData, preOpDiagnosis: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-group">
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                            <label htmlFor="clinicalNotes" style={{ margin: 0 }}>Clinical / Operative Notes</label>
                                            <button
                                                type="button"
                                                onClick={() => setCodingAssistantOpen(true)}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    padding: '3px 10px',
                                                    fontSize: '0.78rem',
                                                    fontWeight: '600',
                                                    borderRadius: '6px',
                                                    background: 'linear-gradient(135deg, rgba(13, 148, 136, 0.18), rgba(2, 132, 199, 0.18))',
                                                    border: '1px solid rgba(13, 148, 136, 0.38)',
                                                    color: '#38bdf8',
                                                    cursor: 'pointer'
                                                }}
                                                title="Launch AI CPT Coding Assistant to extract recommended codes from notes"
                                            >
                                                <Wand2 size={13} style={{ color: '#14b8a6' }} />
                                                <span>AI Coding Assistant</span>
                                            </button>
                                        </div>
                                        <input
                                            id="clinicalNotes"
                                            type="text"
                                            className="form-input"
                                            placeholder="e.g. Right knee arthroscopy, prep verified"
                                            value={formData.clinicalNotes || ''}
                                            onChange={(e) => setFormData({ ...formData, clinicalNotes: e.target.value })}
                                        />
                                    </div>
                                </div>

                                {/* Dynamic Fee Overrides for Cosmetic & Self-Pay Cases */}
                                {(formData.paymentModel === 'Cosmetic_Fixed' || formData.paymentModel === 'Self_Pay' || formData.applyFixedCosmeticFee || isCosmeticSurgeon) && (
                                    <div style={{
                                        marginTop: '12px',
                                        padding: '12px',
                                        borderRadius: '8px',
                                        background: 'rgba(249, 115, 22, 0.08)',
                                        border: '1px solid rgba(249, 115, 22, 0.3)'
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', gap: '12px', flexWrap: 'wrap' }}>
                                            <label htmlFor="applyFixedCosmeticFee" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', margin: 0 }}>
                                                <input
                                                    id="applyFixedCosmeticFee"
                                                    type="checkbox"
                                                    checked={Boolean(formData.applyFixedCosmeticFee)}
                                                    onChange={(e) => {
                                                        const checked = e.target.checked;
                                                        setFormData(prev => ({
                                                            ...prev,
                                                            applyFixedCosmeticFee: checked,
                                                            paymentModel: checked
                                                                ? (prev.paymentModel === 'Insurance' ? 'Cosmetic_Fixed' : prev.paymentModel)
                                                                : (prev.paymentModel === 'Cosmetic_Fixed' ? 'Insurance' : prev.paymentModel)
                                                        }));
                                                    }}
                                                    style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: '#ea580c' }}
                                                />
                                                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: '#ea580c', textTransform: 'uppercase' }}>
                                                    Cosmetic &amp; Self-Pay Fee Overrides
                                                </span>
                                            </label>
                                            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                                {formData.applyFixedCosmeticFee
                                                    ? 'Applied to facility revenue calculations'
                                                    : 'Unchecked — using CPT codes for total'}
                                            </span>
                                        </div>
                                        <div className="form-row" style={{ gridTemplateColumns: '1fr 1fr', gap: '12px', opacity: formData.applyFixedCosmeticFee ? 1 : 0.65 }}>
                                            <div className="form-group">
                                                <label htmlFor="cosmeticFacilityFee">Facility Fee Override ($)</label>
                                                <div style={{ position: 'relative' }}>
                                                    <DollarSign size={13} style={{ position: 'absolute', left: '10px', top: '13px', color: 'var(--text-muted)' }} />
                                                    <input
                                                        id="cosmeticFacilityFee"
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        className="form-input"
                                                        style={{ paddingLeft: '28px' }}
                                                        placeholder="Auto-calculated or enter override"
                                                        value={formData.cosmeticFacilityFee || ''}
                                                        onChange={(e) => setFormData({ ...formData, cosmeticFacilityFee: parseFloat(e.target.value) || 0 })}
                                                    />
                                                </div>
                                            </div>
                                            <div className="form-group">
                                                <label htmlFor="cosmeticAnesthesiaFee">Anesthesia Fee Override ($)</label>
                                                <div style={{ position: 'relative' }}>
                                                    <DollarSign size={13} style={{ position: 'absolute', left: '10px', top: '13px', color: 'var(--text-muted)' }} />
                                                    <input
                                                        id="cosmeticAnesthesiaFee"
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        className="form-input"
                                                        style={{ paddingLeft: '28px' }}
                                                        placeholder="0"
                                                        value={formData.cosmeticAnesthesiaFee ?? 0}
                                                        onChange={(e) => setFormData({ ...formData, cosmeticAnesthesiaFee: parseFloat(e.target.value) || 0, selfPayAnesthesiaFee: parseFloat(e.target.value) || 0 })}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Patient Prepayment / Upfront Deposit */}
                                <div style={{
                                    marginTop: '12px',
                                    padding: '12px 14px',
                                    borderRadius: '8px',
                                    background: 'rgba(13, 148, 136, 0.06)',
                                    border: '1px solid rgba(13, 148, 136, 0.28)'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
                                        <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: '#0f766e', textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                            <CreditCard size={14} />
                                            <TermTooltip term="Patient Prepayment">Patient Prepayment / Upfront Deposit</TermTooltip>
                                        </span>
                                        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                            {Number(formData.patientPrepayment || 0) > 0
                                                ? `Included in Patient Paid ($${Number(formData.patientPrepayment).toFixed(2)} collected prior to DOS)`
                                                : 'Optional pre-op copay, deductible, or self-pay deposit'}
                                        </span>
                                    </div>
                                    <div className="form-row" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '12px' }}>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label htmlFor="patientPrepayment">Prepayment Amount ($)</label>
                                            <div style={{ position: 'relative' }}>
                                                <DollarSign size={13} style={{ position: 'absolute', left: '10px', top: '13px', color: 'var(--text-muted)' }} />
                                                <input
                                                    id="patientPrepayment"
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    className="form-input"
                                                    style={{ paddingLeft: '28px' }}
                                                    placeholder="0.00"
                                                    value={formData.patientPrepayment || ''}
                                                    onChange={(e) => {
                                                        const amt = parseFloat(e.target.value) || 0;
                                                        setFormData((prev) => ({
                                                            ...prev,
                                                            patientPrepayment: amt,
                                                            prepaymentDate: amt > 0 && !prev.prepaymentDate
                                                                ? new Date().toISOString().split('T')[0]
                                                                : prev.prepaymentDate
                                                        }));
                                                    }}
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label htmlFor="prepaymentMethod">Prepayment Method</label>
                                            <select
                                                id="prepaymentMethod"
                                                className="form-input"
                                                value={formData.prepaymentMethod || 'CARD'}
                                                onChange={(e) => setFormData({ ...formData, prepaymentMethod: e.target.value })}
                                            >
                                                {PREPAYMENT_METHOD_OPTIONS.map((opt) => (
                                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label htmlFor="prepaymentDate">Prepayment Date</label>
                                            <input
                                                id="prepaymentDate"
                                                type="date"
                                                className="form-input"
                                                value={formData.prepaymentDate || ''}
                                                onChange={(e) => setFormData({ ...formData, prepaymentDate: e.target.value })}
                                            />
                                        </div>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label htmlFor="prepaymentReference">Receipt / Auth Ref #</label>
                                            <input
                                                id="prepaymentReference"
                                                type="text"
                                                maxLength={120}
                                                className="form-input"
                                                placeholder="e.g. POS-4812"
                                                value={formData.prepaymentReference || ''}
                                                onChange={(e) => setFormData({ ...formData, prepaymentReference: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* CPT Codes Selection */}
                            <div className="form-group">
                                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span>Select CPT Codes</span>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <button
                                            type="button"
                                            onClick={() => setCodingAssistantOpen(true)}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                                padding: '3px 9px',
                                                fontSize: '0.78rem',
                                                fontWeight: '600',
                                                borderRadius: '6px',
                                                background: 'linear-gradient(135deg, rgba(13, 148, 136, 0.18), rgba(2, 132, 199, 0.18))',
                                                border: '1px solid rgba(13, 148, 136, 0.38)',
                                                color: '#38bdf8',
                                                cursor: 'pointer'
                                            }}
                                            title="Analyze clinical notes with AI Coding Assistant"
                                        >
                                            <Wand2 size={12} style={{ color: '#14b8a6' }} />
                                            <span>AI Assist</span>
                                        </button>
                                        {uniqueSelectedCodes.length > 0 && (
                                            <span style={{ fontSize: '0.8125rem', color: 'var(--color-blue)', fontWeight: '700' }}>
                                                {uniqueSelectedCodes.length} Selected
                                            </span>
                                        )}
                                    </div>
                                </label>

                                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                                    <div style={{ position: 'relative', flex: '1' }}>
                                        <Search size={14} style={{ position: 'absolute', left: '10px', top: '12px', color: 'var(--text-muted)' }} />
                                        <input
                                            type="text"
                                            placeholder="Search code or description..."
                                            className="form-input"
                                            style={{ paddingLeft: '30px' }}
                                            value={cptSearchQuery}
                                            onChange={(e) => setCptSearchQuery(e.target.value)}
                                        />
                                    </div>
                                    {availableBodyParts.length > 0 && (
                                        <div style={{ minWidth: '190px' }}>
                                            <SearchableSelect
                                                options={availableBodyParts.map(p => ({ value: p, label: p }))}
                                                value={selectedBodyPart}
                                                onChange={(val) => setSelectedBodyPart(val)}
                                                placeholder="All Body Parts"
                                                searchPlaceholder="Search body part..."
                                                allowClear
                                            />
                                        </div>
                                    )}
                                </div>

                                <div style={{ maxHeight: '180px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '10px' }}>
                                    <div className="cpt-grid">
                                        {filteredCptCodes.map(c => {
                                            const count = formData.selectedCptCodes.filter(code => code === c.code).length;
                                            const isSelected = count > 0;
                                            const verBadge = formatCptVersionBadge(c);
                                            return (
                                                <div
                                                    key={c.id || `${c.code}-${c.effective_date || ''}`}
                                                    className={`cpt-card ${isSelected ? 'selected' : ''}`}
                                                    style={{ display: 'flex', flexDirection: 'column' }}
                                                >
                                                    <div className="cpt-card-header">
                                                        <span className="cpt-code-badge">{c.code} {count > 1 ? `(x${count})` : ''}</span>
                                                        <span className="cpt-price">{formatCurrency(c.gross_charge)}</span>
                                                    </div>
                                                    {verBadge && (
                                                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0f766e', marginBottom: '2px' }}>
                                                            {verBadge} Rate
                                                        </span>
                                                    )}
                                                    <span className="cpt-description" style={{ flex: 1 }}>{c.description}</span>
                                                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px', gap: '8px' }}>
                                                        {count > 0 && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => { e.stopPropagation(); handleCptChange(c.code, 'remove'); }}
                                                                style={{ padding: '4px 8px', borderRadius: '4px', background: 'transparent', border: '1px solid #ef4444', color: '#ef4444', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold' }}
                                                            >
                                                                - Remove
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={(e) => { e.stopPropagation(); handleCptChange(c.code, 'add'); }}
                                                            style={{ padding: '4px 8px', borderRadius: '4px', background: 'var(--color-blue)', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold' }}
                                                        >
                                                            + Add
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            {/* Case CPT Procedure Line Items (1NF Canonical Spec) */}
                            {formData.procedureLines && formData.procedureLines.length > 0 && (
                                <div style={{
                                    border: '1px solid var(--border-color)',
                                    borderRadius: '8px',
                                    padding: '14px',
                                    marginBottom: '16px',
                                    background: 'rgba(255, 255, 255, 0.02)'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                        <div>
                                            <h4 style={{
                                                fontSize: '0.85rem',
                                                color: 'var(--text-primary)',
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.5px',
                                                margin: 0,
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px'
                                            }}>
                                                <Tag size={14} style={{ color: 'var(--color-blue)' }} />
                                                Case CPT Procedure Line Items (1NF)
                                            </h4>
                                            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                                                Set units, modifiers (e.g. 50 Bilateral = 150%), laterality, and sequencing priority.
                                            </span>
                                        </div>
                                        <span style={{
                                            fontSize: '0.8125rem',
                                            fontWeight: '700',
                                            color: 'var(--color-blue)',
                                            background: 'rgba(59, 130, 246, 0.1)',
                                            padding: '3px 8px',
                                            borderRadius: '4px'
                                        }}>
                                            {formData.procedureLines.length} {formData.procedureLines.length === 1 ? 'Line Item' : 'Line Items'}
                                        </span>
                                    </div>

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        {formData.procedureLines.map((line, idx) => {
                                            const availableModifiers = ['50', '51', '59', 'RT', 'LT', '76', '78'];
                                            const extendedModifiers = ['73', '74', '52', '58', '77', 'XS', 'XE'];
                                            const isBilateral = line.modifiers?.includes('50') || line.laterality === 'BILATERAL';
                                            const effectiveUnits = isBilateral ? 1 : (line.units || 1);
                                            const effectiveCharge = (line.gross_charge || 0) * (isBilateral ? 1.5 : 1) * effectiveUnits;
                                            const lineVal = validateProcedureLineClient(line, formData.procedureLines, cptCodes);

                                            return (
                                                <div
                                                    key={`${line.code}-${idx}`}
                                                    style={{
                                                        borderRadius: '6px',
                                                        border: lineVal?.status === 'error' ? '1px solid rgba(239, 68, 68, 0.4)' : (line.is_primary ? '1px solid rgba(59, 130, 246, 0.4)' : '1px solid var(--border-color)'),
                                                        background: line.is_primary ? 'rgba(59, 130, 246, 0.04)' : 'rgba(0, 0, 0, 0.1)',
                                                        overflow: 'hidden'
                                                    }}
                                                >
                                                    <div
                                                        style={{
                                                            display: 'grid',
                                                            gridTemplateColumns: '70px 1.4fr 85px 1.5fr 110px 110px 95px 65px',
                                                            alignItems: 'center',
                                                            gap: '8px',
                                                            padding: '10px'
                                                        }}
                                                    >
                                                    {/* Rank & Move Controls */}
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                            <button
                                                                type="button"
                                                                disabled={idx === 0}
                                                                onClick={() => handleMoveProcedureRank(idx, 'up')}
                                                                style={{
                                                                    background: 'none',
                                                                    border: 'none',
                                                                    padding: 0,
                                                                    cursor: idx === 0 ? 'not-allowed' : 'pointer',
                                                                    color: idx === 0 ? 'var(--text-muted)' : 'var(--text-primary)',
                                                                    lineHeight: 1
                                                                }}
                                                                title="Move Up"
                                                            >
                                                                <ArrowUp size={11} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={idx === formData.procedureLines.length - 1}
                                                                onClick={() => handleMoveProcedureRank(idx, 'down')}
                                                                style={{
                                                                    background: 'none',
                                                                    border: 'none',
                                                                    padding: 0,
                                                                    cursor: idx === formData.procedureLines.length - 1 ? 'not-allowed' : 'pointer',
                                                                    color: idx === formData.procedureLines.length - 1 ? 'var(--text-muted)' : 'var(--text-primary)',
                                                                    lineHeight: 1
                                                                }}
                                                                title="Move Down"
                                                            >
                                                                <ArrowDown size={11} />
                                                            </button>
                                                        </div>
                                                        <span style={{
                                                            fontSize: '0.8125rem',
                                                            fontWeight: '700',
                                                            color: line.is_primary ? 'var(--color-blue)' : 'var(--text-muted)'
                                                        }}>
                                                            #{line.sequence_rank || (idx + 1)}
                                                        </span>
                                                    </div>

                                                    {/* Code & Description */}
                                                    <div style={{ minWidth: 0 }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            <span style={{
                                                                fontSize: '0.8rem',
                                                                fontWeight: '800',
                                                                color: 'var(--text-primary)',
                                                                fontFamily: 'monospace',
                                                                background: 'rgba(255, 255, 255, 0.05)',
                                                                padding: '2px 5px',
                                                                borderRadius: '4px'
                                                            }}>
                                                                {line.code}
                                                            </span>
                                                            {line.is_primary && (
                                                                <span style={{
                                                                    fontSize: '0.75rem',
                                                                    fontWeight: '700',
                                                                    color: '#fbbf24',
                                                                    background: 'rgba(251, 191, 36, 0.1)',
                                                                    padding: '1px 5px',
                                                                    borderRadius: '4px',
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '2px'
                                                                }}>
                                                                    <Star size={9} /> Primary
                                                                </span>
                                                            )}
                                                            {(line.payment_indicator === 'J8' || line.is_device_intensive) ? (
                                                                <span 
                                                                    title={`CMS Device-Intensive (J8): Device portion ($${line.device_offset_amount || 0}) is protected from MPPR 50% reduction`}
                                                                    style={{
                                                                        fontSize: '0.75rem',
                                                                        fontWeight: '700',
                                                                        color: '#0284c7',
                                                                        background: 'rgba(2, 132, 199, 0.15)',
                                                                        padding: '1px 5px',
                                                                        borderRadius: '4px'
                                                                    }}
                                                                >
                                                                    J8 Device
                                                                </span>
                                                            ) : (line.payment_indicator === 'N1' || line.coverage_status === 'Packaged') ? (
                                                                <span 
                                                                    title="CMS Packaged Code (N1): Bundled into primary surgical case ($0.00 separate payment)"
                                                                    style={{
                                                                        fontSize: '0.75rem',
                                                                        fontWeight: '700',
                                                                        color: '#fb923c',
                                                                        background: 'rgba(249, 115, 22, 0.15)',
                                                                        padding: '1px 5px',
                                                                        borderRadius: '4px'
                                                                    }}
                                                                >
                                                                    N1 Packaged
                                                                </span>
                                                            ) : line.payment_indicator ? (
                                                                <span 
                                                                    title={`CMS Payment Indicator: ${line.payment_indicator}`}
                                                                    style={{
                                                                        fontSize: '0.75rem',
                                                                        fontWeight: '600',
                                                                        color: '#60a5fa',
                                                                        background: 'rgba(59, 130, 246, 0.12)',
                                                                        padding: '1px 4px',
                                                                        borderRadius: '4px'
                                                                    }}
                                                                >
                                                                    {line.payment_indicator}
                                                                </span>
                                                            ) : null}
                                                            {lineVal?.status === 'valid' && (
                                                                <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#10b981', background: 'rgba(16, 185, 129, 0.15)', padding: '1px 5px', borderRadius: '4px' }}>
                                                                    ✓ Valid
                                                                </span>
                                                            )}
                                                            {lineVal?.status === 'warning' && (
                                                                <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '1px 5px', borderRadius: '4px' }} title={lineVal.warnings?.map(w => w.message).join(' | ')}>
                                                                    ⚠ Review
                                                                </span>
                                                            )}
                                                            {lineVal?.status === 'error' && (
                                                                <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#ef4444', background: 'rgba(239, 68, 68, 0.15)', padding: '1px 5px', borderRadius: '4px' }} title={lineVal.errors?.map(e => e.message).join(' | ')}>
                                                                    ⛔ Error
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div style={{
                                                            fontSize: '0.78rem',
                                                            color: 'var(--text-muted)',
                                                            overflow: 'hidden',
                                                            textOverflow: 'ellipsis',
                                                            whiteSpace: 'nowrap',
                                                            marginTop: '2px'
                                                        }}>
                                                            {line.procedure_description || 'CPT Procedure'}
                                                        </div>
                                                    </div>

                                                    {/* Units Input */}
                                                    <div>
                                                        <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Units</label>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            max="99"
                                                            value={line.units || 1}
                                                            onChange={(e) => handleProcedureLineChange(idx, 'units', e.target.value)}
                                                            className="form-input"
                                                            style={{
                                                                padding: '3px 6px',
                                                                fontSize: '0.8125rem',
                                                                height: '28px',
                                                                textAlign: 'center'
                                                            }}
                                                        />
                                                    </div>

                                                    {/* Modifiers Pill Toggles */}
                                                    <div>
                                                        <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                                                            Modifiers ({line.modifiers?.length || 0}/4)
                                                        </label>
                                                        <div style={{ display: 'flex', gap: '3px', flexWrap: 'wrap' }}>
                                                            {[...availableModifiers, ...extendedModifiers].map(mod => {
                                                                const active = line.modifiers?.includes(mod);
                                                                return (
                                                                    <button
                                                                        key={mod}
                                                                        type="button"
                                                                        onClick={() => handleToggleModifier(idx, mod)}
                                                                        style={{
                                                                            padding: '2px 5px',
                                                                            fontSize: '0.75rem',
                                                                            fontWeight: active ? '700' : '500',
                                                                            borderRadius: '3px',
                                                                            cursor: 'pointer',
                                                                            border: active ? '1px solid var(--color-blue)' : '1px solid var(--border-color)',
                                                                            background: active ? 'var(--color-blue)' : 'transparent',
                                                                            color: active ? '#fff' : 'var(--text-secondary)',
                                                                            lineHeight: 1.2
                                                                        }}
                                                                        title={mod === '50' ? 'Modifier 50 (Bilateral Procedure - 150% allowable)' : `Modifier ${mod}`}
                                                                    >
                                                                        {mod}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>

                                                    {/* Laterality Selector */}
                                                    <div>
                                                        <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Laterality</label>
                                                        <select
                                                            value={line.laterality || 'NOT_APPLICABLE'}
                                                            onChange={(e) => handleProcedureLineChange(idx, 'laterality', e.target.value)}
                                                            className="filter-select"
                                                            style={{ padding: '3px 6px', fontSize: '0.78rem', height: '28px' }}
                                                        >
                                                            <option value="NOT_APPLICABLE">N/A</option>
                                                            <option value="LEFT">Left (LT)</option>
                                                            <option value="RIGHT">Right (RT)</option>
                                                            <option value="BILATERAL">Bilateral (50)</option>
                                                            <option value="UNSPECIFIED">Unspecified</option>
                                                        </select>
                                                    </div>

                                                    {/* Coding Status */}
                                                    <div>
                                                        <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Status</label>
                                                        <select
                                                            value={line.coding_status || 'Coded'}
                                                            onChange={(e) => handleProcedureLineChange(idx, 'coding_status', e.target.value)}
                                                            className="filter-select"
                                                            style={{ padding: '3px 6px', fontSize: '0.78rem', height: '28px' }}
                                                        >
                                                            <option value="Draft">Draft</option>
                                                            <option value="Pending_Review">Pending Review</option>
                                                            <option value="Coded">Coded</option>
                                                            <option value="Approved">Approved</option>
                                                        </select>
                                                    </div>

                                                    {/* Effective Charge */}
                                                    <div style={{ textAlign: 'right' }}>
                                                        <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Total Charge</label>
                                                        <div style={{
                                                            fontSize: '0.8125rem',
                                                            fontWeight: '700',
                                                            color: isBilateral ? '#10b981' : 'var(--text-primary)'
                                                        }}>
                                                            {formatCurrency(effectiveCharge)}
                                                        </div>
                                                        {isBilateral && (
                                                            <span style={{ fontSize: '0.75rem', color: '#10b981', display: 'block' }}>
                                                                150% Bilateral
                                                            </span>
                                                        )}
                                                    </div>

                                                    {/* Remove Button */}
                                                    <div style={{ textAlign: 'center' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveProcedureLine(idx)}
                                                            style={{
                                                                background: 'transparent',
                                                                border: 'none',
                                                                color: '#ef4444',
                                                                cursor: 'pointer',
                                                                padding: '4px',
                                                                borderRadius: '4px'
                                                            }}
                                                            title="Remove Line Item"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Phase 44: Validation Alerts Bar */}
                                                {(lineVal?.errors?.length > 0 || lineVal?.warnings?.length > 0) && (
                                                    <div style={{
                                                        padding: '6px 12px',
                                                        background: lineVal.errors?.length > 0 ? 'rgba(239, 68, 68, 0.08)' : 'rgba(245, 158, 11, 0.08)',
                                                        borderTop: lineVal.errors?.length > 0 ? '1px solid rgba(239, 68, 68, 0.25)' : '1px solid rgba(245, 158, 11, 0.25)',
                                                        fontSize: '0.78rem',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        gap: '3px'
                                                    }}>
                                                        {lineVal.errors?.map(err => (
                                                            <span key={err.code} style={{ color: '#ef4444', fontWeight: '500' }}>⛔ [{err.code}] {err.message}</span>
                                                        ))}
                                                        {lineVal.warnings?.map(w => (
                                                            <span key={w.code} style={{ color: '#f59e0b', fontWeight: '500' }}>⚠ [{w.code}] {w.message}</span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Supplies, Implants, Tray Cost, Medications, Labour, OR Room */}
                            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginTop: '4px' }}>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--text-primary)', textTransform: 'uppercase', marginBottom: '12px', letterSpacing: '0.5px' }}>Material & Facility Expenses</h4>
                                {formData.selectedCptCodes.length === 0 ? (
                                    <div className="form-row" style={{ gridTemplateColumns: 'repeat(6, 1fr)' }}>
                                        <div className="form-group">
                                            <label style={{ fontSize: '0.78rem' }}>Supply Cost</label>
                                            <div style={{ position: 'relative' }}>
                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    className="form-input"
                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                    value={formData.suppliesCost || ''}
                                                    onChange={(e) => setFormData({ ...formData, suppliesCost: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group">
                                            <label style={{ fontSize: '0.78rem' }}>Implants & Devices</label>
                                            <div style={{ position: 'relative' }}>
                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    className="form-input"
                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                    value={formData.implantsCost || ''}
                                                    onChange={(e) => setFormData({ ...formData, implantsCost: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group">
                                            <label style={{ fontSize: '0.78rem' }}>Tray Cost (New)</label>
                                            <div style={{ position: 'relative' }}>
                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    className="form-input"
                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                    value={formData.trayCost || ''}
                                                    onChange={(e) => setFormData({ ...formData, trayCost: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group">
                                            <label style={{ fontSize: '0.78rem' }}>Medications</label>
                                            <div style={{ position: 'relative' }}>
                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    className="form-input"
                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                    value={formData.medicationsCost || ''}
                                                    onChange={(e) => setFormData({ ...formData, medicationsCost: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group">
                                            <label style={{ fontSize: '0.78rem' }}>Labour Cost</label>
                                            <div style={{ position: 'relative' }}>
                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    className="form-input"
                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                    value={formData.labourCost || ''}
                                                    onChange={(e) => setFormData({ ...formData, labourCost: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group">
                                            <label style={{ fontSize: '0.78rem' }}>OR Room Cost</label>
                                            <div style={{ position: 'relative' }}>
                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    className="form-input"
                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                    value={formData.orRoomCost || ''}
                                                    onChange={(e) => setFormData({ ...formData, orRoomCost: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                        {Array.from(new Set(formData.selectedCptCodes)).map(code => {
                                            const count = formData.selectedCptCodes.filter(c => c === code).length;
                                            return (
                                                <div key={code} style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                                    <div style={{ fontSize: '0.8rem', fontWeight: 'bold', marginBottom: '8px', color: 'var(--primary-color)' }}>CPT {code} Expenses {count > 1 ? `(x${count})` : ''}</div>
                                                    <div className="form-row" style={{ gridTemplateColumns: 'repeat(6, 1fr)' }}>
                                                        <div className="form-group">
                                                            <label style={{ fontSize: '0.78rem' }}>Supply Cost</label>
                                                            <div style={{ position: 'relative' }}>
                                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    className="form-input"
                                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                                    value={formData.cptExpenses[code]?.suppliesCost || ''}
                                                                    onChange={(e) => handleCptExpenseChange(code, 'suppliesCost', e.target.value)}
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="form-group">
                                                            <label style={{ fontSize: '0.78rem' }}>Implants & Devices</label>
                                                            <div style={{ position: 'relative' }}>
                                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    className="form-input"
                                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                                    value={formData.cptExpenses[code]?.implantsCost || ''}
                                                                    onChange={(e) => handleCptExpenseChange(code, 'implantsCost', e.target.value)}
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="form-group">
                                                            <label style={{ fontSize: '0.78rem' }}>Tray Cost (New)</label>
                                                            <div style={{ position: 'relative' }}>
                                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    className="form-input"
                                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                                    value={formData.cptExpenses[code]?.trayCost || ''}
                                                                    onChange={(e) => handleCptExpenseChange(code, 'trayCost', e.target.value)}
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="form-group">
                                                            <label style={{ fontSize: '0.78rem' }}>Medications</label>
                                                            <div style={{ position: 'relative' }}>
                                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    className="form-input"
                                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                                    value={formData.cptExpenses[code]?.medicationsCost || ''}
                                                                    onChange={(e) => handleCptExpenseChange(code, 'medicationsCost', e.target.value)}
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="form-group">
                                                            <label style={{ fontSize: '0.78rem' }}>Labour Cost</label>
                                                            <div style={{ position: 'relative' }}>
                                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    className="form-input"
                                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                                    value={formData.cptExpenses[code]?.labourCost || ''}
                                                                    onChange={(e) => handleCptExpenseChange(code, 'labourCost', e.target.value)}
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="form-group">
                                                            <label style={{ fontSize: '0.78rem' }}>OR Room Cost</label>
                                                            <div style={{ position: 'relative' }}>
                                                                <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    className="form-input"
                                                                    style={{ paddingLeft: '24px', paddingRight: '5px' }}
                                                                    value={formData.cptExpenses[code]?.orRoomCost || ''}
                                                                    onChange={(e) => handleCptExpenseChange(code, 'orRoomCost', e.target.value)}
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}

                                        {/* Show grand totals summary if multiple CPTs */}
                                        {formData.selectedCptCodes.length > 1 && (
                                            <div style={{ padding: '8px 12px', background: 'rgba(59, 130, 246, 0.1)', borderRadius: '8px', border: '1px solid rgba(59, 130, 246, 0.3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: 'var(--primary-color)' }}>Surgery Grand Total Expenses:</span>
                                                <div style={{ display: 'flex', gap: '16px', fontSize: '0.8125rem', color: 'var(--text-primary)' }}>
                                                    <span>Supplies: {formatCurrency(formData.suppliesCost)}</span>
                                                    <span>Implants: {formatCurrency(formData.implantsCost)}</span>
                                                    <span>Tray: {formatCurrency(formData.trayCost)}</span>
                                                    <span>Meds: {formatCurrency(formData.medicationsCost)}</span>
                                                    <span>Labour: {formatCurrency(formData.labourCost)}</span>
                                                    <span>OR Room: {formatCurrency(formData.orRoomCost)}</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Actual Timing overrides */}
                            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginTop: '4px' }}>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--text-primary)', textTransform: 'uppercase', marginBottom: '12px', letterSpacing: '0.5px' }}>Actual Timing log (Post-Op)</h4>
                                <div className="form-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                                    <div className="form-group">
                                        <label>Actual Start Time</label>
                                        <input
                                            type="time"
                                            className="form-input"
                                            value={formData.actualStartTime}
                                            onChange={(e) => {
                                                const nextActualStart = e.target.value;
                                                setActualTimingManuallyEdited(true);
                                                setFormData(prev => ({
                                                    ...prev,
                                                    actualStartTime: nextActualStart,
                                                    actualEndTime: computeEndTime(nextActualStart, prev.actualDurationMinutes || prev.durationMinutes)
                                                }));
                                            }}
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label>Actual End Time</label>
                                        <input
                                            type="time"
                                            className="form-input"
                                            value={formData.actualEndTime}
                                            onChange={(e) => {
                                                const start = formData.actualStartTime || formData.startTime;
                                                const end = e.target.value;
                                                let duration = formData.actualDurationMinutes;
                                                if (start && end) {
                                                    const [sH, sM] = start.split(':').map(Number);
                                                    const [eH, eM] = end.split(':').map(Number);
                                                    duration = (eH * 60 + eM) - (sH * 60 + sM);
                                                    if (duration < 0) duration += 1440;
                                                }
                                                setActualTimingManuallyEdited(true);
                                                setFormData({ ...formData, actualEndTime: end, actualDurationMinutes: duration });
                                            }}
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label>Actual Duration (Minutes)</label>
                                        <input
                                            type="number"
                                            className="form-input"
                                            placeholder="Auto-calculated"
                                            value={formData.actualDurationMinutes || ''}
                                            onChange={(e) => {
                                                const nextActualDur = parseInt(e.target.value, 10) || 0;
                                                setActualTimingManuallyEdited(true);
                                                setFormData(prev => ({
                                                    ...prev,
                                                    actualDurationMinutes: nextActualDur,
                                                    actualEndTime: computeEndTime(prev.actualStartTime || prev.startTime, nextActualDur)
                                                }));
                                            }}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* OR Staff & Anesthesia Care Team Selection (Phase 36) */}
                            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginTop: '4px' }}>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--text-primary)', textTransform: 'uppercase', marginBottom: '12px', letterSpacing: '0.5px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <Users size={16} style={{ color: 'var(--color-blue)' }} />
                                    Perioperative Care Team & Anesthesia
                                </h4>

                                <div className="form-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', marginBottom: '12px' }}>
                                    {/* Primary Circulating Nurse */}
                                    <div className="form-group">
                                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                            Circulating Nurse (RN)
                                        </label>
                                        <SearchableSelect
                                            options={staffList
                                                .filter(s => s.department === 'Operating Room RN' || s.staff_type === 'Registered_Nurse' || (s.role && s.role.includes('RN')))
                                                .map(s => ({
                                                    value: s.id,
                                                    label: `${s.firstname} ${s.lastname} (${formatCredentials(s.credentials, 'RN')}) - $${s.hourly_rate || 0}/hr`,
                                                    keywords: `${s.firstname || ''} ${s.lastname || ''} ${s.department || ''}`
                                                }))}
                                            value={formData.circulatorStaffId || ''}
                                            onChange={(val) => setFormData({ ...formData, circulatorStaffId: val })}
                                            placeholder="Select Circulating Nurse..."
                                            searchPlaceholder="Search RN by name..."
                                            allowClear
                                        />
                                    </div>

                                    {/* Primary Scrub Tech / Scrub Nurse */}
                                    <div className="form-group">
                                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                            Scrub Nurse / Scrub Tech
                                        </label>
                                        <SearchableSelect
                                            options={staffList
                                                .filter(s => s.department === 'Scrub Tech' || s.staff_type === 'Surgical_Technologist' || s.department === 'Operating Room RN')
                                                .map(s => ({
                                                    value: s.id,
                                                    label: `${s.firstname} ${s.lastname} (${s.department}) - $${s.hourly_rate || 0}/hr`,
                                                    keywords: `${s.firstname || ''} ${s.lastname || ''} ${s.department || ''}`
                                                }))}
                                            value={formData.scrubStaffId || ''}
                                            onChange={(val) => setFormData({ ...formData, scrubStaffId: val })}
                                            placeholder="Select Scrub Provider..."
                                            searchPlaceholder="Search scrub staff by name..."
                                            allowClear
                                        />
                                    </div>
                                </div>

                                <div className="form-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginBottom: '12px' }}>
                                    {/* Anesthesia Provider */}
                                    <div className="form-group">
                                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                            Anesthesia Provider (MD / CRNA)
                                        </label>
                                        <SearchableSelect
                                            options={staffList
                                                .filter(s => s.department === 'Anesthesia' || s.staff_type === 'Physician_Anesthesiologist' || s.staff_type === 'CRNA' || (s.role && s.role.toLowerCase().includes('anesthes')) || (s.role && s.role.toLowerCase().includes('crna')))
                                                .map(s => ({
                                                    value: s.id,
                                                    label: `${s.firstname} ${s.lastname} (${formatCredentials(s.credentials, 'MD')})`,
                                                    keywords: `${s.firstname || ''} ${s.lastname || ''} ${s.role || ''}`
                                                }))}
                                            value={formData.anesthesiaStaffId || ''}
                                            onChange={(val) => setFormData({ ...formData, anesthesiaStaffId: val })}
                                            placeholder="Select Anesthesiologist / CRNA..."
                                            searchPlaceholder="Search anesthesia provider..."
                                            allowClear
                                        />
                                    </div>

                                    {/* ASA Physical Status */}
                                    <div className="form-group">
                                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                            ASA Physical Status
                                        </label>
                                        <select
                                            className="form-input"
                                            value={formData.asaStatus || 'ASA_II'}
                                            onChange={(e) => setFormData({ ...formData, asaStatus: e.target.value })}
                                        >
                                            <option value="ASA_I">ASA I - Normal Healthy Patient</option>
                                            <option value="ASA_II">ASA II - Mild Systemic Disease</option>
                                            <option value="ASA_III">ASA III - Severe Systemic Disease</option>
                                            <option value="ASA_IV">ASA IV - Severe Disease Threat to Life</option>
                                            <option value="ASA_V">ASA V - Moribund Patient</option>
                                            <option value="ASA_VI">ASA VI - Declared Brain-Dead</option>
                                            <option value="ASA_E">ASA E - Emergency Designation</option>
                                        </select>
                                    </div>

                                    {/* Anesthesia Technique */}
                                    <div className="form-group">
                                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                            Anesthesia Technique
                                        </label>
                                        <select
                                            className="form-input"
                                            value={formData.anesthesiaTechnique || 'General_GETA'}
                                            onChange={(e) => setFormData({ ...formData, anesthesiaTechnique: e.target.value })}
                                        >
                                            <option value="General_GETA">General - GETA (Endotracheal)</option>
                                            <option value="General_LMA">General - LMA (Laryngeal Mask)</option>
                                            <option value="MAC">Monitored Anesthesia Care (MAC)</option>
                                            <option value="Regional_Spinal">Regional - Spinal</option>
                                            <option value="Regional_Epidural">Regional - Epidural</option>
                                            <option value="Regional_Block">Regional - Peripheral Nerve Block</option>
                                            <option value="Local_Only">Local Infiltration Only</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Additional OR Staff Multi-Select */}
                                <div className="form-group" style={{ marginBottom: '8px' }}>
                                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                        Additional Perioperative Team Members
                                    </label>
                                    <div style={{
                                        maxHeight: '110px',
                                        overflowY: 'auto',
                                        border: '1px solid var(--border-color)',
                                        borderRadius: '6px',
                                        padding: '6px',
                                        background: 'var(--bg-input)'
                                    }}>
                                        {staffList.map(staff => {
                                            const isPrimaryCirc = String(staff.id) === String(formData.circulatorStaffId);
                                            const isPrimaryScrub = String(staff.id) === String(formData.scrubStaffId);
                                            const isAnes = String(staff.id) === String(formData.anesthesiaStaffId);
                                            const isSelected = isPrimaryCirc || isPrimaryScrub || isAnes || (formData.orStaffIds || []).includes(staff.id);
                                            const isDisabled = isPrimaryCirc || isPrimaryScrub || isAnes;

                                            return (
                                                <label
                                                    key={staff.id}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        padding: '4px 6px',
                                                        cursor: isDisabled ? 'default' : 'pointer',
                                                        borderRadius: '4px',
                                                        background: isSelected ? 'rgba(59, 130, 246, 0.08)' : 'transparent',
                                                        opacity: isDisabled ? 0.75 : 1
                                                    }}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        disabled={isDisabled}
                                                        onChange={(e) => {
                                                            const currentIds = formData.orStaffIds || [];
                                                            if (e.target.checked) {
                                                                setFormData({ ...formData, orStaffIds: [...currentIds, staff.id] });
                                                            } else {
                                                                setFormData({ ...formData, orStaffIds: currentIds.filter(id => id !== staff.id) });
                                                            }
                                                        }}
                                                        style={{ cursor: isDisabled ? 'default' : 'pointer', width: '14px', height: '14px' }}
                                                    />
                                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                                                        {staff.firstname} {staff.lastname} - {staff.department} (${staff.hourly_rate || 0}/hr)
                                                        {isDisabled && (
                                                            <span style={{ marginLeft: '6px', fontSize: '0.78rem', color: 'var(--color-blue)', fontWeight: 'bold' }}>
                                                                (Assigned above)
                                                            </span>
                                                        )}
                                                    </span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '4px' }}>
                                    <input
                                        type="checkbox"
                                        id="calculateStaffFee"
                                        checked={formData.calculateStaffFee}
                                        onChange={(e) => setFormData({ ...formData, calculateStaffFee: e.target.checked })}
                                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                                    />
                                    <label htmlFor="calculateStaffFee" style={{ fontSize: '0.82rem', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: '600' }}>
                                        Calculate staff fees based on actual OR time (overrides Labour Cost)
                                    </label>
                                </div>
                            </div>

                            {/* Write-offs and Pro-bono options */}
                            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginTop: '4px' }}>
                                <div className="form-row">
                                    <div className="form-group">
                                        <label>Write-Off Amount ($)</label>
                                        <div style={{ position: 'relative' }}>
                                            <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                            <input
                                                type="number"
                                                step="0.01"
                                                className="form-input"
                                                style={{ paddingLeft: '24px' }}
                                                value={formData.writeOff || ''}
                                                onChange={(e) => setFormData({ ...formData, writeOff: parseFloat(e.target.value) || 0 })}
                                            />
                                        </div>
                                    </div>
                                    <div className="form-group">
                                        <label htmlFor="discountAmount">Discount ($)</label>
                                        <div style={{ position: 'relative' }}>
                                            <DollarSign size={12} style={{ position: 'absolute', left: '10px', top: '14px', color: 'var(--text-muted)' }} />
                                            <input
                                                id="discountAmount"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                className="form-input"
                                                style={{ paddingLeft: '24px' }}
                                                placeholder="Self-pay / prompt-pay / courtesy"
                                                value={formData.discountAmount || ''}
                                                onChange={(e) => setFormData({ ...formData, discountAmount: Math.max(0, parseFloat(e.target.value) || 0) })}
                                            />
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '16px' }}>
                                        <input
                                            type="checkbox"
                                            id="isProbono"
                                            checked={formData.isProbono}
                                            onChange={(e) => setFormData({ ...formData, isProbono: e.target.checked })}
                                            style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                                        />
                                        <label htmlFor="isProbono" style={{ fontSize: '0.85rem', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: '600' }}>
                                            💗 Mark as Charity/Pro-Bono Case
                                        </label>
                                    </div>
                                </div>
                            </div>

                            {/* Financial Projection Box */}
                            {(formData.selectedCptCodes.length > 0 || formData.applyFixedCosmeticFee || formData.paymentModel === 'Cosmetic_Fixed' || formData.paymentModel === 'Self_Pay' || formData.isProbono) && (() => {
                                const useCosmeticSummary = Boolean(
                                    formData.applyFixedCosmeticFee ||
                                    formData.paymentModel === 'Cosmetic_Fixed' ||
                                    (formData.paymentModel === 'Self_Pay' && parseFloat(formData.cosmeticFacilityFee || 0) > 0)
                                );
                                return (
                                <div style={{
                                    marginTop: '24px',
                                    padding: '20px',
                                    borderRadius: '12px',
                                    background: formData.isProbono ? 'rgba(13, 148, 136, 0.08)' : (useCosmeticSummary ? 'rgba(37, 99, 235, 0.08)' : 'rgba(16, 185, 129, 0.05)'),
                                    border: `2px solid ${formData.isProbono ? '#0d9488' : (useCosmeticSummary ? '#3b82f6' : 'var(--success-color)')}`,
                                    position: 'relative'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            {!useCosmeticSummary && !formData.isProbono && (
                                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--success-color)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" /></svg>
                                            )}
                                            <h3 style={{ margin: 0, fontSize: '1.1rem', color: formData.isProbono ? '#0d9488' : (useCosmeticSummary ? '#2563eb' : 'var(--text-color)'), fontWeight: '700' }}>
                                                {formData.isProbono ? '💗 Pro-Bono Case Summary' : (useCosmeticSummary ? '💰 Cosmetic Fee Breakdown' : 'Financial Projection')}
                                            </h3>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                                                <input
                                                    type="checkbox"
                                                    checked={includeLaborSupplies}
                                                    onChange={(e) => {
                                                        const isChecked = e.target.checked;
                                                        setIncludeLaborSupplies(isChecked);
                                                        setFormData(prev => {
                                                            const prevExpenses = prev?.cptExpenses && typeof prev.cptExpenses === 'object' ? prev.cptExpenses : {};
                                                            const newCptExpenses = { ...prevExpenses };
                                                            let totalSupplies = 0, totalImplants = 0, totalMeds = 0, totalTray = 0, totalLabour = 0, totalOrRoom = 0;

                                                            if (!isChecked) {
                                                                Object.keys(newCptExpenses).forEach(code => {
                                                                    if (code.startsWith('_')) return;
                                                                    const entry = newCptExpenses[code];
                                                                    const safeEntry = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : {};
                                                                    newCptExpenses[code] = {
                                                                        ...safeEntry,
                                                                        suppliesCost: 0, implantsCost: 0, medicationsCost: 0, trayCost: 0, labourCost: 0, orRoomCost: 0
                                                                    };
                                                                });
                                                            } else {
                                                                (prev?.selectedCptCodes || []).forEach(code => {
                                                                    const extraCostData = otExtraCosts.find(c => String(c.cpt_codes) === String(code));
                                                                    const rawCurrent = newCptExpenses[code];
                                                                    const currentExp = rawCurrent && typeof rawCurrent === 'object' && !Array.isArray(rawCurrent) ? rawCurrent : {};
                                                                    newCptExpenses[code] = {
                                                                        ...currentExp,
                                                                        suppliesCost: parseFloat(currentExp.suppliesCost) || parseFloat(extraCostData?.supply_cost || 0),
                                                                        implantsCost: parseFloat(currentExp.implantsCost) || parseFloat(extraCostData?.implant_cost || 0),
                                                                        medicationsCost: parseFloat(currentExp.medicationsCost) || parseFloat(extraCostData?.medication_cost || 0),
                                                                        trayCost: parseFloat(currentExp.trayCost) || parseFloat(extraCostData?.tray_cost || 0),
                                                                        labourCost: parseFloat(currentExp.labourCost) || parseFloat(extraCostData?.labour_cost || 0),
                                                                        orRoomCost: parseFloat(currentExp.orRoomCost) || parseFloat(extraCostData?.or_room_cost || 0)
                                                                    };
                                                                });
                                                            }

                                                            Object.keys(newCptExpenses).forEach(code => {
                                                                if (code.startsWith('_')) return;
                                                                const exp = newCptExpenses[code];
                                                                if (!exp || typeof exp !== 'object' || Array.isArray(exp)) return;
                                                                totalSupplies += parseFloat(exp.suppliesCost) || 0;
                                                                totalImplants += parseFloat(exp.implantsCost) || 0;
                                                                totalMeds += parseFloat(exp.medicationsCost) || 0;
                                                                totalTray += parseFloat(exp.trayCost) || 0;
                                                                totalLabour += parseFloat(exp.labourCost) || 0;
                                                                totalOrRoom += parseFloat(exp.orRoomCost) || 0;
                                                            });

                                                            return {
                                                                ...prev,
                                                                cptExpenses: newCptExpenses,
                                                                suppliesCost: totalSupplies,
                                                                implantsCost: totalImplants,
                                                                medicationsCost: totalMeds,
                                                                trayCost: totalTray,
                                                                labourCost: totalLabour,
                                                                orRoomCost: totalOrRoom
                                                            };
                                                        });
                                                    }}
                                                    style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                                                />
                                                Include Labor/Supplies
                                            </label>
                                        </div>
                                    </div>

                                    {(() => {
                                        let revenue = 0;
                                        if (useCosmeticSummary) {
                                            revenue = parseFloat(formData.cosmeticFacilityFee || 0);
                                        } else if (formData.procedureLines && formData.procedureLines.length > 0) {
                                            const previewFac = formData.facilityId || activeFacility?.id || null;
                                            formData.procedureLines.forEach(line => {
                                                const codeKey = line.cpt_code || line.code;
                                                const snapGross = parseFloat(line.gross_charge ?? line.baseline_charge ?? 0);
                                                const cpt = resolveCptVersionForDate(cptVersionIndex, codeKey, formData.date, previewFac) ||
                                                    cptCodes.find(c => String(c.code) === String(codeKey));
                                                const units = parseFloat(line.units || 1);
                                                const effUnits = Number.isFinite(units) && units > 0 ? units : 1;
                                                if (snapGross > 0) {
                                                    revenue += snapGross * effUnits;
                                                } else if (cpt) {
                                                    revenue += parseFloat(cpt.gross_charge || 0) * effUnits;
                                                }
                                            });
                                        } else {
                                            const previewFac = formData.facilityId || activeFacility?.id || null;
                                            formData.selectedCptCodes.forEach(code => {
                                                const cpt = resolveCptVersionForDate(cptVersionIndex, code, formData.date, previewFac) ||
                                                    cptCodes.find(c => String(c.code) === String(code));
                                                if (cpt) revenue += parseFloat(cpt.gross_charge || 0);
                                            });
                                        }
                                        const room = parseFloat(formData.orRoomCost || 0);
                                        const labor = parseFloat(formData.labourCost || 0);

                                        const allActiveStaffIds = [...new Set([
                                            formData.circulatorStaffId ? parseInt(formData.circulatorStaffId) : null,
                                            formData.scrubStaffId ? parseInt(formData.scrubStaffId) : null,
                                            ...(formData.orStaffIds || []).map(id => parseInt(id))
                                        ].filter(Boolean))];

                                        let calculatedStaffFee = 0;
                                        if (formData.calculateStaffFee && allActiveStaffIds.length > 0) {
                                            let totalHourlyRate = 0;
                                            allActiveStaffIds.forEach(staffId => {
                                                const staff = staffList.find(s => s.id === staffId);
                                                if (staff && staff.hourly_rate) {
                                                    totalHourlyRate += parseFloat(staff.hourly_rate);
                                                }
                                            });
                                            const durationInHours = (formData.actualDurationMinutes || formData.durationMinutes || 0) / 60;
                                            calculatedStaffFee = Number((totalHourlyRate * durationInHours).toFixed(2));
                                        }

                                        const supplies = parseFloat(formData.suppliesCost || 0) + parseFloat(formData.implantsCost || 0) + parseFloat(formData.medicationsCost || 0) + parseFloat(formData.trayCost || 0);
                                        const internalCost = (includeLaborSupplies ? (room + labor + supplies) : 0) + calculatedStaffFee;
                                        const writeOff = parseFloat(formData.writeOff || 0);
                                        const discountAmount = Math.max(0, parseFloat(formData.discountAmount || 0) || 0);

                                        return (
                                            <>
                                                {useCosmeticSummary ? (
                                                    <div style={{ marginBottom: '16px', fontSize: '0.9rem', color: '#1e40af', backgroundColor: '#dbeafe', padding: '12px', borderRadius: '6px', borderLeft: '4px solid #3b82f6' }}>
                                                        <strong>Note:</strong> When enabled, the surgery will be billed as a flat-rate cosmetic case based on duration, ignoring CPT reimbursements for facility revenue.
                                                    </div>
                                                ) : null}
                                                {(() => {
                                                    const isLightBg = formData.isProbono || useCosmeticSummary;
                                                    const labelColor = isLightBg ? '#475569' : 'var(--text-secondary)';
                                                    const valGreen = isLightBg ? '#166534' : 'var(--color-green)';
                                                    const valRed = isLightBg ? '#991b1b' : 'var(--color-red)';

                                                    return (
                                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px', marginBottom: '20px' }}>
                                                            <div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>{useCosmeticSummary ? 'Facility Fee:' : 'Rev (CPT+Fee):'}</span>
                                                                    <span style={{ fontWeight: 'bold', color: valGreen }}>{formatCurrency(revenue)}</span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: valRed }}>Write-Off:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>- {formatCurrency(writeOff)}</span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: valRed }}>Discount:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>- {formatCurrency(discountAmount)}</span>
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>Actual Room Cost:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>{formatCurrency((includeLaborSupplies || formData.isProbono) ? room : 0)}</span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>Actual Labor:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>{formatCurrency((includeLaborSupplies || formData.isProbono) ? labor : 0)}</span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>Staff Fees:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>{formatCurrency(calculatedStaffFee)}</span>
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>Supplies:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>{formatCurrency((includeLaborSupplies || formData.isProbono) ? parseFloat(formData.suppliesCost || 0) : 0)}</span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>Implants:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>{formatCurrency((includeLaborSupplies || formData.isProbono) ? parseFloat(formData.implantsCost || 0) : 0)}</span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>Tray:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>{formatCurrency((includeLaborSupplies || formData.isProbono) ? parseFloat(formData.trayCost || 0) : 0)}</span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                                                                    <span style={{ color: labelColor }}>Meds:</span>
                                                                    <span style={{ fontWeight: 'bold', color: valRed }}>{formatCurrency((includeLaborSupplies || formData.isProbono) ? parseFloat(formData.medicationsCost || 0) : 0)}</span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })()}

                                                <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', margin: '16px 0', paddingTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                        <span style={{ fontWeight: 'bold', fontSize: '0.9rem', color: useCosmeticSummary ? '#1e40af' : 'inherit' }}>
                                                            {useCosmeticSummary ? 'Total Fees Paid by User:' : 'Full Total:'}
                                                        </span>
                                                        {(() => {
                                                            let patientBillTotal = 0;
                                                            if (!formData.isProbono) {
                                                                patientBillTotal = useCosmeticSummary ?
                                                                    Math.max(0, parseFloat(formData.cosmeticFacilityFee || 0) + room + labor + calculatedStaffFee + supplies - writeOff - discountAmount) :
                                                                    Math.max(0, revenue + internalCost - writeOff - discountAmount);
                                                            }
                                                            return (
                                                                <span style={{ fontWeight: 'bold', fontSize: '1.2rem', color: useCosmeticSummary ? '#1d4ed8' : (patientBillTotal >= 0 ? 'var(--success-color)' : 'var(--danger-color)') }}>
                                                                    {formatCurrency(patientBillTotal)}
                                                                </span>
                                                            );
                                                        })()}
                                                    </div>
                                                </div>
                                            </>
                                        );
                                    })()}
                                </div>
                                );
                            })()}

                            {editingSurgery && (() => {
                                const bSummary = getCaseBillingPaymentBreakdown(editingSurgery);
                                return (
                                    <div style={{ marginTop: '16px', padding: '12px 16px', borderRadius: '8px', background: 'var(--bg-card-subtle, #f8fafc)', border: '1px solid var(--border-color, #cbd5e1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', fontSize: '0.8rem' }}>
                                            <strong style={{ color: 'var(--text-primary, #0f172a)' }}>Billing &amp; Payment:</strong>
                                            <span style={{ ...getBillingStatusPillStyle(bSummary.paymentStatus), padding: '2px 8px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 700 }}>
                                                {bSummary.paymentStatus}
                                            </span>
                                            <span style={{ color: 'var(--text-secondary, #475569)' }}>Claim: <strong>{bSummary.claimStatus}</strong></span>
                                            <span style={{ color: '#047857' }}>Ins Paid: <strong>{formatCurrency(bSummary.insurancePaid)}</strong></span>
                                            <span style={{ color: '#b45309' }}>Ins Pend: <strong>{formatCurrency(bSummary.insurancePending)}</strong></span>
                                            <span style={{ color: '#0369a1' }}>Pat Bal: <strong>{formatCurrency(bSummary.patientBalance)}</strong></span>
                                        </div>
                                        <button
                                            type="button"
                                            className="btn-cancel"
                                            onClick={() => openBillingModal(editingSurgery)}
                                            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 12px', fontSize: '0.8125rem', fontWeight: 700, borderColor: '#0d9488', color: '#0f766e' }}
                                        >
                                            <CreditCard size={14} />
                                            <span>Edit Billing &amp; Payment</span>
                                        </button>
                                    </div>
                                );
                            })()}

                            <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '24px' }}>
                                <button type="button" className="btn-cancel" onClick={handleCancelEdit}>Cancel</button>
                                <button type="submit" className="btn-save">{editingSurgery ? 'Save Changes' : 'Schedule Case'}</button>
                            </div>
                        </form>
                    </div>
                )}

                {/* SIS Surgery Sync Toolbar & 1-Click Staged Review Card */}
                <div className="sis-case-sync-bar">
                    <div className="sis-case-sync-left">
                        <span className="sis-case-sync-label">SIS Surgery Sync</span>
                        <div className="sis-case-period-pills" role="group" aria-label="SIS surgery extraction window">
                            {[
                                { id: 'day', label: 'Day' },
                                { id: 'week', label: 'Week' },
                                { id: 'month', label: 'Full Month' }
                            ].map((p) => (
                                <button
                                    key={p.id}
                                    type="button"
                                    className={`sis-case-period-pill${sisCasePeriod === p.id ? ' active' : ''}`}
                                    onClick={() => setSisCasePeriod(p.id)}
                                    disabled={sisCasePullBusy}
                                >
                                    {p.label}
                                </button>
                            ))}
                        </div>
                        <input
                            type="date"
                            className="sis-case-anchor-input"
                            value={sisCaseAnchorDate}
                            onChange={(e) => setSisCaseAnchorDate(e.target.value)}
                            disabled={sisCasePullBusy}
                            aria-label="SIS surgery anchor date"
                        />
                    </div>
                    <button
                        type="button"
                        className="sis-case-pull-btn"
                        onClick={handlePullSisCases}
                        disabled={sisCasePullBusy || sisCaseCommitBusy}
                    >
                        {sisCasePullBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                        <span>{sisCasePullBusy ? 'Pulling from SIS...' : 'Pull SIS Surgeries'}</span>
                    </button>
                </div>

                {sisCaseError && (
                    <div className="sis-case-feedback sis-case-feedback-error" role="alert">
                        <AlertCircle size={15} />
                        <span>{sisCaseError}</span>
                    </div>
                )}

                {sisCaseNotice && !sisCaseError && (
                    <div className="sis-case-feedback sis-case-feedback-ok" role="status">
                        <CheckCircle2 size={15} />
                        <span>{sisCaseNotice}</span>
                    </div>
                )}

                {sisCaseDiff && (
                    <div className="sis-case-review-card">
                        <div className="sis-case-review-top">
                            <div>
                                <div className="sis-case-review-title">
                                    SIS Surgeries Ready ({sisCaseDiff.startDate} to {sisCaseDiff.endDate})
                                </div>
                                <div className="sis-case-review-pills">
                                    <span className="sis-case-pill pill-slate">{sisCaseDiff.rows.length} Extracted</span>
                                    <span className="sis-case-pill pill-teal">{sisCaseDiff.loadableRows.length} Ready</span>
                                    <span className="sis-case-pill pill-teal-outline">{sisCaseDiff.newCount} New</span>
                                    <span className="sis-case-pill pill-amber">{sisCaseDiff.updateCount} Updates</span>
                                    {sisCaseDiff.unchangedCount > 0 && (
                                        <span className="sis-case-pill pill-slate">{sisCaseDiff.unchangedCount} Already Synced</span>
                                    )}
                                    {sisCaseDiff.unmatchedSurgeonCount > 0 && (
                                        <span className="sis-case-pill pill-red">{sisCaseDiff.unmatchedSurgeonCount} Unmatched Surgeon</span>
                                    )}
                                    {sisCaseDiff.skippedCount > 0 && (
                                        <span className="sis-case-pill pill-slate">{sisCaseDiff.skippedCount} Skipped</span>
                                    )}
                                </div>
                            </div>
                            <div className="sis-case-review-actions">
                                <button
                                    type="button"
                                    className="sis-case-btn-secondary"
                                    onClick={() => setShowSisCasePreview((v) => !v)}
                                >
                                    {showSisCasePreview ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                    <span>{showSisCasePreview ? 'Hide Details' : `Review (${sisCaseDiff.rows.length})`}</span>
                                </button>
                                <button
                                    type="button"
                                    className="sis-case-btn-secondary"
                                    onClick={handleClearStagedSisCases}
                                    disabled={sisCaseCommitBusy}
                                >
                                    Clear Staged
                                </button>
                                <button
                                    type="button"
                                    className="sis-case-btn-primary"
                                    onClick={handleOneClickLoadSisCases}
                                    disabled={sisCaseCommitBusy || sisCaseDiff.loadableRows.length === 0}
                                >
                                    {sisCaseCommitBusy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                                    <span>
                                        {sisCaseCommitBusy
                                            ? 'Loading...'
                                            : `Load ${sisCaseDiff.loadableRows.length} Matched Surger${sisCaseDiff.loadableRows.length === 1 ? 'y' : 'ies'} into Case Log`}
                                    </span>
                                </button>
                            </div>
                        </div>

                        {showSisCasePreview && (
                            <div className="sis-case-preview-wrap">
                                <table className="sis-case-preview-table">
                                    <thead>
                                        <tr>
                                            <th>Date</th>
                                            <th>OR / Time</th>
                                            <th>SIS Surgeon</th>
                                            <th>Matched Surgeon</th>
                                            <th>Procedure / Patient</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {sisCaseDiff.rows.map((row) => (
                                            <tr key={row.stagingId}>
                                                <td>{row.raw?.date || '—'}</td>
                                                <td>{row.resolvedRoom?.room_name || row.raw?.orRoom || '—'} · {row.raw?.startTime || '?'}</td>
                                                <td>{row.raw?.surgeonName || '—'}</td>
                                                <td>
                                                    <select
                                                        className={`sis-case-surgeon-select${row.isMatched || row.isSkipped ? '' : ' unmatched'}`}
                                                        value={row.overrideSurgeonName || row.resolvedSurgeonName || ''}
                                                        disabled={row.isSkipped}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setSisCaseSurgeonOverrides((prev) => ({ ...prev, [row.stagingId]: val }));
                                                        }}
                                                    >
                                                        <option value="">{row.isSkipped ? 'Skipped' : '-- Match Surgeon --'}</option>
                                                        {surgeons.map((s) => {
                                                            const label = `${s.firstname || ''} ${s.lastname || ''}`.trim() || s.name || '';
                                                            return label ? <option key={s.id || label} value={label}>{label}</option> : null;
                                                        })}
                                                    </select>
                                                </td>
                                                <td>
                                                    <div style={{ fontWeight: 600 }}>{row.raw?.procedureName || 'Surgical Case'}</div>
                                                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                                        {row.patientLinkStatus === 'MATCHED' ? 'Patient linked' : (row.raw?.mrn ? `MRN ${row.raw.mrn}` : 'No MRN')}
                                                    </div>
                                                </td>
                                                <td>
                                                    <span className={`sis-case-pill ${
                                                        row.status === 'NEW' ? 'pill-teal-outline'
                                                            : row.status === 'UPDATE' ? 'pill-amber'
                                                                : row.isSkipped ? 'pill-slate'
                                                                    : 'pill-slate'
                                                    }`}>
                                                        {row.status}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* Monthly Surgeries Log Tables */}
                <div>
                    <div className="content-card">
                        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                            <div>
                                <h3>Monthly Case Logs</h3>
                                <p className="card-subtitle">Review MTD case list sorted by calendar month with itemized financials.</p>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    onClick={openBulkTrayEstimateModal}
                                    disabled={missingTraySummary.casesMissingTray.length === 0 && missingTraySummary.catalogMatches.length === 0}
                                    title="Review catalog tray costs and estimate missing CPT tray costs with Gemini (Zero-PHI)"
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '6px 11px',
                                        borderRadius: '8px',
                                        border: '1px solid rgba(217, 119, 6, 0.45)',
                                        background: 'rgba(217, 119, 6, 0.1)',
                                        color: '#b45309',
                                        fontSize: '0.8125rem',
                                        fontWeight: 700,
                                        cursor: (missingTraySummary.casesMissingTray.length === 0 && missingTraySummary.catalogMatches.length === 0) ? 'not-allowed' : 'pointer',
                                        opacity: (missingTraySummary.casesMissingTray.length === 0 && missingTraySummary.catalogMatches.length === 0) ? 0.55 : 1,
                                        whiteSpace: 'nowrap'
                                    }}
                                >
                                    <Sparkles size={13} aria-hidden="true" />
                                    <span>
                                        Estimate Missing Tray Costs
                                        {(missingTraySummary.casesMissingTray.length + missingTraySummary.catalogMatches.length) > 0
                                            ? ` (${missingTraySummary.casesMissingTray.length + missingTraySummary.catalogMatches.length})`
                                            : ''}
                                    </span>
                                </button>
                                <div className="case-log-view-toggle" role="group" aria-label="Case log display mode">
                                <button
                                    type="button"
                                    className={`case-log-toggle-btn${caseLogViewMode === 'list' ? ' active' : ''}`}
                                    aria-pressed={caseLogViewMode === 'list'}
                                    onClick={() => updateCaseLogViewMode('list')}
                                >
                                    <List size={14} />
                                    <span>List</span>
                                </button>
                                <button
                                    type="button"
                                    className={`case-log-toggle-btn${caseLogViewMode === 'cards' ? ' active' : ''}`}
                                    aria-pressed={caseLogViewMode === 'cards'}
                                    onClick={() => updateCaseLogViewMode('cards')}
                                >
                                    <LayoutGrid size={14} />
                                    <span>Cards</span>
                                </button>
                                <button
                                    type="button"
                                    className={`case-log-toggle-btn${caseLogViewMode === 'matrix' ? ' active' : ''}`}
                                    aria-pressed={caseLogViewMode === 'matrix'}
                                    onClick={() => updateCaseLogViewMode('matrix')}
                                >
                                    <Calendar size={14} />
                                    <span>Matrix</span>
                                </button>
                                </div>
                            </div>
                        </div>

                        {availableMonths.length === 0 ? (
                            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                                <Clock size={32} style={{ opacity: 0.2, marginBottom: '8px' }} />
                                <div style={{ fontSize: '0.85rem', fontWeight: '600' }}>No surgeries scheduled.</div>
                            </div>
                        ) : (
                            availableMonths.map(monthKey => {
                                const monthSurgeries = surgeriesByMonth[monthKey] || [];
                                const isExpanded = expandedMonths.size === 0 ? monthKey === availableMonths[0] : expandedMonths.has(monthKey);

                                // Apply month-specific search
                                const searchQuery = (monthSearchQueries[monthKey] || '').toLowerCase().trim();
                                const filteredMonthSurgeries = searchQuery ? monthSurgeries.filter(surg => {
                                    const idInfo = resolveCaseIdentity(surg, patientLookup);
                                    const searchable = `${idInfo.rawMrn} ${idInfo.mrn} ${idInfo.rawPatientName} ${idInfo.surgeonName} ${surg.doctor_name || ''} ${surg.cpt_codes || ''} ${surg.status || ''} ${surg.claim_status || ''} ${surg.payment_status || ''}`.toLowerCase();
                                    return searchable.includes(searchQuery);
                                }) : monthSurgeries;

                                // Month total price
                                const monthTotalPrice = filteredMonthSurgeries.reduce((sum, s) => {
                                    const { fullTotal } = calculateSurgeryFinancials(s);
                                    return sum + fullTotal;
                                }, 0);

                                // Pagination calculation
                                const currentPage = monthPages[monthKey] || 1;
                                const perPage = monthSurgeriesPerPage[monthKey] || 10;
                                const totalPages = Math.ceil(filteredMonthSurgeries.length / perPage);
                                const currentSurgeries = filteredMonthSurgeries.slice(
                                    (currentPage - 1) * perPage,
                                    currentPage * perPage
                                );

                                return (
                                    <div key={monthKey} style={{ marginBottom: '16px', border: '1px solid var(--border-color)', borderRadius: '10px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', background: 'var(--bg-card)' }}>
                                        {/* Month Header Accordion */}
                                        <div
                                            onClick={() => toggleMonth(monthKey)}
                                            style={{
                                                padding: '14px 18px',
                                                background: 'var(--bg-subtab, #f8fafc)',
                                                borderLeft: '4px solid #2563eb',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                transition: 'all 0.2s ease',
                                                borderBottom: isExpanded ? '1px solid var(--border-color)' : 'none'
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-primary)' }}>
                                                {isExpanded ? <ChevronUp size={18} style={{ color: '#2563eb' }} /> : <ChevronDown size={18} style={{ color: 'var(--text-secondary)' }} />}
                                                <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                                    {formatMonthDisplay(monthKey)}
                                                </h4>
                                                <span style={{ fontSize: '0.8125rem', padding: '2px 10px', background: 'rgba(59, 130, 246, 0.1)', borderRadius: '12px', color: '#2563eb', fontWeight: '700', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
                                                    {filteredMonthSurgeries.length} {filteredMonthSurgeries.length === 1 ? 'case' : 'cases'}
                                                </span>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                                                <button
                                                    type="button"
                                                    onClick={async (e) => {
                                                        e.stopPropagation();
                                                        const headers = [
                                                            'Patient MRN', 'Date', 'Time', 'Surgeon', 'CPT Code(s)',
                                                            'Duration (mins)', 'Turnover (mins)', 'Turnover Source', 'Tray Cost', 'Total Price', 'Status',
                                                            'Claim Status', 'Payment Status', 'Billed Amount', 'Insurance Paid',
                                                            'Insurance Pending', 'Patient Prepayment', 'Prepayment Date', 'Prepayment Method',
                                                            'Patient Paid', 'Patient Balance', 'Remittance Date', 'CARC Codes'
                                                        ];
                                                        let totalDur = 0;
                                                        let totalTurn = 0;
                                                        let totalTray = 0;
                                                        let totalPriceSum = 0;
                                                        let totalBilledSum = 0;
                                                        let totalInsPaidSum = 0;
                                                        let totalInsPendSum = 0;
                                                        let totalPrepaySum = 0;
                                                        let totalPatPaidSum = 0;
                                                        let totalPatBalSum = 0;
                                                        const rows = filteredMonthSurgeries.map(s => {
                                                            const patientObj = patients.find(p => String(p.id) === String(s.patient_id));
                                                            const mrn = patientObj ? patientObj.mrn : (s.patients ? s.patients.mrn : '');
                                                            let cptsArr = [];
                                                            if (Array.isArray(s.cpt_codes)) {
                                                                cptsArr = s.cpt_codes;
                                                            } else if (typeof s.cpt_codes === 'string') {
                                                                try {
                                                                    const parsed = JSON.parse(s.cpt_codes);
                                                                    cptsArr = Array.isArray(parsed) ? parsed.map(String) : s.cpt_codes.replace(/[[\]"']/g, '').split(',').map(str => str.trim()).filter(Boolean);
                                                                } catch {
                                                                    cptsArr = s.cpt_codes.replace(/[[\]"']/g, '').split(',').map(str => str.trim()).filter(Boolean);
                                                                }
                                                            }
                                                            const isCosmetic = s.notes && s.notes.includes('Fixed Facility Fee Case');
                                                            const cpts = cptsArr.length > 0 ? cptsArr.join('; ') : (isCosmetic ? 'Cosmetic Surgery' : (s.cpt_code || ''));
                                                            const dur = Number(s.duration_minutes || s.duration || 0);
                                                            const toInfo = turnoverSourceMap.get(String(s.id));
                                                            const turn = toInfo ? Number(toInfo.appliedMinutes || 0) : Number(s.turnover_time || 0);
                                                            const turnSource = toInfo ? toInfo.label : '';
                                                            const { trayCost, fullTotal } = calculateSurgeryFinancials(s);
                                                            const billing = getCaseBillingPaymentBreakdown(s);
                                                            totalDur += dur;
                                                            totalTurn += turn;
                                                            totalTray += Number(trayCost || 0);
                                                            totalPriceSum += Number(fullTotal || 0);
                                                            totalBilledSum += Number(billing.billedAmount || 0);
                                                            totalInsPaidSum += Number(billing.insurancePaid || 0);
                                                            totalInsPendSum += Number(billing.insurancePending || 0);
                                                            totalPrepaySum += Number(billing.patientPrepayment || 0);
                                                            totalPatPaidSum += Number(billing.patientPaid || 0);
                                                            totalPatBalSum += Number(billing.patientBalance || 0);
                                                            return [
                                                                mrn,
                                                                s.date || '',
                                                                s.start_time || '',
                                                                s.doctor_name || s.surgeon_name || '',
                                                                cpts,
                                                                dur,
                                                                turn,
                                                                turnSource,
                                                                Number(trayCost || 0),
                                                                Number(fullTotal || 0),
                                                                s.status || '',
                                                                isSelfPaySurgery(s) ? 'N/A (Self-Pay)' : (billing.claimStatus || ''),
                                                                billing.paymentStatus || '',
                                                                Number(billing.billedAmount || 0),
                                                                Number(billing.insurancePaid || 0),
                                                                Number(billing.insurancePending || 0),
                                                                Number(billing.patientPrepayment || 0),
                                                                billing.prepaymentDate || '',
                                                                billing.prepaymentMethod || '',
                                                                Number(billing.patientPaid || 0),
                                                                Number(billing.patientBalance || 0),
                                                                billing.remittanceDate || '',
                                                                Array.isArray(billing.carcCodes) ? billing.carcCodes.join('; ') : ''
                                                            ];
                                                        });
                                                        const totalRow = [
                                                            `TOTAL (${filteredMonthSurgeries.length} cases)`,
                                                            '', '', '', '',
                                                            totalDur,
                                                            totalTurn,
                                                            '',
                                                            totalTray,
                                                            totalPriceSum,
                                                            '',
                                                            '',
                                                            '',
                                                            totalBilledSum,
                                                            totalInsPaidSum,
                                                            totalInsPendSum,
                                                            totalPrepaySum,
                                                            '',
                                                            '',
                                                            totalPatPaidSum,
                                                            totalPatBalSum,
                                                            '',
                                                            ''
                                                        ];
                                                        // Server-authorized, audited, PHI-minimised export (src/utils/secureExport.js).
                                                        const exportResult = await secureCsvExport({
                                                            fileName: `surgical_cases_${monthKey}.csv`,
                                                            headers,
                                                            rows: [...rows, totalRow],
                                                            exportType: 'csv',
                                                            tableName: 'surgeries',
                                                            facilityId: activeFacility?.id || db.getActiveFacility()?.id || null,
                                                            phiHeaders: ['Patient MRN'],
                                                            filters: { month: monthKey }
                                                        });
                                                        setExportMessage(exportResult.ok
                                                            ? (exportResult.removedColumns.length > 0
                                                                ? `Exported ${exportResult.recordCount - 1} cases; removed: ${exportResult.removedColumns.join(', ')}`
                                                                : `Exported ${exportResult.recordCount - 1} cases`)
                                                            : describeExportDenial(exportResult.reason));
                                                    }}
                                                    style={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '5px',
                                                        padding: '5px 10px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border-color)',
                                                        background: 'var(--bg-card, #ffffff)',
                                                        color: 'var(--text-primary)',
                                                        fontSize: '0.8125rem',
                                                        fontWeight: '600',
                                                        cursor: 'pointer'
                                                    }}
                                                    title={`Download CSV for ${formatMonthDisplay(monthKey)}`}
                                                >
                                                    Download CSV
                                                </button>
                                                {exportMessage && (<span role="status" data-testid="case-export-status" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary, #475569)' }}>{exportMessage}</span>)}
                                                {/* Month Search Bar */}
                                                <div
                                                    onClick={(e) => e.stopPropagation()}
                                                    style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '5px 10px', boxShadow: '0 1px 2px rgba(0,0,0,0.03)' }}
                                                >
                                                    <Search size={14} color="var(--text-secondary)" style={{ marginRight: '6px' }} />
                                                    <input
                                                        type="text"
                                                        placeholder="Search MRN, Surgeon, CPT..."
                                                        value={monthSearchQueries[monthKey] || ''}
                                                        onChange={(e) => setMonthSearchQueries(prev => ({ ...prev, [monthKey]: e.target.value }))}
                                                        style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '0.82rem', color: 'var(--text-primary)', width: '190px' }}
                                                    />
                                                </div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                                                    <label style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', fontWeight: '600' }}>Show:</label>
                                                    <select
                                                        value={monthSurgeriesPerPage[monthKey] || 10}
                                                        onChange={(e) => setMonthSurgeriesPerPage(prev => ({ ...prev, [monthKey]: Number(e.target.value) }))}
                                                        style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card, #ffffff)', color: 'var(--text-primary)', fontSize: '0.8rem', outline: 'none', fontWeight: '600' }}
                                                    >
                                                        <option value={5}>5</option>
                                                        <option value={10}>10</option>
                                                        <option value={20}>20</option>
                                                        <option value={50}>50</option>
                                                    </select>
                                                </div>
                                                <span style={{ fontSize: '0.95rem', fontWeight: '700', color: '#059669', fontFamily: 'monospace', padding: '4px 10px', background: 'rgba(16, 185, 129, 0.1)', borderRadius: '6px', border: '1px solid rgba(16, 185, 129, 0.2)' }}>
                                                    {formatCurrency(monthTotalPrice)}
                                                </span>
                                            </div>
                                        </div>

                                        {isExpanded && (() => {
                                            const buildCaseView = (s) => {
                                                const identity = resolveCaseIdentity(s, patientLookup);
                                                const patientMrn = identity.rawMrn || identity.mrn || '---';
                                                const patientName = identity.patientName || '';
                                                const surgeonName = identity.surgeonName || s.doctor_name || 'Unassigned Surgeon';
                                                let selectedCpts = [];
                                                if (Array.isArray(s.cpt_codes)) {
                                                    selectedCpts = s.cpt_codes;
                                                } else if (typeof s.cpt_codes === 'string') {
                                                    try {
                                                        const parsed = JSON.parse(s.cpt_codes);
                                                        if (Array.isArray(parsed)) {
                                                            selectedCpts = parsed.map(String);
                                                        } else {
                                                            selectedCpts = s.cpt_codes.replace(/[[\]"']/g, '').split(',').map(str => str.trim()).filter(Boolean);
                                                        }
                                                    } catch {
                                                        selectedCpts = s.cpt_codes.replace(/[[\]"']/g, '').split(',').map(str => str.trim()).filter(Boolean);
                                                    }
                                                }
                                                const { trayCost, fullTotal, expectedTotal, overpaymentAmount, priceBasis, estimateDetails } = calculateSurgeryFinancials(s);
                                                const billing = getCaseBillingPaymentBreakdown(s);
                                                const isSelfPay = isSelfPaySurgery(s) || Boolean(billing.isSelfPayOrCosmetic);
                                                const primaryBillingStatus = isSelfPay
                                                    ? (billing.paymentStatus || 'UNPAID')
                                                    : (billing.paymentStatus === 'UNPAID'
                                                        ? (billing.claimStatus === 'SCHEDULED' ? 'UNBILLED' : billing.claimStatus)
                                                        : billing.paymentStatus);
                                                const isCosmetic = s.notes && s.notes.includes('Fixed Facility Fee Case');
                                                const toInfo = turnoverSourceMap.get(String(s.id));
                                                const appliedTo = toInfo ? toInfo.appliedMinutes : (s.turnover_time || 0);
                                                const toBadgeStyle = toInfo?.kind === 'manual'
                                                    ? { background: 'rgba(13, 148, 136, 0.12)', color: '#0f766e', border: '1px solid rgba(13, 148, 136, 0.4)' }
                                                    : toInfo?.kind === 'default'
                                                        ? { background: 'rgba(245, 158, 11, 0.12)', color: '#b45309', border: '1px solid rgba(217, 119, 6, 0.4)' }
                                                        : { background: 'var(--bg-subtab, #f1f5f9)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)' };
                                                const statusLower = String(s.status || '').toLowerCase();
                                                const canTransition = statusLower !== 'completed' && statusLower !== 'cancelled' && statusLower !== 'billed' && statusLower !== 'void';
                                                const todayIsoLocal = new Date().toLocaleDateString('en-CA');
                                                const isFutureCase = Boolean(s.date && String(s.date).slice(0, 10) > todayIsoLocal);
                                                const isCompletedOrClosed = ['completed', 'billed', 'paid', 'cancelled', 'void'].includes(statusLower);
                                                const showEstimateSubLabel = !s.is_probono && isFutureCase && !isCompletedOrClosed && priceBasis === 'collected' && expectedTotal > 0 && Math.abs(expectedTotal - fullTotal) > 0.009;
                                                const trayProvenance = getTrayCostProvenance(s);
                                                const catalogTrayHint = trayCost === 0 ? lookupCatalogTrayCost(selectedCpts) : null;
                                                return { patientMrn, rawMrn: identity.rawMrn, patientName, rawPatientName: identity.rawPatientName, surgeonName, displayTitle: identity.displayTitle, displaySub: identity.displaySub, selectedCpts, trayCost, trayProvenance, catalogTrayHint, fullTotal, expectedTotal, overpaymentAmount, priceBasis, estimateDetails, showEstimateSubLabel, billing, isSelfPay, primaryBillingStatus, isCosmetic, toInfo, appliedTo, toBadgeStyle, canTransition };
                                            };

                                            const renderCaseActions = (s, canTransition) => (
                                                <div className="actions-cell">
                                                    <button type="button" className="btn-icon btn-edit" title="Edit Case" onClick={() => handleEdit(s)}>
                                                        <Edit size={14} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn-icon btn-prebill"
                                                        title="Quick Billing & Payment"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            openBillingModal(s);
                                                        }}
                                                    >
                                                        <CreditCard size={14} />
                                                    </button>
                                                    <button type="button" className="btn-icon btn-notes" title="Case Notes" onClick={() => handleNotes(s)}>
                                                        <MessageSquare size={14} />
                                                    </button>
                                                    <button type="button" className="btn-icon btn-timeline" title="View Case Timeline" onClick={() => setTimelineSurgery(s)}>
                                                        <Clock size={14} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn-icon btn-prebill"
                                                        title="Pre-Bill Completeness Review"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setPrebillSurgery(s);
                                                        }}
                                                    >
                                                        <ShieldCheck size={14} />
                                                    </button>
                                                    {canTransition && (
                                                        <>
                                                            <button type="button" className="btn-icon btn-reschedule" title="Mark Completed" onClick={() => handleCompleteSurgery(s.id)}>
                                                                <Check size={14} />
                                                            </button>
                                                            <button type="button" className="btn-icon btn-action-cancel" title="Cancel Surgery" onClick={() => handleCancelSurgery(s.id)}>
                                                                <AlertCircle size={14} />
                                                            </button>
                                                        </>
                                                    )}
                                                    <button type="button" className="btn-icon btn-delete" title="Delete Case" onClick={() => handleDeleteSurgery(s.id)}>
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            );

                                            return (
                                            <div className="table-container">
                                                {caseLogViewMode === 'matrix' ? (
                                                    (() => {
                                                        const mxCols = [
                                                            { wd: 1, label: 'MONDAY' },
                                                            { wd: 2, label: 'TUESDAY' },
                                                            { wd: 3, label: 'WEDNESDAY' },
                                                            { wd: 4, label: 'THURSDAY' },
                                                            { wd: 5, label: 'FRIDAY' }
                                                        ];
                                                        const mxRooms = [...new Set(
                                                            currentSurgeries.map((s) => String(s.or_room || s.room || s.or_number || s.operating_room || 'OR 1').trim())
                                                        )].sort();
                                                        const parseHour = (t) => {
                                                            const m = String(t || '').match(/(\d{1,2}):(\d{2})/);
                                                            return m ? Number(m[1]) : 8;
                                                        };
                                                        const statusColors = (status) => {
                                                            const st = String(status || '').toLowerCase();
                                                            if (st.includes('cancel') || st.includes('no show')) return { bg: '#fee2e2', text: '#991b1b', border: '#fca5a5' };
                                                            if (st.includes('complete')) return { bg: '#dcfce7', text: '#166534', border: '#86efac' };
                                                            if (st.includes('progress') || st.includes('pre') || st.includes('pending')) return { bg: '#fef3c7', text: '#92400e', border: '#fcd34d' };
                                                            if (st.includes('bill') || st.includes('paid')) return { bg: '#f3e8ff', text: '#6b21a8', border: '#d8b4fe' };
                                                            return { bg: '#e0f2fe', text: '#075985', border: '#7dd3fc' };
                                                        };
                                                        const getSlotCases = (room, wk, wd, half) => (
                                                            currentSurgeries.filter((s) => {
                                                                const rm = String(s.or_room || s.room || s.or_number || s.operating_room || 'OR 1').trim();
                                                                if (rm !== room || !s.date) return false;
                                                                const d = new Date(`${String(s.date).slice(0, 10)}T00:00:00`);
                                                                if (Number.isNaN(d.getTime()) || d.getDay() !== wd) return false;
                                                                if (Math.ceil(d.getDate() / 7) !== wk) return false;
                                                                const hr = parseHour(s.start_time || s.time || s.scheduled_time);
                                                                return half === 'AM' ? hr < 12 : hr >= 12;
                                                            })
                                                        );
                                                        return (
                                                            <div style={{ overflowX: 'auto', width: '100%' }}>
                                                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', background: '#f8fafc', border: '1px solid #cbd5e1', borderBottom: 'none', fontSize: '0.74rem' }}>
                                                                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                                                                        {[
                                                                            { label: 'Scheduled', bg: '#e0f2fe', border: '#7dd3fc', text: '#075985' },
                                                                            { label: 'In Progress / Pre-op', bg: '#fef3c7', border: '#fcd34d', text: '#92400e' },
                                                                            { label: 'Completed', bg: '#dcfce7', border: '#86efac', text: '#166534' },
                                                                            { label: 'Billed / Paid', bg: '#f3e8ff', border: '#d8b4fe', text: '#6b21a8' },
                                                                            { label: 'Cancelled', bg: '#fee2e2', border: '#fca5a5', text: '#991b1b' }
                                                                        ].map((lg) => (
                                                                            <span key={lg.label} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600, color: lg.text }}>
                                                                                <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: lg.bg, border: `1px solid ${lg.border}` }} />
                                                                                {lg.label}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                    <span style={{ color: '#64748b' }}>Click any MRN to open case · Use top <strong>Month</strong> picker to switch month</span>
                                                                </div>
                                                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem', minWidth: '1040px' }}>
                                                                    <thead>
                                                                        <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                                                                            <th style={{ padding: '7px 8px', textAlign: 'left', border: '1px solid #cbd5e1', width: '82px' }}>OR</th>
                                                                            {mxCols.map((col) => (
                                                                                <React.Fragment key={col.wd}>
                                                                                    <th style={{ padding: '7px 6px', textAlign: 'center', border: '1px solid #cbd5e1' }}>{col.label} AM</th>
                                                                                    <th style={{ padding: '7px 6px', textAlign: 'center', border: '1px solid #cbd5e1' }}>{col.label} PM</th>
                                                                                </React.Fragment>
                                                                            ))}
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {mxRooms.map((roomName) => (
                                                                            <React.Fragment key={roomName}>
                                                                                <tr style={{ background: '#e2e8f0' }}>
                                                                                    <td colSpan={11} style={{ padding: '5px 8px', fontWeight: 800, color: '#0f172a', border: '1px solid #cbd5e1' }}>
                                                                                        {/^\d+$/.test(roomName) ? `OR ${roomName}` : roomName}
                                                                                    </td>
                                                                                </tr>
                                                                                {[1, 2, 3, 4, 5].map((wk) => (
                                                                                    <tr key={`${roomName}-w${wk}`}>
                                                                                        <td style={{ padding: '6px 8px', fontWeight: 700, color: '#475569', background: '#f8fafc', border: '1px solid #cbd5e1', whiteSpace: 'nowrap' }}>
                                                                                            WEEK {wk}
                                                                                        </td>
                                                                                        {mxCols.map((col) => (
                                                                                            ['AM', 'PM'].map((half) => {
                                                                                                const slotCases = getSlotCases(roomName, wk, col.wd, half);
                                                                                                return (
                                                                                                    <td
                                                                                                        key={`${col.wd}-${half}`}
                                                                                                        style={{ padding: '5px 6px', border: '1px solid #cbd5e1', verticalAlign: 'top', background: slotCases.length === 0 ? '#ffffff' : '#f8fafc' }}
                                                                                                    >
                                                                                                        {slotCases.length === 0 ? (
                                                                                                            <span style={{ color: '#cbd5e1', fontSize: '0.75rem' }}>—</span>
                                                                                                        ) : (
                                                                                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                                                                                                {slotCases.map((s) => {
                                                                                                                    const v = buildCaseView(s);
                                                                                                                    const cs = statusColors(s.status);
                                                                                                                    return (
                                                                                                                        <span
                                                                                                                            key={s.id}
                                                                                                                            role="button"
                                                                                                                            tabIndex={0}
                                                                                                                            onClick={() => setPreviewMatrixCase({ surgery: s, view: v })}
                                                                                                                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setPreviewMatrixCase({ surgery: s, view: v }); }}
                                                                                                                            title={`Click to open case · MRN: ${v.patientMrn} | ${v.patientName || ''} | ${s.doctor_name || ''} | ${s.date} ${s.start_time || s.time || ''} | ${s.status || ''}`}
                                                                                                                            style={{
                                                                                                                                background: cs.bg,
                                                                                                                                color: cs.text,
                                                                                                                                border: `1px solid ${cs.border}`,
                                                                                                                                padding: '3px 7px',
                                                                                                                                borderRadius: '6px',
                                                                                                                                fontSize: '0.76rem',
                                                                                                                                lineHeight: 1.2,
                                                                                                                                display: 'inline-flex',
                                                                                                                                flexDirection: 'column',
                                                                                                                                alignItems: 'flex-start',
                                                                                                                                cursor: 'pointer'
                                                                                                                            }}
                                                                                                                        >
                                                                                                                            <strong style={{ fontWeight: 800 }}>{v.patientMrn || '—'}</strong>
                                                                                                                            {s.doctor_name && (
                                                                                                                                <span style={{ fontSize: '0.66rem', fontWeight: 600, opacity: 0.88, whiteSpace: 'nowrap' }}>
                                                                                                                                    {String(s.doctor_name).replace(/^Dr\.\s*/i, '').trim()}
                                                                                                                                </span>
                                                                                                                            )}
                                                                                                                        </span>
                                                                                                                    );
                                                                                                                })}
                                                                                                            </div>
                                                                                                        )}
                                                                                                    </td>
                                                                                                );
                                                                                            })
                                                                                        ))}
                                                                                    </tr>
                                                                                ))}
                                                                            </React.Fragment>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                                {previewMatrixCase && (() => {
                                                                    const ps = previewMatrixCase.surgery;
                                                                    const pv = previewMatrixCase.view;
                                                                    const pcs = statusColors(ps.status);
                                                                    const rmLabel = String(ps.or_room || ps.room || ps.or_number || ps.operating_room || 'OR 1').trim();
                                                                    return (
                                                                        <div
                                                                            onClick={() => setPreviewMatrixCase(null)}
                                                                            style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
                                                                        >
                                                                            <div
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                style={{ background: 'var(--bg-card, #ffffff)', color: 'var(--text-primary, #0f172a)', borderRadius: '14px', width: '100%', maxWidth: '420px', boxShadow: '0 20px 40px rgba(15,23,42,0.28)', border: '1px solid var(--border-card, #e2e8f0)', overflow: 'hidden' }}
                                                                            >
                                                                                <div style={{ padding: '14px 18px', background: 'linear-gradient(90deg, #059669 0%, #0f766e 100%)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                                                    <div>
                                                                                        <div style={{ fontSize: '0.72rem', opacity: 0.85 }}>Surgery Case Preview</div>
                                                                                        <div style={{ fontSize: '1.1rem', fontWeight: 800 }}>MRN {pv.patientMrn || '—'}</div>
                                                                                    </div>
                                                                                    <span style={{ background: pcs.bg, color: pcs.text, border: `1px solid ${pcs.border}`, padding: '3px 10px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                                                                                        {ps.status || 'Scheduled'}
                                                                                    </span>
                                                                                </div>
                                                                                <div style={{ padding: '16px 18px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.82rem' }}>
                                                                                    <div>
                                                                                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted, #64748b)' }}>Patient</div>
                                                                                        <div style={{ fontWeight: 700 }}>{pv.patientName || '—'}</div>
                                                                                    </div>
                                                                                    <div>
                                                                                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted, #64748b)' }}>Surgeon</div>
                                                                                        <div style={{ fontWeight: 700 }}>{ps.doctor_name ? `Dr. ${String(ps.doctor_name).replace(/^Dr\.\s*/i, '')}` : '—'}</div>
                                                                                    </div>
                                                                                    <div>
                                                                                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted, #64748b)' }}>Date &amp; Time</div>
                                                                                        <div style={{ fontWeight: 600 }}>{ps.date || '—'} {ps.start_time || ps.time || ''}</div>
                                                                                    </div>
                                                                                    <div>
                                                                                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted, #64748b)' }}>OR Room</div>
                                                                                        <div style={{ fontWeight: 600 }}>{/^\d+$/.test(rmLabel) ? `OR ${rmLabel}` : rmLabel}</div>
                                                                                    </div>
                                                                                    <div>
                                                                                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted, #64748b)' }}>Duration</div>
                                                                                        <div style={{ fontWeight: 600 }}>{ps.actual_duration_minutes || ps.duration_minutes || 0} min</div>
                                                                                    </div>
                                                                                    <div>
                                                                                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted, #64748b)' }}>CPT Codes</div>
                                                                                        <div style={{ fontWeight: 600 }}>{pv.cptCodesText || ps.cpt_code || 'None'}</div>
                                                                                    </div>
                                                                                </div>
                                                                                <div style={{ padding: '12px 18px', borderTop: '1px solid var(--border-card, #e2e8f0)', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => setPreviewMatrixCase(null)}
                                                                                        style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid var(--border-card, #cbd5e1)', background: 'transparent', color: 'var(--text-primary, #0f172a)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}
                                                                                    >
                                                                                        Cancel
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => {
                                                                                            const target = ps;
                                                                                            setPreviewMatrixCase(null);
                                                                                            handleEdit(target);
                                                                                        }}
                                                                                        style={{ padding: '7px 16px', borderRadius: '8px', border: 'none', background: '#059669', color: '#fff', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}
                                                                                    >
                                                                                        Edit Case
                                                                                    </button>
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })()}
                                                            </div>
                                                        );
                                                    })()
                                                ) : caseLogViewMode === 'cards' ? (
                                                    <div className="case-cards-grid">
                                                        {currentSurgeries.map(s => {
                                                            const v = buildCaseView(s);
                                                            return (
                                                                <div key={s.id} className="case-log-card">
                                                                    <div className="case-log-card-top">
                                                                        <div className="case-log-card-id">
                                                                            <span className="case-log-mrn">{v.patientMrn}</span>
                                                                            {v.patientName && (
                                                                                <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>{v.patientName}</span>
                                                                            )}
                                                                            <span className="case-log-date">{s.date} • {formatTimeForInput(s.start_time)}{s.or_room ? ` • ${s.or_room}` : ''}</span>
                                                                        </div>
                                                                        <span className={`status-badge status-${s.status}`}>{s.status}</span>
                                                                    </div>

                                                                    <div className="case-log-card-surgeon">{v.surgeonName}</div>

                                                                    <div className="case-log-card-tags">
                                                                        {v.isCosmetic && (
                                                                            <span style={{ backgroundColor: '#f59e0b', color: '#fff', padding: '2px 8px', borderRadius: '12px', fontSize: '0.78rem', fontWeight: 'bold', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                                                <Wand2 size={11} />
                                                                                Cosmetic Surgery
                                                                            </span>
                                                                        )}
                                                                        {v.selectedCpts.length > 0 ? (
                                                                            v.selectedCpts.map((code, cIdx) => (
                                                                                <span key={`${code}-${cIdx}`} className="badge badge-blue">{code}</span>
                                                                            ))
                                                                        ) : (!v.isCosmetic && (
                                                                            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>No CPT codes</span>
                                                                        ))}
                                                                    </div>

                                                                    <div className="case-log-card-metrics">
                                                                        <div>
                                                                            <span className="case-metric-label">Occupancy</span>
                                                                            <span className="case-metric-val">
                                                                                {s.duration_minutes || 0}m + <span style={{ color: '#d97706' }}>{v.appliedTo}m</span>
                                                                            </span>
                                                                            {v.toInfo && (
                                                                                <span
                                                                                    title={v.toInfo.title}
                                                                                    style={{ ...v.toBadgeStyle, fontSize: '0.75rem', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', width: 'fit-content', marginTop: '2px', cursor: 'help' }}
                                                                                >
                                                                                    {v.toInfo.label}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div>
                                                                            <span className="case-metric-label">Tray Cost</span>
                                                                            <span className="case-metric-val mono">{formatCurrency(v.trayCost)}</span>
                                                                            {v.trayProvenance?.source === 'AI_ESTIMATED' && (
                                                                                <span
                                                                                    title={`AI benchmark estimate${v.trayProvenance.lowEstimate != null && v.trayProvenance.highEstimate != null ? ` (${formatCurrency(v.trayProvenance.lowEstimate)}–${formatCurrency(v.trayProvenance.highEstimate)})` : ''}${v.trayProvenance.confidence ? ` · ${v.trayProvenance.confidence} confidence` : ''}${v.trayProvenance.rationale ? ` — ${v.trayProvenance.rationale}` : ''}`}
                                                                                    style={{
                                                                                        display: 'inline-flex',
                                                                                        alignItems: 'center',
                                                                                        gap: '3px',
                                                                                        marginTop: '2px',
                                                                                        padding: '1px 6px',
                                                                                        borderRadius: '999px',
                                                                                        fontSize: '0.75rem',
                                                                                        fontWeight: 700,
                                                                                        background: 'rgba(217, 119, 6, 0.12)',
                                                                                        color: '#b45309',
                                                                                        border: '1px solid rgba(217, 119, 6, 0.35)',
                                                                                        width: 'fit-content',
                                                                                        cursor: 'help'
                                                                                    }}
                                                                                >
                                                                                    <Sparkles size={9} aria-hidden="true" />
                                                                                    AI Est.
                                                                                </span>
                                                                            )}
                                                                            {v.trayCost === 0 && v.catalogTrayHint?.total > 0 && (
                                                                                <span
                                                                                    title={`OT Extra Cost catalog value available for ${v.catalogTrayHint.matches.map(m => `${m.cptCode}: ${formatCurrency(m.trayCost)}`).join(', ')} (not auto-applied)`}
                                                                                    style={{ fontSize: '0.75rem', color: '#0f766e', fontFamily: 'monospace', marginTop: '2px' }}
                                                                                >
                                                                                    Catalog: {formatCurrency(v.catalogTrayHint.total)}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div>
                                                                            <span className="case-metric-label">Total Price</span>
                                                                            <span className="case-metric-val mono" style={{ color: '#059669' }}>
                                                                                {s.is_probono ? 'Pro-Bono' : formatCurrency(v.fullTotal)}
                                                                            </span>
                                                                            {v.showEstimateSubLabel && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => { e.stopPropagation(); setEstimateModalData({ mrn: v.rawMrn || v.patientMrn, patientName: v.rawPatientName || v.patientName, surgeonName: v.surgeonName, displayTitle: v.displayTitle, ...v.estimateDetails }); }}
                                                                                    style={{ background: 'none', border: 'none', padding: 0, fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'monospace', textDecoration: 'underline dotted', cursor: 'pointer' }}
                                                                                    title="Click for full estimate calculation details"
                                                                                >
                                                                                    Est. {formatCurrency(v.expectedTotal)}
                                                                                </button>
                                                                            )}
                                                                            {!s.is_probono && v.overpaymentAmount > 0 && (
                                                                                <span style={{ fontSize: '0.75rem', color: '#b45309', fontWeight: 700, fontFamily: 'monospace' }}>
                                                                                    Overpaid +{formatCurrency(v.overpaymentAmount)}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </div>

                                                                    <div className="case-log-card-billing">
                                                                        <div className="case-log-card-billing-head">
                                                                            {v.isSelfPay && (
                                                                                <span style={{ ...getBillingStatusPillStyle('SELF_PAY'), padding: '2px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
                                                                                    SELF-PAY
                                                                                </span>
                                                                            )}
                                                                            <span style={{ ...getBillingStatusPillStyle(v.primaryBillingStatus), padding: '2px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
                                                                                {v.primaryBillingStatus}
                                                                            </span>
                                                                            {!v.isSelfPay && v.billing.claimStatus && v.billing.claimStatus !== v.primaryBillingStatus && (
                                                                                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                                                                    {v.billing.claimStatus}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div className="case-log-card-billing-lines">
                                                                            {!v.isSelfPay && (
                                                                                <div>
                                                                                    <span style={{ color: '#047857', fontWeight: 600 }}>Ins: {formatCurrency(v.billing.insurancePaid)}</span>
                                                                                    {' / '}
                                                                                    <span style={{ color: v.billing.insurancePending > 0 ? '#b45309' : 'var(--text-secondary)' }}>{formatCurrency(v.billing.insurancePending)} pend</span>
                                                                                </div>
                                                                            )}
                                                                            <div>
                                                                                <span style={{ color: '#0369a1', fontWeight: 600 }}>Pat: {formatCurrency(v.billing.patientPaid)}</span>
                                                                                {' / '}
                                                                                <span style={{ color: v.billing.patientBalance > 0 ? '#b45309' : 'var(--text-secondary)' }}>{formatCurrency(v.billing.patientBalance)} bal</span>
                                                                            </div>
                                                                            {v.billing.patientPrepayment > 0 && (
                                                                                <div style={{ color: '#0f766e', fontWeight: 700 }}>
                                                                                    Prepaid: {formatCurrency(v.billing.patientPrepayment)}{v.billing.prepaymentDate ? ` (${v.billing.prepaymentDate})` : ''}
                                                                                </div>
                                                                            )}
                                                                            {v.billing.discount > 0 && (
                                                                                <div style={{ color: '#0f766e', fontWeight: 600 }}>
                                                                                    Discount: {formatCurrency(v.billing.discount)}
                                                                                </div>
                                                                            )}
                                                                            {!v.isSelfPay && Array.isArray(v.billing.carcCodes) && v.billing.carcCodes.length > 0 && (
                                                                                <div style={{ color: '#b45309', fontWeight: 700 }}>
                                                                                    CARC: {v.billing.carcCodes.join(', ')}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </div>

                                                                    <div className="case-log-card-footer">
                                                                        {renderCaseActions(s, v.canTransition)}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ) : (
                                                <table className="data-table">
                                                    <thead>
                                                        <tr>
                                                            <th style={{ minWidth: '150px', cursor: 'help' }} title="Patient MRN & Name: Unique Medical Record Number and patient name.">Patient / MRN</th>
                                                            <th style={{ width: '110px', cursor: 'help' }} title="Date: Scheduled or completed date of the surgical procedure.">Date</th>
                                                            <th style={{ width: '85px', cursor: 'help' }} title="Time: Scheduled start time of the surgical case.">Time</th>
                                                            <th style={{ minWidth: '160px', cursor: 'help' }} title="Surgeon: Primary attending surgeon performing the procedure.">Surgeon</th>
                                                            <th style={{ minWidth: '130px', cursor: 'help' }} title="CPT Code(s): Current Procedural Terminology code(s) or procedure category billed for the case.">CPT Code(s)</th>
                                                            <th style={{ width: '140px', cursor: 'help' }} title="Occupancy: Estimated/actual procedure duration plus OR turnover minutes.">Occupancy</th>
                                                            <th style={{ width: '100px', textAlign: 'right', cursor: 'help' }} title="Tray Cost: Direct surgical tray, implant, and supply cost for the case.">Tray Cost</th>
                                                            <th style={{ width: '110px', textAlign: 'right', cursor: 'help' }} title="Total Price: Total billed/contracted price for the surgical case.">Total Price</th>
                                                            <th style={{ width: '120px', textAlign: 'center', cursor: 'help' }} title="Status: Current case status (Scheduled, Completed, or Cancelled).">Status</th>
                                                            <th style={{ minWidth: '185px' }}>
                                                                <TermTooltip
                                                                    term="Billing & Payment Status"
                                                                    definition="Live Claim & Payment settlement state (PAID, PARTIAL, PENDING_INSURANCE, PENDING_PATIENT, DENIED, READY_TO_BILL, SUBMITTED) with Insurance Paid/Pending & Patient Paid/Balance."
                                                                >
                                                                    Billing / Payment
                                                                </TermTooltip>
                                                            </th>
                                                            <th style={{ width: '245px', textAlign: 'right', paddingRight: '16px' }}>Actions</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {currentSurgeries.map(s => {
                                                            const v = buildCaseView(s);
                                                            return (
                                                                <tr key={s.id}>
                                                                    <td>
                                                                        <div style={{ color: '#2563eb', fontWeight: '700', fontFamily: 'monospace', fontSize: '0.83rem' }}>{v.patientMrn}</div>
                                                                        {v.patientName && (
                                                                            <div style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-primary)', marginTop: '1px' }}>{v.patientName}</div>
                                                                        )}
                                                                    </td>
                                                                    <td style={{ fontWeight: '500' }}>{s.date}</td>
                                                                    <td style={{ color: 'var(--text-secondary)', fontWeight: '500' }}>{formatTimeForInput(s.start_time)}</td>
                                                                    <td style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{v.surgeonName}</td>
                                                                    <td>
                                                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
                                                                            {v.isCosmetic && (
                                                                                <span style={{ backgroundColor: '#f59e0b', color: '#fff', padding: '2px 8px', borderRadius: '12px', fontSize: '0.78rem', fontWeight: 'bold', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                                                    <Wand2 size={12} />
                                                                                    Cosmetic Surgery
                                                                                </span>
                                                                            )}
                                                                            {v.selectedCpts.length > 0 ? (
                                                                                v.selectedCpts.map((code, cIdx) => (
                                                                                    <span key={`${code}-${cIdx}`} className="badge badge-blue">{code}</span>
                                                                                ))
                                                                            ) : (!v.isCosmetic && (
                                                                                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>None</span>
                                                                            ))}
                                                                        </div>
                                                                    </td>
                                                                    <td>
                                                                        <div><span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{s.duration_minutes || 0}m</span> + <span style={{ color: '#d97706', fontWeight: '600' }}>{v.appliedTo}m</span></div>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                                                                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>turnover</span>
                                                                            {v.toInfo && (
                                                                                <span
                                                                                    title={v.toInfo.title}
                                                                                    style={{ ...v.toBadgeStyle, fontSize: '0.75rem', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', whiteSpace: 'nowrap', cursor: 'help' }}
                                                                                >
                                                                                    {v.toInfo.label}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td style={{ fontFamily: 'monospace', textAlign: 'right', fontWeight: '500', color: 'var(--text-secondary)' }}>
                                                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                                                                            <span>{formatCurrency(v.trayCost)}</span>
                                                                            {v.trayProvenance?.source === 'AI_ESTIMATED' && (
                                                                                <span
                                                                                    title={`AI benchmark estimate${v.trayProvenance.lowEstimate != null && v.trayProvenance.highEstimate != null ? ` (${formatCurrency(v.trayProvenance.lowEstimate)}–${formatCurrency(v.trayProvenance.highEstimate)})` : ''}${v.trayProvenance.confidence ? ` · ${v.trayProvenance.confidence} confidence` : ''}${v.trayProvenance.rationale ? ` — ${v.trayProvenance.rationale}` : ''}`}
                                                                                    style={{
                                                                                        display: 'inline-flex',
                                                                                        alignItems: 'center',
                                                                                        gap: '3px',
                                                                                        padding: '1px 6px',
                                                                                        borderRadius: '999px',
                                                                                        fontSize: '0.75rem',
                                                                                        fontWeight: 700,
                                                                                        fontFamily: 'var(--font-sans, Inter, sans-serif)',
                                                                                        background: 'rgba(217, 119, 6, 0.12)',
                                                                                        color: '#b45309',
                                                                                        border: '1px solid rgba(217, 119, 6, 0.35)',
                                                                                        whiteSpace: 'nowrap',
                                                                                        cursor: 'help'
                                                                                    }}
                                                                                >
                                                                                    <Sparkles size={9} aria-hidden="true" />
                                                                                    AI Est.
                                                                                </span>
                                                                            )}
                                                                            {v.trayCost === 0 && v.catalogTrayHint?.total > 0 && (
                                                                                <span
                                                                                    title={`OT Extra Cost catalog value available for ${v.catalogTrayHint.matches.map(m => `${m.cptCode}: ${formatCurrency(m.trayCost)}`).join(', ')} (not auto-applied)`}
                                                                                    style={{ fontSize: '0.75rem', color: '#0f766e', whiteSpace: 'nowrap' }}
                                                                                >
                                                                                    Catalog: {formatCurrency(v.catalogTrayHint.total)}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td style={{ fontWeight: '700', color: '#059669', fontFamily: 'monospace', textAlign: 'right' }}>
                                                                        {s.is_probono ? (
                                                                            <span style={{ backgroundColor: '#0d9488', color: '#fff', padding: '2px 8px', borderRadius: '12px', fontSize: '0.78rem', fontWeight: 'bold' }}>Pro-Bono</span>
                                                                        ) : (
                                                                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                                                                                <span>{formatCurrency(v.fullTotal)}</span>
                                                                                {v.showEstimateSubLabel && (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => { e.stopPropagation(); setEstimateModalData({ mrn: v.rawMrn || v.patientMrn, patientName: v.rawPatientName || v.patientName, surgeonName: v.surgeonName, displayTitle: v.displayTitle, ...v.estimateDetails }); }}
                                                                                        style={{ background: 'none', border: 'none', padding: 0, fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-muted)', textDecoration: 'underline dotted', cursor: 'pointer', fontFamily: 'monospace' }}
                                                                                        title="Click for full estimate calculation details"
                                                                                    >
                                                                                        Est. {formatCurrency(v.expectedTotal)}
                                                                                    </button>
                                                                                )}
                                                                                {v.overpaymentAmount > 0 && (
                                                                                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#b45309' }}>
                                                                                        Overpaid +{formatCurrency(v.overpaymentAmount)}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td style={{ textAlign: 'center' }}>
                                                                        <span className={`status-badge status-${s.status}`}>
                                                                            {s.status}
                                                                        </span>
                                                                    </td>
                                                                    <td>
                                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                                                                {v.isSelfPay && (
                                                                                    <span style={{ ...getBillingStatusPillStyle('SELF_PAY'), padding: '2px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.02em' }}>
                                                                                        SELF-PAY
                                                                                    </span>
                                                                                )}
                                                                                <span
                                                                                    style={{
                                                                                        ...getBillingStatusPillStyle(v.primaryBillingStatus),
                                                                                        padding: '2px 8px',
                                                                                        borderRadius: '999px',
                                                                                        fontSize: '0.75rem',
                                                                                        fontWeight: 700,
                                                                                        letterSpacing: '0.02em'
                                                                                    }}
                                                                                >
                                                                                    {v.primaryBillingStatus}
                                                                                </span>
                                                                                {!v.isSelfPay && v.billing.claimStatus && v.billing.claimStatus !== v.primaryBillingStatus && (
                                                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                                                                        {v.billing.claimStatus}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.35, fontFamily: 'monospace' }}>
                                                                                {!v.isSelfPay && (
                                                                                    <div>
                                                                                        <span style={{ color: '#047857', fontWeight: 600 }}>Ins: {formatCurrency(v.billing.insurancePaid)}</span>
                                                                                        {' / '}
                                                                                        <span style={{ color: v.billing.insurancePending > 0 ? '#b45309' : 'var(--text-secondary)' }}>{formatCurrency(v.billing.insurancePending)} pend</span>
                                                                                    </div>
                                                                                )}
                                                                                <div>
                                                                                    <span style={{ color: '#0369a1', fontWeight: 600 }}>Pat: {formatCurrency(v.billing.patientPaid)}</span>
                                                                                    {' / '}
                                                                                    <span style={{ color: v.billing.patientBalance > 0 ? '#b45309' : 'var(--text-secondary)' }}>{formatCurrency(v.billing.patientBalance)} bal</span>
                                                                                </div>
                                                                                {v.billing.patientPrepayment > 0 && (
                                                                                    <div style={{ fontSize: '0.75rem', color: '#0f766e', fontWeight: 700 }}>
                                                                                        Prepaid: {formatCurrency(v.billing.patientPrepayment)}{v.billing.prepaymentDate ? ` (${v.billing.prepaymentDate})` : ''}
                                                                                    </div>
                                                                                )}
                                                                                {v.billing.discount > 0 && (
                                                                                    <div style={{ fontSize: '0.75rem', color: '#0f766e', fontWeight: 600 }}>
                                                                                        Discount: {formatCurrency(v.billing.discount)}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                            {!v.isSelfPay && Array.isArray(v.billing.carcCodes) && v.billing.carcCodes.length > 0 && (
                                                                                <div style={{ fontSize: '0.75rem', color: '#b45309', fontWeight: 700 }}>
                                                                                    CARC: {v.billing.carcCodes.join(', ')}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td style={{ textAlign: 'right', paddingRight: '16px' }}>
                                                                        {renderCaseActions(s, v.canTransition)}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                                )}

                                                {/* Pagination controls */}
                                                {totalPages > 1 && (
                                                    <div className="pagination-controls">
                                                        <span>Page {currentPage} of {totalPages}</span>
                                                        <div style={{ display: 'flex', gap: '4px' }}>
                                                            <button
                                                                type="button"
                                                                className="page-btn"
                                                                disabled={currentPage === 1}
                                                                onClick={() => setMonthPages({ ...monthPages, [monthKey]: currentPage - 1 })}
                                                            >
                                                                Prev
                                                            </button>
                                                            {Array.from({ length: totalPages }, (_, i) => i + 1).map(num => (
                                                                <button
                                                                    type="button"
                                                                    key={num}
                                                                    className={`page-num ${num === currentPage ? 'active' : ''}`}
                                                                    onClick={() => setMonthPages({ ...monthPages, [monthKey]: num })}
                                                                >
                                                                    {num}
                                                                </button>
                                                            ))}
                                                            <button
                                                                type="button"
                                                                className="page-btn"
                                                                disabled={currentPage === totalPages}
                                                                onClick={() => setMonthPages({ ...monthPages, [monthKey]: currentPage + 1 })}
                                                            >
                                                                Next
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                            );
                                        })()}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

            </div>

            {/* Case Timeline Drawer / Modal */}
            <CaseTimelineModal
                surgery={timelineSurgery}
                patients={patients}
                isOpen={!!timelineSurgery}
                onClose={() => setTimelineSurgery(null)}
            />

            {/* Phase 43: AI CPT Coding Assistant Modal */}
            <CodingAssistantModal
                isOpen={codingAssistantOpen}
                onClose={() => setCodingAssistantOpen(false)}
                caseId={editingSurgery?.id || 'draft-case'}
                clinicalNotes={formData.clinicalNotes || ''}
                preOpDiagnosis={formData.preOpDiagnosis || ''}
                procedureName={formData.procedureName || ''}
                onApplyCandidate={handleApplyCandidate}
            />

            {/* Phase 46: Charge Completeness & Pre-Bill Review Modal */}
            <PrebillCompletenessModal
                isOpen={!!prebillSurgery}
                onClose={() => setPrebillSurgery(null)}
                surgery={prebillSurgery}
                patients={patients}
                onSignoffComplete={() => {
                    onUpdate?.(prebillSurgery);
                }}
            />

            {/* Quick Billing & Payment Modal */}
            {billingModalSurgery && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Quick Billing and Payment"
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.55)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '16px',
                        zIndex: 1050
                    }}
                    onMouseDown={(e) => {
                        billingBackdropMouseDownRef.current = e.target === e.currentTarget;
                    }}
                    onClick={(e) => {
                        const startedOnBackdrop = billingBackdropMouseDownRef.current;
                        billingBackdropMouseDownRef.current = false;
                        if (!billingSaving && startedOnBackdrop && e.target === e.currentTarget) {
                            setBillingModalSurgery(null);
                        }
                    }}
                >
                    <div
                        style={{
                            background: 'var(--bg-card, #ffffff)',
                            color: 'var(--text-primary, #0f172a)',
                            border: '1px solid var(--border-color, #e2e8f0)',
                            borderRadius: '12px',
                            width: '100%',
                            maxWidth: 'min(720px, 95vw)',
                            maxHeight: '90vh',
                            overflowY: 'auto',
                            padding: '20px 24px',
                            boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)'
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {(() => {
                            const billingIsSelfPay = isSelfPaySurgery(billingModalSurgery);
                            const billingIdentity = resolveCaseIdentity(billingModalSurgery, patientLookup);
                            return (
                            <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color, #e2e8f0)', paddingBottom: '12px', marginBottom: '16px' }}>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <CreditCard size={18} style={{ color: '#0d9488' }} />
                                    <span>{billingIsSelfPay ? 'Self-Pay Billing & Payment' : 'Billing & Payment'} — {billingIdentity.displayTitle}</span>
                                    {billingIsSelfPay && (
                                        <span style={{ ...getBillingStatusPillStyle('SELF_PAY'), fontSize: '0.75rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px' }}>
                                            Self-Pay — No Insurance Claim
                                        </span>
                                    )}
                                </h3>
                                <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary, #64748b)', marginTop: '2px' }}>
                                    {billingIdentity.surgeonName} · {billingModalSurgery.date || '—'}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !billingSaving && setBillingModalSurgery(null)}
                                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary, #64748b)' }}
                                aria-label="Close billing modal"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {billingError && (
                            <div
                                role="alert"
                                style={{
                                    display: 'flex',
                                    alignItems: 'flex-start',
                                    gap: '8px',
                                    padding: '10px 12px',
                                    borderRadius: '8px',
                                    marginBottom: '14px',
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    background: 'var(--status-danger-bg, rgba(185, 28, 28, 0.1))',
                                    color: 'var(--danger-color, #b91c1c)',
                                    border: '1px solid var(--status-danger-border, rgba(185, 28, 28, 0.3))'
                                }}
                            >
                                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
                                <span>{billingError}</span>
                            </div>
                        )}

                        <form onSubmit={handleSaveBillingModal} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: billingIsSelfPay ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
                                {!billingIsSelfPay && (
                                    <div className="form-group">
                                        <label>
                                            <TermTooltip term="Claim Status" definition="RCM claim lifecycle status synced across surgeries and claims.">
                                                Claim Status
                                            </TermTooltip>
                                        </label>
                                        <select
                                            className="form-input"
                                            value={billingForm.claim_status}
                                            onChange={(e) => setBillingForm((prev) => ({ ...prev, claim_status: e.target.value }))}
                                        >
                                            <option value="SCHEDULED">SCHEDULED</option>
                                            <option value="READY_TO_BILL">READY_TO_BILL</option>
                                            <option value="ON_HOLD">ON_HOLD</option>
                                            <option value="BILLED">BILLED</option>
                                            <option value="SUBMITTED">SUBMITTED</option>
                                            <option value="IN_ADJUDICATION">IN_ADJUDICATION</option>
                                            <option value="PARTIALLY_PAID">PARTIALLY_PAID</option>
                                            <option value="PAID">PAID</option>
                                            <option value="DENIED">DENIED</option>
                                            <option value="APPEALED">APPEALED</option>
                                            <option value="VOIDED">VOIDED</option>
                                            <option value="CLOSED">CLOSED</option>
                                        </select>
                                    </div>
                                )}
                                <div className="form-group">
                                    <label>
                                        <TermTooltip term="Payment Status" definition={billingIsSelfPay ? 'Direct patient payment settlement status (no insurance claim).' : 'Cash settlement status across payer remittance and patient responsibility.'}>
                                            Payment Status
                                        </TermTooltip>
                                    </label>
                                    <select
                                        className="form-input"
                                        value={billingForm.payment_status}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, payment_status: e.target.value }))}
                                    >
                                        <option value="UNPAID">UNPAID</option>
                                        {!billingIsSelfPay && <option value="PENDING_INSURANCE">PENDING_INSURANCE</option>}
                                        <option value="PENDING_PATIENT">PENDING_PATIENT</option>
                                        <option value="PARTIAL">PARTIAL</option>
                                        <option value="PAID">PAID</option>
                                        {!billingIsSelfPay && <option value="DENIED">DENIED</option>}
                                        <option value="WRITEOFF">WRITEOFF</option>
                                    </select>
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: billingIsSelfPay ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))', gap: '12px' }}>
                                <div className="form-group">
                                    <label>{billingIsSelfPay ? 'Procedure Charge ($)' : 'Billed Amount ($)'}</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        className="form-input"
                                        value={billingForm.billed_amount}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, billed_amount: e.target.value }))}
                                    />
                                </div>
                                {billingIsSelfPay ? (
                                    <div className="form-group">
                                        <label>Statement Date</label>
                                        <input
                                            type="date"
                                            className="form-input"
                                            value={billingForm.statement_date}
                                            onChange={(e) => setBillingForm((prev) => ({ ...prev, statement_date: e.target.value }))}
                                        />
                                    </div>
                                ) : (
                                    <>
                                        <div className="form-group">
                                            <label>Insurance Paid ($)</label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                className="form-input"
                                                value={billingForm.insurance_paid}
                                                onChange={(e) => setBillingForm((prev) => ({ ...prev, insurance_paid: e.target.value }))}
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label>
                                                <TermTooltip term="Insurance Pending" definition="Open insurance receivable balance awaiting payer adjudication or ERA 835 settlement.">
                                                    Insurance Pending ($)
                                                </TermTooltip>
                                            </label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                className="form-input"
                                                value={billingForm.insurance_pending}
                                                onChange={(e) => setBillingForm((prev) => ({ ...prev, insurance_pending: e.target.value }))}
                                            />
                                        </div>
                                    </>
                                )}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', padding: '12px 14px', borderRadius: '8px', background: 'rgba(13, 148, 136, 0.06)', border: '1px solid rgba(13, 148, 136, 0.25)' }}>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label>
                                        <TermTooltip term="Patient Prepayment">Patient Prepayment ($)</TermTooltip>
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        className="form-input"
                                        value={billingForm.patient_prepayment}
                                        onChange={(e) => {
                                            const nextStr = e.target.value;
                                            const nextPrepay = Number(nextStr || 0) || 0;
                                            const base = billingBaseRef.current;
                                            const deltaFromBase = Math.round((nextPrepay - base.prepay) * 100) / 100;
                                            setBillingForm((prev) => {
                                                const nextPaid = Math.max(nextPrepay, Math.round((base.paid + deltaFromBase) * 100) / 100);
                                                const nextBal = base.balance !== null
                                                    ? Math.max(0, Math.round((base.balance - deltaFromBase) * 100) / 100)
                                                    : null;
                                                return {
                                                    ...prev,
                                                    patient_prepayment: nextStr,
                                                    patient_paid: String(nextPaid),
                                                    ...(nextBal !== null ? { patient_balance: String(nextBal) } : {}),
                                                    prepayment_date: nextPrepay > 0 && !prev.prepayment_date
                                                        ? new Date().toISOString().slice(0, 10)
                                                        : prev.prepayment_date
                                                };
                                            });
                                        }}
                                    />
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label>Prepayment Method</label>
                                    <select
                                        className="form-input"
                                        value={billingForm.prepayment_method || ''}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, prepayment_method: e.target.value }))}
                                    >
                                        <option value="">— Select Method —</option>
                                        {PREPAYMENT_METHOD_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label>Prepayment Date</label>
                                    <input
                                        type="date"
                                        className="form-input"
                                        value={billingForm.prepayment_date || ''}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, prepayment_date: e.target.value }))}
                                    />
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label>Prepayment Ref #</label>
                                    <input
                                        type="text"
                                        maxLength={120}
                                        className="form-input"
                                        placeholder="Receipt / check / auth #"
                                        value={billingForm.prepayment_reference || ''}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, prepayment_reference: e.target.value }))}
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' }}>
                                <div className="form-group">
                                    <label>Patient Paid ($ Total incl. Prepay)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        className="form-input"
                                        value={billingForm.patient_paid}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, patient_paid: e.target.value }))}
                                    />
                                </div>
                                <div className="form-group">
                                    <label>
                                        <TermTooltip term="Patient Balance" definition="Outstanding patient copay, coinsurance, or deductible due.">
                                            Patient Balance ($)
                                        </TermTooltip>
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        className="form-input"
                                        value={billingForm.patient_balance}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, patient_balance: e.target.value }))}
                                    />
                                </div>
                                <div className="form-group">
                                    <label>
                                        <TermTooltip term="Discount ($)" definition="Self-pay / prompt-pay / courtesy discount applied to this case (Migration 198). Reduces collectible total once without double-counting against write-offs.">
                                            Discount ($)
                                        </TermTooltip>
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        className="form-input"
                                        value={billingForm.discount_amount}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, discount_amount: e.target.value }))}
                                    />
                                </div>
                            </div>

                            {!billingIsSelfPay && (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' }}>
                                    <div className="form-group">
                                        <label>
                                            <TermTooltip term="Remittance Date" definition="Date of ERA 835 / EOB payer remittance posting.">
                                                Remittance Date
                                            </TermTooltip>
                                        </label>
                                        <input
                                            type="date"
                                            className="form-input"
                                            value={billingForm.remittance_date}
                                            onChange={(e) => setBillingForm((prev) => ({ ...prev, remittance_date: e.target.value }))}
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label>Statement Date</label>
                                        <input
                                            type="date"
                                            className="form-input"
                                            value={billingForm.statement_date}
                                            onChange={(e) => setBillingForm((prev) => ({ ...prev, statement_date: e.target.value }))}
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label>
                                            <TermTooltip term="CARC Codes" definition="Claim Adjustment Reason Codes (e.g., CO-45 contractual write-off, PR-1 deductible).">
                                                CARC Codes
                                            </TermTooltip>
                                        </label>
                                        <input
                                            type="text"
                                            className="form-input"
                                            placeholder="e.g. CO-45, PR-1"
                                            value={billingForm.carc_codes}
                                            onChange={(e) => setBillingForm((prev) => ({ ...prev, carc_codes: e.target.value }))}
                                        />
                                    </div>
                                </div>
                            )}

                            <div style={{ display: 'flex', gap: '20px', alignItems: 'center', paddingTop: '4px' }}>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        checked={billingForm.hp_cleared}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, hp_cleared: e.target.checked }))}
                                    />
                                    <span>H&amp;P Cleared</span>
                                </label>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        checked={billingForm.labs_cleared}
                                        onChange={(e) => setBillingForm((prev) => ({ ...prev, labs_cleared: e.target.checked }))}
                                    />
                                    <span>Labs Cleared</span>
                                </label>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid var(--border-color, #e2e8f0)', paddingTop: '14px', marginTop: '4px' }}>
                                <button
                                    type="button"
                                    className="btn-cancel"
                                    disabled={billingSaving}
                                    onClick={() => setBillingModalSurgery(null)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="btn-save"
                                    disabled={billingSaving}
                                    style={{ background: '#0d9488', borderColor: '#0d9488' }}
                                >
                                    {billingSaving ? 'Saving...' : (billingIsSelfPay ? 'Save Self-Pay Payment' : 'Save Billing & Payment')}
                                </button>
                            </div>
                        </form>
                            </>
                            );
                        })()}
                    </div>
                </div>
            )}

            {estimateModalData && (
                <div
                    className="modal-overlay"
                    onClick={() => setEstimateModalData(null)}
                    style={{ zIndex: 10050 }}
                >
                    <div
                        className="modal-content"
                        onClick={(e) => e.stopPropagation()}
                        style={{ maxWidth: '580px', width: '95%', maxHeight: '90vh', overflowY: 'auto' }}
                    >
                        <div className="modal-header" style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                    Estimate Breakdown — {estimateModalData.displayTitle || `${estimateModalData.mrn ? `MRN ${estimateModalData.mrn}` : `Case #${estimateModalData.caseId}`}${estimateModalData.patientName ? ` · ${estimateModalData.patientName}` : ''}`}
                                </h3>
                                <p style={{ margin: '2px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                                    {estimateModalData.caseDate} · {estimateModalData.surgeonName || estimateModalData.doctorName || '—'} · CPTs: {estimateModalData.cptCodes?.length ? estimateModalData.cptCodes.join(', ') : 'None'}
                                </p>
                            </div>
                            <button type="button" className="modal-close-btn" onClick={() => setEstimateModalData(null)} aria-label="Close">×</button>
                        </div>

                        <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.84rem' }}>
                            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(15, 118, 110, 0.08)', border: '1px solid rgba(15, 118, 110, 0.25)' }}>
                                <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', color: '#0f766e', letterSpacing: '0.03em' }}>
                                    Winning Estimate Rule
                                </div>
                                <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>{estimateModalData.source}</div>
                                <div style={{ fontFamily: 'monospace', fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                                    {estimateModalData.formula} = <strong>{formatCurrency(estimateModalData.expectedTotal)}</strong>
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                                <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-main)', border: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>ESTIMATED PRICE (SHOWN AS EST.)</div>
                                    <div style={{ fontSize: '1.15rem', fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-primary)' }}>{formatCurrency(estimateModalData.expectedTotal)}</div>
                                </div>
                                <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(21, 128, 61, 0.08)', border: '1px solid rgba(21, 128, 61, 0.25)' }}>
                                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#15803d' }}>DISPLAYED TOTAL ({String(estimateModalData.priceBasis || '').toUpperCase()})</div>
                                    <div style={{ fontSize: '1.15rem', fontWeight: 700, fontFamily: 'monospace', color: '#15803d' }}>{formatCurrency(estimateModalData.fullTotal)}</div>
                                </div>
                            </div>

                            <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                                <div style={{ padding: '8px 12px', background: 'var(--bg-main)', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                    Saved Priority Source Values
                                </div>
                                <table className="data-table" style={{ fontSize: '0.8rem' }}>
                                    <tbody>
                                        <tr><td>1. cpt_expenses._full_total</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{formatCurrency(estimateModalData.cptFullTotal)}</td></tr>
                                        <tr><td>2. notes [Full Total: X]</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{formatCurrency(estimateModalData.notesFullTotal)}</td></tr>
                                        <tr><td>3. expected_reimbursement</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{formatCurrency(estimateModalData.rawExpected)}</td></tr>
                                        <tr><td>4. cosmetic_facility_fee</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{formatCurrency(estimateModalData.cosmeticFeeFallback)}</td></tr>
                                        <tr><td>5. CPT Catalog Gross Charge</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{formatCurrency(estimateModalData.grossFromCpts)}</td></tr>
                                        <tr><td>6. CPT Catalog Reimbursement</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{formatCurrency(estimateModalData.reimbFromCpts)}</td></tr>
                                        <tr><td>Write-Off / Contractual Adj.</td><td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#b45309' }}>−{formatCurrency(estimateModalData.writeOff)}</td></tr>
                                        <tr><td>Discount Amount</td><td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#0f766e' }}>−{formatCurrency(estimateModalData.discountAmount)}</td></tr>
                                    </tbody>
                                </table>
                            </div>

                            <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                                <div style={{ padding: '8px 12px', background: 'var(--bg-main)', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                    Cost Inputs Saved on Case (Included if Toggle Was ON: {estimateModalData.includeLaborSuppliesFlag === true ? 'YES' : estimateModalData.includeLaborSuppliesFlag === false ? 'NO' : '—'})
                                </div>
                                <table className="data-table" style={{ fontSize: '0.8rem' }}>
                                    <tbody>
                                        <tr><td>Supplies / Implants / Meds / Tray</td><td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{formatCurrency(estimateModalData.supplies)} / {formatCurrency(estimateModalData.implants)} / {formatCurrency(estimateModalData.meds)} / {formatCurrency(estimateModalData.trayCost)}</td></tr>
                                        <tr><td>OR Labor / OR Room / Staff Fee</td><td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{formatCurrency(estimateModalData.labor)} / {formatCurrency(estimateModalData.room)} / {formatCurrency(estimateModalData.staffFeeSaved)}</td></tr>
                                    </tbody>
                                </table>
                            </div>

                            <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                                <div style={{ padding: '8px 12px', background: 'var(--bg-main)', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                    Billing &amp; Collections Comparison
                                </div>
                                <table className="data-table" style={{ fontSize: '0.8rem' }}>
                                    <tbody>
                                        <tr><td>Billed Amount</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{formatCurrency(estimateModalData.rawBilledAmt)}</td></tr>
                                        <tr><td>Insurance Paid</td><td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{formatCurrency(estimateModalData.insPaidAmt)}</td></tr>
                                        <tr><td>Patient Paid (incl. Prepay {formatCurrency(estimateModalData.prepayAmt)})</td><td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{formatCurrency(estimateModalData.patPaidAmt)}</td></tr>
                                        <tr><td><strong>Total Collected</strong></td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#15803d' }}>{formatCurrency(estimateModalData.totalCollectedAmt)}</td></tr>
                                        <tr><td>Variance (Collected − Estimate)</td><td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#0f766e' }}>{estimateModalData.totalCollectedAmt - estimateModalData.expectedTotal >= 0 ? '+' : ''}{formatCurrency(estimateModalData.totalCollectedAmt - estimateModalData.expectedTotal)}</td></tr>
                                    </tbody>
                                </table>
                            </div>

                            <div className="modal-actions" style={{ marginTop: 0 }}>
                                <button type="button" className="btn-save" onClick={() => setEstimateModalData(null)}>Close</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <TrayCostEstimateModal
                isOpen={Boolean(trayEstimateModal)}
                onClose={() => setTrayEstimateModal(null)}
                title={trayEstimateModal?.title}
                subtitle={trayEstimateModal?.subtitle}
                summary={trayEstimateModal?.summary}
                catalogMatches={trayEstimateModal?.catalogMatches || []}
                missingCpts={trayEstimateModal?.missingCpts || []}
                mode={trayEstimateModal?.mode || 'bulk'}
                facilityId={activeFacility?.id || db.getActiveFacility()?.id || null}
                actor={trayEstimateActor}
                onApply={handleApplyTrayEstimates}
            />
        </div>
    );
};

export default SurgeryScheduler;
