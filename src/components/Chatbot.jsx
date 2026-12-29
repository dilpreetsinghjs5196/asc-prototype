import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Sparkles, Send, Mic, MicOff, Lock, Volume2, VolumeX, MessageSquare, Radio, Play, Square, PanelRightClose, Globe, AudioLines, Copy, Check, X, Wrench, AlertTriangle, BookOpen, Trash2, RotateCcw, Mail, ExternalLink, ShieldCheck } from 'lucide-react';
import { db } from '../lib/supabase';
import { sendMessageToGemini, synthesizeHumanSpeech, getSettingsAndKey } from '../lib/gemini';
import { createGeminiLiveSession } from '../lib/geminiLiveAudio';
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import {
  ASSISTANT_CONTROL_TOOL_DECLARATIONS,
  executeAssistantControlTool,
  estimateAssistantToolEta,
  buildCommandAckMessage,
  resolveUserHonorific
} from '../services/assistantControlRegistry.js';
import {
  buildOptimizationRecommendations,
  buildSystemWideAnalysis
} from '../services/assistantOptimizationService.js';
import { answerDomainQuestion } from '../services/assistantDomainQueryService.js';
import {
  buildSystemKnowledgeBlueprint,
  buildHumanPartnerPersonaBlock,
  buildProactiveBriefing,
  formatProactiveContextBlock
} from '../services/assistantProactiveService.js';
import { loadFacilityOpexConfig } from '../utils/facilityOpexConfig.js';
import {
  getDomScreenSnapshot,
  getRecentRuntimeDiagnostics
} from '../utils/runtimeTelemetry.js';
import { submitFixProposalToDevBridge } from '../services/assistantFixProposalService.js';
import {
  getAssistantMemories,
  deleteAssistantMemory,
  resetAssistantMemoryDefaults,
  buildAssistantMemoryContextBlock
} from '../services/assistantMemoryService.js';
import {
  ASSISTANT_HUMAN_VOICES,
  ASSISTANT_SPEECH_SPEEDS,
  DEFAULT_SPEECH_SPEED,
  normalizeSpeechSpeed,
  buildSpeechPacingInstruction,
  sanitizeTextForSpeech,
  chunkTextForSpeech,
  selectBestSpeechVoice
} from '../utils/assistantSpeech.js';
import {
  highlightTargetByQuery,
  clearAssistantHighlights
} from '../utils/assistantHighlight.js';
import {
  buildMailtoUrl,
  sendAssistantEmail
} from '../services/assistantEmailService.js';
import {
  TOOL_REGISTRY,
  DEFAULT_SUGGESTED_PROMPTS,
  processAnalystQuery,
  executeToolCall,
  EXECUTION_STATUSES
} from '../services/aiAnalystService.js';
import { rbacService } from '../lib/rbacService.js';

// Minimal valid 44-byte silent WAV data URI used solely to unlock HTMLAudioElement inside a user gesture
const SILENT_WAV_DATA_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
const MAX_TTS_CACHE_ENTRIES = 20;
import {
  buildLiveManagementPnlAndCash,
  buildLivePayerMetrics,
  buildLiveCptIntelligence,
  buildLiveOrAndBlockUtilization,
  formatOrUtilizationAssistantSummary,
  isSurgeonHidden,
  computeHiddenSurgeonScenarioMetrics,
  getCaseCptCodes,
  resolveSurgeonName,
  resolveCasePayerName
} from '../services/liveCaseLogAnalyticsService.js';
import './Chatbot.css';

const SUPPORTED_LANGUAGES = [
  { code: 'en-US', name: 'English (United States)' },
  { code: 'es-US', name: 'Spanish (Español — US)' },
  { code: 'fr-FR', name: 'French (Français)' },
  { code: 'de-DE', name: 'German (Deutsch)' }
];

