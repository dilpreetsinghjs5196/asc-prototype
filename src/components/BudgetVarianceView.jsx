/**
 * ==============================================================================
 * Phase E1: Budget vs. Actual & Variance Reporting View
 * Module 14: CFO Dashboard & Financial Accounting
 * Description: Executive Budget vs Actual interface featuring responsive 5-card ribbon,
 *              3-way variance waterfall bridge (volume, rate, mix), flexible budgeting,
 *              collapsible categorized statement table, and root cause mitigation drawer.
 * Maestro Clinical Design System: Emerald, Amber, Crimson, Sky, Slate, Neutral
 * Zero Prohibited Accent Tokens
 * ==============================================================================
 */

import React, { useState, useMemo } from 'react';
import {
  DollarSign,
  TrendingUp,
  Clock,
  Layers,
  Search,
  Filter,
  CheckCircle2,
  AlertTriangle,
  Download,
  Lock,
  Unlock,
  X,
  Calendar,
  ChevronDown,
  ChevronRight,
  Sliders,
  Scale
} from 'lucide-react';

import {
  ACCOUNT_CATEGORIES,
  SEVERITY_TIERS,
  getFacilityBudgets,
  getBudgetByIdOrCode,
  getBudgetVarianceLineItems,
  getBvaExecutiveTelemetry,
  approveAndFreezeBudget,
  saveVarianceExplanation,
  isExpenseOrCostCategory
} from '../services/budgetVarianceService.js';
import { buildLiveManagementPnlAndCash } from '../services/liveCaseLogAnalyticsService.js';
import { loadFacilityOpexConfig, FacilityBaselineInputsBar } from '../utils/facilityOpexConfig.js';

import './BudgetVarianceView.css';

// Standard 4-Tier ASC Budget Sections
const BVA_SECTION_CONFIG = [
  {
    key: 'SECTION_VOLUME',
    title: '1. Surgical Case Volume & OR Capacity Drivers',
    lineCodes: ['CASE_VOLUME', 'TOTAL_OR_MINUTES']
  },
  {
    key: 'SECTION_REVENUE',
    title: '2. Gross Patient Revenue, Deductions & Net Patient Revenue (NPR)',
    lineCodes: ['REV_SURGICAL_GROSS', 'DED_CONTRACTUAL_ALLOWANCES', 'NPR']
  },
  {
    key: 'SECTION_DIRECT_COSTS',
    title: '3. Direct Clinical Procedural Costs & Contribution Margin',
    lineCodes: ['COST_IMPLANTS', 'COST_SUPPLIES', 'COST_NURSING_LABOR', 'DIRECT_CLINICAL_MARGIN']
  },
  {
    key: 'SECTION_OVERHEAD_EBITDA',
    title: '4. Facility Operating Expenses, Overhead & Operating EBITDA',
    lineCodes: ['COST_VARIABLE_FACILITY', 'FIXED_OVERHEAD_OPEX', 'EBITDA', 'NET_OPERATING_INCOME']
  }
];

