import React, { useState, useMemo } from 'react';
import {
  Target,
  Layers,
  Sliders,
  CheckCircle,
  AlertCircle,
  Lock,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  X,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  DollarSign,
  TrendingUp,
  Activity,
  FileSpreadsheet,
  PieChart,
  HelpCircle,
  BarChart3,
  RefreshCw
} from 'lucide-react';
import {
  getBreakEvenAnalysis,
  getBreakEvenTelemetry,
  simulateBreakEvenSensitivity,
  approveAndFreezeBreakEvenModel,
  MODEL_STATUSES
} from '../services/breakEvenService';
import { buildLiveManagementPnlAndCash } from '../services/liveCaseLogAnalyticsService.js';
import { loadFacilityOpexConfig, FacilityBaselineInputsBar } from '../utils/facilityOpexConfig.js';
import { computeBreakEvenModel } from '../utils/financialMetricEngine.js';
import { buildBreakEvenChart, compactCurrency } from '../utils/breakEvenChart.js';
import './BreakEvenView.css';

export default function BreakEvenView({
  surgeries,
  surgeons = [],
  operatingRooms = [],
  activeFacility = 'fac-naples-01'
}) {
  const facilityId = typeof activeFacility === 'object' && activeFacility !== null
    ? (activeFacility.id || 'fac-naples-01')
    : (activeFacility || 'fac-naples-01');
  const facilityName = activeFacility?.name || 'Naples Surgery Center';
  const isLiveMode = Array.isArray(surgeries);
  const [opexConfig, setOpexConfig] = useState(() => loadFacilityOpexConfig(facilityId));

  const [modelCode, setModelCode] = useState('BE2026_M10_BASE');
  const [showDrawer, setShowDrawer] = useState(false);
  const [freezeNotice, setFreezeNotice] = useState(null);

  // Sensitivity simulation state
  const [targetEbitda, setTargetEbitda] = useState(240000);
  const [supplyInflationPercent, setSupplyInflationPercent] = useState(0);
  const [reimbursementChangePercent, setReimbursementChangePercent] = useState(0);
  const [fixedCostShift, setFixedCostShift] = useState(0);

  const liveBundle = useMemo(() => {
    if (!isLiveMode) return null;
    return buildLiveManagementPnlAndCash(surgeries, surgeons, operatingRooms, opexConfig, activeFacility);
  }, [isLiveMode, surgeries, surgeons, operatingRooms, opexConfig, activeFacility]);

  const { analysis, telemetry } = useMemo(() => {
    if (!isLiveMode) {
      return {
        analysis: getBreakEvenAnalysis(facilityId, modelCode),
        telemetry: getBreakEvenTelemetry(facilityId, modelCode)
      };
    }
    const be = liveBundle?.breakEven;
    const m = be?.model || {};
    const days = opexConfig.operatingDaysPerMonth || 21;
    const activePeriod = liveBundle?.pnlPeriods?.[0];
    const totalCm = activePeriod?.directClinicalMargin || 0;
    const ebitdaVal = activePeriod?.ebitda ?? -(opexConfig.monthlyFixedOpex || 0);
    const fullModel = {
      ...m,
      status: MODEL_STATUSES.ACTIVE_BENCHMARK,
      approvedAt: new Date().toISOString().slice(0, 10),
      frozenHash: 'LIVE-COMPUTED-BASELINE',
      baselinePeriodCode: m.periodCode || 'NONE',
      operatingDaysPerMonth: days,
      totalVariableCosts: activePeriod?.totalDirectCosts || 0,
      totalContributionMargin: totalCm,
      actualEbitda: ebitdaVal
    };
    const dailyBe = days > 0 ? Number(((m.breakEvenCases || 0) / days).toFixed(1)) : 0;
    return {
      analysis: { model: fullModel, specialties: be?.specialties || [] },
      telemetry: {
        ...fullModel,
        status: MODEL_STATUSES.ACTIVE_BENCHMARK,
        dailyBreakEvenCases: dailyBe
      }
    };
  }, [isLiveMode, liveBundle, facilityId, modelCode, opexConfig]);

  // Simulation result
  const simulation = useMemo(() => {
    if (!analysis || !analysis.model) return null;
    return simulateBreakEvenSensitivity(analysis.model, {
      targetEbitda,
      supplyInflationPercent,
      reimbursementChangePercent,
      fixedCostShift
    });
  }, [analysis, targetEbitda, supplyInflationPercent, reimbursementChangePercent, fixedCostShift]);

  // Canonical break-even model (financialMetricEngine) drives the CVP chart; no hardcoded figures.
  const beModel = useMemo(() => {
    const m = analysis?.model || {};
    return computeBreakEvenModel({
      revenuePerCase: m.averageRevenuePerCase,
      variableCostPerCase: m.averageVariableCostPerCase,
      fixedOpex: m.fixedOverheadCosts,
      actualCases: m.actualCases
    });
  }, [analysis]);
  const beChart = useMemo(() => buildBreakEvenChart(beModel), [beModel]);
  const beUnavailableText = {
    NO_CASE_REVENUE: 'Insufficient data: no recognized case revenue in the selected period.',
    FIXED_OPEX_NOT_CONFIGURED: 'Insufficient data: fixed operating expenses are not configured (Facility Baseline Inputs).',
    NON_POSITIVE_CONTRIBUTION: 'Break-even not reachable: variable cost per case is at or above revenue per case.',
    NO_MODEL: 'Insufficient data to build a break-even model.'
  };

  const handleApproveAndFreeze = () => {
    try {
      const res = approveAndFreezeBreakEvenModel(modelCode, '00000000-0000-0000-0000-000000000001');
      setFreezeNotice(`Cryptographically sealed break-even model with SHA-256: ${res.frozenHash.slice(0, 16)}...`);
      setTimeout(() => setFreezeNotice(null), 6000);
    } catch (err) {
      console.error('Freeze error:', err);
    }
  };

  const handleResetSimulation = () => {
    setTargetEbitda(240000);
    setSupplyInflationPercent(0);
    setReimbursementChangePercent(0);
    setFixedCostShift(0);
  };

  const formatCurrency = (val, maxDecimals = 2) => {
    if (val === undefined || val === null || isNaN(val)) return '$0';
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: maxDecimals, maximumFractionDigits: maxDecimals
    }).format(val);
  };

  const formatPercent = (val) => {
    if (val === undefined || val === null || isNaN(val)) return '0.0%';
    return `${Number(val).toFixed(1)}%`;
  };

  if (!analysis || !telemetry) {
    return (
      <div className="be-container">
        <div className="be-loading">Loading Break-Even Analysis Engine...</div>
      </div>
    );
  }

  const { model, specialties } = analysis;

  return (
    <div className="be-container">
      {/* Freeze Alert Banner */}
      {freezeNotice && (
        <div className="be-freeze-banner">
          <CheckCircle size={18} className="text-emerald" />
          <span>{freezeNotice}</span>
          <button className="be-btn-banner-close" onClick={() => setFreezeNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header Card */}
      <div className="be-header-card">
        <div className="be-header-left">
          <div className="be-header-badges">
            <span className="be-badge-facility">{facilityName}</span>
            <span className="be-badge-phase">Phase E4 - Module 14</span>
            <span className="be-badge-status">
              <Lock size={12} /> {telemetry.status}
            </span>
            <span className="be-badge-period">
              Baseline: {model?.baselinePeriodCode || 'LIVE'}
            </span>
          </div>
          <h2 className="be-header-title">Break-Even Analysis & Cost-Volume-Profit (CVP) Engine</h2>
          <p className="be-header-subtitle">
            Deterministic CVP modeling segregating Facility Baseline Fixed Overhead from live surgical variable costs per case.
          </p>
        </div>

        <div className="be-header-actions">
          <button className="be-btn-secondary" onClick={() => setShowDrawer(true)}>
            <Sliders size={16} />
            <span>Overhead & Parameters</span>
          </button>
          <button className="be-btn-primary" onClick={handleApproveAndFreeze}>
            <ShieldCheck size={16} />
            <span>Approve & Freeze Seal</span>
          </button>
        </div>
      </div>

      {isLiveMode && (
        <FacilityBaselineInputsBar config={opexConfig} onUpdate={setOpexConfig} facilityId={facilityId} />
      )}

      {/* Executive CVP Ribbon */}
      <div className="be-ribbon-grid">
        {/* Card 1: Break-Even Volume */}
        <div className="be-ribbon-card">
          <div className="be-card-top">
            <span className="be-card-label">MONTHLY BREAK-EVEN VOLUME</span>
            <Target size={16} className="text-sky" />
          </div>
          <div className="be-card-value font-mono">
            {telemetry.breakEvenCases} <span className="be-card-unit">cases</span>
          </div>
          <div className="be-card-meta">
            <span className="be-meta-pill neutral">Daily Run: {telemetry.dailyBreakEvenCases} cases</span>
            <span className="be-meta-sub">{model?.operatingDaysPerMonth || 21} operating days / {Math.max(1, operatingRooms?.length || 1)} ORs</span>
          </div>
        </div>

        {/* Card 2: Break-Even Revenue */}
        <div className="be-ribbon-card">
          <div className="be-card-top">
            <span className="be-card-label">BREAK-EVEN REVENUE</span>
            <DollarSign size={16} className="text-amber" />
          </div>
          <div className="be-card-value font-mono">
            {formatCurrency(telemetry.breakEvenRevenue)}
          </div>
          <div className="be-card-meta">
            <span className="be-meta-pill neutral">CMR: {formatPercent(telemetry.contributionMarginRatio * 100)}</span>
            <span className="be-meta-sub">Fixed Cost / CM Ratio</span>
          </div>
        </div>

        {/* Card 3: Unit Contribution Margin */}
        <div className="be-ribbon-card">
          <div className="be-card-top">
            <span className="be-card-label">AVG CONTRIBUTION MARGIN</span>
            <TrendingUp size={16} className="text-emerald" />
          </div>
          <div className="be-card-value font-mono text-emerald">
            {formatCurrency(telemetry.unitContributionMargin)} <span className="be-card-unit">/ case</span>
          </div>
          <div className="be-card-meta">
            <span className="be-meta-pill favorable">{formatPercent((telemetry.contributionMarginRatio || 0) * 100)} of NPR</span>
            <span className="be-meta-sub">Rev: {formatCurrency(telemetry.averageRevenuePerCase)} - VC: {formatCurrency(telemetry.averageVariableCostPerCase)}</span>
          </div>
        </div>

        {/* Card 4: Margin of Safety */}
        <div className="be-ribbon-card">
          <div className="be-card-top">
            <span className="be-card-label">MARGIN OF SAFETY (MOS)</span>
            <ShieldCheck size={16} className="text-emerald" />
          </div>
          <div className="be-card-value font-mono text-emerald">
            {telemetry.marginOfSafetyCases} <span className="be-card-unit">cases ({formatPercent(telemetry.marginOfSafetyPercent)})</span>
          </div>
          <div className="be-card-meta">
            <span className={`be-meta-pill ${telemetry.marginOfSafetyCases >= 0 ? 'favorable' : 'unfavorable'}`}>{formatPercent(telemetry.marginOfSafetyPercent)} Buffer</span>
            <span className="be-meta-sub">Actual: {telemetry.actualCases} cases</span>
          </div>
        </div>

        {/* Card 5: Operating Leverage */}
        <div className="be-ribbon-card">
          <div className="be-card-top">
            <span className="be-card-label">OPERATING LEVERAGE (DOL)</span>
            <Activity size={16} className="text-sky" />
          </div>
          <div className="be-card-value font-mono">
            {Number(telemetry.degreeOfOperatingLeverage || 0).toFixed(2)}x
          </div>
          <div className="be-card-meta">
            <span className="be-meta-pill neutral">CM / EBITDA</span>
            <span className="be-meta-sub">CM: {formatCurrency(model?.totalContributionMargin || 0)}</span>
          </div>
        </div>
      </div>

      {/* Main Grid: CVP Visual Chart & Sensitivity Simulator */}
      <div className="be-analytics-grid">
        {/* Visual CVP Break-Even Graph */}
        <div className="be-card be-chart-card">
          <div className="be-card-header">
            <div>
              <h3 className="be-section-title">Cost-Volume-Profit (CVP) Break-Even Curve</h3>
              <p className="be-section-sub">
                Linear crossover of Total Net Patient Revenue against Fixed ({formatCurrency(telemetry.fixedOverheadCosts)}) and Variable ({formatCurrency(telemetry.averageVariableCostPerCase)}/case) costs
              </p>
            </div>
            <div className="be-chart-legend">
              <span className="be-legend-item"><span className="be-legend-dot blue"></span> Revenue</span>
              <span className="be-legend-item"><span className="be-legend-dot red"></span> Total Costs</span>
              <span className="be-legend-item"><span className="be-legend-dot dashed"></span> Fixed Costs ({formatCurrency(telemetry.fixedOverheadCosts)})</span>
            </div>
          </div>

          <div className="be-cvp-graph-container">
            <svg viewBox="0 0 700 320" className="be-cvp-svg" preserveAspectRatio="none">
              <defs>
                <linearGradient id="profitZoneGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.03" />
                </linearGradient>
                <linearGradient id="lossZoneGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#ef4444" stopOpacity="0.20" />
                  <stop offset="100%" stopColor="#ef4444" stopOpacity="0.03" />
                </linearGradient>
              </defs>

              {!beChart.available ? (
                <text x="370" y="160" className="be-svg-point-label" textAnchor="middle" data-testid="be-chart-unavailable">
                  {beUnavailableText[beChart.reason] || beUnavailableText.NO_MODEL}
                </text>
              ) : (
                <g data-testid="be-chart">
                  {beChart.yTicks.map((t) => (
                    <g key={`y-${t.y}`}>
                      <line x1="80" y1={t.y} x2="660" y2={t.y} stroke="#334155" strokeDasharray="3,3" opacity="0.3" />
                      <text x="70" y={t.y + 4} className="be-svg-axis-label" textAnchor="end">{t.label}</text>
                    </g>
                  ))}
                  <line x1="80" y1="280" x2="660" y2="280" stroke="#64748b" strokeWidth="1.5" />
                  <line x1="80" y1="30" x2="80" y2="280" stroke="#64748b" strokeWidth="1.5" />
                  {beChart.xTicks.map((t) => (
                    <text key={`x-${t.x}`} x={t.x} y="300" className="be-svg-axis-label" textAnchor="middle">{t.label}</text>
                  ))}

                  <polygon points={beChart.lossZone.map((p) => `${p.x},${p.y}`).join(' ')} fill="url(#lossZoneGradient)" />
                  {beChart.profitZone && (
                    <polygon points={beChart.profitZone.map((p) => `${p.x},${p.y}`).join(' ')} fill="url(#profitZoneGradient)" />
                  )}

                  <line x1={beChart.fixedLine[0].x} y1={beChart.fixedLine[0].y} x2={beChart.fixedLine[1].x} y2={beChart.fixedLine[1].y} stroke="#f59e0b" strokeWidth="2" strokeDasharray="4,4" />
                  <text x="662" y={beChart.fixedLine[1].y - 4} className="be-svg-line-label text-amber" textAnchor="end">Fixed OpEx: {compactCurrency(beModel.fixedOpex)}</text>
                  <line x1={beChart.totalCostLine[0].x} y1={beChart.totalCostLine[0].y} x2={beChart.totalCostLine[1].x} y2={beChart.totalCostLine[1].y} stroke="#ef4444" strokeWidth="2.5" />
                  <line x1={beChart.revenueLine[0].x} y1={beChart.revenueLine[0].y} x2={beChart.revenueLine[1].x} y2={beChart.revenueLine[1].y} stroke="#0284c7" strokeWidth="2.5" />

                  <line x1={beChart.breakEvenPoint.x} y1={beChart.breakEvenPoint.y} x2={beChart.breakEvenPoint.x} y2="280" stroke="#0f766e" strokeWidth="1.5" strokeDasharray="3,3" />
                  <circle cx={beChart.breakEvenPoint.x} cy={beChart.breakEvenPoint.y} r="6" fill="#0d9488" stroke="#ffffff" strokeWidth="2" />
                  <text x={beChart.breakEvenPoint.x} y={beChart.breakEvenPoint.y - 15} className="be-svg-point-label" textAnchor="middle">
                    Break-Even: {beModel.breakEvenCases} Cases ({compactCurrency(beModel.breakEvenRevenue)})
                  </text>

                  {beModel.actualCases > 0 && (
                    <g>
                      <line x1={beChart.actualRevenuePoint.x} y1={Math.min(beChart.actualRevenuePoint.y, beChart.actualCostPoint.y)} x2={beChart.actualRevenuePoint.x} y2="280" stroke="#10b981" strokeWidth="1.5" strokeDasharray="3,3" />
                      <circle cx={beChart.actualRevenuePoint.x} cy={beChart.actualRevenuePoint.y} r="5" fill="#0284c7" stroke="#ffffff" strokeWidth="2" />
                      <circle cx={beChart.actualCostPoint.x} cy={beChart.actualCostPoint.y} r="5" fill="#ef4444" stroke="#ffffff" strokeWidth="2" />
                      <line x1={beChart.marginOfSafety.x1} y1="265" x2={beChart.marginOfSafety.x2} y2="265" stroke={beModel.marginOfSafetyCases >= 0 ? '#10b981' : '#ef4444'} strokeWidth="2" />
                      <text x={(beChart.marginOfSafety.x1 + beChart.marginOfSafety.x2) / 2} y="258" className="be-svg-mos-label" textAnchor="middle">
                        Margin of Safety: {beModel.marginOfSafetyCases} Cases{beModel.marginOfSafetyPct !== null ? ` (${beModel.marginOfSafetyPct}%)` : ''}
                      </text>
                    </g>
                  )}
                </g>
              )}
            </svg>
          </div>

          <div className="be-graph-footer">
            <div className="be-footer-stat">
              <span className="be-fstat-label">Actual Volume:</span>
              <span className="be-fstat-val">{telemetry.actualCases} Cases</span>
            </div>
            <div className="be-footer-stat">
              <span className="be-fstat-label">Net Patient Revenue:</span>
              <span className="be-fstat-val">{formatCurrency(telemetry.actualRevenue)}</span>
            </div>
            <div className="be-footer-stat">
              <span className="be-fstat-label">Total Variable Cost:</span>
              <span className="be-fstat-val">{formatCurrency(model?.totalVariableCosts ?? (telemetry.actualCases * telemetry.averageVariableCostPerCase))}</span>
            </div>
            <div className="be-footer-stat">
              <span className="be-fstat-label">Fixed Overhead:</span>
              <span className="be-fstat-val">{formatCurrency(telemetry.fixedOverheadCosts)}</span>
            </div>
            <div className="be-footer-stat highlight">
              <span className="be-fstat-label">Operating EBITDA:</span>
              <span className="be-fstat-val text-emerald">{formatCurrency(model?.actualEbitda ?? (telemetry.actualRevenue - (telemetry.actualCases * telemetry.averageVariableCostPerCase) - telemetry.fixedOverheadCosts))}</span>
            </div>
          </div>
        </div>

        {/* Target Profit & Sensitivity Simulator */}
        <div className="be-card be-sim-card">
          <div className="be-card-header">
            <div>
              <h3 className="be-section-title">Target Profit & Sensitivity Simulator</h3>
              <p className="be-section-sub">Simulate required volume for EBITDA goals and stress-test cost inflation</p>
            </div>
            <button className="be-btn-reset" onClick={handleResetSimulation} title="Reset to Baseline">
              <RefreshCw size={14} />
              <span>Reset</span>
            </button>
          </div>

          <div className="be-sliders-container">
            {/* Slider 1: Target EBITDA */}
            <div className="be-slider-group">
              <div className="be-slider-header">
                <span className="be-slabel">Target Monthly EBITDA:</span>
                <span className="be-sval font-mono text-emerald">{formatCurrency(targetEbitda)}</span>
              </div>
              <input
                type="range"
                min="0"
                max="500000"
                step="10000"
                value={targetEbitda}
                onChange={(e) => setTargetEbitda(Number(e.target.value))}
                className="be-slider"
              />
              <div className="be-slider-ticks">
                <span>$0</span>
                <span>{compactCurrency(telemetry.actualEbitda)} (Actual)</span>
                <span>$500k</span>
              </div>
            </div>

            {/* Slider 2: Supply & Implant Inflation */}
            <div className="be-slider-group">
              <div className="be-slider-header">
                <span className="be-slabel">Supply / Implant Inflation:</span>
                <span className={`be-sval font-mono ${supplyInflationPercent > 0 ? 'text-amber' : 'text-slate'}`}>
                  {supplyInflationPercent > 0 ? `+${supplyInflationPercent}%` : `${supplyInflationPercent}%`}
                </span>
              </div>
              <input
                type="range"
                min="-10"
                max="25"
                step="1"
                value={supplyInflationPercent}
                onChange={(e) => setSupplyInflationPercent(Number(e.target.value))}
                className="be-slider"
              />
              <div className="be-slider-ticks">
                <span>-10%</span>
                <span>0% (Baseline)</span>
                <span>+25%</span>
              </div>
            </div>

            {/* Slider 3: Reimbursement Compression */}
            <div className="be-slider-group">
              <div className="be-slider-header">
                <span className="be-slabel">Payer Contract Yield Shift:</span>
                <span className={`be-sval font-mono ${reimbursementChangePercent >= 0 ? 'text-emerald' : 'text-crimson'}`}>
                  {reimbursementChangePercent > 0 ? `+${reimbursementChangePercent}%` : `${reimbursementChangePercent}%`}
                </span>
              </div>
              <input
                type="range"
                min="-15"
                max="15"
                step="1"
                value={reimbursementChangePercent}
                onChange={(e) => setReimbursementChangePercent(Number(e.target.value))}
                className="be-slider"
              />
              <div className="be-slider-ticks">
                <span>-15%</span>
                <span>0% (Baseline)</span>
                <span>+15%</span>
              </div>
            </div>
          </div>

          {/* Simulation Output Cards */}
          {simulation && (
            <div className="be-sim-results">
              <div className="be-sim-result-box">
                <span className="be-sim-box-label">REQUIRED CASES FOR TARGET</span>
                <span className="be-sim-box-val font-mono text-emerald">
                  {simulation.targetCases} <span className="be-card-unit">cases</span>
                </span>
                <span className="be-sim-box-sub">
                  {(simulation.targetCases / 21).toFixed(1)} cases / day
                </span>
              </div>

              <div className="be-sim-result-box">
                <span className="be-sim-box-label">ADJUSTED BREAK-EVEN</span>
                <span className="be-sim-box-val font-mono">
                  {simulation.breakEvenCases} <span className="be-card-unit">cases</span>
                </span>
                <span className="be-sim-box-sub">
                  Rev: {formatCurrency(simulation.breakEvenRevenue)}
                </span>
              </div>

              <div className="be-sim-result-box">
                <span className="be-sim-box-label">ADJUSTED UNIT CM</span>
                <span className="be-sim-box-val font-mono text-sky">
                  {formatCurrency(simulation.adjustedUnitCm)}
                </span>
                <span className="be-sim-box-sub">
                  CMR: {formatPercent(simulation.adjustedCmr * 100)}
                </span>
              </div>

              <div className="be-sim-result-box">
                <span className="be-sim-box-label">PROJECTED MOS BUFFER</span>
                <span className={`be-sim-box-val font-mono ${simulation.marginOfSafetyCases >= 0 ? 'text-emerald' : 'text-crimson'}`}>
                  {simulation.marginOfSafetyCases} <span className="be-card-unit">cases</span>
                </span>
                <span className="be-sim-box-sub">
                  {formatPercent(simulation.marginOfSafetyPercent)} cushion
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Specialty CVP Economics Table */}
      <div className="be-card be-specialties-card">
        <div className="be-card-header">
          <div>
            <h3 className="be-section-title">Specialty-Level Contribution Margins & Break-Even Economics</h3>
            <p className="be-section-sub">
              Procedural unit economics segregating direct implants, supplies, and surgical labor from allocated fixed overhead
            </p>
          </div>
          <div className="be-table-badge">
            5 Active Specialties
          </div>
        </div>

        <div className="be-table-container">
          <table className="be-table">
            <thead>
              <tr>
                <th className="be-th text-left">Specialty Name</th>
                <th className="be-th text-right">Actual Cases</th>
                <th className="be-th text-right">Avg Dur (min)</th>
                <th className="be-th text-right">Revenue / Case</th>
                <th className="be-th text-right">Variable Cost</th>
                <th className="be-th text-right">Unit CM</th>
                <th className="be-th text-right">CM Ratio</th>
                <th className="be-th text-right">Allocated Fixed</th>
                <th className="be-th text-right">Break-Even</th>
                <th className="be-th text-right">Margin of Safety</th>
              </tr>
            </thead>
            <tbody>
              {specialties.map(spec => (
                <tr key={spec.specialtyCode} className="be-tr">
                  <td className="be-td text-left">
                    <div className="be-specialty-name font-medium">{spec.specialtyName}</div>
                    <div className="be-specialty-code font-mono">{spec.specialtyCode}</div>
                  </td>
                  <td className="be-td text-right font-mono">{spec.actualMonthlyCases}</td>
                  <td className="be-td text-right font-mono">{spec.averageCaseDurationMinutes}m</td>
                  <td className="be-td text-right font-mono">{formatCurrency(spec.revenuePerCase)}</td>
                  <td className="be-td text-right font-mono text-slate-400">
                    {formatCurrency(spec.variableCostPerCase)}
                    <span className="be-cost-sub">
                      (Imp: {formatCurrency(spec.implantCostPerCase)} | Sup: {formatCurrency(spec.supplyCostPerCase)})
                    </span>
                  </td>
                  <td className="be-td text-right font-mono font-bold text-emerald">
                    {formatCurrency(spec.unitContributionMargin)}
                  </td>
                  <td className="be-td text-right font-mono">
                    {formatPercent(spec.contributionMarginRatio * 100)}
                  </td>
                  <td className="be-td text-right font-mono text-amber">
                    {formatCurrency(spec.allocatedFixedCost)}
                  </td>
                  <td className="be-td text-right font-mono font-semibold">
                    {spec.specialtyBreakEvenCases} cases
                  </td>
                  <td className="be-td text-right font-mono">
                    <span className={`be-table-pill ${spec.marginOfSafetyCases > 10 ? 'favorable' : (spec.marginOfSafetyCases < 0 ? 'critical' : 'neutral')}`}>
                      {spec.marginOfSafetyCases >= 0 ? '+' : ''}{spec.marginOfSafetyCases} ({formatPercent(spec.marginOfSafetyPercent)})
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="be-tfoot-tr font-bold">
                <td className="be-td text-left">ASC Total / Weighted Average</td>
                <td className="be-td text-right font-mono">{(analysis?.specialties || []).reduce((acc, sp) => acc + (Number(sp.volumeCases) || 0), 0) || telemetry.baselineCases || 0} cases</td>
                <td className="be-td text-right font-mono">{Math.round(telemetry.avgDurationMinutes || 76)}m</td>
                <td className="be-td text-right font-mono">{formatCurrency(telemetry.averageRevenuePerCase)}</td>
                <td className="be-td text-right font-mono">{formatCurrency(telemetry.averageVariableCostPerCase)}</td>
                <td className="be-td text-right font-mono text-emerald">{formatCurrency(telemetry.unitContributionMargin)}</td>
                <td className="be-td text-right font-mono">{formatPercent(telemetry.contributionMarginRatio * 100)}</td>
                <td className="be-td text-right font-mono text-amber">{formatCurrency(telemetry.fixedOverheadCosts)}</td>
                <td className="be-td text-right font-mono">{telemetry.breakEvenCases} cases</td>
                <td className="be-td text-right font-mono">
                  <span className={`be-table-pill ${telemetry.marginOfSafetyCases >= 0 ? 'favorable' : 'critical'}`}>
                    {telemetry.marginOfSafetyCases >= 0 ? '+' : ''}{telemetry.marginOfSafetyCases} ({formatPercent(telemetry.marginOfSafetyPercent)})
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Side Drawer: Overhead Parameters & Cryptographic Seal */}
      {showDrawer && (
        <div className="be-drawer-backdrop" onClick={() => setShowDrawer(false)}>
          <div className="be-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="be-drawer-header">
              <div className="be-dheader-title">
                <Sliders size={18} className="text-sky" />
                <h3>Fixed Overhead & Model Governance</h3>
              </div>
              <button className="be-btn-drawer-close" onClick={() => setShowDrawer(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="be-drawer-content">
              {/* Fixed Cost Decomposition */}
              <div className="be-drawer-section">
                <h4 className="be-dsection-title">Monthly Fixed Overhead Breakdown ({formatCurrency(telemetry.fixedOverheadCosts)})</h4>
                <p className="be-dsection-desc">
                  Committed facility expenses segregated from surgical procedure volume:
                </p>

                <div className="be-breakdown-list">
                  {isLiveMode ? (
                    <div className="be-breakdown-row">
                      <span className="be-brow-label">Monthly Fixed Overhead (Facility Baseline Inputs):</span>
                      <span className="be-brow-val font-mono">{formatCurrency(telemetry.fixedOverheadCosts)} (100.0%)</span>
                    </div>
                  ) : (
                    <>
                      <div className="be-breakdown-row">
                        <span className="be-brow-label">Facility & OR Space Lease:</span>
                        <span className="be-brow-val font-mono">$110,000.00 (45.8%)</span>
                      </div>
                      <div className="be-breakdown-row">
                        <span className="be-brow-label">Clinical Equipment Depreciation:</span>
                        <span className="be-brow-val font-mono">$55,000.00 (22.9%)</span>
                      </div>
                      <div className="be-breakdown-row">
                        <span className="be-brow-label">Administrative, RCM & IT Overhead:</span>
                        <span className="be-brow-val font-mono">$45,000.00 (18.8%)</span>
                      </div>
                      <div className="be-breakdown-row">
                        <span className="be-brow-label">Utilities, Insurance & Licenses:</span>
                        <span className="be-brow-val font-mono">$30,000.00 (12.5%)</span>
                      </div>
                    </>
                  )}
                  <div className="be-breakdown-row total font-bold">
                    <span className="be-brow-label">Total Monthly Fixed Costs:</span>
                    <span className="be-brow-val font-mono text-amber">{formatCurrency(telemetry.fixedOverheadCosts)} (100.0%)</span>
                  </div>
                </div>
              </div>

              {/* Model Provenance & Cryptographic Seal */}
              <div className="be-drawer-section">
                <h4 className="be-dsection-title">Cryptographic Seal & Immutability</h4>
                <div className="be-provenance-box">
                  <div className="be-prow">
                    <span className="be-plabel">Model Code:</span>
                    <span className="be-pval font-mono">{model.modelCode}</span>
                  </div>
                  <div className="be-prow">
                    <span className="be-plabel">Status:</span>
                    <span className="be-pval font-mono text-emerald">{model.status}</span>
                  </div>
                  <div className="be-prow">
                    <span className="be-plabel">Baseline Close:</span>
                    <span className="be-pval font-mono">{model?.baselinePeriodCode || '2026-M10'}</span>
                  </div>
                  <div className="be-prow">
                    <span className="be-plabel">Approved At:</span>
                    <span className="be-pval font-mono">{model.approvedAt ? new Date(model.approvedAt).toLocaleDateString() : 'Pending'}</span>
                  </div>
                  <div className="be-prow">
                    <span className="be-plabel">SHA-256 Audit Seal:</span>
                    <span className="be-pval-hash font-mono">{model.frozenHash}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="be-drawer-footer">
              <button className="be-btn-drawer-action" onClick={() => setShowDrawer(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
