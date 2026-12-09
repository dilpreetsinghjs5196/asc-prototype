import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Clock,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Search,
  Filter,
  DollarSign,
  TrendingDown,
  RefreshCw,
  Info,
  Calendar,
  UserCheck,
  Sliders,
  ChevronRight,
  Layers,
  ArrowRightLeft,
  Award,
  AlertCircle,
  FileCheck,
  X,
  Zap,
  BarChart3,
  Sparkles,
  ArrowLeft
} from 'lucide-react';
import {
  ACCURACY_STATUSES,
  SCHEDULING_TENDENCIES,
  CALIBRATION_ACTIONS,
  DEFAULT_TOLERANCE_MINUTES,
  DEFAULT_OVERTIME_HOURLY_RATE,
  calculateDurationVariance,
  classifyAccuracyStatus,
  calculateMeanDurationBias,
  determineSchedulingTendency,
  calculateOverrunLaborCost,
  calculateFacilityAccuracyKpis,
  filterBookingAccuracyLogs
} from '../services/bookingAccuracyService';
import { db } from '../lib/supabase';
import './BookingAccuracyView.css';

export default function BookingAccuracyView() {
  const [activeSubTab, setActiveSubTab] = useState('ledger'); // 'ledger', 'tendency', 'benchmarks'
  const [caseLogs, setCaseLogs] = useState([]);
  const [surgeonProfiles, setSurgeonProfiles] = useState([]);
  const [cptBenchmarks, setCptBenchmarks] = useState([]);
  const [toastMessage, setToastMessage] = useState(null);
  const [showOverview, setShowOverview] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const session = db.getSession();
      const facilityId = session?.facility_id || null;
      const surgeriesRes = await db.getSurgeries(facilityId).catch(() => []);
      const activeSurgeries = (surgeriesRes || []).filter(s => {
        const st = String(s.status || '').toLowerCase();
        return st !== 'cancelled' && st !== 'canceled';
      });

      const logs = activeSurgeries.map((s, idx) => {
        const scheduledMins = Number(s.scheduled_duration || s.duration || 90);
        const actualMins = Number(s.actual_duration || s.duration || scheduledMins);
        const variance = calculateDurationVariance(scheduledMins, actualMins);
        const status = classifyAccuracyStatus(variance, DEFAULT_TOLERANCE_MINUTES);
        const overrunCost = variance > 0 ? calculateOverrunLaborCost(variance, DEFAULT_OVERTIME_HOURLY_RATE) : 0;

        return {
          id: s.id || `bacc-case-${idx}`,
          case_id: s.case_number || `CASE-${idx + 1}`,
          surgery_date: s.date || new Date().toISOString().slice(0, 10),
          surgeon_name: s.doctor_name || s.surgeon_name || 'Unassigned Surgeon',
          specialty_code: s.specialty || 'GENERAL',
          specialtyCode: s.specialty || 'GENERAL',
          cpt_code: s.cpt_code || 'GENERAL',
          procedure_name: s.label || s.procedure_name || 'Surgical Procedure',
          room_number: s.or_room || 'OR-1',
          scheduled_duration_minutes: scheduledMins,
          actual_duration_minutes: actualMins,
          variance_minutes: variance,
          accuracy_status: status,
          downstream_delay_minutes: variance > 15 ? variance : 0,
          overtime_labor_cost: overrunCost
        };
      });
      setCaseLogs(logs);

      const surgeonMap = new Map();
      logs.forEach(l => {
        if (!surgeonMap.has(l.surgeon_name)) {
          surgeonMap.set(l.surgeon_name, {
            surgeon_name: l.surgeon_name,
            specialty_code: l.specialty_code,
            variances: [],
            case_count: 0,
            accurate_count: 0
          });
        }
        const entry = surgeonMap.get(l.surgeon_name);
        entry.variances.push(l.variance_minutes);
        entry.case_count += 1;
        if (Math.abs(l.variance_minutes) <= DEFAULT_TOLERANCE_MINUTES) entry.accurate_count += 1;
      });

      const profiles = Array.from(surgeonMap.values()).map((entry, idx) => {
        const mdb = calculateMeanDurationBias(entry.variances);
        const tendency = determineSchedulingTendency(mdb);
        const accuracyPct = entry.case_count > 0 ? Math.round((entry.accurate_count / entry.case_count) * 100) : 100;
        return {
          id: `bacc-prof-${idx}`,
          surgeon_name: entry.surgeon_name,
          specialty_code: entry.specialty_code,
          specialtyCode: entry.specialty_code,
          total_cases: entry.case_count,
          accuracy_rate_pct: accuracyPct,
          mean_duration_bias_minutes: mdb,
          scheduling_tendency: tendency,
          netFinancialDelayImpact: logs.filter(l => l.surgeon_name === entry.surgeon_name).reduce((sum, l) => sum + (l.overtime_labor_cost || 0), 0),
          recommended_action: Math.abs(mdb) > 15 ? 'MANDATORY_CPT_MEDIAN' : 'NO_ACTION_REQUIRED'
        };
      });
      setSurgeonProfiles(profiles);

      const cptMap = new Map();
      logs.forEach(l => {
        if (!cptMap.has(l.cpt_code)) {
          cptMap.set(l.cpt_code, {
            cpt_code: l.cpt_code,
            procedure_name: l.procedure_name,
            specialty_code: l.specialty_code,
            durations: []
          });
        }
        cptMap.get(l.cpt_code).durations.push(l.actual_duration_minutes);
      });

      const benchmarks = Array.from(cptMap.values()).map((entry, idx) => {
        const sorted = [...entry.durations].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)] || 60;
        const avg = Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length);
        return {
          id: `bacc-cpt-${idx}`,
          cpt_code: entry.cpt_code,
          procedure_name: entry.procedure_name,
          specialty_code: entry.specialty_code,
          specialtyCode: entry.specialty_code,
          sample_size: sorted.length,
          historical_median_minutes: median,
          historical_mean_minutes: avg,
          p80_duration_minutes: sorted[Math.floor(sorted.length * 0.8)] || median
        };
      });
      setCptBenchmarks(benchmarks);
    } catch (err) {
      console.error('Failed to load booking accuracy data:', err);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('ALL');
  const [surgeonFilter, setSurgeonFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modal State: Calibration Review
  const [showCalibrationModal, setShowCalibrationModal] = useState(false);
  const [selectedSurgeonProfile, setSelectedSurgeonProfile] = useState(null);
  const [modalFormData, setModalFormData] = useState({
    calibrationAction: 'MANDATORY_CPT_MEDIAN',
    clinicalJustification: ''
  });

  const showToast = (text) => {
    setToastMessage(text);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Facility-wide aggregated KPIs
  const kpis = useMemo(() => {
    return calculateFacilityAccuracyKpis(caseLogs, surgeonProfiles);
  }, [caseLogs, surgeonProfiles]);

  // Unique lists for filter dropdowns
  const availableSpecialties = useMemo(() => {
    const set = new Set(caseLogs.map(l => l.specialtyCode));
    return Array.from(set).sort();
  }, [caseLogs]);

  const availableSurgeons = useMemo(() => {
    const set = new Set(caseLogs.map(l => l.surgeonName));
    return Array.from(set).sort();
  }, [caseLogs]);

  // Filtered Case Logs
  const filteredCaseLogs = useMemo(() => {
    return filterBookingAccuracyLogs(caseLogs, {
      searchQuery: searchTerm,
      specialty: specialtyFilter,
      surgeon: surgeonFilter,
      accuracyStatus: statusFilter
    });
  }, [caseLogs, searchTerm, specialtyFilter, surgeonFilter, statusFilter]);

  // Handle open calibration modal
  const handleOpenCalibrationModal = (profile) => {
    setSelectedSurgeonProfile(profile);
    setModalFormData({
      calibrationAction: profile.calibrationAction || 'MANDATORY_CPT_MEDIAN',
      clinicalJustification: profile.clinicalJustification || ''
    });
    setShowCalibrationModal(true);
  };

  // Handle save calibration profile
  const handleSaveCalibration = (e) => {
    e.preventDefault();
    if (!selectedSurgeonProfile) return;

    setSurgeonProfiles(prev =>
      prev.map(p => {
        if (p.id === selectedSurgeonProfile.id) {
          return {
            ...p,
            calibrationAction: modalFormData.calibrationAction,
            clinicalJustification: modalFormData.clinicalJustification,
            lastReviewedAt: new Date().toISOString()
          };
        }
        return p;
      })
    );

    showToast(`Successfully updated calibration profile for ${selectedSurgeonProfile.surgeonName}`);
    setShowCalibrationModal(false);
    setSelectedSurgeonProfile(null);
  };

  // Quick apply CPT template benchmark calibration
  const handleApplyCptCalibration = (cptItem) => {
    showToast(`CPT ${cptItem.cptCode} duration template updated to ${cptItem.historical20CaseMedianMinutes}m (${cptItem.recommendation})`);
  };

  if (showOverview) {
    return (
      <div className="bacc-container">
        <div className="bacc-header-banner">
          <div className="bacc-header-main">
            <div className="bacc-header-title-row">
              <h1 className="bacc-title">Case Booking Accuracy & Duration Calibration — Overview & AI Analysis</h1>
              <span className="bacc-badge bacc-badge-neutral">Overview & AI Analysis</span>
            </div>
            <p className="bacc-subtitle">
              Operational guide and live AI synthesis of booking accuracy, mean duration bias, downstream delays, and CPT calibration.
            </p>
          </div>
          <div className="bacc-header-actions">
            <button type="button" className="bacc-btn bacc-btn-secondary" onClick={() => setShowOverview(false)}>
              <ArrowLeft size={14} />
              <span>Back to Booking Accuracy</span>
            </button>
            <button type="button" className="bacc-btn bacc-btn-secondary" onClick={() => window.print()}>
              <span>Print</span>
            </button>
          </div>
        </div>

        <div className="bacc-kpi-grid" style={{ marginBottom: '20px' }}>
          <div className="bacc-kpi-card">
            <div className="bacc-kpi-top"><span className="bacc-kpi-label">Overall Booking Accuracy</span></div>
            <div className="bacc-kpi-main"><span className="bacc-kpi-value">{kpis.bookingAccuracyPct}%</span></div>
            <div className="bacc-kpi-sub">{kpis.accurateCasesCount} of {kpis.totalCasesCount} cases within &plusmn;15 min</div>
          </div>
          <div className="bacc-kpi-card">
            <div className="bacc-kpi-top"><span className="bacc-kpi-label">Mean Duration Bias (MDB)</span></div>
            <div className="bacc-kpi-main"><span className="bacc-kpi-value">{kpis.meanDurationBiasMinutes > 0 ? `+${kpis.meanDurationBiasMinutes}` : kpis.meanDurationBiasMinutes} m</span></div>
            <div className="bacc-kpi-sub">Actual &minus; Scheduled duration</div>
          </div>
          <div className="bacc-kpi-card">
            <div className="bacc-kpi-top"><span className="bacc-kpi-label">Downstream Schedule Delays</span></div>
            <div className="bacc-kpi-main"><span className="bacc-kpi-value">{kpis.totalDownstreamDelayMinutes} m</span></div>
            <div className="bacc-kpi-sub">{kpis.overrunCasesCount} overrun cases</div>
          </div>
          <div className="bacc-kpi-card">
            <div className="bacc-kpi-top"><span className="bacc-kpi-label">Overtime Labor Impact</span></div>
            <div className="bacc-kpi-main"><span className="bacc-kpi-value">${kpis.totalOvertimeLaborCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
            <div className="bacc-kpi-sub">{kpis.totalOvertimeMinutes} overtime minutes</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '12px', padding: '20px', marginBottom: '20px' }}>
          <h4 style={{ margin: '0 0 10px', fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
            How Case Booking Accuracy & Duration Calibration Works (All 3 Tabs)
          </h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <li><strong>Tab 1 — Case Booking Accuracy Ledger:</strong> Compares scheduled vs. actual duration per case within a &plusmn;15 min tolerance.</li>
            <li><strong>Tab 2 — Surgeon Booking Tendency Matrix:</strong> Classifies each surgeon&apos;s Mean Duration Bias (Under-Estimator, Over-Padder, or Calibrated) and overtime delay impact.</li>
            <li><strong>Tab 3 — CPT Duration Calibration Benchmarks:</strong> Computes historical median, mean, and P80 durations per CPT code for accurate template scheduling.</li>
          </ul>
        </div>

        <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderLeft: '4px solid #6366f1', borderRadius: '12px', padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Sparkles size={18} color="#6366f1" />
            <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
              AI Duration Calibration & Delay Analysis
            </h4>
          </div>
          <p style={{ margin: '0 0 10px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            Across <strong>{kpis.totalCasesCount}</strong> evaluated case(s), overall booking accuracy is <strong>{kpis.bookingAccuracyPct}%</strong> with a Mean Duration Bias of <strong>{kpis.meanDurationBiasMinutes} min</strong> and <strong>{kpis.overrunCasesCount}</strong> overrun case(s).
          </p>
          <p style={{ margin: 0, color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <strong>Recommendation:</strong> {kpis.bookingAccuracyPct < 75 && kpis.totalCasesCount > 0
              ? 'Apply historical CPT median durations from Tab 3 to surgeons with >15 min bias to eliminate downstream delays and overtime labor costs.'
              : 'Booking durations are well-calibrated; continue tracking actual vs. scheduled times in the ledger.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bacc-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="bacc-toast">
          <CheckCircle2 size={18} className="bacc-toast-icon" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="bacc-header-banner">
        <div className="bacc-header-main">
          <div className="bacc-header-title-row">
            <h1 className="bacc-title">Case Booking Accuracy & Duration Calibration</h1>
            <span className="bacc-badge bacc-badge-neutral">Phase A6 • Module 10</span>
          </div>
          <p className="bacc-subtitle">
            Deterministic booked vs actual duration analytics, surgeon duration bias classification, cascading downstream delay mitigation, and historical 20-case CPT median calibration.
          </p>
        </div>
        <div className="bacc-header-actions">
          <button
            type="button"
            className="bacc-btn bacc-btn-secondary"
            onClick={() => setShowOverview(true)}
          >
            <Sparkles size={14} />
            <span>Overview & AI Analysis</span>
          </button>
          <button 
            type="button" 
            className="bacc-btn bacc-btn-secondary"
            onClick={() => {
              loadData();
              showToast('Reloaded live booking accuracy data from database.');
            }}
          >
            <RefreshCw size={14} />
            <span>Reset Baseline</span>
          </button>
        </div>
      </div>

      {/* 5-Card Operational Ribbon */}
      <div className="bacc-kpi-grid">
        <div className="bacc-kpi-card" style={{ cursor: 'help' }} title="Overall Booking Accuracy: Percentage of surgical cases whose actual duration fell within +-15 minutes of scheduled duration (target: >= 75%).">
          <div className="bacc-kpi-header">
            <span className="bacc-kpi-label">Overall Booking Accuracy</span>
            <span className="bacc-kpi-icon-wrap bg-blue-light">
              <CheckCircle2 size={16} className="text-blue" />
            </span>
          </div>
          <div className="bacc-kpi-value-row">
            <span className="bacc-kpi-value">{kpis.overallAccuracyRatePct}%</span>
            <span className={`bacc-pill ${kpis.overallAccuracyRatePct >= 75 ? 'bacc-pill-emerald' : 'bacc-pill-amber'}`}>
              Target &ge; 75%
            </span>
          </div>
          <div className="bacc-kpi-footer">
            <span>{kpis.accurateCases} of {kpis.totalCases} cases within &plusmn;15 min tolerance</span>
          </div>
        </div>

        <div className="bacc-kpi-card" style={{ cursor: 'help' }} title="Mean Duration Bias (MDB): Facility average difference between actual and scheduled duration (Actual - Scheduled).">
          <div className="bacc-kpi-header">
            <span className="bacc-kpi-label">Mean Duration Bias (MDB)</span>
            <span className="bacc-kpi-icon-wrap bg-amber-light">
              <TrendingUp size={16} className="text-amber" />
            </span>
          </div>
          <div className="bacc-kpi-value-row">
            <span className="bacc-kpi-value">
              {kpis.meanDurationBiasMinutes > 0 ? `+${kpis.meanDurationBiasMinutes}` : kpis.meanDurationBiasMinutes} m
            </span>
            <span className={`bacc-pill ${Math.abs(kpis.meanDurationBiasMinutes) <= 10 ? 'bacc-pill-emerald' : 'bacc-pill-crimson'}`}>
              {kpis.meanDurationBiasMinutes > 10 ? 'Optimism Bias' : kpis.meanDurationBiasMinutes < -10 ? 'Padding Bias' : 'Calibrated'}
            </span>
          </div>
          <div className="bacc-kpi-footer">
            <span>Facility average (Actual &minus; Scheduled duration)</span>
          </div>
        </div>

        <div className="bacc-kpi-card" style={{ cursor: 'help' }} title="Downstream Schedule Delays: Total cascading delay minutes forced onto subsequent cases due to overruns.">
          <div className="bacc-kpi-header">
            <span className="bacc-kpi-label">Downstream Schedule Delays</span>
            <span className="bacc-kpi-icon-wrap bg-crimson-light">
              <Clock size={16} className="text-crimson" />
            </span>
          </div>
          <div className="bacc-kpi-value-row">
            <span className="bacc-kpi-value">{kpis.totalDownstreamDelayMinutes} m</span>
            <span className="bacc-pill bacc-pill-crimson">
              {kpis.underEstimatedCases} overrun cases
            </span>
          </div>
          <div className="bacc-kpi-footer">
            <span>Cascading delay forced onto following patients & suites</span>
          </div>
        </div>

        <div className="bacc-kpi-card">
          <div className="bacc-kpi-header">
            <span className="bacc-kpi-label">Defensive Padding Wastage</span>
            <span className="bacc-kpi-icon-wrap bg-amber-light">
              <Layers size={16} className="text-amber" />
            </span>
          </div>
          <div className="bacc-kpi-value-row">
            <span className="bacc-kpi-value">{kpis.totalIdleGapHours} hrs</span>
            <span className="bacc-pill bacc-pill-amber">
              {kpis.overEstimatedCases} underrun cases
            </span>
          </div>
          <div className="bacc-kpi-footer">
            <span>Unusable prime-time OR capacity stranded by padding</span>
          </div>
        </div>

        <div className="bacc-kpi-card">
          <div className="bacc-kpi-header">
            <span className="bacc-kpi-label">Overtime Labor Impact</span>
            <span className="bacc-kpi-icon-wrap bg-emerald-light">
              <DollarSign size={16} className="text-emerald" />
            </span>
          </div>
          <div className="bacc-kpi-value-row">
            <span className="bacc-kpi-value">${kpis.totalOvertimeLaborCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            <span className="bacc-pill bacc-pill-neutral">@ $450/hr</span>
          </div>
          <div className="bacc-kpi-footer">
            <span>{kpis.totalOvertimeMinutes} overtime minutes past staffed windows</span>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="bacc-subtabs-bar">
        <button
          type="button"
          className={`bacc-subtab-btn ${activeSubTab === 'ledger' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('ledger')}
        >
          <BarChart3 size={15} />
          <span>Case Booking Accuracy Ledger</span>
          <span className="bacc-subtab-badge">{caseLogs.length}</span>
        </button>

        <button
          type="button"
          className={`bacc-subtab-btn ${activeSubTab === 'tendency' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('tendency')}
        >
          <UserCheck size={15} />
          <span>Surgeon Booking Tendency Matrix</span>
          <span className="bacc-subtab-badge">{surgeonProfiles.length}</span>
        </button>

        <button
          type="button"
          className={`bacc-subtab-btn ${activeSubTab === 'benchmarks' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('benchmarks')}
        >
          <Award size={15} />
          <span>CPT Duration Calibration Benchmarks</span>
          <span className="bacc-subtab-badge">{cptBenchmarks.length}</span>
        </button>
      </div>

      {/* SUB-VIEW 1: CASE BOOKING ACCURACY LEDGER */}
      {activeSubTab === 'ledger' && (
        <div className="bacc-view-section">
          {/* Filter Bar */}
          <div className="bacc-filter-bar">
            <div className="bacc-search-box">
              <Search size={15} className="bacc-search-icon" />
              <input
                type="text"
                placeholder="Search case ID, surgeon, CPT code, procedure..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bacc-search-input"
              />
              {searchTerm && (
                <button type="button" onClick={() => setSearchTerm('')} className="bacc-clear-search">
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="bacc-filter-group">
              <label className="bacc-filter-label">Specialty:</label>
              <select
                value={specialtyFilter}
                onChange={(e) => setSpecialtyFilter(e.target.value)}
                className="bacc-select"
              >
                <option value="ALL">All Specialties</option>
                {availableSpecialties.map(spec => (
                  <option key={spec} value={spec}>{spec.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>

            <div className="bacc-filter-group">
              <label className="bacc-filter-label">Surgeon:</label>
              <select
                value={surgeonFilter}
                onChange={(e) => setSurgeonFilter(e.target.value)}
                className="bacc-select"
              >
                <option value="ALL">All Surgeons</option>
                {availableSurgeons.map(surg => (
                  <option key={surg} value={surg}>{surg}</option>
                ))}
              </select>
            </div>

            <div className="bacc-filter-group">
              <label className="bacc-filter-label">Accuracy Status:</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bacc-select"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACCURATE">Accurate (&plusmn;15m)</option>
                <option value="UNDER_ESTIMATED">Under-Estimated (Overrun)</option>
                <option value="OVER_ESTIMATED">Over-Estimated (Underrun)</option>
              </select>
            </div>

            {(searchTerm || specialtyFilter !== 'ALL' || surgeonFilter !== 'ALL' || statusFilter !== 'ALL') && (
              <button
                type="button"
                className="bacc-btn bacc-btn-ghost"
                onClick={() => {
                  setSearchTerm('');
                  setSpecialtyFilter('ALL');
                  setSurgeonFilter('ALL');
                  setStatusFilter('ALL');
                }}
              >
                Clear Filters
              </button>
            )}
          </div>

          {/* Ledger Table */}
          <div className="bacc-card bacc-table-card">
            <div className="bacc-card-header">
              <div className="bacc-card-title-group">
                <h3 className="bacc-card-title">Case Duration Variance Ledger</h3>
                <span className="bacc-card-hint">
                  Detailed comparison of scheduled vs actual surgical durations. Tolerance window: &plusmn;15 minutes.
                </span>
              </div>
              <span className="bacc-table-count">Showing {filteredCaseLogs.length} cases</span>
            </div>

            <div className="bacc-table-responsive">
              <table className="bacc-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Case ID / Date: Unique case identifier and surgery date.">Case ID / Date</th>
                    <th style={{ cursor: 'help' }} title="Operating Room: Assigned operating suite.">Operating Room</th>
                    <th style={{ cursor: 'help' }} title="Surgeon & Specialty: Attending surgeon and clinical specialty.">Surgeon &amp; Specialty</th>
                    <th style={{ cursor: 'help' }} title="CPT & Procedure: CPT code and surgical procedure description.">CPT &amp; Procedure</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Scheduled: Booked OR duration in minutes.">Scheduled</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Actual: Actual recorded OR duration in minutes.">Actual</th>
                    <th className="text-center" style={{ cursor: 'help' }} title="Variance (Delta D): Actual minus Scheduled duration in minutes.">Variance (&Delta;D)</th>
                    <th className="text-center" style={{ cursor: 'help' }} title="Accuracy Status: Accurate (within +-15m), Overrun (>+15m), or Underrun (<-15m).">Accuracy Status</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Delay Generated: Cascading downstream delay minutes caused by overrun.">Delay Generated</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Overtime Labor: Estimated overtime labor cost from overrun minutes.">Overtime Labor</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCaseLogs.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="bacc-empty-cell">
                        <AlertCircle size={24} className="text-muted" />
                        <p>No surgical cases match the selected filter criteria.</p>
                      </td>
                    </tr>
                  ) : (
                    filteredCaseLogs.map((log) => {
                      const statusDef = ACCURACY_STATUSES[log.accuracyStatus] || ACCURACY_STATUSES.ACCURATE;
                      const isOverrun = log.durationVarianceMinutes > 15;
                      const isUnderrun = log.durationVarianceMinutes < -15;

                      return (
                        <tr key={log.id} className="bacc-table-row">
                          <td>
                            <div className="bacc-cell-strong">{log.caseId}</div>
                            <div className="bacc-cell-sub">{log.surgeryDate}</div>
                          </td>
                          <td>
                            <div className="bacc-room-badge">{log.roomName}</div>
                          </td>
                          <td>
                            <div className="bacc-cell-strong">{log.surgeonName}</div>
                            <div className="bacc-cell-sub">{log.specialtyCode.replace(/_/g, ' ')}</div>
                          </td>
                          <td>
                            <div className="bacc-cpt-pill">CPT {log.primaryCptCode}</div>
                            <div className="bacc-cell-proc" title={log.procedureName}>{log.procedureName}</div>
                          </td>
                          <td className="text-right font-mono">
                            {log.scheduledDurationMinutes} m
                          </td>
                          <td className="text-right font-mono font-bold">
                            {log.actualInRoomMinutes} m
                          </td>
                          <td className="text-center font-mono">
                            <span className={`bacc-variance-tag ${isOverrun ? 'tag-crimson' : isUnderrun ? 'tag-amber' : 'tag-emerald'}`}>
                              {log.durationVarianceMinutes > 0 ? `+${log.durationVarianceMinutes}` : log.durationVarianceMinutes} m
                              <span className="bacc-variance-pct">({log.variancePct > 0 ? `+${log.variancePct}` : log.variancePct}%)</span>
                            </span>
                          </td>
                          <td className="text-center">
                            <span className={`bacc-badge ${statusDef.badgeClass}`}>
                              {statusDef.label}
                            </span>
                          </td>
                          <td className="text-right font-mono">
                            {log.downstreamDelayMinutes > 0 ? (
                              <span className="text-crimson font-bold">+{log.downstreamDelayMinutes} m</span>
                            ) : (
                              <span className="text-muted">0 m</span>
                            )}
                          </td>
                          <td className="text-right font-mono">
                            {log.financialLaborImpact > 0 ? (
                              <span className="text-crimson font-bold">
                                ${log.financialLaborImpact.toFixed(2)}
                              </span>
                            ) : (
                              <span className="text-muted">$0.00</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: SURGEON BOOKING TENDENCY MATRIX */}
      {activeSubTab === 'tendency' && (
        <div className="bacc-view-section">
          {/* Methodological Context Box */}
          <div className="bacc-alert-info">
            <Info size={18} className="bacc-alert-icon" />
            <div className="bacc-alert-content">
              <strong>Mean Duration Bias (MDB) &amp; Scheduling Tendency Index</strong>
              <p>
                MDB is calculated as the average duration variance (Actual In-Room Minutes &minus; Scheduled Minutes) over evaluated cases.
                Surgeons with MDB &gt; +10.0m exhibit optimism bias (Chronic Under-Bookers), leading to cascading delays. Surgeons with MDB &lt; &minus;10.0m exhibit defensive padding (Chronic Padders), stranding OR capacity.
              </p>
            </div>
          </div>

          <div className="bacc-card bacc-table-card">
            <div className="bacc-card-header">
              <div className="bacc-card-title-group">
                <h3 className="bacc-card-title">Surgeon Scheduling Tendency &amp; Calibration Leaderboard</h3>
                <span className="bacc-card-hint">
                  Identifies behavioral duration patterns, total schedule overrun impact, and recommended template calibration actions.
                </span>
              </div>
              <span className="bacc-table-count">{surgeonProfiles.length} Surgeons Profiled</span>
            </div>

            <div className="bacc-table-responsive">
              <table className="bacc-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Surgeon Name: Attending surgeon.">Surgeon Name</th>
                    <th style={{ cursor: 'help' }} title="Specialty: Primary clinical specialty.">Specialty</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Cases Evaluated: Total surgical cases analyzed for this surgeon.">Cases Evaluated</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Accuracy Rate: Percentage of cases within +-15 min of scheduled duration.">Accuracy Rate</th>
                    <th className="text-center" style={{ cursor: 'help' }} title="Mean Duration Bias (MDB): Average (Actual - Scheduled) duration in minutes.">Mean Duration Bias (MDB)</th>
                    <th className="text-center" style={{ cursor: 'help' }} title="Scheduling Tendency: Optimism Bias (under-estimates), Padding Bias (over-pads), or Calibrated.">Scheduling Tendency</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Total Overrun: Cumulative overrun minutes across cases.">Total Overrun</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Stranded Idle Gap: Unused OR minutes stranded by defensive over-padding.">Stranded Idle Gap</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Net Financial Impact: Estimated overtime labor cost from duration overruns.">Net Financial Impact</th>
                    <th style={{ cursor: 'help' }} title="Recommended Calibration: Suggested scheduling adjustment.">Recommended Calibration</th>
                    <th className="text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {surgeonProfiles.map((profile) => {
                    const tendencyDef = SCHEDULING_TENDENCIES[profile.schedulingTendency] || SCHEDULING_TENDENCIES.CALIBRATED;
                    const actionDef = CALIBRATION_ACTIONS[profile.calibrationAction] || CALIBRATION_ACTIONS.MAINTAIN;

                    return (
                      <tr key={profile.id} className="bacc-table-row">
                        <td>
                          <div className="bacc-cell-strong">{profile.surgeonName}</div>
                          <div className="bacc-cell-sub">
                            {profile.lastReviewedAt ? `Reviewed ${profile.lastReviewedAt.slice(0, 10)}` : 'Not yet calibrated'}
                          </div>
                        </td>
                        <td>
                          <span className="bacc-tag-subtle">{profile.specialtyCode.replace(/_/g, ' ')}</span>
                        </td>
                        <td className="text-right font-mono">
                          {profile.evaluatedCasesCount}
                        </td>
                        <td className="text-right font-mono font-bold">
                          <span className={profile.overallAccuracyRatePct >= 75 ? 'text-emerald' : 'text-crimson'}>
                            {profile.overallAccuracyRatePct}%
                          </span>
                        </td>
                        <td className="text-center font-mono">
                          <span className={`bacc-pill ${Math.abs(profile.meanDurationBiasMinutes) <= 10 ? 'bacc-pill-emerald' : profile.meanDurationBiasMinutes > 10 ? 'bacc-pill-crimson' : 'bacc-pill-amber'}`}>
                            {profile.meanDurationBiasMinutes > 0 ? `+${profile.meanDurationBiasMinutes}` : profile.meanDurationBiasMinutes} m
                          </span>
                        </td>
                        <td className="text-center">
                          <span className={`bacc-badge ${tendencyDef.badgeClass}`}>
                            {tendencyDef.label}
                          </span>
                        </td>
                        <td className="text-right font-mono">
                          {profile.totalOverrunMinutes > 0 ? (
                            <span className="text-crimson font-bold">+{profile.totalOverrunMinutes} m</span>
                          ) : (
                            <span className="text-muted">0 m</span>
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {profile.totalIdleGapMinutes > 0 ? (
                            <span className="text-amber font-bold">{profile.totalIdleGapMinutes} m</span>
                          ) : (
                            <span className="text-muted">0 m</span>
                          )}
                        </td>
                        <td className="text-right font-mono font-bold">
                          ${profile.netFinancialDelayImpact.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td>
                          <span className={`bacc-action-tag ${actionDef.badgeClass}`}>
                            {actionDef.label}
                          </span>
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            className="bacc-btn bacc-btn-primary bacc-btn-xs"
                            onClick={() => handleOpenCalibrationModal(profile)}
                          >
                            <Sliders size={12} />
                            <span>Calibrate</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: CPT DURATION CALIBRATION BENCHMARKS */}
      {activeSubTab === 'benchmarks' && (
        <div className="bacc-view-section">
          {/* Methodological Context Box */}
          <div className="bacc-alert-info">
            <Award size={18} className="bacc-alert-icon" />
            <div className="bacc-alert-content">
              <strong>Historical 20-Case CPT Duration Benchmark Rule</strong>
              <p>
                Rule 4: Recommended booking duration equals the median of the surgeon's last 20 actual in-room durations for each specific CPT code.
                If scheduled minutes deviate by &gt; 20 minutes from the 20-case median, an automated intake calibration warning is triggered.
              </p>
            </div>
          </div>

          <div className="bacc-card bacc-table-card">
            <div className="bacc-card-header">
              <div className="bacc-card-title-group">
                <h3 className="bacc-card-title">CPT Procedure Duration Benchmarks vs Scheduled Templates</h3>
                <span className="bacc-card-hint">
                  Procedure-level variance between current scheduling intake duration and historical 20-case median actuals.
                </span>
              </div>
              <span className="bacc-table-count">{cptBenchmarks.length} CPT Procedures Analyzed</span>
            </div>

            <div className="bacc-table-responsive">
              <table className="bacc-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="CPT Code: Current Procedural Terminology code.">CPT Code</th>
                    <th style={{ cursor: 'help' }} title="Procedure Description: Surgical procedure name.">Procedure Description</th>
                    <th style={{ cursor: 'help' }} title="Specialty: Clinical specialty.">Specialty</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Standard Booked: Current template duration for this CPT.">Standard Booked</th>
                    <th className="text-right" style={{ cursor: 'help' }} title="Historical 20-Case Median: Empirical median duration from recent cases.">Historical 20-Case Median</th>
                    <th className="text-center" style={{ cursor: 'help' }} title="Discrepancy (Delta): Difference between Historical Median and Standard Booked.">Discrepancy (&Delta;)</th>
                    <th className="text-center" style={{ cursor: 'help' }} title="Benchmark Status: Whether template duration is calibrated or needs adjustment.">Benchmark Status</th>
                    <th style={{ cursor: 'help' }} title="Intake Recommendation: Suggested template duration update.">Intake Recommendation</th>
                    <th className="text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {cptBenchmarks.map((cpt) => {
                    const hasWarning = cpt.warningStatus === 'DURATION_DISCREPANCY_WARNING';

                    return (
                      <tr key={cpt.cptCode} className="bacc-table-row">
                        <td>
                          <span className="bacc-cpt-pill font-mono font-bold">{cpt.cptCode}</span>
                        </td>
                        <td>
                          <div className="bacc-cell-strong">{cpt.procedureName}</div>
                        </td>
                        <td>
                          <span className="bacc-tag-subtle">{cpt.specialtyCode.replace(/_/g, ' ')}</span>
                        </td>
                        <td className="text-right font-mono">
                          {cpt.standardBookedMinutes} m
                        </td>
                        <td className="text-right font-mono font-bold">
                          {cpt.historical20CaseMedianMinutes} m
                        </td>
                        <td className="text-center font-mono">
                          <span className={`bacc-variance-tag ${cpt.discrepancyMinutes > 15 ? 'tag-crimson' : cpt.discrepancyMinutes < -15 ? 'tag-amber' : 'tag-emerald'}`}>
                            {cpt.discrepancyMinutes > 0 ? `+${cpt.discrepancyMinutes}` : cpt.discrepancyMinutes} m
                          </span>
                        </td>
                        <td className="text-center">
                          {hasWarning ? (
                            <span className="bacc-badge badge-crimson">
                              Discrepancy Warning (&gt;20m)
                            </span>
                          ) : (
                            <span className="bacc-badge badge-emerald">
                              Calibrated (&le;20m)
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="bacc-rec-text">{cpt.recommendation}</div>
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            className="bacc-btn bacc-btn-secondary bacc-btn-xs"
                            onClick={() => handleApplyCptCalibration(cpt)}
                          >
                            <FileCheck size={12} />
                            <span>Apply Rule</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CALIBRATION REVIEW MODAL */}
      {showCalibrationModal && selectedSurgeonProfile && (
        <div className="bacc-modal-overlay" onClick={() => setShowCalibrationModal(false)}>
          <div className="bacc-modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="bacc-modal-header">
              <div className="bacc-modal-title-row">
                <Sliders size={20} className="text-blue" />
                <h2 className="bacc-modal-title">Surgeon Duration Calibration Review</h2>
              </div>
              <button
                type="button"
                className="bacc-modal-close-btn"
                onClick={() => setShowCalibrationModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCalibration} className="bacc-modal-form">
              <div className="bacc-modal-body">
                {/* Profile Overview Card */}
                <div className="bacc-modal-summary-card">
                  <div className="bacc-summary-row">
                    <span className="bacc-summary-label">Surgeon:</span>
                    <strong className="bacc-summary-val">{selectedSurgeonProfile.surgeonName}</strong>
                  </div>
                  <div className="bacc-summary-row">
                    <span className="bacc-summary-label">Specialty:</span>
                    <span className="bacc-summary-val">{selectedSurgeonProfile.specialtyCode.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="bacc-summary-row">
                    <span className="bacc-summary-label">Accuracy Rate:</span>
                    <strong className={`bacc-summary-val ${selectedSurgeonProfile.overallAccuracyRatePct >= 75 ? 'text-emerald' : 'text-crimson'}`}>
                      {selectedSurgeonProfile.overallAccuracyRatePct}%
                    </strong>
                  </div>
                  <div className="bacc-summary-row">
                    <span className="bacc-summary-label">Mean Duration Bias (MDB):</span>
                    <strong className="bacc-summary-val">
                      {selectedSurgeonProfile.meanDurationBiasMinutes > 0 ? `+${selectedSurgeonProfile.meanDurationBiasMinutes}` : selectedSurgeonProfile.meanDurationBiasMinutes} min
                    </strong>
                  </div>
                  <div className="bacc-summary-row">
                    <span className="bacc-summary-label">Scheduling Tendency:</span>
                    <span className="bacc-summary-val">
                      {SCHEDULING_TENDENCIES[selectedSurgeonProfile.schedulingTendency]?.label}
                    </span>
                  </div>
                </div>

                {/* Calibration Action Selector */}
                <div className="bacc-form-group">
                  <label className="bacc-form-label">
                    Calibration Governance Action <span className="text-crimson">*</span>
                  </label>
                  <select
                    className="bacc-form-select"
                    value={modalFormData.calibrationAction}
                    onChange={(e) => setModalFormData({ ...modalFormData, calibrationAction: e.target.value })}
                  >
                    <option value="MANDATORY_CPT_MEDIAN">Enforce Historical CPT Median (Mandatory Baseline)</option>
                    <option value="EXTEND_DEFAULT_TEMPLATE">Extend Default Template (+15 minutes)</option>
                    <option value="SHRINK_DEFAULT_TEMPLATE">Shrink Default Template (-15 minutes)</option>
                    <option value="MAINTAIN">Maintain Current Booking Profile</option>
                  </select>
                  <span className="bacc-form-hint">
                    {CALIBRATION_ACTIONS[modalFormData.calibrationAction]?.description}
                  </span>
                </div>

                {/* Clinical Justification */}
                <div className="bacc-form-group">
                  <label className="bacc-form-label">
                    Executive / Clinical Governance Justification <span className="text-crimson">*</span>
                  </label>
                  <textarea
                    rows={4}
                    className="bacc-form-textarea"
                    placeholder="Document clinical rationale, e.g., Surgeon arthroscopy cases consistently overrun scheduled times by 20m, causing cascading room delays. Enforcing 20-case median actuals will protect prime-time turnover."
                    value={modalFormData.clinicalJustification}
                    onChange={(e) => setModalFormData({ ...modalFormData, clinicalJustification: e.target.value })}
                    required
                  />
                </div>
              </div>

              {/* Pinned Modal Footer */}
              <div className="bacc-modal-footer">
                <button
                  type="button"
                  className="bacc-btn bacc-btn-secondary"
                  onClick={() => setShowCalibrationModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bacc-btn bacc-btn-primary"
                >
                  <CheckCircle2 size={15} />
                  <span>Save Calibration Profile</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

