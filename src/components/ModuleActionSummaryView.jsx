import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Database,
  DollarSign,
  Eye,
  FileBarChart,
  FileSpreadsheet,
  History,
  Info,
  LayoutDashboard,
  MinusCircle,
  Receipt,
  Search,
  Sparkles,
  TrendingUp,
  Users,
  X
} from 'lucide-react';
import {
  MODULE_SUMMARY_IDS,
  buildModuleActionSummary,
  buildAllModuleActionSummaries
} from '../services/moduleActionSummaryService.js';
import './ModuleActionSummaryView.css';

const MODULE_META = {
  executive_overview: { label: 'Executive Overview', shortLabel: 'Executive', Icon: LayoutDashboard },
  surgical_operations: { label: 'Surgical Operations', shortLabel: 'Operations', Icon: CalendarDays },
  surgeons_workforce: { label: 'Surgeons & Workforce', shortLabel: 'Surgeons', Icon: Users },
  financial_intelligence: { label: 'Financial Intelligence', shortLabel: 'Financials', Icon: DollarSign },
  billing_collections: { label: 'Billing & Collections', shortLabel: 'Billing', Icon: Receipt },
  contracts_supplies: { label: 'Contracts & Supplies', shortLabel: 'Contracts', Icon: FileSpreadsheet },
  reports_analytics: { label: 'Reports & Analytics', shortLabel: 'Reports', Icon: FileBarChart },
  data_settings: { label: 'Data & Settings', shortLabel: 'Data & Setup', Icon: Database }
};

const PRIORITY_META = {
  DO_FIRST: { label: 'Do First', Icon: AlertTriangle, className: 'mas-prio-first' },
  DO_SOON: { label: 'Do Soon', Icon: Clock, className: 'mas-prio-soon' },
  MONITOR: { label: 'Monitor', Icon: Eye, className: 'mas-prio-monitor' }
};

const SOURCE_LABELS = {
  live_schedule: 'Live Schedule',
  'Live Schedule': 'Live Schedule',
  live_case: 'Live Case',
  'Live Case': 'Live Case',
  live_optimization: 'Live Optimization',
  optimization: 'Optimization',
  Optimization: 'Optimization',
  predictive: 'Predictive Forecast',
  'Predictive Forecast': 'Predictive Forecast',
  module_playbook: 'Guide',
  guide: 'Guide',
  Guide: 'Guide'
};

const HORIZON_META = {
  TODAY: { label: 'Today', Icon: CalendarClock, className: 'mas-horizon-today' },
  UPCOMING: { label: 'Upcoming', Icon: CalendarDays, className: 'mas-horizon-upcoming' },
  PREDICTIVE: { label: 'Predictive', Icon: Sparkles, className: 'mas-horizon-predictive' },
  PAST: { label: 'Past Pattern', Icon: History, className: 'mas-horizon-past' },
  ACTION_NOW: { label: 'Action Now', Icon: Activity, className: 'mas-horizon-now' }
};

function normalizeTone(tone) {
  const t = String(tone || '').toLowerCase();
  if (['critical', 'red', 'danger', 'error'].includes(t)) return 'critical';
  if (['warning', 'amber', 'orange', 'caution', 'attention'].includes(t)) return 'warning';
  if (['success', 'emerald', 'green', 'optimal', 'good'].includes(t)) return 'success';
  if (['teal', 'info', 'blue', 'sky'].includes(t)) return 'info';
  return 'neutral';
}

const TONE_ICONS = {
  critical: AlertTriangle,
  warning: Clock,
  success: CheckCircle2,
  info: Activity,
  neutral: MinusCircle
};

function renderToneIcon(tone, size = 18) {
  const normalized = normalizeTone(tone);
  const IconComp = TONE_ICONS[normalized] || MinusCircle;
  return <IconComp size={size} aria-hidden="true" />;
}

function getConfidenceBadge(confidence) {
  const raw = String(confidence || '').trim();
  const lower = raw.toLowerCase().replace(/_/g, ' ');
  if (!raw || lower.includes('no activity') || lower.includes('none') || lower.includes('no data')) {
    return { label: 'No Activity', className: 'mas-conf-none', Icon: MinusCircle };
  }
  if (lower.includes('actual') || lower.includes('verified') || lower.includes('live')) {
    return { label: 'Actual', className: 'mas-conf-actual', Icon: CheckCircle2 };
  }
  return { label: 'Est.', className: 'mas-conf-est', Icon: Info };
}

