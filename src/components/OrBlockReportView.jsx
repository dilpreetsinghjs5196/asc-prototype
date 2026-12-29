import React, { useState, useMemo, useEffect } from 'react';
import {
  CalendarDays,
  Clock,
  DollarSign,
  TrendingUp,
  Sliders,
  Send,
  CheckCircle2,
  AlertTriangle,
  X,
  FileText,
  ClipboardCheck,
  ShieldCheck,
  Printer,
  Download
} from 'lucide-react';
import {
  CANONICAL_BLOCK_TIERS,
  CANONICAL_MEC_ACTIONS,
  getObrConfig,
  updateObrConfig,
  getObrTelemetry,
  getObrSuiteBenchmarks,
  getObrEditions,
  getObrBlockScorecards,
  getObrReleaseEvents,
  getObrMecActions,
  getObrDispatchLogs,
  compileOrBlockEdition,
  recordMecGovernanceAction,
  dispatchOrBlockDigest,
  normalizeFacilityId
} from '../services/orBlockReportService';
import { buildLiveReportViewPayloads } from '../services/liveCaseLogAnalyticsService';
import { loadFacilityOpexConfig } from '../utils/facilityOpexConfig';
import { downloadRowsCsv, printReportView } from '../utils/reportExportUtils';
import './OrBlockReportView.css';

const TIER_BADGE_CLASS = {
  EXCEEDS_BENCHMARK: 'obr-badge-emerald',
  MEETS_BENCHMARK: 'obr-badge-sky',
  UNDERUTILIZED_WARNING: 'obr-badge-amber',
  CRITICAL_UNDERUTILIZATION: 'obr-badge-rose'
};

const RELEASE_BADGE_CLASS = {
  COMPLIANT_ON_TIME: 'obr-badge-emerald',
  LATE_RELEASE: 'obr-badge-amber',
  NO_SHOW_ABANDONED: 'obr-badge-rose'
};