export default function BudgetVarianceView({
  surgeries,
  surgeons = [],
  operatingRooms = [],
  activeFacility = null
}) {
  const rawFacId = activeFacility?.id || (typeof activeFacility === 'string' ? activeFacility : null) || 'fac-naples-01';
  const facilityId = (rawFacId === '00000000-0000-0000-0000-000000000002') ? 'fac-naples-01' : rawFacId;
  const facilityName = activeFacility?.name || 'Naples Surgery Center';
  const isLiveMode = Array.isArray(surgeries);
  const [opexConfig, setOpexConfig] = useState(() => loadFacilityOpexConfig(facilityId));

  // State
  const [selectedBudgetCode, setSelectedBudgetCode] = useState('FY2026_ORIGINAL');
  const [selectedPeriodCode, setSelectedPeriodCode] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [polarityFilter, setPolarityFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedSections, setCollapsedSections] = useState({});

  // Drawers & Modals
  const [selectedLineForDrawer, setSelectedLineForDrawer] = useState(null);
  const [drawerExplanation, setDrawerExplanation] = useState('');
  const [drawerActionPlan, setDrawerActionPlan] = useState('');
  const [feedbackToast, setFeedbackToast] = useState(null);
  const [frozenLiveBudget, setFrozenLiveBudget] = useState(false);

  const liveBundle = useMemo(() => {
    if (!isLiveMode) return null;
    return buildLiveManagementPnlAndCash(surgeries, surgeons, operatingRooms, opexConfig, activeFacility);
  }, [isLiveMode, surgeries, surgeons, operatingRooms, opexConfig, activeFacility]);

  const livePeriods = useMemo(() => liveBundle?.budgetVariances || [], [liveBundle]);
  const activeLivePeriod = useMemo(() => {
    if (livePeriods.length === 0) return null;
    return livePeriods.find(p => p.periodCode === selectedPeriodCode) || livePeriods[0];
  }, [livePeriods, selectedPeriodCode]);

  const availableBudgets = useMemo(() => {
    if (isLiveMode) {
      return [{ id: 'live-budget-baseline', budgetCode: 'FACILITY_BASELINE', budgetName: 'Facility Baseline Inputs Budget', isApproved: frozenLiveBudget, status: frozenLiveBudget ? 'APPROVED_ACTIVE' : 'LIVE_DRAFT' }];
    }
    return getFacilityBudgets(facilityId);
  }, [isLiveMode, facilityId, frozenLiveBudget]);

  const currentBudget = useMemo(() => {
    if (isLiveMode) return availableBudgets[0];
    return getBudgetByIdOrCode(selectedBudgetCode, facilityId) || availableBudgets[0];
  }, [isLiveMode, selectedBudgetCode, facilityId, availableBudgets]);

  const telemetry = useMemo(() => {
    if (isLiveMode) {
      return activeLivePeriod?.telemetry || {
        npr: { actual: 0, budget: opexConfig.budgetNpr || 0, variance: -(opexConfig.budgetNpr || 0), percentVariance: 0, isFavorable: (opexConfig.budgetNpr || 0) <= 0 },
        directCosts: { actual: 0, budget: opexConfig.budgetDirectCost || 0, variance: 0, percentVariance: 0, isFavorable: true },
        ebitda: { actual: -(opexConfig.monthlyFixedOpex || 0), budget: opexConfig.budgetEbitda || 0, variance: 0, percentVariance: 0, isFavorable: false },
        volume: { actual: 0, budget: opexConfig.budgetCases || 0, variance: -(opexConfig.budgetCases || 0), percentVariance: 0, isFavorable: false },
        counts: { total: 0, favorable: 0, unfavorable: 0, critical: 0 }
      };
    }
    return getBvaExecutiveTelemetry(facilityId, selectedPeriodCode || '2026-M10', currentBudget?.id);
  }, [isLiveMode, activeLivePeriod, opexConfig, facilityId, selectedPeriodCode, currentBudget]);

  const lineItems = useMemo(() => {
    if (isLiveMode) {
      const q = searchQuery.trim().toLowerCase();
      return (activeLivePeriod?.lineItems || []).filter(item => {
        const matchCat = categoryFilter === 'ALL' || item.accountCategory === categoryFilter;
        const matchSev = severityFilter === 'ALL' || item.severity === severityFilter;
        const matchPol = polarityFilter === 'ALL'
          || (polarityFilter === 'FAVORABLE' && item.isFavorable)
          || (polarityFilter === 'UNFAVORABLE' && !item.isFavorable);
        const matchSearch = !q || item.lineName.toLowerCase().includes(q) || item.lineCode.toLowerCase().includes(q);
        return matchCat && matchSev && matchPol && matchSearch;
      });
    }
    return getBudgetVarianceLineItems(currentBudget?.id, selectedPeriodCode || '2026-M10', {
      category: categoryFilter,
      severity: severityFilter,
      favorable: polarityFilter,
      search: searchQuery
    });
  }, [isLiveMode, activeLivePeriod, currentBudget?.id, selectedPeriodCode, categoryFilter, severityFilter, polarityFilter, searchQuery]);

  // Group line items into 4 clinical sections
  const groupedSections = useMemo(() => {
    return BVA_SECTION_CONFIG.map((sec) => {
      const secLines = lineItems.filter(item => sec.lineCodes.includes(item.lineCode));
      return {
        ...sec,
        lines: secLines
      };
    }).filter(sec => sec.lines.length > 0);
  }, [lineItems]);

  // Handlers
  const showToast = (message) => {
    setFeedbackToast(message);
    setTimeout(() => setFeedbackToast(null), 3500);
  };

  const toggleSection = (secKey) => {
    setCollapsedSections(prev => ({
      ...prev,
      [secKey]: !prev[secKey]
    }));
  };

  const handleApproveFreeze = () => {
    if (isLiveMode) {
      setFrozenLiveBudget(true);
      showToast(`Live budget baseline snapshot locked for this session view (DB unchanged).`);
      return;
    }
    try {
      const approved = approveAndFreezeBudget(currentBudget.id, 'usr-cfo-001');
      showToast(`Budget ${approved.budgetCode} successfully approved & cryptographically sealed.`);
    } catch (err) {
      showToast(`Approval failed: ${err.message}`);
    }
  };

  const handleOpenDrawer = (line) => {
    setSelectedLineForDrawer(line);
    setDrawerExplanation(line.explanation || '');
    setDrawerActionPlan(line.actionPlan || '');
  };

  const handleSaveDrawer = () => {
    if (!selectedLineForDrawer) return;
    try {
      saveVarianceExplanation(selectedLineForDrawer.id, drawerExplanation, drawerActionPlan, 'usr-cfo-001');
      showToast(`Mitigation plan saved for ${selectedLineForDrawer.lineName}`);
      setSelectedLineForDrawer(null);
    } catch (err) {
      showToast(`Save failed: ${err.message}`);
    }
  };

  const handleExportDossier = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({
      facility: facilityName,
      budget: currentBudget,
      telemetry,
      lineItems
    }, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `BVA_Dossier_${currentBudget?.budgetCode}_${selectedPeriodCode}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast(`BvA Financial Dossier exported successfully.`);
  };

  const formatCurrency = (val) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(val || 0);
  };

  const formatExactCurrency = (val) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(val || 0);
  };

  return (
    <div className="budget-variance-view">
      {/* Toast Feedback */}
      {feedbackToast && (
        <div className="bva-toast">
          <CheckCircle2 size={16} />
          <span>{feedbackToast}</span>
        </div>
      )}

      {/* Header */}
      <div className="bva-header">
        <div className="header-left">
          <div className="header-title-row">
            <h2>Budget vs. Actual (BvA) & Variance Reporting</h2>
            <div className="header-badges-row">
              <span className="badge-facility">{facilityName}</span>
              <span className="badge-module">Phase E1 - Module 14</span>
              {currentBudget?.isApproved ? (
                <span className="badge-budget-status status-approved">
                  <Lock size={12} />
                  APPROVED_ACTIVE
                </span>
              ) : (
                <span className="badge-budget-status status-draft">
                  <Unlock size={12} />
                  {currentBudget?.status || 'DRAFT'}
                </span>
              )}
            </div>
          </div>
          <p className="header-description">
            Managerial budget variance engine reconciling surgical volumes, flexible unit cost baselines, and 3-way volume/rate/mix waterfall decomposition to executive EBITDA.
          </p>
        </div>

        <div className="header-actions">
          <button className="btn-secondary" onClick={handleExportDossier} title="Export audit dossier as JSON">
            <Download size={14} />
            Export BvA Dossier
          </button>
          {!currentBudget?.isApproved && (
            <button className="btn-primary" onClick={handleApproveFreeze} title="Hard-freeze and seal this budget model">
              <Lock size={14} />
              Approve & Freeze
            </button>
          )}
        </div>
      </div>

      {isLiveMode && (
        <FacilityBaselineInputsBar config={opexConfig} onUpdate={setOpexConfig} facilityId={facilityId} />
      )}

      {/* 5-Card CFO Executive Ribbon */}
      <div className="bva-telemetry-ribbon">
        {/* Card 1: Net Patient Revenue */}
        <div className="metric-card">
          <div className="card-top">
            <span className="card-label">NET PATIENT REVENUE</span>
            <DollarSign size={16} className="text-emerald" />
          </div>
          <div className="card-value font-mono">
            {formatCurrency(telemetry?.npr?.actual)}
          </div>
          <div className="card-subtext">
            Budget: <strong className="font-mono">{formatCurrency(telemetry?.npr?.budget)}</strong>
          </div>
          <div className="card-footer-metric">
            <span className={`variance-pill ${telemetry?.npr?.isFavorable ? 'pill-favorable' : 'pill-unfavorable'}`}>
              {telemetry?.npr?.variance >= 0 ? '+' : ''}{formatCurrency(telemetry?.npr?.variance)} ({telemetry?.npr?.percentVariance}%)
            </span>
            <span className="subtext-muted">{telemetry?.npr?.isFavorable ? 'Favorable' : 'Deficit'}</span>
          </div>
        </div>

        {/* Card 2: Direct Clinical Costs */}
        <div className="metric-card">
          <div className="card-top">
            <span className="card-label">DIRECT CLINICAL COSTS</span>
            <Layers size={16} className="text-sky" />
          </div>
          <div className="card-value font-mono highlight-sky">
            {formatCurrency(telemetry?.directCosts?.actual)}
          </div>
          <div className="card-subtext">
            Budget: <strong className="font-mono">{formatCurrency(telemetry?.directCosts?.budget)}</strong>
          </div>
          <div className="card-footer-metric">
            <span className={`variance-pill ${telemetry?.directCosts?.isFavorable ? 'pill-favorable' : 'pill-unfavorable'}`}>
              {telemetry?.directCosts?.variance <= 0 ? '' : '+'}{formatCurrency(telemetry?.directCosts?.variance)} ({telemetry?.directCosts?.percentVariance}%)
            </span>
            <span className="subtext-muted">{telemetry?.directCosts?.isFavorable ? 'Savings' : 'Overrun'}</span>
          </div>
        </div>

        {/* Card 3: Operating EBITDA */}
        <div className="metric-card">
          <div className="card-top">
            <span className="card-label">OPERATING EBITDA</span>
            <TrendingUp size={16} className="text-emerald" />
          </div>
          <div className="card-value font-mono">
            {formatCurrency(telemetry?.ebitda?.actual)}
          </div>
          <div className="card-subtext">
            Target: <strong className="font-mono">{formatCurrency(telemetry?.ebitda?.budget)}</strong>
          </div>
          <div className="card-footer-metric">
            <span className={`variance-pill ${telemetry?.ebitda?.isFavorable ? 'pill-favorable' : 'pill-unfavorable'}`}>
              {telemetry?.ebitda?.variance >= 0 ? '+' : ''}{formatCurrency(telemetry?.ebitda?.variance)} ({telemetry?.ebitda?.percentVariance}%)
            </span>
            <span className="subtext-muted">Cash Yield</span>
          </div>
        </div>

        {/* Card 4: Surgical Case Volume */}
        <div className="metric-card">
          <div className="card-top">
            <span className="card-label">SURGICAL CASE VOLUME</span>
            <Clock size={16} className="text-slate" />
          </div>
          <div className="card-value font-mono">
            {telemetry?.volume?.actual} <span className="text-xs text-slate">cases</span>
          </div>
          <div className="card-subtext">
            Budget: <strong className="font-mono">{telemetry?.volume?.budget} cases</strong>
          </div>
          <div className="card-footer-metric">
            <span className={`variance-pill ${telemetry?.volume?.isFavorable ? 'pill-favorable' : 'pill-unfavorable'}`}>
              {telemetry?.volume?.variance >= 0 ? '+' : ''}{telemetry?.volume?.variance} cases ({telemetry?.volume?.percentVariance}%)
            </span>
            <span className="subtext-muted">Throughput</span>
          </div>
        </div>

        {/* Card 5: Variance Health & Critical Alerts */}
        <div className="metric-card">
          <div className="card-top">
            <span className="card-label">MATERIAL ALERTS</span>
            <AlertTriangle size={16} className={telemetry?.counts?.critical > 0 ? 'text-amber' : 'text-emerald'} />
          </div>
          <div className="card-value font-mono">
            {telemetry?.counts?.critical} <span className="text-xs text-slate">alerts</span>
          </div>
          <div className="card-subtext">
            Line Items: <strong className="font-mono">{telemetry?.counts?.favorable} Fav / {telemetry?.counts?.unfavorable} Unfav</strong>
          </div>
          <div className="card-footer-metric">
            <span className="health-pill">
              {telemetry?.counts?.critical === 0 ? 'Optimal Control' : 'Review Required'}
            </span>
            <span className="subtext-muted">Audit State</span>
          </div>
        </div>
      </div>

      {/* 3-Way Variance Bridge Summary Card */}
      {(() => {
        const budEbitda = Number(telemetry?.ebitda?.budget || 0);
        const actEbitda = Number(telemetry?.ebitda?.actual || 0);
        const diffEbitda = actEbitda - budEbitda;
        const nprDiff = Number(telemetry?.npr?.variance || 0);
        const costDiff = -Number(telemetry?.directCosts?.variance || 0);
        const fixedDiff = Number(diffEbitda - nprDiff - costDiff);
        return (
          <div className="bva-bridge-card">
            <div className="bridge-header">
              <div className="bridge-title-group">
                <Sliders size={18} className="text-emerald" />
                <div>
                  <h3>EBITDA Variance Bridge (Budget vs. Live Case Log Realization)</h3>
                  <span className="bridge-subtext">
                    Decomposes {diffEbitda >= 0 ? '+' : '-'}{formatCurrency(Math.abs(diffEbitda))} EBITDA variance between target {formatCurrency(budEbitda)} and actual {formatCurrency(actEbitda)}.
                  </span>
                </div>
              </div>
              <div className="bridge-metrics-group">
                <span className="metric-tag tag-budget">Budget EBITDA: {formatCurrency(budEbitda)}</span>
                <span className="metric-tag tag-actual">Actual EBITDA: {formatCurrency(actEbitda)}</span>
              </div>
            </div>

            <div className="bridge-waterfall-grid">
              <div className="bridge-step-card step-start">
                <span className="step-label">1. Budget EBITDA</span>
                <span className="step-val font-mono">{formatCurrency(budEbitda)}</span>
                <span className="step-note">Facility Baseline Target</span>
              </div>

              <div className={`bridge-step-card step-delta ${nprDiff >= 0 ? 'delta-favorable' : 'delta-unfavorable'}`}>
                <span className="step-label">2. Net Revenue Delta</span>
                <span className="step-val font-mono">{nprDiff >= 0 ? '+' : '-'}{formatCurrency(Math.abs(nprDiff))}</span>
                <span className="step-note">{telemetry?.volume?.actual || 0} active cases vs {telemetry?.volume?.budget || 0}</span>
              </div>

              <div className={`bridge-step-card step-delta ${costDiff >= 0 ? 'delta-favorable' : 'delta-unfavorable'}`}>
                <span className="step-label">3. Direct Cost Delta</span>
                <span className="step-val font-mono">{costDiff >= 0 ? '+' : '-'}{formatCurrency(Math.abs(costDiff))}</span>
                <span className="step-note">Supplies, Implants & Labor</span>
              </div>

              <div className={`bridge-step-card step-delta ${fixedDiff >= 0 ? 'delta-favorable' : 'delta-unfavorable'}`}>
                <span className="step-label">4. Overhead & Variable</span>
                <span className="step-val font-mono">{fixedDiff >= 0 ? '+' : '-'}{formatCurrency(Math.abs(fixedDiff))}</span>
                <span className="step-note">Room Cost & Fixed OpEx</span>
              </div>

              <div className="bridge-step-card step-end">
                <span className="step-label">5. Actual EBITDA</span>
                <span className="step-val font-mono">{formatCurrency(actEbitda)}</span>
                <span className="step-note">Realized Live Margin</span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Toolbar: Budget Version, Period, Search & Filter Controls */}
      <div className="bva-toolbar-card">
        <div className="toolbar-left">
          {/* Budget Version Selector */}
          <div className="picker-group">
            <span className="picker-label">BUDGET MODEL:</span>
            <div className="picker-select-wrapper">
              <Scale size={14} className="picker-icon" />
              <select
                value={selectedBudgetCode}
                onChange={(e) => setSelectedBudgetCode(e.target.value)}
                className="picker-select"
              >
                {availableBudgets.map((b) => (
                  <option key={b.id} value={b.budgetCode}>
                    {b.budgetName} ({b.budgetCode})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Period Selector */}
          <div className="picker-group">
            <span className="picker-label">PERIOD:</span>
            <div className="picker-select-wrapper">
              <Calendar size={14} className="picker-icon" />
              <select
                value={activeLivePeriod?.periodCode || selectedPeriodCode}
                onChange={(e) => setSelectedPeriodCode(e.target.value)}
                className="picker-select"
              >
                {isLiveMode ? (
                  livePeriods.length > 0 ? livePeriods.map(p => (
                    <option key={p.periodCode} value={p.periodCode}>{p.periodCode}</option>
                  )) : <option value="">No Periods in Filter</option>
                ) : (
                  <>
                    <option value="2026-M10">October 2026 (2026-M10)</option>
                    <option value="2026-M09">September 2026 (2026-M09)</option>
                    <option value="2026-Q3">Q3 2026 Full Quarter</option>
                    <option value="2026-FY">FY 2026 Full Year</option>
                  </>
                )}
              </select>
            </div>
          </div>
        </div>

        <div className="toolbar-right">
          {/* Search Box */}
          <div className="search-box">
            <Search size={15} className="search-icon" />
            <input
              type="text"
              placeholder="Search line name, code, notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button className="search-clear-btn" onClick={() => setSearchQuery('')}>
                <X size={13} />
              </button>
            )}
          </div>

          {/* Category Filter */}
          <div className="filter-select-wrapper">
            <Filter size={14} className="filter-icon" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="filter-select"
            >
              <option value="ALL">All Categories</option>
              <option value={ACCOUNT_CATEGORIES.VOLUME}>Volume Drivers</option>
              <option value={ACCOUNT_CATEGORIES.GROSS_REVENUE}>Gross Revenue</option>
              <option value={ACCOUNT_CATEGORIES.CONTRACTUAL_DEDUCTION}>Contractual Deductions</option>
              <option value={ACCOUNT_CATEGORIES.NET_REVENUE}>Net Revenue (NPR)</option>
              <option value={ACCOUNT_CATEGORIES.DIRECT_COST}>Direct Clinical Costs</option>
              <option value={ACCOUNT_CATEGORIES.VARIABLE_COST}>Variable Facility Costs</option>
              <option value={ACCOUNT_CATEGORIES.FIXED_OVERHEAD}>Fixed Overhead</option>
              <option value={ACCOUNT_CATEGORIES.MARGIN}>Margins (CM, EBITDA, NOI)</option>
            </select>
          </div>

          {/* Polarity Filter */}
          <div className="filter-select-wrapper">
            <select
              value={polarityFilter}
              onChange={(e) => setPolarityFilter(e.target.value)}
              className="filter-select"
            >
              <option value="ALL">All Outcomes</option>
              <option value="FAVORABLE">Favorable Only</option>
              <option value="UNFAVORABLE">Unfavorable Only</option>
            </select>
          </div>

          {/* Severity Filter */}
          <div className="filter-select-wrapper">
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="filter-select"
            >
              <option value="ALL">All Severities</option>
              <option value={SEVERITY_TIERS.CRITICAL}>Critical Alerts (&gt;10%)</option>
              <option value={SEVERITY_TIERS.ATTENTION}>Attention (3% - 10%)</option>
              <option value={SEVERITY_TIERS.NORMAL}>Normal (0% - 3%)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Categorized BvA Statement Table */}
      <div className="bva-table-wrapper">
        <table className="bva-table">
          <thead>
            <tr>
              <th className="th-desc">Line Item Description</th>
              <th className="th-code text-center">Code</th>
              <th className="th-num text-right">Actual Amount</th>
              <th className="th-num text-right">Budget Target</th>
              <th className="th-num text-right">Flexible Budget</th>
              <th className="th-num text-right">$ Variance</th>
              <th className="th-pct text-right">% Variance</th>
              <th className="th-status text-center">Status</th>
            </tr>
          </thead>
          <tbody>
            {groupedSections.map((sec) => {
              const isCollapsed = collapsedSections[sec.key];
              return (
                <React.Fragment key={sec.key}>
                  {/* Collapsible Section Header */}
                  <tr className="bva-section-header-row" onClick={() => toggleSection(sec.key)}>
                    <td colSpan={8}>
                      <div className="section-title-wrap">
                        {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                        <span className="section-title-text">{sec.title}</span>
                        <span className="section-count-badge">{sec.lines.length} items</span>
                      </div>
                    </td>
                  </tr>

                  {/* Section Line Items */}
                  {!isCollapsed && sec.lines.map((line) => {
                    const isMargin = line.accountCategory === ACCOUNT_CATEGORIES.MARGIN;
                    const isNpr = line.lineCode === 'NPR';
                    const isVolume = line.accountCategory === ACCOUNT_CATEGORIES.VOLUME;

                    let rowClass = 'bva-line-row';
                    if (isNpr) rowClass += ' npr-row';
                    else if (isMargin) rowClass += ' margin-row';

                    return (
                      <tr key={line.id} className={rowClass} onClick={() => handleOpenDrawer(line)}>
                        <td className="td-desc">
                          <div className="line-title-wrap">
                            <span className={isMargin || isNpr ? 'font-bold' : 'line-regular'}>
                              {line.lineName}
                            </span>
                            {line.explanation && (
                              <div className="explanation-hint text-xs text-slate">
                                Note: {line.explanation}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="td-code text-center font-mono">
                          <span className="code-pill">{line.lineCode}</span>
                        </td>
                        <td className="td-num text-right font-mono font-bold">
                          {isVolume ? `${line.actualAmount.toLocaleString()} cases` : formatExactCurrency(line.actualAmount)}
                        </td>
                        <td className="td-num text-right font-mono text-slate">
                          {isVolume ? `${line.budgetAmount.toLocaleString()} cases` : formatExactCurrency(line.budgetAmount)}
                        </td>
                        <td className="td-num text-right font-mono text-slate">
                          {isVolume ? '-' : formatExactCurrency(line.flexibleBudgetAmount)}
                        </td>
                        <td className={`td-num text-right font-mono font-bold ${line.isFavorable ? 'text-emerald' : 'text-crimson'}`}>
                          {line.dollarVariance >= 0 ? '+' : ''}{isVolume ? `${line.dollarVariance} cases` : formatExactCurrency(line.dollarVariance)}
                        </td>
                        <td className={`td-pct text-right font-mono ${line.isFavorable ? 'text-emerald' : 'text-crimson'}`}>
                          {line.percentVariance >= 0 ? '+' : ''}{line.percentVariance}%
                        </td>
                        <td className="td-status text-center">
                          <span className={`status-pill ${line.isFavorable ? 'pill-favorable' : 'pill-unfavorable'} ${line.severity === 'CRITICAL' ? 'pill-critical' : ''}`}>
                            {line.isFavorable ? 'Favorable' : 'Unfavorable'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Root Cause Mitigation Side Drawer */}
      {selectedLineForDrawer && (
        <div className="bva-drawer-overlay" onClick={() => setSelectedLineForDrawer(null)}>
          <div className="bva-drawer-container" onClick={(e) => e.stopPropagation()}>
            <div className="bva-drawer-header">
              <div className="bva-drawer-title-group">
                <h3 className="bva-drawer-title">Root Cause & Mitigation: {selectedLineForDrawer.lineName}</h3>
                <div className="bva-drawer-badges-row">
                  <span className="bva-code-pill font-mono">{selectedLineForDrawer.lineCode}</span>
                  <span className="bva-category-pill">{selectedLineForDrawer.accountCategory}</span>
                </div>
              </div>
              <button className="bva-btn-close" onClick={() => setSelectedLineForDrawer(null)} title="Close Drawer">
                <X size={18} />
              </button>
            </div>

            <div className="bva-drawer-body">
              {/* Financial Metrics Summary */}
              <div className="bva-drawer-card-grid">
                <div className="bva-drawer-stat-box">
                  <span className="stat-label">ACTUAL AMOUNT</span>
                  <span className="stat-val font-mono">{formatExactCurrency(selectedLineForDrawer.actualAmount)}</span>
                </div>
                <div className="bva-drawer-stat-box">
                  <span className="stat-label">BUDGET TARGET</span>
                  <span className="stat-val font-mono">{formatExactCurrency(selectedLineForDrawer.budgetAmount)}</span>
                </div>
                <div className="bva-drawer-stat-box">
                  <span className="stat-label">FLEXIBLE BUDGET</span>
                  <span className="stat-val font-mono">{formatExactCurrency(selectedLineForDrawer.flexibleBudgetAmount)}</span>
                </div>
                <div className="bva-drawer-stat-box">
                  <span className="stat-label">TOTAL VARIANCE</span>
                  <span className={`stat-val font-mono ${selectedLineForDrawer.isFavorable ? 'text-emerald' : 'text-crimson'}`}>
                    {formatExactCurrency(selectedLineForDrawer.dollarVariance)} ({selectedLineForDrawer.percentVariance}%)
                  </span>
                </div>
              </div>

              {/* 3-Way Variance Breakdown */}
              <div className="bva-drawer-section">
                <h4>3-Way Variance Decomposition (Surgical Economics)</h4>
                <div className="bva-decomp-grid">
                  <div className="bva-decomp-col">
                    <span className="decomp-label">Volume Impact:</span>
                    <span className="decomp-val font-mono">{formatExactCurrency(selectedLineForDrawer.volumeImpact)}</span>
                    <span className="decomp-sub">Cases Delta (240 vs 250)</span>
                  </div>
                  <div className="bva-decomp-col">
                    <span className="decomp-label">Rate / Price Impact:</span>
                    <span className="decomp-val font-mono">{formatExactCurrency(selectedLineForDrawer.rateImpact)}</span>
                    <span className="decomp-sub">Contractual reimbursement yield</span>
                  </div>
                  <div className="bva-decomp-col">
                    <span className="decomp-label">Specialty Mix Impact:</span>
                    <span className="decomp-val font-mono">{formatExactCurrency(selectedLineForDrawer.mixImpact)}</span>
                    <span className="decomp-sub">Construct acuity & pack shifts</span>
                  </div>
                </div>
              </div>

              {/* Root Cause Explanation */}
              <div className="bva-drawer-section">
                <h4>CFO Root Cause Analysis</h4>
                <textarea
                  className="bva-drawer-textarea"
                  rows={4}
                  placeholder="Document clinical or operational drivers explaining this variance..."
                  value={drawerExplanation}
                  onChange={(e) => setDrawerExplanation(e.target.value)}
                />
              </div>

              {/* Action Plan */}
              <div className="bva-drawer-section">
                <h4>Mitigation & Recovery Action Plan</h4>
                <textarea
                  className="bva-drawer-textarea"
                  rows={4}
                  placeholder="Define corrective operational actions, physician outreach, or contract negotiations..."
                  value={drawerActionPlan}
                  onChange={(e) => setDrawerActionPlan(e.target.value)}
                />
              </div>
            </div>

            <div className="bva-drawer-footer">
              <button className="btn-secondary" onClick={() => setSelectedLineForDrawer(null)}>
                Cancel
              </button>
              <button className="btn-primary" onClick={handleSaveDrawer}>
                Save Mitigation Plan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