function formatUsdCompact(value) {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(num / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  return `$${Math.round(num).toLocaleString('en-US')}`;
}

function formatHours(hours) {
  const num = Number(hours) || 0;
  if (num <= 0) return '0 hrs';
  return `${num >= 10 ? Math.round(num) : num.toFixed(1)} hrs`;
}

function normalizeAllSummaries(raw, orderedIds) {
  if (!raw) return {};
  if (Array.isArray(raw)) {
    return raw.reduce((acc, item) => {
      if (item?.moduleId) acc[item.moduleId] = item;
      return acc;
    }, {});
  }
  if (raw.modules && typeof raw.modules === 'object') {
    return normalizeAllSummaries(raw.modules, orderedIds);
  }
  if (raw.summaries && typeof raw.summaries === 'object') {
    return normalizeAllSummaries(raw.summaries, orderedIds);
  }
  const map = {};
  orderedIds.forEach((id) => {
    if (raw[id]) map[id] = raw[id];
  });
  return map;
}

export default function ModuleActionSummaryView({
  moduleId = 'executive_overview',
  onSelectModule,
  onNavigate,
  onOpenDeepAnalysis,
  surgeries = [],
  allSurgeries = [],
  surgeonsList = [],
  patients = [],
  cptCodes = [],
  payers = [],
  claims = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  staffList = [],
  otExtraCosts = [],
  activeFacility = null,
  facilityOpexConfig = null,
  hiddenSurgeons = [],
  periodLabel = 'Current Period'
}) {
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [horizonFilter, setHorizonFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPagesGuide, setShowPagesGuide] = useState(false);

  const orderedModuleIds = useMemo(() => {
    if (Array.isArray(MODULE_SUMMARY_IDS) && MODULE_SUMMARY_IDS.length > 0) {
      return MODULE_SUMMARY_IDS;
    }
    return Object.keys(MODULE_META);
  }, []);

  const activeModuleId = orderedModuleIds.includes(moduleId)
    ? moduleId
    : orderedModuleIds[0];

  const summaryContext = useMemo(() => ({
    surgeries,
    allSurgeries,
    surgeonsList,
    patients,
    cptCodes,
    payers,
    claims,
    operatingRooms,
    orBlockSchedule,
    blockDefinitions,
    roomStaffingWindows,
    staffList,
    otExtraCosts,
    activeFacility,
    facilityOpexConfig,
    hiddenSurgeons,
    periodLabel
  }), [
    surgeries,
    allSurgeries,
    surgeonsList,
    patients,
    cptCodes,
    payers,
    claims,
    operatingRooms,
    orBlockSchedule,
    blockDefinitions,
    roomStaffingWindows,
    staffList,
    otExtraCosts,
    activeFacility,
    facilityOpexConfig,
    hiddenSurgeons,
    periodLabel
  ]);

  const allSummariesRaw = useMemo(() => {
    try {
      return typeof buildAllModuleActionSummaries === 'function'
        ? buildAllModuleActionSummaries(summaryContext)
        : null;
    } catch {
      return null;
    }
  }, [summaryContext]);

  const summaryMap = useMemo(
    () => normalizeAllSummaries(allSummariesRaw, orderedModuleIds),
    [allSummariesRaw, orderedModuleIds]
  );

  const summary = useMemo(() => {
    if (summaryMap[activeModuleId]) return summaryMap[activeModuleId];
    try {
      if (typeof buildModuleActionSummary === 'function') {
        const built = buildModuleActionSummary(activeModuleId, summaryContext);
        if (built) return built;
      }
    } catch {
      // Fall through to safe empty shape
    }
    return {
      moduleId: activeModuleId,
      label: MODULE_META[activeModuleId]?.label || activeModuleId,
      subtitle: 'Plain-English summary and recommended next actions for this module.',
      plainEnglishHeadline: 'No activity summary is available for the selected filters yet.',
      statusTone: 'neutral',
      healthScore: null,
      dataConfidence: 'No Activity',
      keyNumbers: [],
      actions: [],
      childPagesGuide: [],
      totalUpsideUsd: 0,
      totalHoursRecovered: 0,
      dataCaveats: [],
      centerOverview: null
    };
  }, [activeModuleId, summaryContext, summaryMap]);

  const centerRollup = useMemo(() => {
    const co = allSummariesRaw?.centerTotals || summary.centerOverview;
    if (co && typeof co === 'object') {
      return {
        totalUpside: Number(co.totalUpsideUsd ?? co.totalOpportunityUsd ?? 0),
        totalHours: Number(co.totalHoursRecovered ?? co.totalRecoverableHours ?? 0),
        doFirstCount: Number(co.doFirstCount ?? co.urgentActionsCount ?? 0),
        totalActions: Number(co.totalActions ?? co.totalActionsCount ?? 0),
        pastPatternCount: Number(co.pastPatternCount ?? 0),
        predictiveCount: Number(co.predictiveCount ?? 0)
      };
    }

    let totalUpside = 0;
    let totalHours = 0;
    let doFirstCount = 0;
    let totalActions = 0;
    let pastPatternCount = 0;
    let predictiveCount = 0;
    orderedModuleIds.forEach((id) => {
      const s = summaryMap[id] || (id === activeModuleId ? summary : null);
      if (!s) return;
      totalUpside += Number(s.totalUpsideUsd) || 0;
      totalHours += Number(s.totalHoursRecovered) || 0;
      const acts = Array.isArray(s.actions) ? s.actions : [];
      totalActions += acts.length;
      doFirstCount += acts.filter((a) => a.priority === 'DO_FIRST' && a.horizon !== 'PAST').length;
      pastPatternCount += acts.filter((a) => a.horizon === 'PAST').length;
      predictiveCount += acts.filter((a) => a.horizon === 'PREDICTIVE').length;
    });
    return { totalUpside, totalHours, doFirstCount, totalActions, pastPatternCount, predictiveCount };
  }, [allSummariesRaw, summary, summaryMap, orderedModuleIds, activeModuleId]);

  const actions = useMemo(
    () => (Array.isArray(summary.actions) ? summary.actions : []),
    [summary.actions]
  );

  const priorityCounts = useMemo(() => ({
    ALL: actions.length,
    DO_FIRST: actions.filter((a) => a.priority === 'DO_FIRST').length,
    DO_SOON: actions.filter((a) => a.priority === 'DO_SOON').length,
    MONITOR: actions.filter((a) => a.priority === 'MONITOR').length
  }), [actions]);

  const horizonCounts = useMemo(() => ({
    ALL: actions.length,
    ACTIONABLE_NOW: actions.filter((a) => a.horizon !== 'PAST').length,
    TODAY: actions.filter((a) => a.horizon === 'TODAY').length,
    UPCOMING: actions.filter((a) => a.horizon === 'UPCOMING').length,
    PREDICTIVE: actions.filter((a) => a.horizon === 'PREDICTIVE').length,
    PAST: actions.filter((a) => a.horizon === 'PAST').length
  }), [actions]);

  const filteredActions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return actions.filter((action) => {
      if (priorityFilter !== 'ALL' && action.priority !== priorityFilter) {
        return false;
      }
      if (horizonFilter === 'ACTIONABLE_NOW' && action.horizon === 'PAST') {
        return false;
      }
      if (
        horizonFilter !== 'ALL' &&
        horizonFilter !== 'ACTIONABLE_NOW' &&
        action.horizon !== horizonFilter
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        action.title,
        action.plainAction,
        action.whyItMatters,
        action.entityTag,
        action.ownerRole,
        action.impactLabel,
        action.sourceType,
        action.horizon
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [actions, priorityFilter, horizonFilter, searchQuery]);

  const statusTone = normalizeTone(summary.statusTone);
  const headlineConfidence = getConfidenceBadge(summary.dataConfidence);
  const HeadlineConfIcon = headlineConfidence.Icon;
  const hasHealthScore = Number.isFinite(Number(summary.healthScore)) &&
    summary.healthScore !== null &&
    String(summary.dataConfidence || '').toLowerCase().replace(/_/g, ' ') !== 'no activity';

  const handleModuleSwitch = (nextId) => {
    setPriorityFilter('ALL');
    setHorizonFilter('ALL');
    setSearchQuery('');
    setShowPagesGuide(false);
    if (onSelectModule) onSelectModule(nextId);
  };

  const handleClearFilters = () => {
    setPriorityFilter('ALL');
    setHorizonFilter('ALL');
    setSearchQuery('');
  };

  const childPages = Array.isArray(summary.childPagesGuide) ? summary.childPagesGuide : [];
  const keyNumbers = Array.isArray(summary.keyNumbers) ? summary.keyNumbers : [];
  const caveats = Array.isArray(summary.dataCaveats) ? summary.dataCaveats.filter(Boolean) : [];
  const facilityName = activeFacility?.name || 'Active Surgery Center';

  return (
    <div className="mas-container">
      {/* 8-Module Quick Switcher Pill Bar */}
      <nav className="mas-switcher" aria-label="Module action summaries">
        {orderedModuleIds.map((id) => {
          const meta = MODULE_META[id] || { label: id, shortLabel: id, Icon: Compass };
          const ModIcon = meta.Icon;
          const modSummary = summaryMap[id] || (id === activeModuleId ? summary : null);
          const modActions = Array.isArray(modSummary?.actions) ? modSummary.actions : [];
          const modDoFirst = modActions.filter((a) => a.priority === 'DO_FIRST').length;
          const badgeCount = modDoFirst > 0 ? modDoFirst : modActions.length;
          const isActive = id === activeModuleId;

          return (
            <button
              key={id}
              type="button"
              className={`mas-switch-pill ${isActive ? 'active' : ''}`}
              aria-pressed={isActive}
              onClick={() => handleModuleSwitch(id)}
              title={meta.label}
            >
              <ModIcon size={14} aria-hidden="true" />
              <span>{meta.shortLabel}</span>
              <span
                className={`mas-switch-badge ${
                  modDoFirst > 0 ? 'urgent' : badgeCount > 0 ? 'info' : 'zero'
                }`}
                aria-label={
                  modDoFirst > 0
                    ? `${modDoFirst} do first actions`
                    : `${badgeCount} actions`
                }
              >
                {badgeCount}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Hero Header */}
      <header className="mas-hero">
        <div className="mas-hero-copy">
          <div className="mas-eyebrow-row">
            <span className="mas-eyebrow">
              <Compass size={13} aria-hidden="true" />
              <span>Summary &amp; Action Plan</span>
            </span>
            <span className="mas-meta-pill">
              <Building2 size={12} aria-hidden="true" />
              <span>{facilityName}</span>
            </span>
            <span className="mas-meta-pill">
              <CalendarDays size={12} aria-hidden="true" />
              <span>{periodLabel}</span>
            </span>
            {summary.todayIso && (
              <span className="mas-today-badge" title="Actions and predictions are anchored to this date">
                <CalendarClock size={12} aria-hidden="true" />
                <span>Today: {summary.todayIso}</span>
              </span>
            )}
          </div>
          <h2 className="mas-title">{summary.label || MODULE_META[activeModuleId]?.label || 'Module Summary'}</h2>
          <p className="mas-subtitle">{summary.subtitle}</p>
        </div>

        <div className="mas-hero-controls">
          <div
            className={`mas-health-chip mas-tone-${hasHealthScore ? statusTone : 'neutral'}`}
            role="status"
            aria-label={hasHealthScore ? `Module health score ${Math.round(summary.healthScore)} out of 100` : 'No activity in selected period'}
          >
            {hasHealthScore ? (
              <>
                {renderToneIcon(statusTone, 18)}
                <div className="mas-health-text">
                  <span className="mas-health-value">{Math.round(Number(summary.healthScore))}/100</span>
                  <span className="mas-health-label">Health Score</span>
                </div>
              </>
            ) : (
              <>
                <MinusCircle size={18} aria-hidden="true" />
                <div className="mas-health-text">
                  <span className="mas-health-value">No Activity</span>
                  <span className="mas-health-label">Health Score</span>
                </div>
              </>
            )}
          </div>

          {typeof onOpenDeepAnalysis === 'function' && (
            <button
              type="button"
              className="mas-btn mas-btn-outline"
              onClick={() => onOpenDeepAnalysis(activeModuleId)}
            >
              <Sparkles size={15} aria-hidden="true" />
              <span>Deep Technical Analysis</span>
            </button>
          )}
        </div>
      </header>

      {/* Plain-English "What's Happening" Banner */}
      <section
        className={`mas-headline-banner mas-banner-${statusTone}`}
        aria-label="Plain-English status summary"
      >
        <div className="mas-headline-icon" aria-hidden="true">
          {renderToneIcon(statusTone, 20)}
        </div>
        <div className="mas-headline-body">
          <div className="mas-headline-top">
            <span className="mas-headline-kicker">What&apos;s Happening</span>
            <span className={`mas-conf-badge ${headlineConfidence.className}`}>
              <HeadlineConfIcon size={12} aria-hidden="true" />
              <span>{headlineConfidence.label}</span>
            </span>
          </div>
          <p className="mas-headline-text">{summary.plainEnglishHeadline}</p>
        </div>
      </section>

      {/* Whole-Center Optimization Strip */}
      <section className="mas-optimization-strip" aria-label="Whole-center optimization summary">
        <div className="mas-opt-item">
          <span className="mas-opt-icon mas-opt-success" aria-hidden="true">
            <TrendingUp size={16} />
          </span>
          <div>
            <span className="mas-opt-label">Center Total Upside</span>
            <span className="mas-opt-value">{formatUsdCompact(centerRollup.totalUpside)}</span>
            <span className="mas-opt-sub">
              This module: {formatUsdCompact(summary.totalUpsideUsd)}
            </span>
          </div>
        </div>

        <div className="mas-opt-item">
          <span className="mas-opt-icon mas-opt-teal" aria-hidden="true">
            <Clock size={16} />
          </span>
          <div>
            <span className="mas-opt-label">Recoverable OR Time</span>
            <span className="mas-opt-value">{formatHours(centerRollup.totalHours)}</span>
            <span className="mas-opt-sub">
              This module: {formatHours(summary.totalHoursRecovered)}
              {centerRollup.pastPatternCount > 0 ? ` · Excl. ${centerRollup.pastPatternCount} past` : ''}
            </span>
          </div>
        </div>

        <div className="mas-opt-item">
          <span className={`mas-opt-icon ${centerRollup.doFirstCount > 0 ? 'mas-opt-critical' : 'mas-opt-success'}`} aria-hidden="true">
            {centerRollup.doFirstCount > 0 ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          </span>
          <div>
            <span className="mas-opt-label">Do First (All 8 Modules)</span>
            <span className="mas-opt-value">{centerRollup.doFirstCount}</span>
            <span className="mas-opt-sub">
              This module: {actions.filter((a) => a.priority === 'DO_FIRST' && a.horizon !== 'PAST').length} urgent
              {centerRollup.predictiveCount > 0 ? ` · ${centerRollup.predictiveCount} forecast` : ''}
            </span>
          </div>
        </div>

        <div className="mas-opt-item">
          <span className="mas-opt-icon mas-opt-info" aria-hidden="true">
            <BarChart3 size={16} />
          </span>
          <div>
            <span className="mas-opt-label">Open Action Items</span>
            <span className="mas-opt-value">{centerRollup.totalActions}</span>
            <span className="mas-opt-sub">
              Across all 8 ASC modules
            </span>
          </div>
        </div>
      </section>

      {/* Simple KPI Cards */}
      {keyNumbers.length > 0 && (
        <section className="mas-kpi-grid" aria-label="Key numbers for this module">
          {keyNumbers.map((kpi, idx) => {
            const kpiTone = normalizeTone(kpi.tone);
            const conf = getConfidenceBadge(kpi.confidence);
            const ConfIcon = conf.Icon;
            return (
              <article key={`${kpi.label}-${idx}`} className={`mas-kpi-card mas-kpi-tone-${kpiTone}`}>
                <div className="mas-kpi-top">
                  <span className="mas-kpi-label">{kpi.label}</span>
                  <span className={`mas-conf-badge ${conf.className}`}>
                    <ConfIcon size={11} aria-hidden="true" />
                    <span>{conf.label}</span>
                  </span>
                </div>
                <div className="mas-kpi-value">{kpi.value}</div>
                {kpi.hint && <p className="mas-kpi-hint">{kpi.hint}</p>}
              </article>
            );
          })}
        </section>
      )}

      {/* Best Actions to Perform Right Now */}
      <section className="mas-actions-section" aria-labelledby="mas-actions-heading">
        <div className="mas-section-header">
          <div>
            <h3 id="mas-actions-heading" className="mas-section-title">
              Best Actions to Perform Right Now
            </h3>
            <p className="mas-section-subtitle">
              Ranked steps telling your team exactly what to change, check, or follow up on.
            </p>
          </div>

          <div className="mas-toolbar">
            <div className="mas-filter-pills" role="group" aria-label="Filter actions by priority">
              {[
                { id: 'ALL', label: 'All', Icon: BarChart3 },
                { id: 'DO_FIRST', label: 'Do First', Icon: AlertTriangle },
                { id: 'DO_SOON', label: 'Do Soon', Icon: Clock },
                { id: 'MONITOR', label: 'Monitor', Icon: Eye }
              ].map((pill) => {
                const PillIcon = pill.Icon;
                const isSelected = priorityFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    className={`mas-filter-pill ${isSelected ? 'active' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => setPriorityFilter(pill.id)}
                  >
                    <PillIcon size={13} aria-hidden="true" />
                    <span>{pill.label}</span>
                    <span className="mas-filter-count">{priorityCounts[pill.id]}</span>
                  </button>
                );
              })}
            </div>

            <div className="mas-search-wrap">
              <Search size={14} className="mas-search-icon" aria-hidden="true" />
              <input
                type="text"
                className="mas-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search actions, rooms, roles..."
                aria-label="Search recommended actions"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="mas-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="mas-horizon-pills" role="group" aria-label="Filter actions by time horizon">
            <span className="mas-horizon-group-label">Time Horizon:</span>
            {[
              { id: 'ALL', label: 'All', Icon: BarChart3 },
              { id: 'ACTIONABLE_NOW', label: 'Actionable Now', Icon: Activity },
              { id: 'TODAY', label: 'Today', Icon: CalendarClock },
              { id: 'UPCOMING', label: 'Upcoming', Icon: CalendarDays },
              { id: 'PREDICTIVE', label: 'Predictive', Icon: Sparkles },
              { id: 'PAST', label: 'Past Review', Icon: History }
            ].map((pill) => {
              const PillIcon = pill.Icon;
              const isSelected = horizonFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  className={`mas-horizon-pill ${isSelected ? 'active' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => setHorizonFilter(pill.id)}
                >
                  <PillIcon size={12} aria-hidden="true" />
                  <span>{pill.label}</span>
                  <span className="mas-filter-count">{horizonCounts[pill.id]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {filteredActions.length === 0 ? (
          <div className="mas-empty-state">
            <div className="mas-empty-icon" aria-hidden="true">
              {actions.length === 0 ? <CheckCircle2 size={28} /> : <Search size={28} />}
            </div>
            <h4 className="mas-empty-title">
              {actions.length === 0
                ? 'No urgent actions right now for this module'
                : 'No actions match your current filter'}
            </h4>
            <p className="mas-empty-desc">
              {actions.length === 0
                ? `There are no flagged items for ${periodLabel}. Switch to another module above or expand the page guide below to explore details.`
                : 'Try switching priority pills or clearing your search query.'}
            </p>
            {actions.length > 0 && (
              <button
                type="button"
                className="mas-btn mas-btn-outline"
                onClick={handleClearFilters}
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="mas-actions-grid">
            {filteredActions.map((action, idx) => {
              const prio = PRIORITY_META[action.priority] || PRIORITY_META.MONITOR;
              const PrioIcon = prio.Icon;
              const horizonKey = action.horizon && HORIZON_META[action.horizon] ? action.horizon : null;
              const horizonMeta = horizonKey && horizonKey !== 'ACTION_NOW' ? HORIZON_META[horizonKey] : null;
              const HorizonIcon = horizonMeta?.Icon || null;
              const isPast = horizonKey === 'PAST';
              const sourceLabel = SOURCE_LABELS[action.sourceType] || action.sourceType || 'Guide';
              const impactText = action.impactLabel || (
                Number(action.impactUsd) > 0
                  ? `${formatUsdCompact(action.impactUsd)} est.`
                  : Number(action.minutesSaved) > 0
                    ? `${Math.round(action.minutesSaved)} min (${(Number(action.minutesSaved) / 60).toFixed(1)} hrs) saved`
                    : ''
              );

              return (
                <article
                  key={action.id || `${action.title}-${idx}`}
                  className={`mas-action-card ${prio.className}${isPast ? ' mas-action-card-past' : ''}`}
                >
                  <div className="mas-action-top">
                    <div className="mas-action-badges">
                      <span className={`mas-prio-badge ${prio.className}`}>
                        <PrioIcon size={12} aria-hidden="true" />
                        <span>{prio.label}</span>
                      </span>
                      {horizonMeta && HorizonIcon && (
                        <span className={`mas-horizon-badge ${horizonMeta.className}`}>
                          <HorizonIcon size={11} aria-hidden="true" />
                          <span>{horizonMeta.label}</span>
                        </span>
                      )}
                      <span className="mas-source-badge">{sourceLabel}</span>
                    </div>
                    {impactText && (
                      <span className="mas-impact-pill">
                        <TrendingUp size={12} aria-hidden="true" />
                        <span>{impactText}</span>
                      </span>
                    )}
                  </div>

                  <h4 className="mas-action-title">{action.title}</h4>

                  {action.plainAction && (
                    <div className="mas-do-box">
                      <span className="mas-do-label">What to do:</span>
                      <p className="mas-do-text">{action.plainAction}</p>
                    </div>
                  )}

                  {action.whyItMatters && (
                    <p className="mas-why-text">
                      <strong>Why it matters:</strong> {action.whyItMatters}
                    </p>
                  )}

                  <div className="mas-action-meta">
                    {action.entityTag && (
                      <span className="mas-meta-tag">
                        <strong>Affected:</strong> {action.entityTag}
                      </span>
                    )}
                    {action.ownerRole && (
                      <span className="mas-meta-tag">
                        <strong>Owner:</strong> {action.ownerRole}
                      </span>
                    )}
                    {Number(action.minutesSaved) > 0 && (
                      <span className="mas-meta-tag">
                        <Clock size={12} aria-hidden="true" />
                        <span>{Math.round(action.minutesSaved)} min saved</span>
                      </span>
                    )}
                    {Number(action.impactUsd) > 0 && (
                      <span className="mas-meta-tag">
                        <DollarSign size={12} aria-hidden="true" />
                        <span>{formatUsdCompact(action.impactUsd)} est.</span>
                      </span>
                    )}
                  </div>

                  {action.targetTab && typeof onNavigate === 'function' && (
                    <div className="mas-action-footer">
                      <button
                        type="button"
                        className="mas-btn mas-btn-primary"
                        onClick={() => onNavigate(action.targetTab)}
                      >
                        <span>{action.actionLabel || 'Open Page'}</span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Collapsible Plain-English Guide to Every Page in This Module */}
      {childPages.length > 0 && (
        <section className="mas-guide-section" aria-label="Module page guide">
          <button
            type="button"
            className="mas-guide-toggle"
            aria-expanded={showPagesGuide}
            onClick={() => setShowPagesGuide((prev) => !prev)}
          >
            <div className="mas-guide-toggle-copy">
              <Compass size={17} className="mas-guide-icon" aria-hidden="true" />
              <div>
                <span className="mas-guide-title">
                  What Each Page in This Module Does ({childPages.length})
                </span>
                <span className="mas-guide-subtitle">
                  Plain-English map of every screen inside {summary.label || MODULE_META[activeModuleId]?.label}
                </span>
              </div>
            </div>
            <span className="mas-guide-chevron" aria-hidden="true">
              {showPagesGuide ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </span>
          </button>

          {showPagesGuide && (
            <div className="mas-guide-grid">
              {childPages.map((page) => (
                <div key={page.tabId} className="mas-guide-item">
                  <div className="mas-guide-item-copy">
                    <h4 className="mas-guide-item-title">{page.label}</h4>
                    <p className="mas-guide-item-desc">{page.oneLiner}</p>
                  </div>
                  {typeof onNavigate === 'function' && (
                    <button
                      type="button"
                      className="mas-guide-open-btn"
                      onClick={() => onNavigate(page.tabId)}
                    >
                      <span>Open</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Honest Data Caveats Footer */}
      {caveats.length > 0 && (
        <footer className="mas-caveats" aria-label="Data caveats and notes">
          <div className="mas-caveats-head">
            <Info size={15} aria-hidden="true" />
            <span>Data Notes &amp; Caveats</span>
          </div>
          <ul className="mas-caveats-list">
            {caveats.map((caveat, idx) => (
              <li key={idx}>{caveat}</li>
            ))}
          </ul>
        </footer>
      )}
    </div>
  );
}