export default function OrBlockReportView({
  activeFacility,
  surgeries = null,
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  payers = [],
  cptCodes = [],
  staffList = []
}) {
  const isLiveMode = Array.isArray(surgeries);
  const liveReports = useMemo(() => (
    isLiveMode
      ? buildLiveReportViewPayloads(surgeries, surgeonsList, operatingRooms, orBlockSchedule, payers, cptCodes, staffList, loadFacilityOpexConfig(activeFacility?.id), activeFacility)
      : null
  ), [isLiveMode, surgeries, surgeonsList, operatingRooms, orBlockSchedule, payers, cptCodes, staffList, activeFacility]);
  const facilityId = useMemo(() => normalizeFacilityId(activeFacility), [activeFacility]);
  const facilityName = typeof activeFacility === 'object' && activeFacility?.name ? activeFacility.name : 'Active Surgery Center';

  const [activeSubTab, setActiveSubTab] = useState('leaderboard'); // 'leaderboard' | 'suites' | 'releases' | 'governance'
  const [selectedEditionId, setSelectedEditionId] = useState('obr-ed-202611');
  const [selectedTier, setSelectedTier] = useState('ALL');
  const [selectedSpecialty, setSelectedSpecialty] = useState('ALL');
  const [selectedBlockId, setSelectedBlockId] = useState('blk-wal');
  const [mecActionType, setMecActionType] = useState('ISSUE_60D_NOTICE');
  const [hoursDelta, setHoursDelta] = useState('-4');
  const [mecNote, setMecNote] = useState('');
  const [isCompiling, setIsCompiling] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [banner, setBanner] = useState({ show: false, type: 'info', message: '' });
  const [refreshKey, setRefreshKey] = useState(0);

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [suiteBenchmarks, setSuiteBenchmarks] = useState([]);
  const [editions, setEditions] = useState([]);
  const [scorecards, setScorecards] = useState([]);
  const [releaseEvents, setReleaseEvents] = useState([]);
  const [mecActions, setMecActions] = useState([]);
  const [dispatchLogs, setDispatchLogs] = useState([]);
  const [liveMecActions, setLiveMecActions] = useState([]);
  const [liveDispatches, setLiveDispatches] = useState([]);

  const [draftConfig, setDraftConfig] = useState({
    target_block_utilization_pct: 75,
    max_allowable_turnover_mins: 45,
    release_notice_cutoff_hours: 72,
    hourly_margin_benchmark_usd: 1250
  });

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        const [cfg, tel, bms, eds, acts, dsps] = await Promise.all([
          getObrConfig(facilityId),
          getObrTelemetry(facilityId),
          getObrSuiteBenchmarks(facilityId),
          getObrEditions(facilityId),
          getObrMecActions(facilityId),
          getObrDispatchLogs(facilityId)
        ]);
        const targetEd = eds.find(e => e.id === selectedEditionId) || eds[0];
        const [cards, rels] = await Promise.all([
          targetEd
            ? getObrBlockScorecards(facilityId, {
                edition_id: targetEd.id,
                block_tier: selectedTier,
                specialty: selectedSpecialty
              })
            : [],
          getObrReleaseEvents(facilityId)
        ]);

        if (!isMounted) return;
        setConfig(cfg);
        const cardsToSet = isLiveMode && liveReports
          ? liveReports.orBlock.scorecards.filter((c) => (
              (selectedTier === 'ALL' || c.block_tier === selectedTier) &&
              (selectedSpecialty === 'ALL' || c.specialty === selectedSpecialty)
            ))
          : cards;
        if (isLiveMode && liveReports) {
          const liveRooms = liveReports.ent?.orBlockReport?.activePeriodRooms || [];
          const liveSuites = (liveRooms.length > 0 ? liveRooms : liveReports.orBlock.scorecards).map((r, idx) => ({
            id: `live-sb-${idx + 1}`,
            suite_name: r.room_name || r.suite_name || `OR ${idx + 1}`,
            target_utilization_pct: cfg.target_block_utilization_pct ?? 75,
            target_turnover_minutes: cfg.max_allowable_turnover_mins ?? 25,
            fcots_target_pct: 90,
            revenue_per_hour_target_usd: cfg.hourly_margin_benchmark_usd ?? 1250,
          }));
          setTelemetry(liveReports.orBlock.telemetry);
          setEditions(liveReports.orBlock.editions);
          setSelectedEditionId(liveReports.orBlock.editions[0]?.id || 'obr-live-1');
          setScorecards(cardsToSet);
          setSuiteBenchmarks(liveSuites);
          setReleaseEvents([]);
          setMecActions(liveMecActions);
          setDispatchLogs(liveDispatches);
        } else {
          setSuiteBenchmarks(bms);
          setReleaseEvents(rels);
          setMecActions(acts);
          setDispatchLogs(dsps);
          setTelemetry(tel);
          setEditions(eds);
          setScorecards(cards);
        }
        setDraftConfig({
          target_block_utilization_pct: cfg.target_block_utilization_pct,
          max_allowable_turnover_mins: cfg.max_allowable_turnover_mins,
          release_notice_cutoff_hours: cfg.release_notice_cutoff_hours,
          hourly_margin_benchmark_usd: cfg.hourly_margin_benchmark_usd
        });
        if (cardsToSet.length > 0) {
          setSelectedBlockId(prev => (cardsToSet.some(c => c.id === prev) ? prev : cardsToSet[0].id));
        }
      } catch (err) {
        if (isMounted) {
          setBanner({ show: true, type: 'error', message: `Failed to load OR Block Report: ${err.message}` });
        }
      }
    }
    loadData();
    return () => { isMounted = false; };
  }, [facilityId, selectedEditionId, selectedTier, selectedSpecialty, refreshKey, isLiveMode, liveReports]);

  const activeBlock = useMemo(
    () => scorecards.find(c => c.id === selectedBlockId) || scorecards[0] || null,
    [scorecards, selectedBlockId]
  );

  const selectedReleases = useMemo(() => {
    if (!activeBlock) return [];
    return releaseEvents.filter(r => r.block_owner_code === activeBlock.block_owner_code);
  }, [releaseEvents, activeBlock]);

  const specialties = useMemo(
    () => Array.from(new Set(scorecards.map(s => s.specialty))),
    [scorecards]
  );

  const handleCompileEdition = async () => {
    setIsCompiling(true);
    try {
      if (isLiveMode && liveReports) {
        setRefreshKey(k => k + 1);
        setBanner({
          show: true,
          type: 'success',
          message: `Refreshed OR Block metrics (${telemetry?.facility_adjusted_util_pct ?? 0}% adjusted utilization).`
        });
        return;
      }
      const res = await compileOrBlockEdition(facilityId, { period_code: '2026-12' });
      setSelectedEditionId(res.edition.id);
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: 'success',
        message: `Compiled conserved OR Block edition ${res.edition.edition_code} (${res.edition.facility_adjusted_util_pct}% adjusted util).`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    } finally {
      setIsCompiling(false);
    }
  };

  const handleDispatch = async () => {
    if (!editions[0]) return;
    try {
      if (isLiveMode && liveReports) {
        const log = {
          id: `obr-live-dsp-${Date.now()}`,
          rpt_execution_code: `OBR-DIST-${Date.now().toString().slice(-6)}`,
          delivery_channel: 'INTERNAL_LOG',
          export_format: 'CSV/PRINT',
          recipient_count: 1,
          dispatch_status: 'LOGGED',
          sha256_sync_seal: telemetry?.latest_sync_seal || `sha256-obr-${Date.now().toString(16)}`,
        };
        setLiveDispatches((prev) => [log, ...prev]);
        setDispatchLogs((prev) => [log, ...prev]);
        setBanner({
          show: true,
          type: 'success',
          message: `OR Block report distribution logged (${log.rpt_execution_code}).`
        });
        return;
      }
      const edId = selectedEditionId || editions[0].id;
      const log = await dispatchOrBlockDigest(facilityId, edId);
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: 'success',
        message: `OR Block report packet logged (${log.rpt_execution_code}).`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    try {
      await updateObrConfig(facilityId, draftConfig);
      setIsConfigOpen(false);
      setRefreshKey(k => k + 1);
      setBanner({ show: true, type: 'success', message: 'OR block utilization benchmarks & release cutoff hours saved.' });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handleRecordMec = async (e) => {
    e.preventDefault();
    if (!activeBlock) return;
    try {
      if (isLiveMode && liveReports) {
        if (!mecNote || mecNote.trim().length < 5) {
          throw new Error('MEC governance note must be at least 5 characters.');
        }
        const act = {
          id: `obr-live-mec-${Date.now()}`,
          block_owner_code: activeBlock.block_owner_code,
          action_type: mecActionType,
          hours_delta: Number(hoursDelta || 0),
          actor_email: 'or_director@facility.local',
          actor_role: 'OR Committee',
          notes: mecNote.trim(),
          sha256_seal: `sha256-obr-mec-${Date.now().toString(16)}`,
        };
        setLiveMecActions((prev) => [act, ...prev]);
        setMecActions((prev) => [act, ...prev]);
        setMecNote('');
        setBanner({ show: true, type: 'success', message: `MEC governance action logged for ${activeBlock.block_owner_code}.` });
        return;
      }
      await recordMecGovernanceAction(facilityId, activeBlock.id, {
        action_type: mecActionType,
        hours_delta: Number(hoursDelta || 0),
        notes: mecNote
      });
      setMecNote('');
      setRefreshKey(k => k + 1);
      setBanner({ show: true, type: 'success', message: `Sealed MEC governance action logged for ${activeBlock.block_owner_code}.` });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handleExportCsv = () => {
    const file = `or-block-utilization-report-${editions[0]?.period_code || 'live'}.csv`;
    downloadRowsCsv(file, [
      { key: 'rank_in_facility', label: 'Rank' },
      { key: 'block_owner_name', label: 'Owner / Suite' },
      { key: 'suite_name', label: 'Suite' },
      { key: 'specialty', label: 'Specialty' },
      { key: 'allocated_minutes', label: 'Allocated (min)' },
      { key: 'utilized_in_block_minutes', label: 'Utilized (min)' },
      { key: 'on_time_released_minutes', label: 'Released (min)' },
      { key: 'abandoned_idle_minutes', label: 'Unused (min)' },
      { key: 'raw_utilization_pct', label: 'Raw Util %' },
      { key: 'adjusted_utilization_pct', label: 'Adjusted Util %' },
      { key: 'opportunity_cost_usd', label: 'Opportunity Cost ($)' },
      { key: 'block_tier', label: 'Tier' },
    ], scorecards);
    setBanner({ show: true, type: 'success', message: `Exported ${file}.` });
  };

  const fmtCurrency = (v) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v || 0));

  const fmtHours = (mins) => `${(Number(mins || 0) / 60).toFixed(1)}h`;

  return (
    <div className="obr-container">
      {/* Header Bar */}
      <div className="obr-header-bar">
        <div className="obr-header-title">
          <div className="obr-title-icon"><CalendarDays size={20} /></div>
          <div>
            <h2>OR Utilization, Block Releases & Financial Yield Report</h2>
            <p className="obr-subtitle">
              {facilityName} · Block Utilization (Utilized / Net Allocated) vs 540m OR Utilization · {config?.release_notice_cutoff_hours ?? 72}h Release Cutoff
            </p>
          </div>
        </div>
        <div className="obr-header-actions">
          <button type="button" className="obr-btn-secondary" onClick={handleExportCsv}>
            <Download size={14} /> Export CSV
          </button>
          <button type="button" className="obr-btn-secondary" onClick={() => printReportView(`${facilityName} - OR Utilization & Block Report`)}>
            <Printer size={14} /> Print
          </button>
          <button type="button" className="obr-btn-secondary" onClick={() => setIsConfigOpen(true)}>
            <Sliders size={14} /> Utilization Targets
          </button>
          <button type="button" className="obr-btn-secondary" onClick={handleCompileEdition} disabled={isCompiling}>
            <TrendingUp size={14} /> {isCompiling ? 'Refreshing...' : (isLiveMode ? 'Refresh Report' : 'Compile Edition')}
          </button>
          <button type="button" className="obr-btn-primary" onClick={handleDispatch}>
            <Send size={14} /> Log Distribution
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner.show && (
        <div className={`obr-banner obr-banner-${banner.type === 'error' ? 'error' : 'success'}`}>
          <div className="obr-banner-content">
            {banner.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            <span>{banner.message}</span>
          </div>
          <button type="button" className="obr-banner-close" onClick={() => setBanner({ ...banner, show: false })}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Telemetry Ribbon */}
      {telemetry && (
        <div className="obr-telemetry-grid">
          <div className="obr-kpi-card">
            <div className="obr-kpi-label"><CalendarDays size={14} /> Blocks & Utilized Hours</div>
            <div className="obr-kpi-value">{telemetry.blocks_evaluated} Blocks · {telemetry.total_utilized_hours}h</div>
            <div className="obr-kpi-meta">{telemetry.total_abandoned_idle_hours}h unused block time (allocated − released − used)</div>
          </div>
          <div className="obr-kpi-card" title="Block Utilization = utilized in-block minutes / net allocated block minutes (allocated − on-time released). Distinct from facility OR Utilization (540m active-OR-day).">
            <div className="obr-kpi-label"><Clock size={14} /> Adjusted Block Utilization</div>
            <div className="obr-kpi-value">{Number(telemetry.facility_adjusted_util_pct || 0).toFixed(1)}%</div>
            <div className="obr-kpi-meta">Benchmark floor: {config?.target_block_utilization_pct ?? 75}%</div>
          </div>
          <div className="obr-kpi-card">
            <div className="obr-kpi-label"><DollarSign size={14} /> Block Contribution Margin</div>
            <div className="obr-kpi-value">{fmtCurrency(telemetry.total_contribution_margin_usd)}</div>
            <div className="obr-kpi-meta">Edition: {telemetry.latest_edition_code || 'N/A'}</div>
          </div>
          <div className="obr-kpi-card">
            <div className="obr-kpi-label"><ShieldCheck size={14} /> Recoverable Idle Opportunity</div>
            <div className="obr-kpi-value">{fmtCurrency(telemetry.recoverable_capacity_value_usd)}</div>
            <div className="obr-kpi-meta obr-mono-cell">
              {telemetry.latest_sync_seal ? `${telemetry.latest_sync_seal.slice(0, 22)}...` : 'No seal'}
            </div>
          </div>
        </div>
      )}

      {/* Subtabs & Filter Bar */}
      <div className="obr-controls-bar">
        <div className="obr-subtabs">
          <button
            type="button"
            className={`obr-subtab ${activeSubTab === 'leaderboard' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('leaderboard')}
          >
            <CalendarDays size={14} /> Block Leaderboard ({scorecards.length})
          </button>
          <button
            type="button"
            className={`obr-subtab ${activeSubTab === 'suites' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('suites')}
          >
            <TrendingUp size={14} /> OR Suite Benchmarks ({suiteBenchmarks.length})
          </button>
          <button
            type="button"
            className={`obr-subtab ${activeSubTab === 'releases' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('releases')}
          >
            <FileText size={14} /> Release Events ({releaseEvents.length})
          </button>
          <button
            type="button"
            className={`obr-subtab ${activeSubTab === 'governance' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('governance')}
          >
            <ClipboardCheck size={14} /> MEC Actions & Dispatches ({mecActions.length + dispatchLogs.length})
          </button>
        </div>

        <div className="obr-controls-right">
          <select
            className="obr-select"
            value={selectedTier}
            onChange={(e) => setSelectedTier(e.target.value)}
            aria-label="Block Tier Filter"
          >
            <option value="ALL">All Utilization Tiers</option>
            {CANONICAL_BLOCK_TIERS.map(t => (
              <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
            ))}
          </select>

          <select
            className="obr-select"
            value={selectedSpecialty}
            onChange={(e) => setSelectedSpecialty(e.target.value)}
            aria-label="Specialty Filter"
          >
            <option value="ALL">All Specialties</option>
            {specialties.map(sp => (
              <option key={sp} value={sp}>{sp}</option>
            ))}
          </select>

          <select
            className="obr-select"
            value={selectedEditionId}
            onChange={(e) => setSelectedEditionId(e.target.value)}
            aria-label="Edition Filter"
          >
            {editions.map(ed => (
              <option key={ed.id} value={ed.id}>{ed.edition_code} ({ed.period_code})</option>
            ))}
          </select>
        </div>
      </div>

      {/* Subtab 1: Block Leaderboard + Time Conservation Inspector */}
      {activeSubTab === 'leaderboard' && (
        <div className="obr-split-layout">
          <div className="obr-card-panel">
            <div className="obr-panel-head">
              <h3>Allocated OR Block Performance Leaderboard</h3>
              <span className="obr-target-pill">
                <Clock size={13} /> Release Cutoff: {config?.release_notice_cutoff_hours ?? 72}h · Idle Val: {fmtCurrency(config?.hourly_margin_benchmark_usd ?? 1250)}/hr
              </span>
            </div>
            <div className="obr-table-wrap">
              <table className="obr-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Block Owner</th>
                    <th>Suite</th>
                    <th>Alloc / Util</th>
                    <th>Raw %</th>
                    <th>Adj %</th>
                    <th>FCOTS</th>
                    <th>Margin / Hr</th>
                    <th>Idle Opp Cost</th>
                    <th>Tier</th>
                  </tr>
                </thead>
                <tbody>
                  {scorecards.map(c => (
                    <tr
                      key={c.id}
                      className={activeBlock?.id === c.id ? 'obr-row-selected' : ''}
                      onClick={() => setSelectedBlockId(c.id)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td className="obr-code">#{c.rank_in_facility}</td>
                      <td>
                        <div className="obr-owner-name">{c.block_owner_name}</div>
                        <div className="obr-mono-cell">{c.block_owner_code} · {c.specialty}</div>
                      </td>
                      <td>{c.suite_name}</td>
                      <td>{fmtHours(c.allocated_minutes)} / {fmtHours(c.utilized_in_block_minutes)}</td>
                      <td>{Number(c.raw_utilization_pct).toFixed(1)}%</td>
                      <td className="obr-code">{Number(c.adjusted_utilization_pct).toFixed(1)}%</td>
                      <td>{c.fcots_on_time_pct === null || c.fcots_on_time_pct === undefined ? 'Insufficient data' : `${Number(c.fcots_on_time_pct).toFixed(1)}%`}</td>
                      <td className="obr-code">{fmtCurrency(c.margin_per_utilized_hour_usd)}/hr</td>
                      <td className="obr-code">{fmtCurrency(c.opportunity_cost_usd)}</td>
                      <td>
                        <span className={`obr-badge ${TIER_BADGE_CLASS[c.block_tier] || 'obr-badge-sky'}`}>
                          {c.block_tier.replace(/_/g, ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {scorecards.length === 0 && (
                    <tr>
                      <td colSpan={10} className="obr-empty-state">No OR blocks match active tier/specialty filters.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Time Conservation & MEC Action Box */}
          {activeBlock && (
            <div className="obr-card-panel">
              <h3>Time Reconciliation: {activeBlock.block_owner_code}</h3>
              <div className="obr-waterfall-list">
                <div className="obr-wf-row">
                  <span>Gross Allocated Block Time</span>
                  <strong className="obr-code">{fmtHours(activeBlock.allocated_minutes)} ({activeBlock.allocated_minutes}m)</strong>
                </div>
                <div className="obr-wf-row obr-wf-sub">
                  <span>(−) Compliant Released Hours (&ge;72h notice)</span>
                  <span>{fmtHours(activeBlock.on_time_released_minutes)}</span>
                </div>
                <div className="obr-wf-row obr-wf-highlight">
                  <span>Utilized Surgical Hours ({activeBlock.adjusted_utilization_pct}% Adj)</span>
                  <strong className="obr-code">{fmtHours(activeBlock.utilized_in_block_minutes)}</strong>
                </div>
                <div className="obr-wf-row obr-wf-warn">
                  <span>Abandoned Idle Unfilled Hours</span>
                  <strong className="obr-code">{fmtHours(activeBlock.abandoned_idle_minutes)} ({fmtCurrency(activeBlock.opportunity_cost_usd)})</strong>
                </div>
                <div className="obr-wf-row">
                  <span>Recommended MEC Rightsizing</span>
                  <span className={`obr-badge ${TIER_BADGE_CLASS[activeBlock.block_tier] || 'obr-badge-sky'}`}>
                    {activeBlock.rightsizing_action.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>

              <div className="obr-rel-mini">
                <h4>Recent Release Events ({activeBlock.block_owner_code})</h4>
                {selectedReleases.length > 0 ? (
                  <ul className="obr-mini-list">
                    {selectedReleases.map(r => (
                      <li key={r.id}>
                        <span><strong>{r.block_date}</strong> · {r.released_hours}h ({r.notice_hours_prior}h prior)</span>
                        <span className={`obr-badge ${RELEASE_BADGE_CLASS[r.release_classification] || 'obr-badge-sky'}`}>
                          {r.release_classification.replace(/_/g, ' ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="obr-empty-inline">Zero release events logged for this block owner in period.</p>
                )}
              </div>

              <form className="obr-action-form" onSubmit={handleRecordMec}>
                <h4>Log Sealed MEC Block Governance Action</h4>
                <div className="obr-action-row">
                  <select
                    className="obr-select"
                    value={mecActionType}
                    onChange={(e) => setMecActionType(e.target.value)}
                  >
                    {CANONICAL_MEC_ACTIONS.map(act => (
                      <option key={act} value={act}>{act.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                  <input
                    className="obr-hours-input"
                    type="number"
                    step="0.5"
                    placeholder="Hrs delta"
                    value={hoursDelta}
                    onChange={(e) => setHoursDelta(e.target.value)}
                  />
                  <input
                    className="obr-note-input"
                    type="text"
                    placeholder="Document utilization notice or reallocation rationale (>= 5 chars)..."
                    value={mecNote}
                    onChange={(e) => setMecNote(e.target.value)}
                  />
                  <button type="submit" className="obr-btn-primary">Log MEC Action</button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Subtab 2: OR Suite Benchmarks */}
      {activeSubTab === 'suites' && (
        <div className="obr-card-panel">
          <h3>OR Suite Efficiency & Financial Yield Benchmarks</h3>
          <div className="obr-table-wrap">
            <table className="obr-table">
              <thead>
                <tr>
                  <th>Suite Name</th>
                  <th>Target Utilization %</th>
                  <th>Target Turnover</th>
                  <th>FCOTS Target %</th>
                  <th>Target Revenue / OR Hr</th>
                </tr>
              </thead>
              <tbody>
                {suiteBenchmarks.map(b => (
                  <tr key={b.id}>
                    <td className="obr-owner-name">{b.suite_name}</td>
                    <td className="obr-code">{Number(b.target_utilization_pct).toFixed(1)}%</td>
                    <td>{b.target_turnover_minutes} min</td>
                    <td className="obr-code">{Number(b.fcots_target_pct).toFixed(1)}%</td>
                    <td className="obr-code">{fmtCurrency(b.revenue_per_hour_target_usd)}/hr</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 3: Release Events */}
      {activeSubTab === 'releases' && (
        <div className="obr-card-panel">
          <h3>Block Release Compliance & Recoverable Capacity Backfills</h3>
          <div className="obr-table-wrap">
            <table className="obr-table">
              <thead>
                <tr>
                  <th>Block Date</th>
                  <th>Owner Code</th>
                  <th>OR Suite</th>
                  <th>Released Hrs</th>
                  <th>Notice Prior</th>
                  <th>Classification</th>
                  <th>Backfilled Hrs</th>
                  <th>Recovered Margin</th>
                </tr>
              </thead>
              <tbody>
                {releaseEvents.map(r => (
                  <tr key={r.id}>
                    <td className="obr-code">{r.block_date}</td>
                    <td className="obr-code">{r.block_owner_code}</td>
                    <td>{r.suite_name}</td>
                    <td>{Number(r.released_hours).toFixed(1)}h</td>
                    <td>{r.notice_hours_prior}h</td>
                    <td>
                      <span className={`obr-badge ${RELEASE_BADGE_CLASS[r.release_classification] || 'obr-badge-sky'}`}>
                        {r.release_classification.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td>{Number(r.backfilled_hours).toFixed(1)}h</td>
                    <td className="obr-code">{fmtCurrency(r.recovered_margin_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 4: MEC Governance Actions & H0 Dispatches */}
      {activeSubTab === 'governance' && (
        <div className="obr-stack">
          <div className="obr-card-panel">
            <h3>Medical Executive Committee (MEC) Block Allocation Audit Log</h3>
            <div className="obr-table-wrap">
              <table className="obr-table">
                <thead>
                  <tr>
                    <th>Block Owner</th>
                    <th>Action Type</th>
                    <th>Hours Delta</th>
                    <th>Actor</th>
                    <th>Notes</th>
                    <th>SHA-256 Seal</th>
                  </tr>
                </thead>
                <tbody>
                  {mecActions.map(a => (
                    <tr key={a.id}>
                      <td className="obr-code">{a.block_owner_code}</td>
                      <td><span className="obr-badge obr-badge-sky">{a.action_type}</span></td>
                      <td className="obr-code">{a.hours_delta > 0 ? `+${a.hours_delta}h` : `${a.hours_delta}h`}</td>
                      <td>{a.actor_email} ({a.actor_role})</td>
                      <td>{a.notes}</td>
                      <td className="obr-mono-cell">{a.sha256_seal.slice(0, 22)}...</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="obr-card-panel">
            <h3>Confidential Distribution History</h3>
            <div className="obr-table-wrap">
              <table className="obr-table">
                <thead>
                  <tr>
                    <th>Execution Code</th>
                    <th>Channel</th>
                    <th>Format</th>
                    <th>Recipients</th>
                    <th>Status</th>
                    <th>SHA-256 Seal</th>
                  </tr>
                </thead>
                <tbody>
                  {dispatchLogs.map(d => (
                    <tr key={d.id}>
                      <td className="obr-code">{d.rpt_execution_code}</td>
                      <td>{d.delivery_channel}</td>
                      <td>{d.export_format}</td>
                      <td>{d.recipient_count}</td>
                      <td><span className="obr-badge obr-badge-emerald">{d.dispatch_status}</span></td>
                      <td className="obr-mono-cell">{d.sha256_sync_seal.slice(0, 22)}...</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Targets & Cutoff Modal */}
      {isConfigOpen && (
        <div className="obr-modal-backdrop">
          <div className="obr-modal">
            <div className="obr-modal-header">
              <h3>OR Block Utilization & Release Policy Targets</h3>
              <button type="button" className="obr-banner-close" onClick={() => setIsConfigOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleSaveConfig} className="obr-modal-body">
              <div className="obr-form-row">
                <label>Target Block Utilization (%) [20–100]</label>
                <input
                  type="number"
                  min={20}
                  max={100}
                  step="0.5"
                  value={draftConfig.target_block_utilization_pct}
                  onChange={(e) => setDraftConfig({ ...draftConfig, target_block_utilization_pct: Number(e.target.value) })}
                />
              </div>
              <div className="obr-form-row">
                <label>Compliant Release Cutoff Notice (Hours prior)</label>
                <input
                  type="number"
                  min={12}
                  value={draftConfig.release_notice_cutoff_hours}
                  onChange={(e) => setDraftConfig({ ...draftConfig, release_notice_cutoff_hours: Number(e.target.value) })}
                />
              </div>
              <div className="obr-form-row">
                <label>Max Allowable Turnover Credit (Minutes)</label>
                <input
                  type="number"
                  min={10}
                  value={draftConfig.max_allowable_turnover_mins}
                  onChange={(e) => setDraftConfig({ ...draftConfig, max_allowable_turnover_mins: Number(e.target.value) })}
                />
              </div>
              <div className="obr-form-row">
                <label>Idle Opportunity Valuation ($ / OR Hour)</label>
                <input
                  type="number"
                  min={0}
                  step="50"
                  value={draftConfig.hourly_margin_benchmark_usd}
                  onChange={(e) => setDraftConfig({ ...draftConfig, hourly_margin_benchmark_usd: Number(e.target.value) })}
                />
              </div>
              <div className="obr-modal-footer">
                <button type="button" className="obr-btn-secondary" onClick={() => setIsConfigOpen(false)}>Cancel</button>
                <button type="submit" className="obr-btn-primary">Save Targets</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