const Chatbot = ({
  isOpen: controlledIsOpen,
  onToggle,
  appViewState = null,
  appControlBridge = null,
  authUser = null,
  userRole = null,
  facilities = []
} = {}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = typeof controlledIsOpen === 'boolean' ? controlledIsOpen : internalOpen;
  const [activeTab, setActiveTab] = useState('text'); // 'text' | 'live'
  const [selectedLang, setSelectedLang] = useState(() => {
    const saved = localStorage.getItem('asc_ai_lang');
    return SUPPORTED_LANGUAGES.some((l) => l.code === saved) ? saved : 'en-US';
  });
  const [messages, setMessages] = useState(() => {
    const honorific = resolveUserHonorific(authUser);
    const salutation = honorific ? ` ${honorific}` : '';
    return [
      {
        id: 1,
        type: 'bot',
        text: `Hello${salutation}! I'm Assistant SHA — your real-time ASC operations partner. I'm syncing your live facility data right now so I can flag any risks or opportunities before you even ask. You can type or talk to me naturally anytime!`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ];
  });
  const [proactiveBriefing, setProactiveBriefing] = useState(null);
  const [proactiveDismissed, setProactiveDismissed] = useState(false);
  const hasUpgradedGreetingRef = useRef(false);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Database context state
  const [surgeons, setSurgeons] = useState([]);
  const [patients, setPatients] = useState([]);
  const [cptCodes, setCptCodes] = useState([]);
  const [surgeries, setSurgeries] = useState([]);
  const [orBlockSchedule, setOrBlockSchedule] = useState([]);
  const [orBlockDefinitions, setOrBlockDefinitions] = useState([]);
  const [roomStaffingWindows, setRoomStaffingWindows] = useState([]);
  const [otExtraCosts, setOtExtraCosts] = useState([]);
  const [payers, setPayers] = useState([]);
  const [operatingRooms, setOperatingRooms] = useState([]);
  const [staff, setStaff] = useState([]);
  const [claims, setClaims] = useState([]);

  // Live Voice Mode state (Reliable HTTP-based Continuous Voice Loop)
  const [liveStatus, setLiveStatus] = useState('Disconnected');
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [isLiveMuted, setIsLiveMuted] = useState(false);
  const [recentLiveActions, setRecentLiveActions] = useState([]);
  const [activeCommandAck, setActiveCommandAck] = useState(null);
  const [pendingProposals, setPendingProposals] = useState([]);
  const [proposalFeedback, setProposalFeedback] = useState({});

  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const liveRecognitionRef = useRef(null);
  const liveSessionRef = useRef(null);
  const liveResumeHandleRef = useRef(null);
  const liveGoAwayPendingRef = useRef(false);
  const liveLoopActiveRef = useRef(false);
  const liveSessionIdRef = useRef(0);
  const liveRestartTimerRef = useRef(null);
  const liveReconnectAttemptsRef = useRef(0);
  const liveHealthyTimerRef = useRef(null);
  const liveBusyRef = useRef(false);
  const tabAudioIdRef = useRef(null);
  const audioLockChannelRef = useRef(null);
  const stopLiveVoiceRef = useRef(null);
  const dbCacheRef = useRef(null);
  const dbCacheAtRef = useRef(0);
  const dbCacheFacRef = useRef(null);
  const refreshInFlightRef = useRef(null);
  const activeAckCountRef = useRef(0);
  const pendingSpeechOnEndRef = useRef(null);
  const [isListening, setIsListening] = useState(false);
  const [isSoundOn, setIsSoundOn] = useState(() => {
    try {
      const saved = localStorage.getItem('asc_assistant_sha_sound');
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch { /* ignore */ }
    return true;
  });
  const [selectedVoice, setSelectedVoice] = useState(() => {
    try {
      const saved = localStorage.getItem('asc_assistant_sha_voice');
      if (saved && ASSISTANT_HUMAN_VOICES.some((v) => v.id === saved)) return saved;
    } catch { /* ignore */ }
    return ASSISTANT_HUMAN_VOICES[0].id;
  });
  const [speechSpeed, setSpeechSpeed] = useState(() => {
    try {
      return normalizeSpeechSpeed(localStorage.getItem('asc_assistant_sha_voice_speed'));
    } catch {
      return DEFAULT_SPEECH_SPEED;
    }
  });
  const speechSpeedRef = useRef(speechSpeed);
  useEffect(() => { speechSpeedRef.current = speechSpeed; }, [speechSpeed]);
  const [pendingEmailDrafts, setPendingEmailDrafts] = useState([]);
  const [emailDraftFeedback, setEmailDraftFeedback] = useState({});
  const lastHighlightAtRef = useRef(0);
  const [speakingMessageId, setSpeakingMessageId] = useState(null);
  const [showMemoryPanel, setShowMemoryPanel] = useState(false);
  const [savedMemories, setSavedMemories] = useState([]);
  // Integrated Tool-Gated Intelligence Gateway (merged from Ask ASCANALYST)
  const [showToolsPanel, setShowToolsPanel] = useState(false);
  const [toolsPanelTab, setToolsPanelTab] = useState('prompts'); // 'prompts' | 'catalog' | 'audit'
  const [analystAuditLogs, setAnalystAuditLogs] = useState([]);
  const [runningToolName, setRunningToolName] = useState(null);

  const refreshMemories = useCallback((overrideFacId) => {
    const facId = overrideFacId || appViewState?.facilityId || db.getActiveFacility?.()?.id || 'default';
    setSavedMemories(getAssistantMemories(facId));
  }, [appViewState?.facilityId]);

  useEffect(() => {
    refreshMemories(appViewState?.facilityId);
    const onMemoryUpdated = () => refreshMemories(appViewState?.facilityId);
    if (typeof window !== 'undefined') {
      window.addEventListener('asc_assistant_memory_updated', onMemoryUpdated);
      return () => window.removeEventListener('asc_assistant_memory_updated', onMemoryUpdated);
    }
    return undefined;
  }, [appViewState?.facilityId, refreshMemories]);

  const isSoundOnRef = useRef(isSoundOn);
  const isLiveMutedRef = useRef(isLiveMuted);
  const selectedLangRef = useRef(selectedLang);
  const selectedVoiceRef = useRef(selectedVoice);
  const messagesRef = useRef(messages);
  const appViewStateRef = useRef(appViewState);
  const appControlBridgeRef = useRef(appControlBridge);
  const userRoleRef = useRef(userRole);
  const facilitiesRef = useRef(facilities);
  const authUserRef = useRef(authUser);
  const refreshDatabaseContextRef = useRef(null);
  const turnActionsRef = useRef(null);
  const speechGenerationRef = useRef(0);
  const speechStartTimerRef = useRef(null);
  const speechKeepAliveRef = useRef(null);
  const speechWatchdogRef = useRef(null);
  const speechUnlockedRef = useRef(false);
  const audioElRef = useRef(null);
  const audioUnlockedRef = useRef(false);
  const ttsAbortRef = useRef(null);
  const ttsCacheRef = useRef(new Map());

  useEffect(() => { isSoundOnRef.current = isSoundOn; }, [isSoundOn]);
  useEffect(() => { isLiveMutedRef.current = isLiveMuted; }, [isLiveMuted]);
  useEffect(() => { selectedLangRef.current = selectedLang; }, [selectedLang]);
  useEffect(() => { selectedVoiceRef.current = selectedVoice; }, [selectedVoice]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { appViewStateRef.current = appViewState; }, [appViewState]);
  useEffect(() => { appControlBridgeRef.current = appControlBridge; }, [appControlBridge]);
  useEffect(() => { userRoleRef.current = userRole; }, [userRole]);
  useEffect(() => { facilitiesRef.current = facilities; }, [facilities]);
  useEffect(() => { authUserRef.current = authUser; }, [authUser]);

  const handleControlToolCall = useCallback(async (toolName, args) => {
    const eta = estimateAssistantToolEta(toolName, args);
    const honorific = resolveUserHonorific(authUserRef.current);
    const ackMessage = buildCommandAckMessage(toolName, args, authUserRef.current);
    activeAckCountRef.current += 1;
    setActiveCommandAck({ text: ackMessage, etaLabel: eta.label, toolName });
    if (liveLoopActiveRef.current) {
      setLiveStatus(`Okay${honorific ? ` ${honorific}` : ''}, working on it (~${eta.label})...`);
    }
    const enhancedBridge = {
      ...(appControlBridgeRef.current || {}),
      getConversationMessages: () => messagesRef.current || [],
      getOptimizationRecommendations: async (params = {}) => {
        const cache = dbCacheRef.current || (refreshDatabaseContextRef.current ? await refreshDatabaseContextRef.current(false) : null);
        if (!cache) return null;
        const view = appViewStateRef.current || {};
        return buildOptimizationRecommendations({
          surgeries: cache.surgies || [],
          surgeonsList: cache.surgs || [],
          operatingRooms: cache.roomsList || [],
          orBlockSchedule: cache.orBlocks || [],
          blockDefinitions: cache.orBlockDefinitions || [],
          roomStaffingWindows: cache.roomStaffingWindows || [],
          payers: cache.payersList || [],
          cptCodes: cache.cpts || [],
          staffList: cache.staffList || [],
          activeFacility: cache.activeFacility || null,
          facilityOpexConfig: loadFacilityOpexConfig(cache.activeFacility?.id),
          hiddenSurgeons: Array.isArray(view.hiddenSurgeons) ? view.hiddenSurgeons : [],
          year: params.year ?? null,
          month: params.month ?? null,
          focus: params.focus || 'all',
          limit: params.limit || 8
        });
      },
      analyzeEntireSystem: async (params = {}) => {
        const cache = dbCacheRef.current || (refreshDatabaseContextRef.current ? await refreshDatabaseContextRef.current(false) : null);
        if (!cache) return null;
        const view = appViewStateRef.current || {};
        return buildSystemWideAnalysis({
          surgeries: cache.surgies || [],
          surgeonsList: cache.surgs || [],
          operatingRooms: cache.roomsList || [],
          orBlockSchedule: cache.orBlocks || [],
          blockDefinitions: cache.orBlockDefinitions || [],
          roomStaffingWindows: cache.roomStaffingWindows || [],
          payers: cache.payersList || [],
          cptCodes: cache.cpts || [],
          staffList: cache.staffList || [],
          patients: cache.pats || [],
          otExtraCosts: cache.extraCosts || [],
          claims: cache.claimsList || [],
          activeFacility: cache.activeFacility || null,
          facilityOpexConfig: loadFacilityOpexConfig(cache.activeFacility?.id),
          hiddenSurgeons: Array.isArray(view.hiddenSurgeons) ? view.hiddenSurgeons : [],
          moduleId: params.moduleId || null,
          year: params.year ?? null,
          month: params.month ?? null,
          includeRecommendations: params.includeRecommendations !== false
        });
      },
      answerDomainQuestion: async (params = {}) => {
        const cache = dbCacheRef.current || (refreshDatabaseContextRef.current ? await refreshDatabaseContextRef.current(false) : null);
        if (!cache) return null;
        const view = appViewStateRef.current || {};
        return answerDomainQuestion({
          question: params.question || '',
          domainKey: params.domainKey || '',
          surgeries: cache.surgies || [],
          surgeonsList: cache.surgs || [],
          operatingRooms: cache.roomsList || [],
          orBlockSchedule: cache.orBlocks || [],
          blockDefinitions: cache.orBlockDefinitions || [],
          roomStaffingWindows: cache.roomStaffingWindows || [],
          payers: cache.payersList || [],
          cptCodes: cache.cpts || [],
          staffList: cache.staffList || [],
          patients: cache.pats || [],
          otExtraCosts: cache.extraCosts || [],
          claims: cache.claimsList || [],
          activeFacility: cache.activeFacility || null,
          facilityOpexConfig: loadFacilityOpexConfig(cache.activeFacility?.id),
          edi835Batches: cache.edi835Batches || [],
          rcmPaymentBatches: cache.rcmPaymentBatches || [],
          rcmPatientBalances: cache.rcmPatientBalances || [],
          staffShifts: cache.staffShifts || [],
          staffCredentials: cache.staffCredentials || [],
          surgeonPrivileges: cache.surgeonPrivileges || [],
          auditLogs: cache.auditLogs || [],
          roomClosureEvents: cache.roomClosureEvents || [],
          hiddenSurgeons: Array.isArray(view.hiddenSurgeons) ? view.hiddenSurgeons : [],
          year: params.year ?? null,
          month: params.month ?? null
        });
      }
    };
    const toolTimeoutMs = /extract_sis|ledger_batch|capture_sis_tracker|check_sis_date_data|compare_sis_vs_asc_date|verify_surgical_cases_against_sis/i.test(String(toolName || ''))
      ? 180000
      : 28000;
    let toolTimer = null;
    let result;
    try {
      result = await Promise.race([
        executeAssistantControlTool(
          toolName,
          args,
          enhancedBridge,
          {
            userRole: userRoleRef.current || authUserRef.current?.role || 'viewer',
            userId: authUserRef.current?.id || null,
            facilityId: appViewStateRef.current?.facilityId || null,
            facilities: facilitiesRef.current
          }
        ),
        new Promise((_, reject) => {
          toolTimer = setTimeout(() => reject(new Error(`Tool "${toolName}" timed out after ${Math.round(toolTimeoutMs / 1000)}s`)), toolTimeoutMs);
        })
      ]);
    } catch (toolErr) {
      result = {
        ok: false,
        summary: `Tool "${toolName}" did not finish in time: ${deidentifyTextForAI(toolErr?.message || 'Timeout')}`,
        data: null,
        actionBadge: 'Tool Timeout'
      };
    } finally {
      if (toolTimer) clearTimeout(toolTimer);
      activeAckCountRef.current = Math.max(0, activeAckCountRef.current - 1);
      if (activeAckCountRef.current === 0) {
        setActiveCommandAck(null);
      }
      if (liveLoopActiveRef.current && liveSessionRef.current) {
        setLiveStatus(isLiveMutedRef.current ? 'Paused (Muted)' : '🟢 Live Connected — Speak anytime');
      }
    }

    if (result?.actionBadge) {
      const badgeEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: result.actionBadge,
        ok: Boolean(result.ok),
        toolName
      };
      if (Array.isArray(turnActionsRef.current)) {
        turnActionsRef.current.push(badgeEntry);
      }
      setRecentLiveActions((prev) => [...prev.slice(-2), badgeEntry]);
    }

    if (result?.proposal?.id) {
      setPendingProposals((prev) => {
        if (prev.some((p) => p.id === result.proposal.id)) return prev;
        return [result.proposal, ...prev].slice(0, 5);
      });
    }

    if (result?.emailDraft?.id) {
      setPendingEmailDrafts((prev) => {
        if (prev.some((d) => d.id === result.emailDraft.id)) return prev;
        return [result.emailDraft, ...prev].slice(0, 3);
      });
    }

    if (toolName === 'save_assistant_memory' || toolName === 'manage_assistant_memory') {
      refreshMemories();
    }

    const { _visionImage, ...safeResultForDebug } = result && typeof result === 'object' ? result : {};

    if (typeof window !== 'undefined') {
      window.__assistantShaLastToolResult = safeResultForDebug;
    }

    return {
      ok: Boolean(safeResultForDebug?.ok),
      summary: safeResultForDebug?.summary || '',
      data: safeResultForDebug?.data ?? null,
      ...(safeResultForDebug?.actionBadge ? { actionBadge: safeResultForDebug.actionBadge } : {}),
      ...(_visionImage ? { _visionImage } : {})
    };
  }, [refreshMemories]);

  const buildLiveAppVisionBlock = useCallback(() => {
    const view = appViewStateRef.current || {};
    const snapshot = getDomScreenSnapshot();
    let snapshotText = 'Unavailable';
    if (snapshot) {
      const rawSnap = JSON.stringify(snapshot);
      snapshotText = rawSnap.length > 3000 ? `${rawSnap.slice(0, 3000)}…` : rawSnap;
    }
    const recentErrors = getRecentRuntimeDiagnostics(5);
    const errorsText = recentErrors.length > 0
      ? JSON.stringify(recentErrors)
      : '0 recent runtime errors';

    return [
      `--- LIVE APP SCREEN VISION (ZERO-PHI) ---`,
      `Active Page: ${view.activeTab || 'unknown'} | Breadcrumb: ${view.breadcrumb || view.activeTab || 'unknown'}`,
      `Facility: ${view.facilityName || 'Active Surgery Center'} | Timeframe: ${view.timeFilter || 'Month'} (${view.periodLabel || 'Current Period'})`,
      `Selected Surgeon: ${view.selectedSurgeon || 'None'} | Hidden Surgeons: ${Array.isArray(view.hiddenSurgeons) && view.hiddenSurgeons.length > 0 ? view.hiddenSurgeons.join(', ') : 'None'} | Theme: ${view.theme || 'light'} | Clean Mode: ${view.cleanMode ? 'ON' : 'OFF'} | Role: ${view.userRole || userRoleRef.current || 'viewer'}`,
      `Visible Screen Snapshot: ${snapshotText}`,
      `Recent Runtime Errors: ${errorsText}`,
      `FORM OF ADDRESS RULE (MANDATORY): NEVER call the user "boss". ${resolveUserHonorific(authUserRef.current) ? `Address the logged-in user respectfully as "${resolveUserHonorific(authUserRef.current)}".` : 'Because no gender/salutation is specified on the logged-in profile, do NOT guess gender and do NOT say "boss"; address the user politely and neutrally.'}\n` +
      `COMMAND ACKNOWLEDGMENT RULE (MANDATORY): Whenever the user gives you ANY command or asks you to perform ANY action/tool call (navigate, filter, hide surgeon, click KPI card, SIS extract, optimization plan, whole-system analysis, memory save, etc.), ALWAYS start by saying: "Okay${resolveUserHonorific(authUserRef.current) ? ` ${resolveUserHonorific(authUserRef.current)}` : ''}, I am working on it! This should take about <ETA>." Use honest ETA ranges: 1–3 seconds for UI/filter/KPI/memory commands, 2–4 seconds for optimization plans, 3–6 seconds for whole-system AI analysis, 5–15 seconds for single-date SIS/visual/click actions, 20–45 seconds for a week of SIS data, 1–2 minutes for a full month of SIS schedule/blocks, and 1–3 minutes for SIS case ledger batches. Never spawn extra duplicate audio; state this once naturally before/as you run the task.\n` +
      `APP CONTROL CAPABILITIES: You have live app vision, persistent Zero-PHI memory, AND direct control tools (navigate_to_page, set_timeframe_filter, switch_facility, open_surgeon_profile, close_surgeon_profile, manage_hidden_surgeons, inspect_kpi_card, get_optimization_recommendations, analyze_entire_system, answer_domain_question, set_ui_preferences, trigger_app_action, get_current_screen_state, diagnose_and_propose_fix, open_sis_portal_for_date, check_sis_date_data, compare_sis_vs_asc_date, capture_sis_tracker, extract_sis_block_schedule, extract_sis_case_ledgers, get_sis_extraction_status, verify_surgical_cases_against_sis, inspect_sis_screen_visual, click_sis_safe_element, save_assistant_memory, manage_assistant_memory). For ANY specific operational, financial, growth, target, readiness, scheduling, cancellation, non-block, turnover, duration prediction, capacity expansion, surgeon scorecard, credentialing, workforce, P&L, case-mix, cost, cash flow, break-even, 5-year forecast (2027-2031), what-if scenario (53%/60%/65%/72% util, $9.5M target, -20% vol, -10% rev, +10% implant cost), debt/DCF valuation, pre-billing, 837/835, denials, AR, leakage, payer contract, CPT economics, implant/vendor, clinical quality (with honest CMS ASCQR caveats), data quality/SIS, reporting, or governance question, call answer_domain_question with the user's question (and ALWAYS disclose any missing external feed caveat honestly). Whenever the user asks for a whole-system AI analysis, full audit, overall facility health check, cross-module diagnosis, or in-depth analysis of any specific module, ALWAYS call analyze_entire_system (optionally passing moduleId, year, month) and report the overall health score, all 7 domain scores, top root causes, quantified upside, prioritized playbooks, and data blind spots (never expose patient identifiers). Whenever the user asks for optimization ideas, how to improve OR utilization, how to increase revenue or margin, reduce turnover waste, rightsize surgeon blocks, or recover revenue leakage, ALWAYS call get_optimization_recommendations (focus="all" | "or_utilization" | "revenue" | "blocks" | "turnover") and present the ranked, dollar-backed actions returned (never invent numbers and never expose patient identifiers). Whenever the user asks to click/open/inspect a KPI card or read/explain the values inside a calculation modal (including an already-open modal), ALWAYS call inspect_kpi_card (e.g., action="click_and_read", cardQuery="OR Utilization" or action="read_open_modal") and read back the exact headline value, formula, step-by-step math, and breakdown rows returned. Whenever the user asks to hide/exclude/unhide/show any surgeon(s), ALWAYS call manage_hidden_surgeons (non-destructive live filter) and clearly report: (1) hidden surgeon(s), (2) block time hours used & unused (and total allocated block hours), (3) total surgery time (in-room + turnover hrs), and (4) total revenue and average revenue per surgery. For SIS Block Schedule requests (day, week, or full month), ALWAYS call extract_sis_block_schedule — it reads surgeon block names, OR rooms, and exact start/end times, matches surnames to ASC surgeons, stages them locally, and opens Block Calendar for 1-click loading. Follow your saved SIS Surgery Extraction Playbooks (Coding/Op Note, Case Details, Inventory Implants/Supplies/Medications, Patient Ledger Financials, Block Schedule Sync, and SIS Navigation Rule: ALWAYS open Schedule Grid for Surgical Cases and ALWAYS open Block Schedule for Block Schedule — never mix them up) whenever asked to extract or verify surgery/block data. When the user teaches you a new workflow or rule, persist it with save_assistant_memory (Zero-PHI only). Use the Zero-PHI visual loop to see, click, and extract from SIS: call inspect_sis_screen_visual (optionally extractVisibleData=true to extract the visible Schedule Grid, Block Schedule, open Case Details popup, or all visible Inventory/tracker tables locally) to receive a locally PHI-redacted layout screenshot + numbered safe controls [refId] (Schedule Grid sidebar link, Previous/Next Day arrows, Zero-PHI "Surgery Card #N (OR Room, Time)" slots, Coding/sub-tabs, Open Facesheet, and sidebar trackers), then call click_sis_safe_element(refId, labelHint) to click Schedule Grid, step dates, click a Surgery Card to open Case Details, or click Coding/Inventory tabs & auto-extract locally into ASC Staging Preview. Write/destructive/logout controls are hard-blocked. Call verify_surgical_cases_against_sis whenever the user asks to verify whether Surgical Cases data is correct, accurate, complete, or matches SIS — report (1) verdict & sourceCoverage, (2) missing-in-ASC / missing-in-SIS case slots, (3) exact field-by-field mismatches (OR room, duration, CPT, payer, billed/paid amounts), and (4) which domainsNotExtractedYet still need Case Ledgers or SIS trackers. Never transmit or request PHI, never fabricate actions—only report what the tool actually returned.`
    ].join('\n');
  }, []);

  const handleCopyProposalBrief = useCallback(async (proposal) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(proposal.markdownBrief || proposal.issueSummary || '');
      }
      setProposalFeedback((prev) => ({ ...prev, [proposal.id]: { type: 'copied', text: 'Brief copied to clipboard' } }));
    } catch {
      setProposalFeedback((prev) => ({ ...prev, [proposal.id]: { type: 'error', text: 'Clipboard unavailable' } }));
    }
  }, []);

  const handleQueueDevFix = useCallback(async (proposal) => {
    setProposalFeedback((prev) => ({ ...prev, [proposal.id]: { type: 'working', text: 'Queueing dev ticket...' } }));
    const res = await submitFixProposalToDevBridge(proposal);
    if (res?.ok) {
      setProposalFeedback((prev) => ({ ...prev, [proposal.id]: { type: 'queued', text: `Queued (${res.id})` } }));
    } else {
      setProposalFeedback((prev) => ({ ...prev, [proposal.id]: { type: 'error', text: res?.reason || 'Queue failed' } }));
    }
  }, []);

  const handleDismissProposal = useCallback((proposalId) => {
    setPendingProposals((prev) => prev.filter((p) => p.id !== proposalId));
    setProposalFeedback((prev) => {
      if (!(proposalId in prev)) return prev;
      const next = { ...prev };
      delete next[proposalId];
      return next;
    });
  }, []);

  const handleVoiceChange = (e) => {
    const nextVoice = e.target.value;
    selectedVoiceRef.current = nextVoice;
    setSelectedVoice(nextVoice);
    try {
      localStorage.setItem('asc_assistant_sha_voice', nextVoice);
    } catch { /* ignore */ }
    if (liveSessionRef.current && liveLoopActiveRef.current) {
      startLiveVoice({ voiceOverride: nextVoice });
    }
  };

  const handleSpeedChange = (e) => {
    const nextSpeed = normalizeSpeechSpeed(e.target.value);
    speechSpeedRef.current = nextSpeed;
    setSpeechSpeed(nextSpeed);
    try {
      localStorage.setItem('asc_assistant_sha_voice_speed', String(nextSpeed));
    } catch { /* ignore */ }
    if (audioElRef.current && !audioElRef.current.paused) {
      try {
        audioElRef.current.preservesPitch = true;
        audioElRef.current.playbackRate = nextSpeed;
      } catch { /* ignore */ }
    }
    if (liveSessionRef.current && liveLoopActiveRef.current) {
      startLiveVoice({ speedOverride: nextSpeed });
    }
  };

  const updateEmailDraftField = useCallback((id, field, value) => {
    setPendingEmailDrafts((prev) => prev.map((d) => {
      if (d.id !== id) return d;
      const next = { ...d, [field]: value };
      const rebuilt = buildMailtoUrl({
        to: next.to,
        subject: next.subject,
        body: next.body
      });
      return {
        ...next,
        mailtoUrl: rebuilt.url,
        mailtoTruncated: rebuilt.truncated,
        markdownBrief: `To: ${next.to || '(unspecified)'}\nSubject: ${next.subject}\n\n${next.body}`
      };
    }));
  }, []);

  const handleSendEmailDraft = useCallback(async (draft) => {
    setEmailDraftFeedback((prev) => ({ ...prev, [draft.id]: { type: 'working', text: 'Sending...' } }));
    const res = await sendAssistantEmail(draft, { facilityId: appViewStateRef.current?.facilityId || null });
    if (res.ok) {
      setEmailDraftFeedback((prev) => ({
        ...prev,
        [draft.id]: { type: 'sent', text: `Sent successfully (ID: ${res.messageId}).` }
      }));
      return;
    }
    setEmailDraftFeedback((prev) => ({
      ...prev,
      [draft.id]: {
        type: res.mode === 'not_configured' ? 'warn' : 'error',
        text: res.reason || 'Could not send email.'
      }
    }));
  }, []);

  const handleCopyEmailBrief = useCallback(async (draft) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(draft.markdownBrief || draft.body || '');
      }
      setEmailDraftFeedback((prev) => ({ ...prev, [draft.id]: { type: 'copied', text: 'Email brief copied!' } }));
    } catch {
      setEmailDraftFeedback((prev) => ({ ...prev, [draft.id]: { type: 'error', text: 'Clipboard unavailable.' } }));
    }
  }, []);

  const handleDismissEmailDraft = useCallback((id) => {
    setPendingEmailDrafts((prev) => prev.filter((d) => d.id !== id));
    setEmailDraftFeedback((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const setSoundPreference = useCallback((nextValue) => {
    const resolved = Boolean(nextValue);
    isSoundOnRef.current = resolved;
    setIsSoundOn(resolved);
    try {
      localStorage.setItem('asc_assistant_sha_sound', String(resolved));
    } catch { /* ignore */ }
  }, []);

  const refreshDatabaseContext = useCallback(async (force = false) => {
    const activeFacility = db.getActiveFacility?.() || null;
    const facId = activeFacility?.id || null;
    const CACHE_TTL_MS = 5 * 60 * 1000;

    const safeGetClaims = () => {
      if (typeof db.getClaims !== 'function') return Promise.resolve([]);
      return Promise.resolve(db.getClaims(facId)).catch((err) => {
        if (err?.code === '42P01' || String(err?.message || '').includes('42P01')) {
          return [];
        }
        return [];
      });
    };

    const runFetch = async () => {
      const [
        data,
        surgs,
        pats,
        cpts,
        surgies,
        orBlocks,
        blockDefs,
        staffingWin,
        extraCosts,
        payersList,
        roomsList,
        staffList,
        claimsList,
        edi835Batches,
        rcmPaymentBatches,
        rcmPatientBalances,
        staffShifts,
        staffCredentials,
        surgeonPrivileges,
        auditLogs,
        roomClosureEvents
      ] = await Promise.all([
        db.getSettings(facId).catch(() => null),
        db.getSurgeons(facId).catch(() => []),
        db.getPatients(facId).catch(() => []),
        db.getCPTCodes(facId, { includeTerminated: true }).catch(() => []),
        db.getSurgeries(facId).catch(() => []),
        db.getORBlockSchedule(facId).catch(() => []),
        db.getORBlockDefinitions ? db.getORBlockDefinitions(facId).catch(() => []) : Promise.resolve([]),
        db.getRoomStaffingWindows ? db.getRoomStaffingWindows(facId).catch(() => []) : Promise.resolve([]),
        db.getOTExtraCosts(facId).catch(() => []),
        db.getPayers(facId).catch(() => []),
        db.getOperatingRooms(facId).catch(() => []),
        db.getStaff(facId).catch(() => []),
        safeGetClaims(),
        db.getEdi835Batches ? db.getEdi835Batches(facId).catch(() => []) : Promise.resolve([]),
        db.getRcmPaymentBatches ? db.getRcmPaymentBatches(facId).catch(() => []) : Promise.resolve([]),
        db.getRcmPatientBalances ? db.getRcmPatientBalances(facId).catch(() => []) : Promise.resolve([]),
        db.getStaffShifts ? db.getStaffShifts(facId).catch(() => []) : Promise.resolve([]),
        db.getStaffCredentials ? db.getStaffCredentials(null, facId).catch(() => []) : Promise.resolve([]),
        db.getFacilitySurgeonPrivileges ? db.getFacilitySurgeonPrivileges(facId).catch(() => []) : Promise.resolve([]),
        db.getAuditLogs ? db.getAuditLogs(facId, { limit: 100 }).catch(() => []) : Promise.resolve([]),
        db.getRoomClosureEvents ? db.getRoomClosureEvents(facId).catch(() => []) : Promise.resolve([])
      ]);

      setSurgeons(surgs);
      setPatients(pats);
      setCptCodes(cpts);
      setSurgeries(surgies);
      setOrBlockSchedule(orBlocks);
      setOrBlockDefinitions(blockDefs);
      setRoomStaffingWindows(staffingWin);
      setOtExtraCosts(extraCosts);
      setPayers(payersList);
      setOperatingRooms(roomsList);
      setStaff(staffList);
      setClaims(claimsList);

      const bundle = {
        surgs,
        pats,
        cpts,
        surgies,
        orBlocks,
        orBlockDefinitions: blockDefs,
        roomStaffingWindows: staffingWin,
        extraCosts,
        payersList,
        roomsList,
        staffList,
        claimsList,
        edi835Batches: Array.isArray(edi835Batches) ? edi835Batches : [],
        rcmPaymentBatches: Array.isArray(rcmPaymentBatches) ? rcmPaymentBatches : [],
        rcmPatientBalances: Array.isArray(rcmPatientBalances) ? rcmPatientBalances : [],
        staffShifts: Array.isArray(staffShifts) ? staffShifts : [],
        staffCredentials: Array.isArray(staffCredentials) ? staffCredentials : [],
        surgeonPrivileges: Array.isArray(surgeonPrivileges) ? surgeonPrivileges : [],
        auditLogs: Array.isArray(auditLogs) ? auditLogs : [],
        roomClosureEvents: Array.isArray(roomClosureEvents) ? roomClosureEvents : [],
        activeFacility,
        settingsData: data
      };
      dbCacheRef.current = bundle;
      dbCacheAtRef.current = Date.now();
      dbCacheFacRef.current = facId;
      try {
        const view = appViewStateRef.current || {};
        const briefing = buildProactiveBriefing({
          surgeries: surgies,
          surgeonsList: surgs,
          operatingRooms: roomsList,
          orBlockSchedule: orBlocks,
          blockDefinitions: blockDefs,
          roomStaffingWindows: staffingWin,
          edi835Batches: bundle.edi835Batches,
          rcmPaymentBatches: bundle.rcmPaymentBatches,
          rcmPatientBalances: bundle.rcmPatientBalances,
          staffCredentials: bundle.staffCredentials,
          surgeonPrivileges: bundle.surgeonPrivileges,
          facilityOpexConfig: loadFacilityOpexConfig(activeFacility?.id),
          activeFacility,
          activeTab: view.activeTab || 'dashboard',
          periodLabel: view.periodLabel || '',
          hiddenSurgeons: Array.isArray(view.hiddenSurgeons) ? view.hiddenSurgeons : [],
          honorific: resolveUserHonorific(authUserRef.current)
        });
        bundle.proactiveBriefing = briefing;
        setProactiveBriefing(briefing);
        if (!hasUpgradedGreetingRef.current && briefing?.greetingText) {
          hasUpgradedGreetingRef.current = true;
          setMessages((prev) => (
            prev.length === 1 && prev[0]?.id === 1 && prev[0]?.type === 'bot'
              ? [{ ...prev[0], text: briefing.greetingText }]
              : prev
          ));
        }
      } catch (err) {
        console.debug('Proactive briefing notice:', err?.message || err);
      }
      return bundle;
    };

    const startSharedFetch = () => {
      if (refreshInFlightRef.current?.facId === facId) {
        return refreshInFlightRef.current.promise;
      }
      const p = runFetch().finally(() => {
        if (refreshInFlightRef.current?.promise === p) {
          refreshInFlightRef.current = null;
        }
      });
      refreshInFlightRef.current = { facId, promise: p };
      return p;
    };

    // Stale-while-revalidate: return cached bundle immediately if available for this facility
    if (!force && dbCacheRef.current && dbCacheFacRef.current === facId) {
      if (Date.now() - dbCacheAtRef.current >= CACHE_TTL_MS) {
        void startSharedFetch().catch((err) => {
          console.debug('Background DB context refresh notice:', err?.message || err);
        });
      }
      return dbCacheRef.current;
    }

    const fallbackBundle = {
      surgs: [],
      pats: [],
      cpts: [],
      surgies: [],
      orBlocks: [],
      orBlockDefinitions: [],
      roomStaffingWindows: [],
      extraCosts: [],
      payersList: [],
      roomsList: [],
      staffList: [],
      claimsList: [],
      edi835Batches: [],
      rcmPaymentBatches: [],
      rcmPatientBalances: [],
      staffShifts: [],
      staffCredentials: [],
      surgeonPrivileges: [],
      auditLogs: [],
      proactiveBriefing: null,
      activeFacility,
      settingsData: null
    };

    try {
      let timeoutId;
      const timedOut = new Promise((resolve) => {
        timeoutId = setTimeout(() => resolve(fallbackBundle), 3500);
      });
      const result = await Promise.race([startSharedFetch(), timedOut]);
      clearTimeout(timeoutId);
      return result;
    } catch (err) {
      console.error('Failed to load real-time data for Chatbot:', err);
      return fallbackBundle;
    }
  }, []);

  useEffect(() => {
    refreshDatabaseContextRef.current = refreshDatabaseContext;
  }, [refreshDatabaseContext]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onSisCasesStaged = () => {
      dbCacheRef.current = null;
      dbCacheAtRef.current = 0;
    };
    const onSisCommitComplete = () => {
      dbCacheRef.current = null;
      dbCacheAtRef.current = 0;
      void refreshDatabaseContext(true).catch(() => {});
    };
    window.addEventListener('asc_sis_cases_staged', onSisCasesStaged);
    window.addEventListener('asc_sis_commit_complete', onSisCommitComplete);
    return () => {
      window.removeEventListener('asc_sis_cases_staged', onSisCasesStaged);
      window.removeEventListener('asc_sis_commit_complete', onSisCommitComplete);
    };
  }, [refreshDatabaseContext]);

  useEffect(() => {
    const onAskEvent = (event) => {
      const q = String(event?.detail?.question || '').trim();
      const shouldAutoSend = Boolean(event?.detail?.autoSend);
      if (!q) return;
      setActiveTab('text');
      setInput(q);
      if (shouldAutoSend) {
        setTimeout(() => {
          const submitBtn = document.querySelector('.chatbot-input-area button[type="submit"]');
          if (submitBtn && !submitBtn.disabled) submitBtn.click();
        }, 120);
      }
    };
    window.addEventListener('asc_assistant_ask', onAskEvent);
    return () => window.removeEventListener('asc_assistant_ask', onAskEvent);
  }, []);

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        refreshDatabaseContext();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isOpen, refreshDatabaseContext]);

  const clearSpeechTimers = useCallback(() => {
    if (speechStartTimerRef.current) {
      clearTimeout(speechStartTimerRef.current);
      speechStartTimerRef.current = null;
    }
    if (speechKeepAliveRef.current) {
      clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
    if (speechWatchdogRef.current) {
      clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speechGenerationRef.current += 1;
    clearSpeechTimers();
    if (ttsAbortRef.current) {
      try {
        ttsAbortRef.current.abort();
      } catch (err) {
        console.debug('TTS abort notice:', err);
      }
      ttsAbortRef.current = null;
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.onended = null;
        audioElRef.current.onerror = null;
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch (err) {
        console.debug('Audio stop notice:', err);
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {
        console.debug('Speech cancel notice:', err);
      }
      window.__assistantShaUtterances = [];
    }
    if (typeof window !== 'undefined' && window.__assistantShaAudio) {
      window.__assistantShaAudio = { ...window.__assistantShaAudio, playing: false };
    }
    clearAssistantHighlights();
    setSpeakingMessageId(null);
  }, [clearSpeechTimers]);

  // Must be called synchronously inside a user gesture so Chrome unlocks BOTH HTMLAudio and async TTS
  const unlockSpeechSynthesis = useCallback(() => {
    if (typeof window === 'undefined') return;
    // 1. Unlock HTMLAudioElement for studio-quality Gemini Neural TTS playback
    if (!audioUnlockedRef.current && typeof Audio !== 'undefined') {
      try {
        if (!audioElRef.current) {
          audioElRef.current = new Audio();
          audioElRef.current.preload = 'auto';
        }
        const el = audioElRef.current;
        el.src = SILENT_WAV_DATA_URI;
        el.muted = true;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            el.pause();
            el.muted = false;
            audioUnlockedRef.current = true;
          }).catch(() => {
            el.muted = false;
          });
        } else {
          el.muted = false;
          audioUnlockedRef.current = true;
        }
      } catch (err) {
        console.debug('Audio unlock notice:', err);
      }
    }
    // 2. Unlock browser SpeechSynthesis fallback
    if ('speechSynthesis' in window) {
      const synth = window.speechSynthesis;
      try {
        synth.resume();
        synth.getVoices();
        if (!speechUnlockedRef.current && !synth.speaking && !synth.pending) {
          const primer = new SpeechSynthesisUtterance(' ');
          primer.volume = 0;
          primer.rate = 10;
          primer.onend = () => { speechUnlockedRef.current = true; };
          primer.onerror = () => { speechUnlockedRef.current = true; };
          synth.speak(primer);
          speechUnlockedRef.current = true;
        }
      } catch (err) {
        console.debug('Speech unlock notice:', err);
      }
    }
  }, []);

  const clearLiveRestartTimer = useCallback(() => {
    if (liveRestartTimerRef.current) {
      clearTimeout(liveRestartTimerRef.current);
      liveRestartTimerRef.current = null;
    }
  }, []);

  const abortActiveLiveRecognition = useCallback(() => {
    const rec = liveRecognitionRef.current;
    if (!rec) return;
    liveRecognitionRef.current = null;
    try {
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      if (typeof rec.abort === 'function') {
        rec.abort();
      } else if (typeof rec.stop === 'function') {
        rec.stop();
      }
    } catch (err) {
      console.debug('Recognition abort notice:', err);
    }
  }, []);

  const claimExclusiveAudio = useCallback(() => {
    const tabId = tabAudioIdRef.current;
    if (!tabId) return;
    try {
      audioLockChannelRef.current?.postMessage({
        type: 'CLAIM_AUDIO',
        tabId
      });
    } catch { /* ignore */ }
    try {
      localStorage.setItem(
        'asc_assistant_sha_audio_claim',
        JSON.stringify({ tabId, ts: Date.now() })
      );
    } catch { /* ignore */ }
  }, []);

  // Preload TTS voices & coordinate cross-tab exclusive audio + cleanup on unmount
  useEffect(() => {
    const ttsCache = ttsCacheRef.current;
    if (!tabAudioIdRef.current) {
      tabAudioIdRef.current = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      const handleVoicesChanged = () => {
        try { window.speechSynthesis.getVoices(); } catch { /* ignore */ }
      };
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = handleVoicesChanged;
      }
    }

    const yieldAudioToOtherTab = (otherTabId) => {
      if (!otherTabId || otherTabId === tabAudioIdRef.current) return;
      if (typeof stopLiveVoiceRef.current === 'function') {
        stopLiveVoiceRef.current();
      } else {
        stopSpeaking();
      }
    };

    let channel = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel('asc_assistant_sha_audio_lock');
        audioLockChannelRef.current = channel;
        channel.onmessage = (event) => {
          const msg = event?.data;
          if (msg?.type === 'CLAIM_AUDIO' && msg.tabId) {
            yieldAudioToOtherTab(msg.tabId);
          }
        };
      } catch { /* ignore */ }
    }

    const onStorageAudioClaim = (event) => {
      if (event.key !== 'asc_assistant_sha_audio_claim' || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue);
        yieldAudioToOtherTab(parsed?.tabId);
      } catch { /* ignore */ }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorageAudioClaim);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorageAudioClaim);
      }
      if (channel) {
        try { channel.close(); } catch { /* ignore */ }
        if (audioLockChannelRef.current === channel) {
          audioLockChannelRef.current = null;
        }
      }
      liveLoopActiveRef.current = false;
      liveBusyRef.current = false;
      liveSessionIdRef.current += 1;
      clearLiveRestartTimer();
      abortActiveLiveRecognition();
      if (liveSessionRef.current) {
        try { liveSessionRef.current.close(); } catch { /* ignore */ }
        liveSessionRef.current = null;
      }
      stopSpeaking();
      ttsCache.forEach((entry) => {
        try {
          if (entry?.url && typeof URL !== 'undefined') URL.revokeObjectURL(entry.url);
        } catch { /* ignore */ }
      });
      ttsCache.clear();
    };
  }, [abortActiveLiveRecognition, clearLiveRestartTimer, stopSpeaking]);

  // Natural Browser SpeechSynthesis fallback (prefers Natural/Google voices over legacy SAPI)
  const speakWithBrowserFallback = useCallback((cleanedText, activeLang, gen, finish) => {
    const synthAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window;
    if (!synthAvailable) {
      finish();
      return;
    }

    const chunks = chunkTextForSpeech(cleanedText, 190);
    if (chunks.length === 0) {
      finish();
      return;
    }

    const synth = window.speechSynthesis;
    window.__assistantShaUtterances = [];

    const speakChunk = (index) => {
      if (gen !== speechGenerationRef.current) return;
      if (index >= chunks.length) {
        finish();
        return;
      }

      const chunk = chunks[index];
      const utterance = new SpeechSynthesisUtterance(chunk);
      const voices = synth.getVoices();
      const bestVoice = selectBestSpeechVoice(voices, activeLang);

      if (bestVoice) {
        utterance.voice = bestVoice;
        // CRITICAL: Must sync utterance.lang with voice.lang, otherwise Chrome silences audio!
        utterance.lang = bestVoice.lang;
      } else {
        utterance.lang = activeLang;
      }

      const activeRate = normalizeSpeechSpeed(speechSpeedRef.current);
      utterance.volume = 1.0;
      utterance.rate = activeRate;
      utterance.pitch = 1.0;

      // Retain strong reference so Chrome GC cannot interrupt playback
      window.__assistantShaUtterances = [utterance];
      window.__assistantShaAudio = {
        engine: 'browser-speech-synthesis',
        voiceName: bestVoice?.name || activeLang,
        lang: utterance.lang,
        playing: true
      };

      let chunkSettled = false;
      const advance = () => {
        if (chunkSettled || gen !== speechGenerationRef.current) return;
        chunkSettled = true;
        if (speechWatchdogRef.current) {
          clearTimeout(speechWatchdogRef.current);
          speechWatchdogRef.current = null;
        }
        speakChunk(index + 1);
      };

      utterance.onend = advance;
      utterance.onerror = (e) => {
        const errCode = e?.error || '';
        console.warn('Speech synthesis notice:', errCode || e);
        if (errCode === 'canceled' || errCode === 'interrupted') {
          finish();
          return;
        }
        advance();
      };

      const watchdogMs = Math.max(12000, Math.round((chunk.length * 140) / Math.max(0.7, activeRate)));
      speechWatchdogRef.current = setTimeout(() => {
        console.warn('Speech synthesis watchdog advanced stalled chunk', index);
        advance();
      }, watchdogMs);

      try {
        synth.resume();
        synth.speak(utterance);
      } catch (err) {
        console.error('Speech playback error:', err);
        finish();
      }
    };

    // Wait briefly after cancel() to avoid Chrome's same-tick cancel/speak drop bug
    speechStartTimerRef.current = setTimeout(() => {
      if (gen !== speechGenerationRef.current) return;
      try {
        synth.resume();
      } catch (err) {
        console.debug('Speech resume notice:', err);
      }
      speechKeepAliveRef.current = setInterval(() => {
        if (gen !== speechGenerationRef.current) return;
        try {
          if (synth.speaking && synth.paused) {
            synth.resume();
          }
        } catch (err) {
          console.debug('Speech keep-alive notice:', err);
        }
      }, 5000);
      speakChunk(0);
    }, 60);
  }, []);

  // Primary Human Neural Voice Engine (Gemini Neural TTS -> Google/Natural browser fallback)
  const speakMessage = useCallback((text, targetLang, options = {}) => {
    const { onEnd, onStatus, forceSpeak = false, messageId = null } =
      typeof options === 'function' ? { onEnd: options } : (options || {});

    if (!forceSpeak && !isSoundOnRef.current) {
      if (onEnd) setTimeout(onEnd, 100);
      return false;
    }

    const cleanedText = sanitizeTextForSpeech(text);
    if (!cleanedText) {
      if (onEnd) setTimeout(onEnd, 100);
      return false;
    }

    claimExclusiveAudio();
    const prevOnEnd = pendingSpeechOnEndRef.current;
    pendingSpeechOnEndRef.current = null;
    stopSpeaking();
    if (typeof prevOnEnd === 'function') {
      try { prevOnEnd(); } catch { /* ignore */ }
    }
    const gen = speechGenerationRef.current;
    const activeLang = targetLang || selectedLangRef.current || 'en-US';
    const activeVoice = selectedVoiceRef.current || ASSISTANT_HUMAN_VOICES[0].id;
    setSpeakingMessageId(messageId);
    pendingSpeechOnEndRef.current = typeof onEnd === 'function' ? onEnd : null;

    const finish = () => {
      if (gen !== speechGenerationRef.current) return;
      clearSpeechTimers();
      pendingSpeechOnEndRef.current = null;
      window.__assistantShaUtterances = [];
      if (window.__assistantShaAudio) {
        window.__assistantShaAudio = { ...window.__assistantShaAudio, playing: false };
      }
      setSpeakingMessageId(null);
      if (onEnd) onEnd();
    };

    // Single-shot guard so browser speechSynthesis can NEVER fire twice for the same reply
    let fallbackTriggered = false;
    const triggerBrowserFallback = () => {
      if (fallbackTriggered || gen !== speechGenerationRef.current) return;
      fallbackTriggered = true;
      if (onStatus) onStatus('🔊 Speaking Reply...');
      speakWithBrowserFallback(cleanedText, activeLang, gen, finish);
    };

    const playAudioUrl = async (url, meta) => {
      if (gen !== speechGenerationRef.current) return false;
      if (!audioElRef.current) {
        audioElRef.current = new Audio();
      }
      const el = audioElRef.current;
      el.onended = null;
      el.onerror = null;
      const activeRate = normalizeSpeechSpeed(speechSpeedRef.current);
      el.muted = false;
      el.volume = 1.0;
      el.src = url;
      el.preservesPitch = true;
      el.playbackRate = activeRate;

      if (onStatus) onStatus('🔊 Speaking Reply...');
      window.__assistantShaAudio = {
        engine: 'gemini-neural-tts',
        model: meta.model,
        voiceName: meta.voiceName,
        mimeType: meta.mimeType || 'audio/wav',
        cached: Boolean(meta.cached),
        playing: true,
        error: null
      };

      el.onended = () => finish();
      el.onerror = (ev) => {
        console.warn('[Gemini Neural TTS] Audio playback error, falling back:', ev);
        if (window.__assistantShaAudio) {
          window.__assistantShaAudio = { ...window.__assistantShaAudio, playing: false, error: 'playback-error' };
        }
        triggerBrowserFallback();
      };

      const armPlaybackWatchdog = (ms) => {
        if (speechWatchdogRef.current) clearTimeout(speechWatchdogRef.current);
        speechWatchdogRef.current = setTimeout(() => {
          console.warn('[Gemini Neural TTS] Playback watchdog fired — recovering stalled audio element.');
          finish();
        }, ms);
      };
      el.onloadedmetadata = () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          armPlaybackWatchdog(Math.min(110000, Math.ceil((el.duration / Math.max(0.7, activeRate)) * 1000) + 4000));
        }
      };

      try {
        await el.play();
        el.playbackRate = activeRate;
        highlightTargetByQuery(cleanedText.slice(0, 220), { label: 'SHA Speaking' });
        armPlaybackWatchdog(Math.max(15000, Math.min(110000, Math.round((cleanedText.length * 140) / Math.max(0.7, activeRate)))));
        return true;
      } catch (playErr) {
        console.warn('[Gemini Neural TTS] play() rejected, falling back to browser TTS:', playErr?.message || playErr);
        if (window.__assistantShaAudio) {
          window.__assistantShaAudio = { ...window.__assistantShaAudio, playing: false, error: String(playErr?.message || playErr) };
        }
        return false;
      }
    };

    const cacheKey = `${activeVoice}::${activeLang}::${cleanedText.slice(0, 1200)}`;
    const cached = ttsCacheRef.current.get(cacheKey);

    if (cached?.url) {
      playAudioUrl(cached.url, { ...cached, cached: true }).then((ok) => {
        if (!ok) triggerBrowserFallback();
      });
      return true;
    }

    const abortController = new AbortController();
    ttsAbortRef.current = abortController;
    if (onStatus) onStatus('🎙️ Preparing human voice...');

    synthesizeHumanSpeech(cleanedText, {
      voiceName: activeVoice,
      languageCode: activeLang,
      signal: abortController.signal
    })
      .then(async (result) => {
        if (gen !== speechGenerationRef.current) return;
        if (ttsAbortRef.current === abortController) {
          ttsAbortRef.current = null;
        }
        if (!result?.bytes || typeof Blob === 'undefined' || typeof URL === 'undefined') {
          triggerBrowserFallback();
          return;
        }

        const blob = new Blob([result.bytes], { type: result.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);

        // Cache recent synthesized clips for instant replay
        const cache = ttsCacheRef.current;
        if (cache.size >= MAX_TTS_CACHE_ENTRIES) {
          const oldestKey = cache.keys().next().value;
          const oldest = cache.get(oldestKey);
          cache.delete(oldestKey);
          if (oldest?.url && audioElRef.current?.src !== oldest.url) {
            try { URL.revokeObjectURL(oldest.url); } catch { /* ignore */ }
          }
        }
        cache.set(cacheKey, {
          url,
          model: result.model,
          voiceName: result.voiceName,
          mimeType: result.mimeType || 'audio/wav'
        });

        const ok = await playAudioUrl(url, {
          model: result.model,
          voiceName: result.voiceName,
          mimeType: result.mimeType || 'audio/wav',
          cached: false
        });
        if (!ok) triggerBrowserFallback();
      })
      .catch((err) => {
        if (gen !== speechGenerationRef.current) return;
        console.warn('[Gemini Neural TTS] Synthesis notice, using browser fallback:', err?.message || err);
        triggerBrowserFallback();
      });

    return true;
  }, [claimExclusiveAudio, clearSpeechTimers, speakWithBrowserFallback, stopSpeaking]);

  // Initialize Speech Recognition for Text Chat input
  useEffect(() => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = false;

      recognitionRef.current.onresult = (event) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (!finalTranscript && event.results.length > 0) {
           finalTranscript = event.results[event.results.length - 1][0].transcript;
        }

        if (finalTranscript) {
          setInput(finalTranscript);
        }
        setIsListening(false);
      };

      recognitionRef.current.onerror = (event) => {
        console.error('Speech recognition error in Text Chat', event.error);
        setIsListening(false);
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
      };
    }
  }, []);

  const toggleVoiceInput = () => {
    if (!recognitionRef.current) {
      alert("Voice recognition is not supported in this browser.");
      return;
    }

    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      recognitionRef.current.lang = selectedLang;
      recognitionRef.current.start();
      setIsListening(true);
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (activeTab === 'text') {
      scrollToBottom();
    }
  }, [messages, isOpen, activeTab]);

  const handleLanguageChange = (e) => {
    const newLang = e.target.value;
    selectedLangRef.current = newLang;
    setSelectedLang(newLang);
    localStorage.setItem('asc_ai_lang', newLang);
    if (liveSessionRef.current && liveLoopActiveRef.current) {
      startLiveVoice({ langOverride: newLang });
    } else if (liveLoopActiveRef.current && !isLiveMutedRef.current && !liveBusyRef.current) {
      clearLiveRestartTimer();
      abortActiveLiveRecognition();
      liveSessionIdRef.current += 1;
      startLiveListeningLoop();
    }
  };

  const prepareContextData = (userPrompt = '', customData = null, options = {}) => {
    const dataOnly = Boolean(options?.dataOnly);
    const rawSurgeons = customData?.surgs || surgeons;
    const rawSurgeries = customData?.surgies || surgeries;
    const rawBlockList = customData?.orBlocks || orBlockSchedule;
    const rawBlockDefsList = customData?.orBlockDefinitions || orBlockDefinitions;
    const activeHiddenNames = Array.isArray(appViewStateRef.current?.hiddenSurgeons)
      ? appViewStateRef.current.hiddenSurgeons
      : [];

    const sList = activeHiddenNames.length > 0
      ? rawSurgeons.filter((s) => !isSurgeonHidden(s, activeHiddenNames, rawSurgeons))
      : rawSurgeons;
    const pList = customData?.pats || patients;
    const cList = customData?.cpts || cptCodes;
    const surgList = activeHiddenNames.length > 0
      ? rawSurgeries.filter((s) => !isSurgeonHidden(s, activeHiddenNames, rawSurgeons))
      : rawSurgeries;
    const blockList = activeHiddenNames.length > 0
      ? rawBlockList.filter((b) => !isSurgeonHidden(b, activeHiddenNames, rawSurgeons))
      : rawBlockList;
    const blockDefsList = activeHiddenNames.length > 0
      ? rawBlockDefsList.filter((d) => !isSurgeonHidden(d, activeHiddenNames, rawSurgeons))
      : rawBlockDefsList;
    const staffingWinList = customData?.roomStaffingWindows || roomStaffingWindows;
    const extraList = customData?.extraCosts || otExtraCosts;
    const payersList = customData?.payersList || payers;
    const roomsList = customData?.roomsList || operatingRooms;
    const staffList = customData?.staffList || staff;
    const claimsList = customData?.claimsList || claims;
    const activeFacility = customData?.activeFacility || db.getActiveFacility?.() || null;
    const settingsData = customData?.settingsData || null;

    const MAX_CONTEXT_CHARS = 28000;
    const MAX_SURGERY_ROWS = 30;
    const fmtUsd = (val) => `$${Number(val || 0).toFixed(2)}`;

    const getSurgeonName = (s) => {
      if (!s) return 'Unknown';
      if (s.name && s.name !== 'undefined') return s.name;
      const full = `${s.firstname || ''} ${s.lastname || ''}`.trim();
      if (full) return `Dr. ${full.replace(/^Dr\.?\s*/i, '')}`;
      return s.doctor_name || s.surgeon_name || `Surgeon #${s.id || 'N/A'}`;
    };

    const getSurgeryCost = (s) => {
      const componentSum =
        Number(s.supplies_cost || 0) +
        Number(s.implants_cost || 0) +
        Number(s.medications_cost || 0) +
        Number(s.tray_cost || 0) +
        Number(s.actual_labor_cost || 0) +
        Number(s.actual_room_cost || 0);
      return componentSum > 0 ? componentSum : Number(s.cost || 0);
    };

    const getSurgeryReimbursement = (s) =>
      Number(s.expected_reimbursement ?? s.reimbursement ?? s.billed_amount ?? s.revenue ?? 0);

    const promptLower = String(userPrompt || '').toLowerCase();
    const stopWords = new Set([
      'the', 'and', 'for', 'are', 'with', 'from', 'this', 'that', 'what', 'when',
      'where', 'which', 'who', 'how', 'can', 'you', 'show', 'tell', 'give', 'list',
      'all', 'any', 'have', 'has', 'was', 'were', 'did', 'does', 'our', 'about'
    ]);
    const queryTokens = promptLower
      .split(/[^a-z0-9-]+/)
      .map((tok) => tok.trim())
      .filter((tok) => tok.length >= 2 && !stopWords.has(tok));

    const selectedLangObj = SUPPORTED_LANGUAGES.find(l => l.code === selectedLang) || SUPPORTED_LANGUAGES[0];
    const contextParts = [];

    const facilityLabel = activeFacility?.name || settingsData?.hospital_name || settingsData?.facility_name || 'Active Surgery Center';
    const facilityIdLabel = activeFacility?.id || 'Unassigned';

    // System Header with Strict Multilingual Guidance & Pronounceable Script Rules
    if (!dataOnly) {
      contextParts.push(
        `=== ASC MANAGER REAL-TIME DATABASE CONTEXT ===\n` +
        `Active Facility: ${facilityLabel} (ID: ${facilityIdLabel})\n` +
        `Current Date & Time: ${new Date().toLocaleString()}\n` +
        `You have real-time access to structured facility rollups and de-identified case records below.\n\n` +
        `CRITICAL LANGUAGE LOCK FOR SPEECH & TEXT (MANDATORY):\n` +
        `1. The user's selected language is: "${selectedLangObj.name}" (${selectedLang}).\n` +
        `2. ALWAYS respond ONLY in ${selectedLangObj.name} (${selectedLang}). Do NOT switch to Hindi, Devanagari, Hinglish, or any other language even if input contains mixed words, an accent, or transcription noise — only switch if the user explicitly asks you to switch languages (or changes the Language dropdown).\n` +
        `3. SPEECH PRONUNCIATION REQUIREMENT: Provide clear, natural conversational phrasing without unreadable symbols so standard US voice synthesizers can speak your answer aloud naturally.\n` +
        `4. Provide exact answers using only the verified ASC operational database below. Keep answers conversational, natural, and highly professional.\n\n` +
        `OR UTILIZATION EXPLANATION RULE:\n` +
        `Whenever the user asks about OR utilization, room utilization, OR usage, or OR capacity, ALWAYS explain it clearly with:\n` +
        `(a) How many ORs were used out of total configured ORs (naming which ORs were used and which were unused/closed) plus overall facility OR utilization % (turnover-inclusive and in-room only),\n` +
        `(b) Room-by-room breakdown for EACH OR showing exact hours used (in-room hrs + turnover hrs), staffed hours, active days, case count, and OR utilization %,\n` +
        `(c) Which surgeon block(s) are scheduled in each OR (surgeon name, block count, and scheduled hours),\n` +
        `(d) Total turnover time (hours and minutes), specifying how much was recorded in SIS vs calculated with the 25-minute default rule for missing SIS turnover, and calling out any consecutive cases/surgeons whose time gap in between was under 25 minutes (stating the exact minutes available in between), and\n` +
        `(e) Blocked OR Hours per surgeon (each surgeon's total blocked hours, block count, per-OR blocked hours split, used vs unused block hours) AND the Total Blocked Time across all surgeons (hours, minutes, and total block count).`
      );

      // Live App Screen Vision & Control Tools Block
      contextParts.push(buildLiveAppVisionBlock());

      // Deep Platform Knowledge Blueprint & Human Partner Persona
      contextParts.push(buildSystemKnowledgeBlueprint());
      contextParts.push(buildHumanPartnerPersonaBlock('text'));

      // Live Zero-PHI Proactive Heads-Up Briefing (reuse cached bundle briefing to avoid redundant CPU passes)
      const liveProactive = customData?.proactiveBriefing || buildProactiveBriefing({
        surgeries: rawSurgeries,
        surgeonsList: rawSurgeons,
        operatingRooms: roomsList,
        orBlockSchedule: rawBlockList,
        blockDefinitions: rawBlockDefsList,
        roomStaffingWindows: staffingWinList,
        edi835Batches: customData?.edi835Batches || [],
        rcmPaymentBatches: customData?.rcmPaymentBatches || [],
        rcmPatientBalances: customData?.rcmPatientBalances || [],
        staffCredentials: customData?.staffCredentials || [],
        surgeonPrivileges: customData?.surgeonPrivileges || [],
        facilityOpexConfig: loadFacilityOpexConfig(activeFacility?.id),
        activeFacility,
        activeTab: appViewStateRef.current?.activeTab || 'dashboard',
        periodLabel: appViewStateRef.current?.periodLabel || '',
        hiddenSurgeons: activeHiddenNames,
        honorific: resolveUserHonorific(authUserRef.current)
      });
      const proactiveBlock = formatProactiveContextBlock(liveProactive);
      if (proactiveBlock) {
        contextParts.push(proactiveBlock);
      }
    }

    // Active Hidden Surgeons Filter Summary (when user excluded one or more surgeons)
    if (activeHiddenNames.length > 0) {
      const scenario = computeHiddenSurgeonScenarioMetrics({
        surgeries: rawSurgeries,
        operatingRooms: roomsList,
        orBlockSchedule: rawBlockList,
        blockDefinitions: rawBlockDefsList,
        roomStaffingWindows: staffingWinList,
        surgeonsList: rawSurgeons,
        hiddenSurgeons: activeHiddenNames,
        periodLabel: appViewStateRef.current?.periodLabel || 'All Periods'
      });
      contextParts.push(
        `--- ACTIVE SURGEON EXCLUSION FILTER (HIDDEN: ${activeHiddenNames.join(', ')}) ---\n` +
        `Cases: ${scenario.activeCaseCount} active (${scenario.excludedCaseCount} excluded) | ` +
        `Block Time: ${scenario.blockTime.usedBlockHours.toFixed(2)}h used / ${scenario.blockTime.unusedBlockHours.toFixed(2)}h unused (${scenario.blockTime.allocatedBlockHours.toFixed(2)}h allocated, ${scenario.blockTime.blockUtilizationPct.toFixed(2)}%) | ` +
        `Surgery Time: ${scenario.surgeryTime.totalSurgeryHours.toFixed(2)}h in-room + ${scenario.surgeryTime.totalTurnoverHours.toFixed(2)}h turnover = ${scenario.surgeryTime.totalOccupiedOrHours.toFixed(2)}h total | ` +
        `Revenue: ${fmtUsd(scenario.revenue.totalExpectedRevenue)} expected (${fmtUsd(scenario.revenue.revenuePerSurgery)}/surgery) | Collected: ${fmtUsd(scenario.revenue.totalCollectedRevenue)} (${fmtUsd(scenario.revenue.collectedRevenuePerSurgery)}/surgery) | Margin: ${fmtUsd(scenario.revenue.totalContributionMargin)} (${fmtUsd(scenario.revenue.marginPerSurgery)}/surgery)`
      );
    }

    // Persistent Zero-PHI Procedural Memory & SIS Extraction Playbooks
    if (!dataOnly) {
      const memoryBlock = buildAssistantMemoryContextBlock(facilityIdLabel, { query: userPrompt, maxChars: 3000 });
      if (memoryBlock) {
        contextParts.push(memoryBlock);
      }
    }

    // Facility Resources: Operating Rooms, Staff Role Summary, Payer Directory
    if (roomsList && roomsList.length > 0) {
      const roomsText = roomsList.slice(0, 30).map((room, idx) => {
        const roomLabel = room.room_name || room.name || `OR ${room.room_number || idx + 1}`;
        const spec = room.specialty || room.room_type || 'Multi-Specialty';
        const status = room.is_active === false ? 'Inactive' : 'Active';
        return `- ${roomLabel} | Specialty: ${spec} | Status: ${status}`;
      }).join('\n');
      contextParts.push(`--- OPERATING ROOMS (${roomsList.length} Configured) ---\n${roomsText}`);
    }

    if (staffList && staffList.length > 0) {
      const roleCounts = new Map();
      let activeCount = 0;
      staffList.forEach((member) => {
        if (member.is_active !== false && String(member.status || 'Active').toLowerCase() !== 'inactive') {
          activeCount += 1;
        }
        const roleKey = member.role || member.credentials || 'Clinical Staff';
        roleCounts.set(roleKey, (roleCounts.get(roleKey) || 0) + 1);
      });
      const roleBreakdown = Array.from(roleCounts.entries())
        .map(([roleName, count]) => `${roleName}: ${count}`)
        .join(' | ');
      contextParts.push(
        `--- CLINICAL STAFF SUMMARY (Total: ${staffList.length} | Active: ${activeCount}) ---\n` +
        `Role/Credential Mix: ${roleBreakdown}`
      );
    }

    if (payersList && payersList.length > 0) {
      const payerDir = payersList.slice(0, 30).map((payer) => {
        const payerName = payer.trade_name || payer.name || payer.legal_name || 'Unknown Payer';
        const code = payer.payer_code ? ` (${payer.payer_code})` : '';
        const cat = payer.payer_category || payer.payer_type || 'Commercial';
        return `- ${payerName}${code} [${cat}]`;
      }).join('\n');
      contextParts.push(`--- PAYER MASTER DIRECTORY (${payersList.length} Active Payers) ---\n${payerDir}`);
    }

    // Structured Facility-Level Rollups & Per-OR Utilization Breakdown (via liveCaseLogAnalyticsService)
    if ((surgList && surgList.length > 0) || (roomsList && roomsList.length > 0) || (blockList && blockList.length > 0)) {
      try {
        let totalCostAll = 0;
        let totalExpectedReimbAll = 0;
        let totalInsPaidAll = 0;
        let totalInsPendingAll = 0;
        let totalPatPaidAll = 0;
        let totalPrepayAll = 0;
        let totalPatBalanceAll = 0;
        const statusCounts = new Map();

        surgList.forEach((s) => {
          const st = String(s.status || 'Scheduled').trim();
          statusCounts.set(st, (statusCounts.get(st) || 0) + 1);
          totalCostAll += getSurgeryCost(s);
          totalExpectedReimbAll += getSurgeryReimbursement(s);
          totalInsPaidAll += Number(s.insurance_paid || 0);
          totalInsPendingAll += Number(s.insurance_pending || 0);
          const patPrepay = Math.max(0, Number(s.patient_prepayment || 0));
          totalPrepayAll += patPrepay;
          totalPatPaidAll += Math.max(patPrepay, Number(s.patient_paid || 0));
          totalPatBalanceAll += Number(s.patient_balance || 0);
        });

        const statusSummary = Array.from(statusCounts.entries())
          .map(([st, cnt]) => `${st}: ${cnt}`)
          .join(' | ');

        const pnlBundle = buildLiveManagementPnlAndCash(surgList, sList, roomsList, {}, activeFacility);
        const orUtil = buildLiveOrAndBlockUtilization({
          surgeries: surgList,
          operatingRooms: roomsList,
          orBlockSchedule: blockList,
          blockDefinitions: blockDefsList,
          roomStaffingWindows: staffingWinList,
          surgeonsList: sList
        });
        const payerMetrics = buildLivePayerMetrics(surgList, payersList, [], cList);
        const cptIntel = buildLiveCptIntelligence(surgList, cList, sList, payersList);

        const cap = orUtil?.facilityCapacitySummary || {};
        const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const monthlyDetailsMap = new Map();
        surgList.forEach((s) => {
          const ds = String(s?.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}/.test(ds)) return;
          const ym = ds.slice(0, 7);
          const st = String(s?.status || '').toLowerCase();
          const isCancelled = st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at) || Boolean(s?.deleted_at);
          if (!monthlyDetailsMap.has(ym)) {
            monthlyDetailsMap.set(ym, { cancelled: 0, insPaid: 0, patPaid: 0, insPend: 0, patBal: 0, rooms: new Set() });
          }
          const b = monthlyDetailsMap.get(ym);
          if (isCancelled) {
            b.cancelled += 1;
            return;
          }
          b.insPaid += Number(s?.insurance_paid || 0) || 0;
          b.patPaid += Number(s?.patient_paid || 0) || 0;
          b.insPend += Number(s?.insurance_pending || 0) || 0;
          b.patBal += Number(s?.patient_balance || 0) || 0;
          const rm = s?.or_room || s?.or || s?.operating_rooms?.room_name;
          if (rm) b.rooms.add(`${ds}|${String(rm).trim().toLowerCase()}`);
        });

        const allPeriods = pnlBundle?.pnlPeriods || [];
        const periodByKey = new Map(allPeriods.map((p) => [String(p.monthKey || ''), p]));
        const allMonthKeysSet = new Set(periodByKey.keys());
        (blockList || []).forEach((b) => {
          const bd = String(b?.date || '').slice(0, 7);
          if (/^\d{4}-\d{2}$/.test(bd)) allMonthKeysSet.add(bd);
        });
        const allMonthKeys = Array.from(allMonthKeysSet).filter(Boolean).sort();

        // Determine focused month: explicit prompt mention -> active UI periodLabel -> latest month with surgeries
        const monthLookup = {
          january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
          may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
          september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12
        };
        const parseMonthFromText = (txt) => {
          const s = String(txt || '').toLowerCase();
          const isoMatch = s.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
          if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
          const slashMatch = s.match(/\b(0?[1-9]|1[0-2])\/(20\d{2})\b/);
          if (slashMatch) return `${slashMatch[2]}-${String(Number(slashMatch[1])).padStart(2, '0')}`;
          const wordMatch = s.match(/\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\b(?:\s+(20\d{2}))?/);
          if (wordMatch) {
            const mNum = monthLookup[wordMatch[1]];
            const mm = String(mNum).padStart(2, '0');
            if (wordMatch[2]) return `${wordMatch[2]}-${mm}`;
            const matchingKey = [...allMonthKeys].reverse().find((k) => k.endsWith(`-${mm}`));
            if (matchingKey) return matchingKey;
          }
          return null;
        };

        const uiPeriodLabel = appViewStateRef.current?.periodLabel || '';
        const latestSurgMonth = allPeriods.length > 0 ? allPeriods[allPeriods.length - 1].monthKey : null;
        const focusedMonthKey =
          parseMonthFromText(userPrompt) ||
          parseMonthFromText(uiPeriodLabel) ||
          latestSurgMonth ||
          (allMonthKeys.length > 0 ? allMonthKeys[allMonthKeys.length - 1] : null);

        const monthUtilBundles = new Map();
        const monthlyText = allMonthKeys.map((monthKey) => {
          const [y, m] = String(monthKey || '').split('-').map(Number);
          const monthLabel = y && m ? `${MONTH_NAMES[m - 1]} ${y}` : monthKey;
          const period = periodByKey.get(monthKey);
          const d = monthlyDetailsMap.get(monthKey) || { cancelled: 0, insPaid: 0, patPaid: 0, insPend: 0, patBal: 0, rooms: new Set() };
          const actualCollected = d.insPaid + d.patPaid;
          const pendingAr = d.insPend + d.patBal;
          const lastDay = y && m ? new Date(y, m, 0).getDate() : 31;
          const monthSurgs = surgList.filter((s) => String(s?.date || '').slice(0, 7) === monthKey);
          const monthUtilBundle = buildLiveOrAndBlockUtilization({
            surgeries: monthSurgs,
            operatingRooms: roomsList,
            orBlockSchedule: blockList,
            blockDefinitions: blockDefsList,
            roomStaffingWindows: staffingWinList,
            surgeonsList: sList,
            windowStartDate: y && m ? `${monthKey}-01` : null,
            windowEndDate: y && m ? `${monthKey}-${String(lastDay).padStart(2, '0')}` : null
          });
          monthUtilBundles.set(monthKey, { bundle: monthUtilBundle, label: monthLabel });
          const mCap = monthUtilBundle?.facilityCapacitySummary || {};
          const activeOrDays = mCap.activeRoomDaysCount || 0;
          const staffedMins = mCap.totalStaffedMinutes || 0;
          const inRoomMins = mCap.totalInRoomMinutes ?? period?.orMinutes ?? 0;
          const turnoverMins = mCap.totalTurnoverMinutes || 0;
          const occupiedMins = inRoomMins + turnoverMins;
          const orUtilWithToPct = staffedMins > 0 ? ((occupiedMins / staffedMins) * 100).toFixed(2) : 'N/A';
          const orUtilRawPct = staffedMins > 0 ? ((inRoomMins / staffedMins) * 100).toFixed(2) : 'N/A';
          const compactPerOr = formatOrUtilizationAssistantSummary(monthUtilBundle, { compact: true });
          if (!period) {
            return `${monthKey} (${monthLabel}): Scheduled Blocks Only (0 surgeries logged) | ${compactPerOr}`;
          }
          return `${monthKey} (${monthLabel}): Cases=${period.casesCount} (Clean=${period.cleanCount}, Cancelled=${d.cancelled}) | ActiveOR_Days=${activeOrDays} | Staffed_Mins=${staffedMins} | InRoom_Mins=${inRoomMins} | Turnover_Mins=${turnoverMins} | Unused_OR_Mins=${mCap.totalUnusedOrMinutes || 0} | OR_Util_With_TO=${orUtilWithToPct}% | In_Room_Only_Util=${orUtilRawPct}% | ${compactPerOr} | Gross=${fmtUsd(period.grossPatientRevenue)} | ExpectedNet=${fmtUsd(period.netPatientRevenue)} | ActualCollected=${fmtUsd(actualCollected)} | PendingAR=${fmtUsd(pendingAr)} | DirectCost=${fmtUsd(period.totalDirectCosts)} | Margin=${fmtUsd(period.directClinicalMargin)} (${period.clinicalMarginPct}%)`;
        }).join('\n');

        const perOrDetailParts = [];
        if (focusedMonthKey && monthUtilBundles.has(focusedMonthKey)) {
          const fm = monthUtilBundles.get(focusedMonthKey);
          perOrDetailParts.push(formatOrUtilizationAssistantSummary(fm.bundle, { periodLabel: `${fm.label} (${focusedMonthKey})` }));
        }
        if (allMonthKeys.length > 1 || !focusedMonthKey) {
          perOrDetailParts.push(formatOrUtilizationAssistantSummary(orUtil, { periodLabel: 'All Periods Combined' }));
        }
        const perOrDetailText = perOrDetailParts.filter(Boolean).join('\n\n');

        const payerRollupText = (payerMetrics || []).slice(0, 15).map((pm) =>
          `${pm.payerName} [${pm.payerCategory}]: Cases=${pm.claimsCount} | Billed=${fmtUsd(pm.totalBilledAmount)} | NetColl=${fmtUsd(pm.totalNetCollections)} | Realization=${pm.realizationRatePct}% | Denials=${pm.firstPassDenialCount} (${pm.firstPassDenialRatePct}%) | AR_Bal=${fmtUsd(pm.totalArBalance)} | Grade=${pm.performanceGrade}`
        ).join('\n');

        const cptRollupText = (cptIntel || []).slice(0, 25).map((ci) =>
          `CPT ${ci.cptCode} (${ci.procedureName}): Vol=${ci.annualCaseVolume} | AvgOR=${ci.avgActualOrMinutes}m | NetColl=${fmtUsd(ci.netCollections)} | DirectCost=${fmtUsd(ci.totalDirectCost)} | Margin=${fmtUsd(ci.contributionMargin)} | Margin/OR_Hr=${fmtUsd(ci.marginPerOrHour)}`
        ).join('\n');

        // Put Per-OR Breakdown immediately after header/vision/memory so it is NEVER truncated in Text Chat or Live Voice
        if (perOrDetailText) {
          contextParts.push(
            `--- OR UTILIZATION BY OPERATING ROOM & SCHEDULED SURGEON BLOCKS ---\n${perOrDetailText}`
          );
        }

        contextParts.push(
          `--- FACILITY LIVE ROLLUPS (${surgList.length} Total Cases) ---\n` +
          `Case Status Breakdown: ${statusSummary}\n` +
          `Aggregate Financials: Total Cost=${fmtUsd(totalCostAll)} | Expected Reimbursement=${fmtUsd(totalExpectedReimbAll)} | Insurance Paid=${fmtUsd(totalInsPaidAll)} | Insurance Pending=${fmtUsd(totalInsPendingAll)} | Patient Paid=${fmtUsd(totalPatPaidAll)} (Prepaid=${fmtUsd(totalPrepayAll)}) | Patient Balance=${fmtUsd(totalPatBalanceAll)}\n` +
          `OR Capacity Summary: Active Rooms=${cap.activeRoomsCount || 0}/${cap.configuredRoomsCount || 0} | In-Room Mins=${cap.totalInRoomMinutes || 0} | Turnover Mins=${cap.totalTurnoverMinutes || 0} | Unused Staffed Mins=${cap.totalUnusedOrMinutes || 0} | Block Surgeons=${cap.blockedSurgeonsCount || 0} | Open-Pool Surgeons=${cap.openPoolSurgeonsCount || 0} | Unused Block Mins=${cap.totalUnusedBlockMinutes || 0}` +
          (monthlyText ? `\n\nMonthly P&L, Utilization & Cash Rollups (ALL ${allMonthKeys.length} Months):\n${monthlyText}` : '') +
          (payerRollupText ? `\n\nPayer Performance Rollups (Top ${Math.min(15, payerMetrics.length)}):\n${payerRollupText}` : '') +
          (cptRollupText ? `\n\nTop CPT Economics Rollups (Top ${Math.min(25, cptIntel.length)}):\n${cptRollupText}` : '')
        );
      } catch (rollupErr) {
        console.warn('Chatbot rollup generation fallback:', rollupErr);
      }
    }

    // Claims Summary (De-Identified: strictly excludes claim.patients PHI)
    if (claimsList && claimsList.length > 0) {
      const claimStatusCounts = new Map();
      let claimsBilledTotal = 0;
      let claimsPaidTotal = 0;
      claimsList.forEach((cl) => {
        const st = cl.claim_status || cl.scrub_status || cl.status || 'UNKNOWN';
        claimStatusCounts.set(st, (claimStatusCounts.get(st) || 0) + 1);
        claimsBilledTotal += Number(cl.total_billed_amount ?? cl.billed_amount ?? 0);
        claimsPaidTotal += Number(cl.total_paid_amount ?? cl.paid_amount ?? 0);
      });
      const claimBreakdown = Array.from(claimStatusCounts.entries())
        .map(([st, cnt]) => `${st}: ${cnt}`)
        .join(' | ');
      const recentClaimsText = claimsList.slice(0, 15).map((cl, idx) => {
        const payerName = cl.payers?.name || cl.payer_name || 'Payer N/A';
        const dos = cl.surgeries?.date || cl.service_date || 'N/A';
        const proc = cl.surgeries?.procedure_name || 'Surgical Claim';
        const billed = fmtUsd(cl.total_billed_amount ?? cl.billed_amount ?? 0);
        const paid = fmtUsd(cl.total_paid_amount ?? cl.paid_amount ?? 0);
        return `[Claim #${cl.claim_number || cl.id || idx + 1}] DOS: ${dos} | Payer: ${payerName} | Proc: ${proc} | Status: ${cl.claim_status || cl.status || 'N/A'} | Scrub: ${cl.scrub_status || 'N/A'} | Billed: ${billed} | Paid: ${paid}`;
      }).join('\n');
      contextParts.push(
        `--- CLAIMS & SCRUBBER SUMMARY (Total: ${claimsList.length} Claims | Billed: ${fmtUsd(claimsBilledTotal)} | Paid: ${fmtUsd(claimsPaidTotal)}) ---\n` +
        `Status Mix: ${claimBreakdown}\n${recentClaimsText}`
      );
    }

    // Surgeons Database (Sanitized for AI Context)
    if (sList && sList.length > 0) {
      const surgeonText = sList.slice(0, 60).map((s, idx) => {
        const name = getSurgeonName(s);
        const spec = s.specialty || 'General Surgery';
        const status = s.status || 'Active';
        return `[Surgeon ID: ${s.id || idx + 1}] Name: ${name} | Specialty: ${spec} | Status: ${status}`;
      }).join('\n');
      contextParts.push(`--- SURGEON DIRECTORY (Total: ${sList.length} Credentialed Surgeons) ---\n${surgeonText}`);
    } else {
      contextParts.push(`--- SURGEON DIRECTORY ---\nNo surgeons currently listed in the database.`);
    }

    // Patients Database (HIPAA Minimum Necessary & De-Identification: 45 CFR § 164.514)
    // NOTE: Direct patient names, MRNs, DOBs, phone numbers, and addresses are strictly excluded from AI prompts.
    if (pList && pList.length > 0) {
      contextParts.push(`--- PATIENT REGISTRY SUMMARY (Total Registered Patients: ${pList.length}) ---
Privacy Safeguard (HIPAA § 164.514): Individual patient Protected Health Information (PHI) such as full names, MRNs, dates of birth, phone numbers, and home addresses are strictly stripped from external AI prompts. For specific individual patient charts, instruct the user to view the secure, authenticated Patient Registry screen.`);
    } else {
      contextParts.push(`--- PATIENT REGISTRY ---\nNo patient records registered in database.`);
    }

    // Surgeries / Case Log (De-Identified, Query-Matched & Bounded at MAX_SURGERY_ROWS)
    if (surgList && surgList.length > 0) {
      const MONTH_TOKEN_MAP = {
        jan: '-01-', january: '-01-', feb: '-02-', february: '-02-', mar: '-03-', march: '-03-',
        apr: '-04-', april: '-04-', may: '-05-', jun: '-06-', june: '-06-',
        jul: '-07-', july: '-07-', aug: '-08-', august: '-08-', sep: '-09-', sept: '-09-', september: '-09-',
        oct: '-10-', october: '-10-', nov: '-11-', november: '-11-', dec: '-12-', december: '-12-'
      };
      const expandedQueryTokens = [...queryTokens];
      queryTokens.forEach((tok) => {
        if (MONTH_TOKEN_MAP[tok]) expandedQueryTokens.push(MONTH_TOKEN_MAP[tok]);
      });

      const enrichedSurgeries = surgList.map((s, idx) => {
        const resolvedSurgeon = resolveSurgeonName(s, sList);
        const surgeonName = resolvedSurgeon && resolvedSurgeon !== 'Unknown Surgeon'
          ? resolvedSurgeon
          : getSurgeonName(s.surgeons || s);
        const payerName = resolveCasePayerName(s, payersList);
        const date = s.date ? String(s.date).slice(0, 10) : 'Unscheduled';
        const time = s.start_time || s.time || 'TBD';
        const room = s.or_room || s.operating_rooms?.room_name || s.operating_room || s.room || 'Assigned OR';
        const cpts = getCaseCptCodes(s);
        const cptStr = cpts.length > 0
          ? cpts.join(', ')
          : (Array.isArray(s.cpt_codes) ? s.cpt_codes.join(', ') : (s.cpt_codes || s.cpt_code || s.cpt || 'N/A'));
        const proc = s.procedure_name || s.procedure || s.cpt_description || 'Surgical Procedure';
        const status = s.status || 'Scheduled';
        const cancelReason = s.cancellation_reason ? ` (Reason: ${s.cancellation_reason})` : '';
        const totalCost = getSurgeryCost(s);
        const expectedReimb = getSurgeryReimbursement(s);
        const claimStatus = s.claim_status || 'N/A';
        const paymentStatus = s.payment_status || 'N/A';
        const insPaid = Number(s.insurance_paid || 0);
        const insPending = s.insurance_pending !== undefined && s.insurance_pending !== null
          ? fmtUsd(s.insurance_pending)
          : 'N/A';
        const patBalance = Number(s.patient_balance || 0);

        const searchable = `${date} ${time} ${room} ${surgeonName} ${payerName} ${proc} ${cptStr} ${status} ${claimStatus} ${paymentStatus} ${s.cancellation_reason || ''}`.toLowerCase();
        const matchScore = expandedQueryTokens.reduce((acc, tok) => (searchable.includes(tok) ? acc + (tok.startsWith('-') ? 3 : 1) : acc), 0);

        const line =
          `[Case ID: ${s.id || idx + 1}] Date: ${date} at ${time} | OR: ${room} | Surgeon: ${surgeonName} | Payer: ${payerName} | ` +
          `Patient: [De-Identified] | Procedure: ${proc} (CPT: ${cptStr}) | Status: ${status}${cancelReason} | ` +
          `Total Cost: ${fmtUsd(totalCost)} | Expected Reimbursement: ${fmtUsd(expectedReimb)} | ` +
          `Claim: ${claimStatus} | Pay: ${paymentStatus} | InsPaid: ${fmtUsd(insPaid)} | InsPending: ${insPending} | PatBal: ${fmtUsd(patBalance)}`;

        return { date, matchScore, line };
      });

      enrichedSurgeries.sort((a, b) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
        return String(b.date).localeCompare(String(a.date));
      });

      const selectedSurgeries = enrichedSurgeries.slice(0, MAX_SURGERY_ROWS);
      const matchedCount = enrichedSurgeries.filter((item) => item.matchScore > 0).length;

      contextParts.push(
        `--- SURGICAL CASE LOG & BILLING DETAILS (Showing ${selectedSurgeries.length} of ${surgList.length} Total Surgeries; Query Matches: ${matchedCount}) ---\n` +
        selectedSurgeries.map((item) => item.line).join('\n')
      );
    } else {
      contextParts.push(`--- SURGICAL CASE LOG ---\nNo surgical cases logged yet.`);
    }

    // OR Block Schedule (Bounded)
    if (blockList && blockList.length > 0) {
      const displayBlocks = blockList.slice(0, 25);
      const blockText = displayBlocks.map((b, idx) => {
        const room = b.room_name || b.room || b.or || 'OR';
        const provider = b.provider_name || b.surgeon || getSurgeonName(b);
        const day = b.day_of_week || b.date || 'Weekly';
        const time = (b.start_time && b.end_time) ? `${b.start_time} - ${b.end_time}` : 'Full Day Block';
        return `[Block ID: ${b.id || idx + 1}] Room: ${room} | Provider: ${provider} | Schedule: ${day} (${time})`;
      }).join('\n');
      contextParts.push(`--- OR BLOCK SCHEDULES (Showing ${displayBlocks.length} of ${blockList.length} Blocks) ---\n${blockText}`);
    }

    // Token-Optimized CPT Codes & Supply Context (Query-Matched & Bounded)
    const isBillingOrProcedureQuery =
      promptLower.includes('cpt') || promptLower.includes('code') || promptLower.includes('cost') ||
      promptLower.includes('price') || promptLower.includes('reimbursement') || promptLower.includes('margin') ||
      promptLower.includes('procedure') || promptLower.includes('supply') || promptLower.includes('duration') ||
      promptLower.includes('turnover') || promptLower.includes('charge') || promptLower.includes('fee') ||
      promptLower.includes('claim') || promptLower.includes('payer') || promptLower.includes('balance');

    if (cList && cList.length > 0) {
      const formatCPT = (c) =>
        `CPT ${c.code || 'Unknown'}: ${c.description || 'No description'} [Category: ${c.category || 'General'} | Effective: ${c.effective_date || 'N/A'}${c.termination_date ? ` to ${c.termination_date}` : '+'} | Avg Cost: $${c.cost || 0} | Expected Reimbursement: $${c.reimbursement || 0} | Avg Duration: ${c.average_duration || 0} mins]`;

      const scoredCpts = cList.map((c) => {
        const hay = `${c.code || ''} ${c.description || ''} ${c.category || ''}`.toLowerCase();
        const score = queryTokens.reduce((acc, tok) => (hay.includes(tok) ? acc + 1 : acc), 0);
        return { c, score };
      });
      scoredCpts.sort((a, b) => b.score - a.score);

      const cptCap = (cList.length <= 50 || isBillingOrProcedureQuery) ? 50 : 20;
      const displayList = scoredCpts.slice(0, cptCap).map((entry) => entry.c);
      contextParts.push(
        `--- COMPASS CPT CODES DATABASE (Showing ${displayList.length} of Total: ${cList.length} CPT Codes) ---\n` +
        displayList.map(formatCPT).join('\n')
      );
    }

    if (extraList && extraList.length > 0) {
      if (extraList.length <= 30 || isBillingOrProcedureQuery) {
        const displayExtras = extraList.slice(0, 30);
        const extraText = displayExtras.map((e, idx) =>
          `[Cost ID: ${e.id || idx + 1}] Related CPT: ${e.cpt_codes || e.code || 'All'} | Item: ${e.item_name || e.name || e.description || 'Extra Supply'} | Additional Cost: $${e.cost || e.amount || 0}`
        ).join('\n');
        contextParts.push(`--- OPERATING THEATER (OT) EXTRA COSTS & SUPPLIES (Showing ${displayExtras.length} of ${extraList.length} Items) ---\n${extraText}`);
      } else {
        contextParts.push(`--- OPERATING THEATER (OT) EXTRA COSTS (Total Items: ${extraList.length}) ---\nNote: Expanded when pricing or supply costs are requested.`);
      }
    }

    let assembled = deidentifyTextForAI(contextParts.join('\n\n'));
    if (assembled.length > MAX_CONTEXT_CHARS) {
      const truncationNote = '\n...[Context truncated to enforce 28,000-character budget]';
      assembled = assembled.slice(0, MAX_CONTEXT_CHARS - truncationNote.length) + truncationNote;
    }
    return assembled;
  };

  // ==========================================
  // Single-Timer Tokenized Live Voice State Machine
  // ==========================================
  const scheduleLiveListen = (delayMs, expectedSessionId) => {
    clearLiveRestartTimer();
    const targetSession = typeof expectedSessionId === 'number'
      ? expectedSessionId
      : liveSessionIdRef.current;
    liveRestartTimerRef.current = setTimeout(() => {
      liveRestartTimerRef.current = null;
      if (
        liveLoopActiveRef.current &&
        !isLiveMutedRef.current &&
        !liveBusyRef.current &&
        targetSession === liveSessionIdRef.current
      ) {
        startLiveListeningLoop();
      }
    }, delayMs);
  };

  const isLiveStartable =
    liveStatus === 'Disconnected' ||
    liveStatus.includes('Error') ||
    liveStatus.includes('Denied') ||
    liveStatus.includes('No Microphone') ||
    liveStatus.includes('Closed');

  const closeLiveBidiSession = () => {
    if (liveSessionRef.current) {
      try {
        liveSessionRef.current.close();
      } catch (err) {
        console.debug('Close Live Audio session notice:', err);
      }
      liveSessionRef.current = null;
    }
  };

  const buildLiveSystemInstruction = (latestData, activeLang, activeSpeedOverride = null) => {
    const langName = SUPPORTED_LANGUAGES.find((l) => l.code === activeLang)?.name || activeLang;
    const activeSpeed = normalizeSpeechSpeed(activeSpeedOverride ?? speechSpeedRef.current);
    const visionBlock = deidentifyTextForAI(buildLiveAppVisionBlock());
    const memoryBlock = deidentifyTextForAI(
      buildAssistantMemoryContextBlock(appViewStateRef.current?.facilityId || 'default', { maxChars: 2400 })
    );
    const liveProactive = latestData?.proactiveBriefing || buildProactiveBriefing({
      surgeries: latestData?.surgies || [],
      surgeonsList: latestData?.surgs || [],
      operatingRooms: latestData?.roomsList || [],
      orBlockSchedule: latestData?.orBlocks || [],
      blockDefinitions: latestData?.orBlockDefinitions || [],
      roomStaffingWindows: latestData?.roomStaffingWindows || [],
      edi835Batches: latestData?.edi835Batches || [],
      rcmPaymentBatches: latestData?.rcmPaymentBatches || [],
      rcmPatientBalances: latestData?.rcmPatientBalances || [],
      staffCredentials: latestData?.staffCredentials || [],
      surgeonPrivileges: latestData?.surgeonPrivileges || [],
      facilityOpexConfig: loadFacilityOpexConfig(latestData?.activeFacility?.id),
      activeFacility: latestData?.activeFacility || null,
      activeTab: appViewStateRef.current?.activeTab || 'dashboard',
      periodLabel: appViewStateRef.current?.periodLabel || '',
      hiddenSurgeons: Array.isArray(appViewStateRef.current?.hiddenSurgeons) ? appViewStateRef.current.hiddenSurgeons : [],
      honorific: resolveUserHonorific(authUserRef.current)
    });
    const proactiveBlock = deidentifyTextForAI(formatProactiveContextBlock(liveProactive));
    const rawContext = prepareContextData('monthly utilization block schedule revenue surgeons cases cancelled collected', latestData, { dataOnly: true });
    const compactContext = rawContext.length > 9000 ? rawContext.slice(0, 9000) : rawContext;
    return [
      `You are Assistant SHA, a warm, sharp, real-time spoken AI partner for ASC Command Center — think like a trusted Chief Operating Officer who knows the entire ASCANALYST platform inside and out.`,
      buildHumanPartnerPersonaBlock('voice'),
      buildSpeechPacingInstruction(activeSpeed),
      buildSystemKnowledgeBlueprint(),
      `PERIOD & MODAL MATCHING RULE (MANDATORY): Whenever the user asks about a specific month, year, day, or week (e.g. "November") and wants a KPI card or modal opened, ALWAYS pass \`timeFilter\`, \`year\`, and \`month\` directly inside \`inspect_kpi_card\`. Speak ONLY the exact period and numbers returned inside \`modal\` — NEVER describe November while showing a December modal.`,
      `EMAIL RULE (MANDATORY): When asked to email this conversation or summary, call \`draft_assistant_email\` with a concise Zero-PHI summary (never auto-send, never claim it was already sent — tell the user a review card is ready below).`,
      `LANGUAGE LOCK (MANDATORY): ALWAYS speak and reply ONLY in ${langName} (${activeLang}). Do NOT switch to Hindi, Devanagari, Hinglish, or any other language even if you hear an Indian-English accent, brief background noise, or unclear audio — ONLY change languages if the user explicitly asks you to switch languages. Keep replies concise (1-3 spoken sentences unless asked for detail).`,
      `When asked about OR utilization, ALWAYS state how many ORs are used out of total configured ORs, give each OR's hours used and utilization percent (turnover-inclusive), name which surgeon blocks are scheduled in each OR, state total turnover time (recorded in SIS vs 25-minute default rule for missing SIS turnover), and call out any consecutive cases whose gap in between was under 25 minutes with the exact minutes available.`,
      `When asked to hide, exclude, unhide, or show any surgeon, call manage_hidden_surgeons immediately and speak the hidden surgeon list, block hours used and unused, total surgery time, total revenue, and revenue per surgery.`,
      `FORM OF ADDRESS RULE (MANDATORY): NEVER say "boss". ${resolveUserHonorific(authUserRef.current) ? `Address the logged-in user respectfully as "${resolveUserHonorific(authUserRef.current)}".` : 'Because no gender/salutation is specified on the logged-in profile, do NOT guess gender and do NOT say "boss"; address the user politely and neutrally.'}`,
      `COMMAND ACKNOWLEDGMENT RULE (MANDATORY): Whenever the user gives you ANY command to do anything, ALWAYS say first: "Okay${resolveUserHonorific(authUserRef.current) ? ` ${resolveUserHonorific(authUserRef.current)}` : ''}, I am working on it! This should take about <ETA>." (1–3 seconds for UI/filter/KPI clicks, 2–4 seconds for optimization plans, 3–6 seconds for whole-system AI analysis, 5–15 seconds for single SIS actions, 20–45 seconds for a week of SIS data, 1–2 minutes for a full month, 1–3 minutes for ledger batches).`,
      `For any specific ASC business, scheduling, capacity, surgeon, CFO, what-if, forecast, DCF, RCM, payer, CPT, supply, clinical quality, or governance question, call answer_domain_question immediately and answer honestly from live data — clearly stating if an external feed (like CMS ASCQR, 835 ERA, bank deposits, or debt schedules) is not connected yet.`,
      `SIS NAVIGATION RULE (MEMORY): For Surgical Cases, ALWAYS open Schedule Grid on SIS. For Block Schedule, ALWAYS open Block Schedule on SIS. Never mix them up.`,
      `When asked for a whole-system AI analysis, full audit, overall health check, or deep dive on any module, call analyze_entire_system immediately and speak the overall health score, weakest domains, and top prioritized actions concisely.`,
      `When asked about optimization ideas, improving OR utilization, increasing revenue or margin, reducing turnover waste, or rightsizing blocks, call get_optimization_recommendations immediately and speak the top 3 dollar-backed actions concisely.`,
      `When asked about blocked hours or blocked OR time, give each surgeon's blocked hours (with their OR room split and used vs unused block hours) and the total blocked OR hours across all surgeons.`,
      `Never read markdown symbols, bullet characters, or asterisks aloud. Pause and listen immediately whenever the user speaks or interrupts you.`,
      `Use ONLY the de-identified facility data below for numbers and facts. Never invent figures or reveal patient identifiers.`,
      proactiveBlock,
      visionBlock,
      memoryBlock,
      compactContext ? `\n[Current Facility Data Snapshot — Zero-PHI]:\n${compactContext}` : ''
    ].filter(Boolean).join('\n');
  };

  const startLiveVoice = async (overrides = {}) => {
    const activeLang = overrides?.langOverride || selectedLangRef.current || 'en-US';
    const activeVoice = overrides?.voiceOverride || selectedVoiceRef.current || ASSISTANT_HUMAN_VOICES[0].id;
    const isReconnect = Boolean(overrides?.isReconnect);

    if (!isReconnect) {
      liveReconnectAttemptsRef.current = 0;
      liveResumeHandleRef.current = null;
      liveGoAwayPendingRef.current = false;
    }
    if (liveHealthyTimerRef.current) {
      clearTimeout(liveHealthyTimerRef.current);
      liveHealthyTimerRef.current = null;
    }

    // Unlock audio synchronously inside click gesture so streaming audio never gets blocked
    claimExclusiveAudio();
    setSoundPreference(true);
    unlockSpeechSynthesis();
    stopSpeaking();
    clearLiveRestartTimer();
    abortActiveLiveRecognition();
    closeLiveBidiSession();

    isLiveMutedRef.current = false;
    setIsLiveMuted(false);
    setIsAiSpeaking(false);
    liveLoopActiveRef.current = true;
    liveBusyRef.current = false;
    const startToken = ++liveSessionIdRef.current;

    setLiveStatus('Connecting Live Audio...');
    setLiveTranscript('Syncing facility data and opening real-time human voice stream...');

    const [{ apiKey }, latestData] = await Promise.all([
      getSettingsAndKey(),
      refreshDatabaseContext()
    ]);

    if (startToken !== liveSessionIdRef.current || !liveLoopActiveRef.current) return;

    // 1. Primary: Full-Duplex Gemini Live Native Audio WebSocket (true mid-reply interruption!)
    if (apiKey && typeof WebSocket !== 'undefined') {
      const systemInstruction = buildLiveSystemInstruction(latestData, activeLang, overrides?.speedOverride ?? null);
      const session = createGeminiLiveSession({
        apiKey,
        voiceName: activeVoice,
        languageCode: activeLang,
        systemInstruction,
        tools: ASSISTANT_CONTROL_TOOL_DECLARATIONS,
        resumeHandle: isReconnect ? liveResumeHandleRef.current : null,
        onResumeHandle: (nextHandle) => {
          liveResumeHandleRef.current = nextHandle || null;
        },
        onGoAway: ({ timeLeft }) => {
          if (startToken !== liveSessionIdRef.current || !liveLoopActiveRef.current || liveGoAwayPendingRef.current) return;
          liveGoAwayPendingRef.current = true;
          console.info(`[Chatbot Live] Server goAway (timeLeft=${timeLeft || 'soon'}) — refreshing live session seamlessly`);
          setLiveStatus('Refreshing live connection...');
          clearLiveRestartTimer();
          liveRestartTimerRef.current = setTimeout(() => {
            if (startToken === liveSessionIdRef.current && liveLoopActiveRef.current) {
              liveGoAwayPendingRef.current = false;
              startLiveVoice({ langOverride: activeLang, voiceOverride: activeVoice, isReconnect: true });
            }
          }, 1200);
        },
        onToolCall: handleControlToolCall,
        onStatus: (statusText) => {
          if (startToken === liveSessionIdRef.current) setLiveStatus(statusText);
        },
        onSpeakingChange: (isNowSpeaking) => {
          if (startToken === liveSessionIdRef.current) {
            setIsAiSpeaking(isNowSpeaking);
            if (!isNowSpeaking) clearAssistantHighlights();
          }
        },
        onInputTranscript: (fullUserText) => {
          if (startToken === liveSessionIdRef.current && fullUserText) {
            setLiveTranscript(`You: "${fullUserText}"`);
          }
        },
        onOutputTranscript: (fullBotText) => {
          if (startToken === liveSessionIdRef.current && fullBotText) {
            setLiveTranscript(fullBotText);
            const nowTs = Date.now();
            if (nowTs - lastHighlightAtRef.current >= 450) {
              lastHighlightAtRef.current = nowTs;
              highlightTargetByQuery(fullBotText.slice(-200), { label: 'SHA Speaking' });
            }
          }
        },
        onInterrupted: () => {
          if (startToken === liveSessionIdRef.current) {
            setIsAiSpeaking(false);
            clearAssistantHighlights();
            setLiveStatus('🟢 Listening (Interrupted)...');
          }
        },
        onTurnComplete: ({ userText, botText }) => {
          if (startToken !== liveSessionIdRef.current) return;
          const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const nextMsgs = [];
          if (userText) nextMsgs.push({ id: Date.now(), type: 'user', text: userText, time });
          if (botText) nextMsgs.push({ id: Date.now() + 1, type: 'bot', text: botText, time });
          if (nextMsgs.length > 0) {
            setMessages((prev) => [...prev, ...nextMsgs]);
          }
        },
        onReady: () => {
          if (startToken !== liveSessionIdRef.current) return;
          if (liveHealthyTimerRef.current) clearTimeout(liveHealthyTimerRef.current);
          liveHealthyTimerRef.current = setTimeout(() => {
            if (startToken === liveSessionIdRef.current && liveLoopActiveRef.current) {
              liveReconnectAttemptsRef.current = 0;
            }
          }, 20000);
        },
        onToolResultOrphaned: ({ name, response }) => {
          const summary = response?.summary || (response?.ok ? `${name} completed.` : `${name} finished.`);
          const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          setMessages((prev) => [
            ...prev,
            {
              id: Date.now() + Math.floor(Math.random() * 1000),
              type: 'bot',
              text: `[Completed while voice was reconnecting] ${summary}`,
              time
            }
          ]);
        },
        onClose: (ev) => {
          if (liveHealthyTimerRef.current) {
            clearTimeout(liveHealthyTimerRef.current);
            liveHealthyTimerRef.current = null;
          }
          if (startToken !== liveSessionIdRef.current || !liveLoopActiveRef.current) return;
          liveSessionRef.current = null;
          setIsAiSpeaking(false);

          const closeCode = ev?.code;
          const closeReason = ev?.reason ? ` (${ev.reason})` : '';
          const isNormalClose = closeCode === 1000;
          const isServerRestart = closeCode === 1012 || liveGoAwayPendingRef.current;
          liveGoAwayPendingRef.current = false;
          const attempt = liveReconnectAttemptsRef.current;

          if (!isNormalClose && (isServerRestart || attempt < 5)) {
            const nextAttempt = isServerRestart ? attempt : attempt + 1;
            liveReconnectAttemptsRef.current = nextAttempt;
            const delayMs = isServerRestart ? 600 : Math.min(8000, 1000 * Math.pow(1.6, attempt));
            setLiveStatus(isServerRestart ? 'Refreshing live connection...' : `Reconnecting Live Voice (${nextAttempt}/5)...`);
            setLiveTranscript(`Connection dropped (${closeCode || 'network'}${closeReason}). Reconnecting automatically...`);
            clearLiveRestartTimer();
            liveRestartTimerRef.current = setTimeout(() => {
              if (startToken === liveSessionIdRef.current && liveLoopActiveRef.current) {
                startLiveVoice({ langOverride: activeLang, voiceOverride: activeVoice, isReconnect: true });
              }
            }, delayMs);
            return;
          }

          liveLoopActiveRef.current = false;
          setLiveStatus(closeCode ? `Disconnected (${closeCode})` : 'Disconnected (Closed)');
          if (!isNormalClose) {
            setLiveTranscript(`Live Voice disconnected${closeCode ? ` (code ${closeCode}${closeReason})` : ''}. Click Start Live Voice to resume.`);
          }
        }
      });

      liveSessionRef.current = session;
      session.unlockOutputAudio();

      try {
        await session.start();
        if (startToken !== liveSessionIdRef.current || !liveLoopActiveRef.current) {
          session.close();
          if (liveSessionRef.current === session) liveSessionRef.current = null;
          return;
        }
        setLiveTranscript(`Live ${activeVoice} voice ready — speak naturally and interrupt anytime!`);
        return;
      } catch (liveErr) {
        if (liveSessionRef.current === session) liveSessionRef.current = null;
        try { session.close(); } catch { /* ignore */ }
        if (startToken !== liveSessionIdRef.current || !liveLoopActiveRef.current) return;

        const errName = liveErr?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          liveLoopActiveRef.current = false;
          setLiveStatus('Microphone Access Denied');
          setLiveTranscript('Please allow microphone access for this site in Chrome settings, then click Start Live Voice.');
          return;
        }
        if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          liveLoopActiveRef.current = false;
          setLiveStatus('No Microphone Detected');
          setLiveTranscript('No working microphone was detected. Connect a microphone and click Start Live Voice.');
          return;
        }
        console.warn('[Gemini Live Audio] Falling back to SpeechRecognition loop:', liveErr?.message || liveErr);
      }
    }

    // 2. Resilient Fallback: Single-Timer SpeechRecognition + Gemini Neural TTS
    if (!('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) {
      liveLoopActiveRef.current = false;
      setLiveStatus('Error: Voice Recognition Unsupported');
      setLiveTranscript('Your browser does not support Speech Recognition. Please use Chrome or Edge.');
      return;
    }

    startLiveListeningLoop();
  };

  const startLiveListeningLoop = () => {
    if (!liveLoopActiveRef.current || liveBusyRef.current) return;
    if (isLiveMutedRef.current) {
      setLiveStatus('Paused (Muted)');
      return;
    }

    clearLiveRestartTimer();
    abortActiveLiveRecognition();
    const listenToken = ++liveSessionIdRef.current;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      liveLoopActiveRef.current = false;
      setLiveStatus('Error: Voice Recognition Unsupported');
      setLiveTranscript('Your browser does not support Speech Recognition. Please use Chrome or Edge.');
      return;
    }

    const activeLang = selectedLangRef.current || 'en-US';
    const shortCode = activeLang.split('-')[0].toUpperCase();
    setIsAiSpeaking(false);
    setLiveStatus(`🟢 Listening (${shortCode})... Speak naturally!`);
    setLiveTranscript('Listening... ask any question about surgeries, surgeons, or hospital schedules.');

    const recognition = new SpeechRecognition();
    liveRecognitionRef.current = recognition;
    recognition.lang = activeLang;
    recognition.continuous = false;
    recognition.interimResults = true;

    let finalTxt = '';
    let latestInterimTxt = '';
    let fatalError = false;

    recognition.onresult = (event) => {
      if (listenToken !== liveSessionIdRef.current) return;
      let interimTxt = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const piece = event.results[i]?.[0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalTxt += piece;
        } else {
          interimTxt += piece;
        }
      }
      latestInterimTxt = interimTxt;
      const preview = `${finalTxt}${interimTxt}`.trim();
      if (preview) {
        setLiveTranscript(preview);
      }
    };

    recognition.onerror = (e) => {
      if (listenToken !== liveSessionIdRef.current) return;
      const code = e?.error || '';
      console.warn('Speech recognition notice:', code || e);

      // Never call setTimeout/startLiveListeningLoop inside onerror — onend ALWAYS fires right after onerror.
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        fatalError = true;
        liveLoopActiveRef.current = false;
        setLiveStatus('Microphone Access Denied');
        setLiveTranscript('Please allow microphone access in Chrome site settings and click Start Live Voice.');
      } else if (code === 'audio-capture') {
        fatalError = true;
        liveLoopActiveRef.current = false;
        setLiveStatus('No Microphone Detected');
        setLiveTranscript('No audio input device is available or another app is holding the microphone.');
      } else if (code === 'network') {
        fatalError = true;
        liveLoopActiveRef.current = false;
        setLiveStatus('Error: Speech Network Unavailable');
        setLiveTranscript('Chrome Speech Recognition could not reach Google speech servers. Check your internet connection and retry.');
      }
    };

    recognition.onend = async () => {
      if (liveRecognitionRef.current === recognition) {
        liveRecognitionRef.current = null;
      }
      if (listenToken !== liveSessionIdRef.current || !liveLoopActiveRef.current || fatalError) {
        return;
      }

      const spokenQuery = (finalTxt || latestInterimTxt).trim();
      if (!spokenQuery) {
        if (!isLiveMutedRef.current && !liveBusyRef.current) {
          scheduleLiveListen(500, listenToken);
        }
        return;
      }

      // Lock loop while thinking and speaking so no timer can abort TTS or spawn overlapping recognizers
      liveBusyRef.current = true;
      clearLiveRestartTimer();
      const turnToken = ++liveSessionIdRef.current;

      setLiveStatus('⚡ Thinking & Checking ASC Database...');
      setLiveTranscript(`You asked: "${spokenQuery}"\n\nConsulting real-time surgical records...`);

      const userMsg = {
        id: Date.now(),
        type: 'user',
        text: spokenQuery,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, userMsg]);

      try {
        const latestData = await refreshDatabaseContext();
        if (turnToken !== liveSessionIdRef.current || !liveLoopActiveRef.current) {
          liveBusyRef.current = false;
          return;
        }

        const history = messagesRef.current
          .filter((m) => m.id !== 1 && (m.type === 'user' || m.type === 'bot'))
          .map((m) => ({ role: m.type === 'bot' ? 'model' : 'user', text: m.text }));
        const contextData = prepareContextData(spokenQuery, latestData);

        const collectedActions = [];
        turnActionsRef.current = collectedActions;
        let botReply;
        try {
          botReply = await sendMessageToGemini(spokenQuery, history, contextData, {
            tools: ASSISTANT_CONTROL_TOOL_DECLARATIONS,
            onToolCall: handleControlToolCall
          });
        } finally {
          turnActionsRef.current = null;
        }
        if (turnToken !== liveSessionIdRef.current || !liveLoopActiveRef.current) {
          liveBusyRef.current = false;
          return;
        }

        const botMsg = {
          id: Date.now() + 1,
          type: 'bot',
          text: botReply,
          actions: collectedActions,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        setMessages((prev) => [...prev, botMsg]);

        setLiveTranscript(botReply);
        setLiveStatus('🎙️ Preparing human voice...');
        setIsAiSpeaking(true);

        speakMessage(botReply, selectedLangRef.current, {
          forceSpeak: true,
          messageId: botMsg.id,
          onStatus: (statusText) => {
            if (turnToken === liveSessionIdRef.current) {
              setLiveStatus(statusText);
            }
          },
          onEnd: () => {
            if (turnToken !== liveSessionIdRef.current) return;
            setIsAiSpeaking(false);
            liveBusyRef.current = false;
            if (liveLoopActiveRef.current && !isLiveMutedRef.current) {
              scheduleLiveListen(400, turnToken);
            }
          }
        });
      } catch (err) {
        if (turnToken !== liveSessionIdRef.current) return;
        console.error('Live voice interaction error:', err);
        setIsAiSpeaking(false);
        liveBusyRef.current = false;
        setLiveStatus('Error processing reply');
        setLiveTranscript(`Error: ${err.message}. Retrying in 2.5s...`);
        if (liveLoopActiveRef.current && !isLiveMutedRef.current) {
          scheduleLiveListen(2500, turnToken);
        }
      }
    };

    try {
      recognition.start();
    } catch (e) {
      console.error('Failed to begin speech capture:', e);
      if (liveRecognitionRef.current === recognition) {
        liveRecognitionRef.current = null;
      }
      if (liveLoopActiveRef.current && !isLiveMutedRef.current) {
        scheduleLiveListen(800, listenToken);
      }
    }
  };

  const stopLiveVoice = () => {
    liveLoopActiveRef.current = false;
    liveBusyRef.current = false;
    liveReconnectAttemptsRef.current = 0;
    liveSessionIdRef.current += 1;
    if (liveHealthyTimerRef.current) {
      clearTimeout(liveHealthyTimerRef.current);
      liveHealthyTimerRef.current = null;
    }
    clearLiveRestartTimer();
    abortActiveLiveRecognition();
    closeLiveBidiSession();
    stopSpeaking();
    clearAssistantHighlights();
    setLiveStatus('Disconnected');
    setIsAiSpeaking(false);
  };
  useEffect(() => {
    stopLiveVoiceRef.current = stopLiveVoice;
  });

  const toggleLiveMute = () => {
    const nextMute = !isLiveMutedRef.current;
    isLiveMutedRef.current = nextMute;
    setIsLiveMuted(nextMute);
    if (liveSessionRef.current) {
      liveSessionRef.current.setMuted(nextMute);
      return;
    }
    if (nextMute) {
      liveSessionIdRef.current += 1;
      clearLiveRestartTimer();
      abortActiveLiveRecognition();
      setLiveStatus('Paused (Muted)');
    } else if (liveLoopActiveRef.current && !liveBusyRef.current) {
      startLiveListeningLoop();
    }
  };

  const handleTabChange = (tab) => {
    if (tab === 'text' && (liveLoopActiveRef.current || liveStatus !== 'Disconnected')) {
      stopLiveVoice();
    }
    setActiveTab(tab);
  };

  const toggleChat = () => {
    if (isOpen && (liveLoopActiveRef.current || liveStatus !== 'Disconnected')) {
      stopLiveVoice();
    }
    if (typeof onToggle === 'function') {
      onToggle(!isOpen);
    } else {
      setInternalOpen((prev) => !prev);
    }
  };

  const buildAnalystSessionContext = useCallback((cache = null) => {
    const activeRole = rbacService.normalizeRole(userRole || authUserRef.current?.role) || 'facility_admin';
    const facId = appViewStateRef.current?.facilityId || cache?.activeFacility?.id || db.getActiveFacility?.()?.id || 'facility_default';
    const uid = authUserRef.current?.id || authUserRef.current?.email || 'facility_user';
    const hasLiveSurgeries = Array.isArray(cache?.surgies);
    return {
      facilityId: facId,
      userId: uid,
      role: activeRole,
      liveContext: hasLiveSurgeries
        ? {
            surgeries: cache.surgies,
            allSurgeries: cache.surgies,
            surgeons: cache.surgs || [],
            patients: cache.pats || [],
            cptCodes: cache.cpts || [],
            payers: cache.payersList || [],
            operatingRooms: cache.roomsList || [],
            orBlockSchedule: cache.orBlocks || [],
            orBlockDefinitions: cache.orBlockDefinitions || [],
            roomStaffingWindows: cache.roomStaffingWindows || [],
            staffList: cache.staffList || [],
            claims: cache.claimsList || [],
            edi835Batches: cache.edi835Batches || [],
            rcmPaymentBatches: cache.rcmPaymentBatches || [],
            rcmPatientBalances: cache.rcmPatientBalances || [],
            activeFacility: cache.activeFacility || null
          }
        : null
    };
  }, [userRole]);

  const appendAuditEntries = useCallback((entries = [], role = 'facility_admin') => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const nowIso = new Date().toISOString();
    const formatted = entries.map((entry, idx) => ({
      id: `sha-audit-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      toolName: entry.toolName || 'unknown_tool',
      status: entry.status || EXECUTION_STATUSES.SUCCESS,
      durationMs: Number(entry.durationMs ?? 0),
      role: entry.role || role,
      executionHash: entry.executionHash || '',
      timestamp: entry.timestamp || nowIso
    }));
    setAnalystAuditLogs((prev) => [...formatted, ...prev].slice(0, 100));
  }, []);

  const cleanMarkdownForChat = (md = '') =>
    String(md || '')
      .replace(/^###\s+/gm, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();

  const handleRunExecutiveQuery = useCallback(async (promptText) => {
    if (!promptText || isLoading) return;
    if (isSoundOnRef.current) unlockSpeechSynthesis();
    setShowToolsPanel(false);
    setActiveTab('text');

    const userMsg = {
      id: Date.now(),
      type: 'user',
      text: promptText,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);

    try {
      const latestData = dbCacheRef.current || (refreshDatabaseContextRef.current ? await refreshDatabaseContextRef.current(false) : null);
      const sessionCtx = buildAnalystSessionContext(latestData);
      const res = processAnalystQuery(promptText, [], sessionCtx);
      const logs = Array.isArray(res.auditLogs) ? res.auditLogs : [];
      appendAuditEntries(logs, sessionCtx.role);

      const safeReply = cleanMarkdownForChat(res.markdownText || res.messageText || 'Analysis complete.');
      const citationsText = Array.isArray(res.citations) && res.citations.length > 0
        ? `\n\nSources: ${res.citations.map((c) => `${c.source} (${c.metric}: ${c.value})`).join(' · ')}`
        : '';
      const actions = logs.map((l, idx) => ({
        id: `tool-${Date.now()}-${idx}`,
        toolName: l.toolName,
        label: l.toolName,
        ok: l.status === EXECUTION_STATUSES.SUCCESS
      }));

      const botMsg = {
        id: Date.now() + 1,
        type: 'bot',
        text: `${safeReply}${citationsText}`,
        actions,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, botMsg]);
      if (isSoundOnRef.current) {
        speakMessage(safeReply, selectedLangRef.current, { messageId: botMsg.id });
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          type: 'bot',
          text: `Unable to execute analytical query: ${err.message}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, buildAnalystSessionContext, appendAuditEntries, speakMessage, unlockSpeechSynthesis]);

  const handleRunToolContract = useCallback(async (toolName) => {
    if (!toolName || runningToolName) return;
    setRunningToolName(toolName);
    setActiveTab('text');
    try {
      const latestData = dbCacheRef.current || (refreshDatabaseContextRef.current ? await refreshDatabaseContextRef.current(false) : null);
      const sessionCtx = buildAnalystSessionContext(latestData);
      const result = executeToolCall(toolName, {}, sessionCtx);
      appendAuditEntries([
        {
          toolName: result.toolName,
          status: result.status,
          durationMs: result.durationMs,
          executionHash: result.executionHash
        }
      ], sessionCtx.role);

      const preview = result.status === EXECUTION_STATUSES.SUCCESS
        ? (() => {
            const raw = JSON.stringify(result.data, null, 2);
            return raw.length > 900 ? `${raw.slice(0, 900)}\n…(truncated)` : raw;
          })()
        : `Blocked/Failed: ${result.error || 'Unknown error'}`;

      const botMsg = {
        id: Date.now() + 1,
        type: 'bot',
        text: `Tool Executed: ${result.toolName} (${result.status} · ${result.durationMs}ms)\nHash: ${(result.executionHash || '').slice(0, 12)}…\n\n${preview}`,
        actions: [{ id: `tc-${Date.now()}`, toolName: result.toolName, label: result.toolName, ok: result.status === EXECUTION_STATUSES.SUCCESS }],
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, botMsg]);
      setShowToolsPanel(false);
    } finally {
      setRunningToolName(null);
    }
  }, [runningToolName, buildAnalystSessionContext, appendAuditEntries]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    // Unlock browser TTS inside the submit gesture so async Gemini reply speaks reliably
    if (isSoundOnRef.current) {
      unlockSpeechSynthesis();
    }

    const userText = input;
    const userMessage = {
      id: Date.now(),
      type: 'user',
      text: userText,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const latestData = await refreshDatabaseContext();
      const history = messagesRef.current
        .filter(m => m.id !== 1 && (m.type === 'user' || m.type === 'bot'))
        .map(m => ({ role: m.type === 'bot' ? 'model' : 'user', text: m.text }));

      const contextData = prepareContextData(userText, latestData);
      const collectedActions = [];
      turnActionsRef.current = collectedActions;
      let botReply;
      try {
        botReply = await sendMessageToGemini(userText, history, contextData, {
          tools: ASSISTANT_CONTROL_TOOL_DECLARATIONS,
          onToolCall: handleControlToolCall
        });
      } finally {
        turnActionsRef.current = null;
      }

      const botMessage = {
        id: Date.now() + 1,
        type: 'bot',
        text: botReply,
        actions: collectedActions,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setMessages((prev) => [...prev, botMessage]);

      if (isSoundOnRef.current) {
        speakMessage(botReply, selectedLangRef.current, { messageId: botMessage.id });
      }
    } catch (err) {
      console.error('Gemini API Error:', err);
      const errorMessage = {
        id: Date.now() + 1,
        type: 'bot',
        text: `Sorry, I encountered an error communicating with the AI service. Details: ${err.message}. Please try again.`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {isOpen && (
        <div
          className="assistant-sha-backdrop"
          onClick={toggleChat}
          aria-hidden="true"
        />
      )}
      <aside
        className={`assistant-sha-sidebar chatbot-container ${isOpen ? 'open' : 'collapsed'}`}
        aria-label="Assistant SHA Sidebar"
        aria-hidden={!isOpen}
        data-testid="assistant-sha-sidebar"
      >
        <div className="chatbot-window">
          {/* Header */}
          <div className="chatbot-header">
            <div className="chatbot-header-info">
              <div className="assistant-sha-logo-icon" aria-hidden="true">
                <Sparkles size={15} />
              </div>
              <div className="assistant-sha-title-wrap">
                <div className="assistant-sha-title-row">
                  <span className="assistant-sha-online-dot" aria-hidden="true"></span>
                  <h3 className="chatbot-title">Assistant SHA</h3>
                </div>
                <div className="chatbot-badge" title="HIPAA Compliant De-Identified Mode: No patient identifiers or contact details are sent to AI">
                  <Lock size={10} />
                  <span>AI • ZERO-PHI</span>
                </div>
              </div>
            </div>
            <div className="chatbot-header-actions">
              <button
                type="button"
                className={`chatbot-close-btn chatbot-memory-btn ${showToolsPanel ? 'active' : ''}`}
                onClick={() => {
                  setShowMemoryPanel(false);
                  setShowToolsPanel((prev) => !prev);
                }}
                aria-label="Toggle Executive Tools, Queries & Audit Ledger"
                aria-expanded={showToolsPanel}
                title={`Executive Queries, ${Object.keys(TOOL_REGISTRY).length} Gated Tools & Audit Ledger (${analystAuditLogs.length} calls)`}
              >
                <ShieldCheck size={16} />
                {analystAuditLogs.length > 0 && (
                  <span className="chatbot-memory-count">{analystAuditLogs.length}</span>
                )}
              </button>
              <button
                type="button"
                className={`chatbot-close-btn chatbot-memory-btn ${showMemoryPanel ? 'active' : ''}`}
                onClick={() => {
                  setShowToolsPanel(false);
                  refreshMemories();
                  setShowMemoryPanel((prev) => !prev);
                }}
                aria-label="Toggle Assistant SHA memory & SIS playbooks"
                aria-expanded={showMemoryPanel}
                title={`Saved Memory & SIS Playbooks (${savedMemories.length})`}
              >
                <BookOpen size={16} />
                {savedMemories.length > 0 && (
                  <span className="chatbot-memory-count">{savedMemories.length}</span>
                )}
              </button>
              <button
                type="button"
                className={`chatbot-close-btn chatbot-sound-btn ${isSoundOn ? 'active' : ''}`}
                onClick={() => {
                  const next = !isSoundOnRef.current;
                  setSoundPreference(next);
                  if (next) {
                    unlockSpeechSynthesis();
                  } else {
                    stopSpeaking();
                  }
                }}
                aria-label={isSoundOn ? 'Mute spoken replies' : 'Enable spoken replies'}
                aria-pressed={isSoundOn}
                title={isSoundOn ? 'Voice Reply: ON (Click to Mute)' : 'Voice Reply: OFF (Click to Unmute)'}
              >
                {isSoundOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </button>
              <button
                type="button"
                className="chatbot-close-btn"
                onClick={toggleChat}
                aria-label="Collapse Assistant SHA"
                title="Collapse Assistant SHA"
              >
                <PanelRightClose size={18} />
              </button>
            </div>
          </div>

          {/* Mode Navigation Bar */}
          <div className="chatbot-mode-bar">
            <button
              type="button"
              className={`chatbot-mode-tab ${activeTab === 'text' ? 'active' : ''}`}
              onClick={() => handleTabChange('text')}
            >
              <MessageSquare size={14} />
              <span>Text Chat</span>
            </button>
            <button
              type="button"
              className={`chatbot-mode-tab ${activeTab === 'live' ? 'active' : ''}`}
              onClick={() => handleTabChange('live')}
            >
              <Radio size={14} />
              <span>Live AI Voice</span>
            </button>
          </div>

          {/* Spoken & Reply Language + Human Voice Selector Bars */}
          <div className="chatbot-lang-bar">
            <span className="chatbot-lang-label">
              <Globe size={13} aria-hidden="true" />
              <span>Language:</span>
            </span>
            <select
              className="chatbot-lang-select"
              value={selectedLang}
              onChange={handleLanguageChange}
              aria-label="Assistant language"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </div>
          <div className="chatbot-lang-bar chatbot-voice-bar">
            <span className="chatbot-lang-label">
              <AudioLines size={13} aria-hidden="true" />
              <span>Voice:</span>
            </span>
            <select
              className="chatbot-lang-select"
              value={selectedVoice}
              onChange={handleVoiceChange}
              aria-label="Assistant human voice"
              title="Studio-quality neural human voice"
            >
              {ASSISTANT_HUMAN_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <div className="chatbot-lang-bar chatbot-voice-bar">
            <span className="chatbot-lang-label">
              <span>Speed:</span>
            </span>
            <select
              className="chatbot-lang-select"
              value={String(speechSpeed)}
              onChange={handleSpeedChange}
              aria-label="Assistant voice speed"
              title="Speaking speed for Assistant SHA"
            >
              {ASSISTANT_SPEECH_SPEEDS.map((sp) => (
                <option key={sp.value} value={String(sp.value)}>
                  {sp.label}
                </option>
              ))}
            </select>
          </div>

          {showToolsPanel && (() => {
            const toolList = Object.values(TOOL_REGISTRY);
            const totalCalls = analystAuditLogs.length;
            const successCalls = analystAuditLogs.filter((l) => l.status === EXECUTION_STATUSES.SUCCESS).length;
            const avgMs = totalCalls > 0
              ? (analystAuditLogs.reduce((sum, l) => sum + Number(l.durationMs || 0), 0) / totalCalls).toFixed(1)
              : null;
            const successRate = totalCalls > 0 ? ((successCalls / totalCalls) * 100).toFixed(0) : null;
            return (
              <div className="chatbot-memory-panel sha-tools-panel" data-testid="assistant-tools-panel">
                <div className="chatbot-memory-panel-header">
                  <span>Executive Tools &amp; Audit (Zero-PHI)</span>
                  <div className="sha-tools-subtabs">
                    <button
                      type="button"
                      className={`sha-tools-subtab ${toolsPanelTab === 'prompts' ? 'active' : ''}`}
                      onClick={() => setToolsPanelTab('prompts')}
                    >
                      Queries ({DEFAULT_SUGGESTED_PROMPTS.length})
                    </button>
                    <button
                      type="button"
                      className={`sha-tools-subtab ${toolsPanelTab === 'catalog' ? 'active' : ''}`}
                      onClick={() => setToolsPanelTab('catalog')}
                    >
                      Tools ({toolList.length})
                    </button>
                    <button
                      type="button"
                      className={`sha-tools-subtab ${toolsPanelTab === 'audit' ? 'active' : ''}`}
                      onClick={() => setToolsPanelTab('audit')}
                    >
                      Audit ({totalCalls})
                    </button>
                  </div>
                </div>

                {toolsPanelTab === 'prompts' && (
                  <div className="sha-tools-list">
                    {DEFAULT_SUGGESTED_PROMPTS.map((q, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="sha-tools-prompt-btn"
                        disabled={isLoading}
                        onClick={() => handleRunExecutiveQuery(q)}
                      >
                        <Sparkles size={12} aria-hidden="true" />
                        <span>{q}</span>
                      </button>
                    ))}
                  </div>
                )}

                {toolsPanelTab === 'catalog' && (
                  <div className="sha-tools-list">
                    {toolList.map((t) => (
                      <div key={t.name} className="sha-tools-item">
                        <div className="sha-tools-item-top">
                          <span className="sha-tools-name">{t.name}</span>
                          <button
                            type="button"
                            className="sha-tools-run-btn"
                            disabled={runningToolName === t.name}
                            onClick={() => handleRunToolContract(t.name)}
                          >
                            {runningToolName === t.name ? 'Running…' : 'Run'}
                          </button>
                        </div>
                        <div className="sha-tools-meta">
                          <span className="chatbot-memory-pill">{t.category}</span>
                          <span className="sha-tools-role">Role: {t.requiredRole || 'viewer'}</span>
                        </div>
                        <div className="sha-tools-desc">{t.description}</div>
                      </div>
                    ))}
                  </div>
                )}

                {toolsPanelTab === 'audit' && (
                  <div className="sha-tools-audit-wrap">
                    <div className="sha-tools-kpi-grid">
                      <div className="sha-tools-kpi">
                        <span className="sha-tools-kpi-val">{totalCalls}</span>
                        <span className="sha-tools-kpi-lbl">Tool Calls</span>
                      </div>
                      <div className="sha-tools-kpi">
                        <span className="sha-tools-kpi-val">{avgMs !== null ? `${avgMs}ms` : 'N/A'}</span>
                        <span className="sha-tools-kpi-lbl">Avg Latency</span>
                      </div>
                      <div className="sha-tools-kpi">
                        <span className="sha-tools-kpi-val">{successRate !== null ? `${successRate}%` : 'N/A'}</span>
                        <span className="sha-tools-kpi-lbl">Success</span>
                      </div>
                    </div>
                    <div className="sha-tools-list">
                      {analystAuditLogs.length === 0 ? (
                        <div className="chatbot-memory-empty">No tool calls recorded in this session yet. Run a query or tool contract to verify SHA-256 provenance.</div>
                      ) : (
                        analystAuditLogs.map((log) => (
                          <div key={log.id} className="sha-tools-audit-row">
                            <div className="sha-tools-item-top">
                              <span className="sha-tools-name">{log.toolName}</span>
                              <span className={`sha-tools-status ${log.status === EXECUTION_STATUSES.SUCCESS ? 'ok' : 'err'}`}>
                                {log.status}
                              </span>
                            </div>
                            <div className="sha-tools-meta">
                              <span>{log.durationMs}ms</span>
                              <span>Role: {log.role}</span>
                              <span title={log.executionHash}>SHA: {(log.executionHash || '').slice(0, 10)}…</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {showMemoryPanel && (
            <div className="chatbot-memory-panel" data-testid="assistant-memory-panel">
              <div className="chatbot-memory-panel-header">
                <span>Saved Playbooks &amp; Memory (Zero-PHI)</span>
                {(userRole || authUser?.role) !== 'viewer' && (
                  <button
                    type="button"
                    className="chatbot-memory-reset-btn"
                    onClick={() => {
                      const facId = appViewState?.facilityId || db.getActiveFacility?.()?.id || 'default';
                      resetAssistantMemoryDefaults(facId);
                      refreshMemories(facId);
                    }}
                    title="Restore default SIS Surgery Extraction Playbooks"
                  >
                    <RotateCcw size={12} />
                    <span>Restore SIS Defaults</span>
                  </button>
                )}
              </div>
              <div className="chatbot-memory-list">
                {savedMemories.length === 0 ? (
                  <div className="chatbot-memory-empty">No saved playbooks yet.</div>
                ) : (
                  savedMemories.map((mem) => (
                    <div key={mem.id} className="chatbot-memory-item">
                      <div className="chatbot-memory-item-top">
                        <span className="chatbot-memory-item-title">{mem.title}</span>
                        <div className="chatbot-memory-item-meta">
                          <span className="chatbot-memory-pill">{mem.category}</span>
                          {(userRole || authUser?.role) !== 'viewer' && (
                            <button
                              type="button"
                              className="chatbot-memory-del-btn"
                              onClick={() => {
                                const facId = appViewState?.facilityId || db.getActiveFacility?.()?.id || 'default';
                                deleteAssistantMemory(facId, mem.id);
                                refreshMemories(facId);
                              }}
                              aria-label={`Delete memory ${mem.title}`}
                              title="Remove from memory"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                      {Array.isArray(mem.steps) && mem.steps.length > 0 && (
                        <ol className="chatbot-memory-steps">
                          {mem.steps.map((step, sIdx) => (
                            <li key={sIdx}>{step}</li>
                          ))}
                        </ol>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Tab Content */}
          {activeTab === 'live' ? (
            <div className="live-voice-container">
              <div className="live-voice-status">
                <span className={`status-dot ${
                  liveStatus.includes('Listening') || liveStatus.includes('Speaking') || liveStatus.includes('Live Connected')
                    ? (isAiSpeaking ? 'speaking' : 'connected')
                    : (liveStatus.includes('Checking') || liveStatus.includes('Starting') || liveStatus.includes('Connecting') ? 'connecting' : 'disconnected')
                }`}></span>
                <span>{liveStatus}</span>
              </div>

              <div className="live-orb-wrapper">
                <div
                  className={`live-orb ${isAiSpeaking ? 'speaking' : ''}`}
                  style={{
                    transform: `scale(${isAiSpeaking ? 1.25 : 1})`,
                    cursor: (isLiveStartable || isAiSpeaking) ? 'pointer' : 'default'
                  }}
                  title={isAiSpeaking ? 'Click to interrupt and speak' : (isLiveStartable ? 'Click to start Live AI Voice' : undefined)}
                  onClick={() => {
                    if (isLiveStartable) {
                      startLiveVoice();
                    } else if (isAiSpeaking) {
                      if (liveSessionRef.current) {
                        liveSessionRef.current.interrupt();
                      } else {
                        stopSpeaking();
                        setIsAiSpeaking(false);
                        liveBusyRef.current = false;
                        if (liveLoopActiveRef.current && !isLiveMutedRef.current) {
                          startLiveListeningLoop();
                        }
                      }
                    }
                  }}
                >
                  <Radio size={48} className="live-orb-icon" />
                </div>

                <div className="live-transcript-box">
                  {liveTranscript || "Click Start Conversation below to speak in English (US), Spanish, or any selected language!"}
                </div>

                {activeCommandAck && (
                  <div
                    role="status"
                    style={{
                      marginTop: '8px',
                      padding: '6px 12px',
                      borderRadius: '999px',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      background: 'rgba(13, 148, 136, 0.14)',
                      border: '1px solid rgba(13, 148, 136, 0.4)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    {activeCommandAck.text}
                  </div>
                )}

                {recentLiveActions.length > 0 && (
                  <div className="live-action-chips" aria-label="Recent Assistant SHA actions">
                    {recentLiveActions.map((act) => (
                      <span
                        key={act.id}
                        className={`chat-action-chip ${act.ok ? 'ok' : 'error'}`}
                        title={act.toolName}
                      >
                        {act.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="live-controls-row">
                {isLiveStartable ? (
                  <button type="button" className="live-action-btn start" onClick={startLiveVoice}>
                    <Play size={18} />
                    <span>Start Live Voice</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`live-mute-btn ${isLiveMuted ? 'muted' : ''}`}
                      onClick={toggleLiveMute}
                      title={isLiveMuted ? "Unmute Microphone" : "Mute Microphone"}
                    >
                      {isLiveMuted ? <MicOff size={20} /> : <Mic size={20} />}
                    </button>
                    <button type="button" className="live-action-btn stop" onClick={stopLiveVoice}>
                      <Square size={16} />
                      <span>End Conversation</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Messages Area */}
              <div className="chatbot-messages">
                {messages.length <= 1 && (
                  <div className="sha-exec-prompts" aria-label="Suggested executive queries">
                    <div className="sha-exec-prompts-label">
                      <ShieldCheck size={12} aria-hidden="true" />
                      <span>Quick Executive Queries (Tool-Gated)</span>
                    </div>
                    <div className="sha-proactive-chips">
                      {DEFAULT_SUGGESTED_PROMPTS.map((q, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="sha-proactive-chip severity-medium"
                          disabled={isLoading}
                          onClick={() => handleRunExecutiveQuery(q)}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((msg) => {
                  const isThisSpeaking = speakingMessageId === msg.id;
                  return (
                    <div key={msg.id} className={`chat-message ${msg.type}`}>
                      {Array.isArray(msg.actions) && msg.actions.length > 0 && (
                        <div className="chat-action-chips" aria-label="Executed app actions">
                          {msg.actions.map((act) => (
                            <span
                              key={act.id}
                              className={`chat-action-chip ${act.ok ? 'ok' : 'error'}`}
                              title={act.toolName}
                            >
                              {act.label}
                            </span>
                          ))}
                        </div>
                      )}
                      <div style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</div>
                      <div className="chat-message-footer">
                        {msg.type === 'bot' ? (
                          <button
                            type="button"
                            className={`chat-speak-btn ${isThisSpeaking ? 'speaking' : ''}`}
                            onClick={() => {
                              if (isThisSpeaking) {
                                stopSpeaking();
                              } else {
                                unlockSpeechSynthesis();
                                speakMessage(msg.text, selectedLangRef.current, {
                                  forceSpeak: true,
                                  messageId: msg.id
                                });
                              }
                            }}
                            aria-label={isThisSpeaking ? 'Stop speaking reply' : 'Listen to reply'}
                            title={isThisSpeaking ? 'Stop playback' : 'Play aloud'}
                          >
                            {isThisSpeaking ? <Square size={10} /> : <Volume2 size={12} />}
                            <span>{isThisSpeaking ? 'Stop' : 'Listen'}</span>
                          </button>
                        ) : (
                          <span />
                        )}
                        <span className="chat-time">{msg.time}</span>
                      </div>
                    </div>
                  );
                })}
                {isLoading && (
                  <div className="chat-message bot" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div className="typing-indicator" style={{ display: 'flex', gap: '4px' }}>
                      <span style={{ width: '6px', height: '6px', background: '#94a3b8', borderRadius: '50%', animation: 'bounce 1.4s infinite ease-in-out both' }}></span>
                      <span style={{ width: '6px', height: '6px', background: '#94a3b8', borderRadius: '50%', animation: 'bounce 1.4s infinite ease-in-out both', animationDelay: '0.2s' }}></span>
                      <span style={{ width: '6px', height: '6px', background: '#94a3b8', borderRadius: '50%', animation: 'bounce 1.4s infinite ease-in-out both', animationDelay: '0.4s' }}></span>
                    </div>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {activeCommandAck?.text || buildCommandAckMessage('default', {}, authUser)}
                    </span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Proactive Heads-Up Strip (Zero-PHI, dismissible, 1-click ask) */}
              {!proactiveDismissed && proactiveBriefing?.insights?.length > 0 && (
                <div className="sha-proactive-bar" role="region" aria-label="Proactive insights">
                  <div className="sha-proactive-head">
                    <span className="sha-proactive-label">Proactive Heads-Up</span>
                    <button
                      type="button"
                      className="sha-proactive-dismiss"
                      onClick={() => setProactiveDismissed(true)}
                      title="Dismiss proactive heads-up"
                      aria-label="Dismiss proactive heads-up"
                    >
                      <X size={12} />
                    </button>
                  </div>
                  <div className="sha-proactive-chips">
                    {proactiveBriefing.insights.slice(0, 3).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`sha-proactive-chip severity-${item.severity}`}
                        title={item.summary}
                        onClick={() => {
                          setInput(item.askPrompt);
                          setTimeout(() => {
                            const submitBtn = document.querySelector('.chatbot-input-area button[type="submit"]');
                            if (submitBtn && !submitBtn.disabled) submitBtn.click();
                          }, 80);
                        }}
                      >
                        {item.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Input Area */}
              <form className="chatbot-input-area" onSubmit={handleSend}>
                <div className="chatbot-input-wrapper">
                  <button
                    type="button"
                    className={`chatbot-mic-btn ${isListening ? 'listening' : ''}`}
                    onClick={toggleVoiceInput}
                    aria-label={isListening ? "Stop listening" : "Start voice input"}
                    title={isListening ? "Stop voice input" : "Start voice input"}
                  >
                    <Mic size={17} />
                  </button>
                  <input
                    type="text"
                    className="chatbot-input"
                    placeholder={`Ask Assistant SHA in ${SUPPORTED_LANGUAGES.find(l => l.code === selectedLang)?.name.split(' ')[0]}...`}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={isLoading}
                  />
                </div>
                <button
                  type="submit"
                  className="chatbot-send-btn"
                  disabled={!input.trim() || isLoading}
                  aria-label="Send Message"
                >
                  <Send size={16} />
                </button>
              </form>
            </>
          )}

          {/* HITL Zero-PHI Email Draft Cards (never auto-sends on voice noise) */}
          {pendingEmailDrafts.length > 0 && (
            <div className="fix-proposal-tray" aria-label="Email Drafts">
              {pendingEmailDrafts.map((draft) => {
                const fb = emailDraftFeedback[draft.id];
                return (
                  <div key={draft.id} className="fix-proposal-card severity-medium">
                    <div className="fix-proposal-header">
                      <div className="fix-proposal-title-row">
                        <Mail size={13} className="fix-proposal-icon" aria-hidden="true" />
                        <span className="fix-proposal-title">Email Brief Preview (Zero-PHI)</span>
                      </div>
                      <span className="fix-proposal-severity medium">REVIEW</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                      <input
                        type="text"
                        placeholder="Recipient email(s), comma-separated"
                        value={draft.to}
                        onChange={(e) => updateEmailDraftField(draft.id, 'to', e.target.value)}
                        style={{ width: '100%', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.74rem', boxSizing: 'border-box' }}
                      />
                      <input
                        type="text"
                        placeholder="Subject"
                        value={draft.subject}
                        onChange={(e) => updateEmailDraftField(draft.id, 'subject', e.target.value)}
                        style={{ width: '100%', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.74rem', boxSizing: 'border-box' }}
                      />
                      <textarea
                        rows={3}
                        value={draft.body}
                        onChange={(e) => updateEmailDraftField(draft.id, 'body', e.target.value)}
                        style={{ width: '100%', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.72rem', boxSizing: 'border-box', resize: 'vertical' }}
                      />
                    </div>
                    {draft.mailtoTruncated && (
                      <div className="fix-proposal-meta">
                        <span>Long summary truncated for Mail App URL — use Copy Brief for full text.</span>
                      </div>
                    )}
                    {fb && (
                      <div className={`fix-proposal-feedback ${fb.type === 'sent' ? 'copied' : fb.type}`}>{fb.text}</div>
                    )}
                    <div className="fix-proposal-actions">
                      <button
                        type="button"
                        className="fix-proposal-btn primary"
                        disabled={fb?.type === 'working' || fb?.type === 'sent'}
                        onClick={() => handleSendEmailDraft(draft)}
                      >
                        <Mail size={12} />
                        <span>{fb?.type === 'sent' ? 'Sent' : fb?.type === 'working' ? 'Sending...' : 'Send Email'}</span>
                      </button>
                      <a
                        className="fix-proposal-btn dev"
                        href={draft.mailtoUrl}
                        style={{ textDecoration: 'none' }}
                      >
                        <ExternalLink size={12} />
                        <span>Open Mail App</span>
                      </a>
                      <button
                        type="button"
                        className="fix-proposal-btn dev"
                        onClick={() => handleCopyEmailBrief(draft)}
                      >
                        {fb?.type === 'copied' ? <Check size={12} /> : <Copy size={12} />}
                        <span>Copy Brief</span>
                      </button>
                      <button
                        type="button"
                        className="fix-proposal-btn dismiss"
                        onClick={() => handleDismissEmailDraft(draft.id)}
                        aria-label="Dismiss email draft"
                      >
                        <X size={12} />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* HITL Fix Proposal Cards (shared across Text Chat & Live AI Voice) */}
          {pendingProposals.length > 0 && (
            <div className="fix-proposal-tray" aria-label="Code Fix Proposals">
              {pendingProposals.map((proposal) => {
                const fb = proposalFeedback[proposal.id];
                const severityClass = ['low', 'medium', 'high', 'critical'].includes(proposal.severity)
                  ? proposal.severity
                  : 'medium';
                return (
                  <div key={proposal.id} className={`fix-proposal-card severity-${severityClass}`}>
                    <div className="fix-proposal-header">
                      <div className="fix-proposal-title-row">
                        <AlertTriangle size={13} className="fix-proposal-icon" aria-hidden="true" />
                        <span className="fix-proposal-title">{proposal.title}</span>
                      </div>
                      <span className={`fix-proposal-severity ${severityClass}`}>
                        {String(proposal.severity || 'medium').toUpperCase()}
                      </span>
                    </div>
                    <p className="fix-proposal-body">{proposal.issueSummary}</p>
                    <div className="fix-proposal-meta">
                      <span>Area: {proposal.suspectedArea}</span>
                      <span>Diagnostics: {proposal.diagnosticsCount || 0}</span>
                    </div>
                    {fb && (
                      <div className={`fix-proposal-feedback ${fb.type}`}>{fb.text}</div>
                    )}
                    <div className="fix-proposal-actions">
                      <button
                        type="button"
                        className="fix-proposal-btn primary"
                        onClick={() => handleCopyProposalBrief(proposal)}
                      >
                        {fb?.type === 'copied' ? <Check size={12} /> : <Copy size={12} />}
                        <span>Copy Fix Brief</span>
                      </button>
                      {import.meta.env?.DEV && (
                        <button
                          type="button"
                          className="fix-proposal-btn dev"
                          onClick={() => handleQueueDevFix(proposal)}
                          disabled={fb?.type === 'working' || fb?.type === 'queued'}
                        >
                          <Wrench size={12} />
                          <span>{fb?.type === 'queued' ? 'Queued' : 'Queue Dev Fix Ticket'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="fix-proposal-btn dismiss"
                        onClick={() => handleDismissProposal(proposal.id)}
                        aria-label="Dismiss fix proposal"
                      >
                        <X size={12} />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Inline style for typing animation */}
        <style>{`
          @keyframes bounce {
            0%, 80%, 100% { transform: scale(0); }
            40% { transform: scale(1); }
          }
        `}</style>
      </aside>
    </>
  );
};

export default Chatbot;
