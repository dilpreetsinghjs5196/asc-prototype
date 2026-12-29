import React, { useState, useMemo } from 'react';
import {
  DollarSign,
  Calendar,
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
  Landmark,
  CreditCard,
  Building2,
  FileSpreadsheet
} from 'lucide-react';
import {
  getCashForecastMatrix,
  getCashForecastTelemetry,
  approveAndFreezeCashForecast,
  CASH_SCENARIOS,
  COVENANT_SEVERITY,
  CASH_BASIS,
  buildThirteenWeekCashForecast,
  deriveCollectionLagDays,
  classifyCovenantSeverity as classifyCovenantSeverityLocal
} from '../services/cashForecastService';
import { buildLiveManagementPnlAndCash, getCaseBillingPaymentBreakdown } from '../services/liveCaseLogAnalyticsService.js';
import { loadFacilityOpexConfig, FacilityBaselineInputsBar } from '../utils/facilityOpexConfig.js';
import './CashForecastView.css';

const CASH_FORECAST_ASSUMPTION_FIELDS = [
  { key: 'biweeklyPayroll', label: 'Bi-weekly Payroll ($)' },
  { key: 'nextPayrollDate', label: 'Next Payroll Date', type: 'date' },
  { key: 'monthlyRent', label: 'Monthly Rent ($)' },
  { key: 'monthlyVendorPayments', label: 'Monthly Vendor Payments ($)' },
  { key: 'monthlyDebtService', label: 'Monthly Debt Service ($)' },
  { key: 'plannedCapex13w', label: 'Planned Capex ($)' },
  { key: 'plannedCapexDate', label: 'Capex Date', type: 'date' },
  { key: 'insuranceCollectionRatePct', label: 'Insurance Collection Rate (%)' },
  { key: 'patientCollectionRatePct', label: 'Patient Collection Rate (%)' },
  { key: 'patientCollectionLagDays', label: 'Patient Collection Lag (days)' }
];

export default function CashForecastView({
  surgeries,
  surgeons = [],
  operatingRooms = [],
  activeFacility = 'fac-naples-01'
}) {
  const facilityId = typeof activeFacility === 'object' && activeFacility !== null ? (activeFacility.id || 'fac-naples-01') : (activeFacility || 'fac-naples-01');
  const facilityName = activeFacility?.name || 'Naples Surgery Center';
  const isLiveMode = Array.isArray(surgeries);
  const [opexConfig, setOpexConfig] = useState(() => loadFacilityOpexConfig(facilityId));

  const [activeScenario, setActiveScenario] = useState(CASH_SCENARIOS.BASELINE);
  const [showDrawer, setShowDrawer] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState({});
  const [freezeNotice, setFreezeNotice] = useState(null);

  const liveBundle = useMemo(() => {
    if (!isLiveMode) return null;
    return buildLiveManagementPnlAndCash(surgeries, surgeons, operatingRooms, opexConfig, activeFacility);
  }, [isLiveMode, surgeries, surgeons, operatingRooms, opexConfig, activeFacility]);

  const { telemetry, matrix, forecast: liveForecast = null } = useMemo(() => {
    if (!isLiveMode) {
      return {
        telemetry: getCashForecastTelemetry(activeFacility, 'CF2026_Q4_13W', activeScenario),
        matrix: getCashForecastMatrix(activeFacility, 'CF2026_Q4_13W', activeScenario)
      };
    }
    // Canonical 13-week direct cash forecast (services/cashForecastService.buildThirteenWeekCashForecast).
    // Inputs: open AR and payment history (ACTUAL), Facility Baseline Inputs (ASSUMPTION, user-entered),
    // scheduled cases (FORECAST). Nothing is defaulted to a fictional value.
    void liveBundle;
    const todayIso = new Date().toISOString().slice(0, 10);
    const dow = new Date(`${todayIso}T00:00:00Z`).getUTCDay();
    const startDate = new Date(Date.parse(`${todayIso}T00:00:00Z`) - ((dow + 6) % 7) * 86400000).toISOString().slice(0, 10);
    const assumption = (v, source) => (Number(v) > 0 ? { value: Number(v), basis: CASH_BASIS.ASSUMPTION, source } : null);
    const receivables = [];
    const paidHistory = [];
    const scheduledCases = [];
    (surgeries || []).forEach((s) => {
      const st = String(s.status || '').toLowerCase();
      if (st === 'cancelled' || st === 'canceled') return;
      const b = getCaseBillingPaymentBreakdown(s);
      if (s.date && s.date >= todayIso && !b.hasRealPaymentData) {
        scheduledCases.push({
          date: s.date,
          expectedInsurance: Number(s.expected_reimbursement) > 0 ? Number(s.expected_reimbursement) : null,
          expectedPatient: null,
          variableCost: (Number(s.supplies_cost ?? s.supplies ?? 0) + Number(s.implants_cost ?? s.implants ?? 0)) || null
        });
        return;
      }
      if (b.insurancePending > 0) receivables.push({ kind: 'INSURANCE', balance: b.insurancePending, serviceDate: s.date });
      if (b.patientBalance > 0) receivables.push({ kind: 'PATIENT', balance: b.patientBalance, serviceDate: b.statementDate || s.date });
      if (b.insurancePaid > 0 && (b.remittanceDate || b.paidAt)) paidHistory.push({ serviceDate: s.date, paidDate: String(b.remittanceDate || b.paidAt).slice(0, 10) });
    });
    const histLag = deriveCollectionLagDays(paidHistory);
    const scenarioLagShift = activeScenario === CASH_SCENARIOS.PROMPT_PAY ? -5 : (activeScenario === CASH_SCENARIOS.SLOW_COLLECTIONS ? 7 : 0);
    const forecast = buildThirteenWeekCashForecast({
      startDate,
      openingCash: assumption(opexConfig.openingCashBalance, 'Facility Baseline Inputs (no bank feed)'),
      receivables,
      collectionTiming: {
        insuranceLagDays: histLag.value === null ? null : { value: Math.max(0, histLag.value + scenarioLagShift), basis: CASH_BASIS.ACTUAL },
        patientLagDays: assumption(opexConfig.patientCollectionLagDays, 'Facility Baseline Inputs'),
        insuranceCollectionRatePct: assumption(opexConfig.insuranceCollectionRatePct, 'Facility Baseline Inputs'),
        patientCollectionRatePct: assumption(opexConfig.patientCollectionRatePct, 'Facility Baseline Inputs')
      },
      scheduledCases,
      recurring: {
        payrollBiweekly: { amount: Number(opexConfig.biweeklyPayroll) || null, basis: CASH_BASIS.ASSUMPTION, firstDate: opexConfig.nextPayrollDate || null },
        rentMonthly: { amount: Number(opexConfig.monthlyRent) || null, basis: CASH_BASIS.ASSUMPTION, dayOfMonth: 1 },
        fixedOpexMonthly: { amount: Number(opexConfig.monthlyFixedOpex) || null, basis: CASH_BASIS.ASSUMPTION, dayOfMonth: 15 },
        vendorMonthly: { amount: Number(opexConfig.monthlyVendorPayments) || null, basis: CASH_BASIS.ASSUMPTION, dayOfMonth: 20 },
        debtMonthly: { amount: Number(opexConfig.monthlyDebtService) || null, basis: CASH_BASIS.ASSUMPTION, dayOfMonth: 10 },
        capex: Number(opexConfig.plannedCapex13w) > 0 && opexConfig.plannedCapexDate
          ? [{ date: opexConfig.plannedCapexDate, amount: Number(opexConfig.plannedCapex13w), basis: CASH_BASIS.ASSUMPTION }] : []
      },
      minimumCash: assumption(opexConfig.minimumCashCovenant, 'Facility Baseline Inputs')
    });
    const weeks = forecast.weeks.map((w) => ({
      weekNumber: w.weekNumber,
      weekCode: w.weekCode,
      weekLabel: `Week ${w.weekNumber}`,
      startDate: w.startDate,
      beginningCash: w.openingCash,
      // Live rows are relabelled in live mode to what they hold
      commercial: w.inflows.insuranceAr,
      medicare: w.inflows.insuranceScheduled,
      pos: w.inflows.patientScheduled,
      patientAr: w.inflows.patientAr,
      totalReceipts: w.totalInflows,
      payroll: w.outflows.payroll,
      implants: w.outflows.variableClinical,
      supplies: w.outflows.vendor,
      rent: w.outflows.rent,
      equipIt: Number((w.outflows.fixedOpex + w.outflows.capex).toFixed(2)),
      debtService: w.outflows.debtService,
      totalDisbursements: w.totalOutflows,
      netOperatingCashFlow: w.netCashFlow,
      endingCash: w.closingCash,
      isPayrollWeek: w.outflows.payroll > 0,
      isRentWeek: w.outflows.rent > 0,
      isDebtServiceWeek: w.outflows.debtService > 0,
      covenantFloor: forecast.minimumCashRequired,
      headroom: forecast.minimumCashRequired === null ? null : Number((w.closingCash - forecast.minimumCashRequired).toFixed(2)),
      severity: forecast.minimumCashRequired === null ? null : classifyCovenantSeverityLocal(w.closingCash - forecast.minimumCashRequired),
      belowMinimum: w.belowMinimum,
      belowZero: w.belowZero
    }));
    const sumW = (k) => Number(weeks.reduce((acc, w) => acc + Number(w[k] || 0), 0).toFixed(2));
    return {
      forecast,
      matrix: {
        weeks,
        totals: {
          startingCash: forecast.openingCash,
          endingCash: forecast.totals.closingCash,
          totalCommercial: sumW('commercial'),
          totalMedicare: sumW('medicare'),
          totalPos: sumW('pos'),
          totalPatientAr: sumW('patientAr'),
          totalReceipts: forecast.totals.inflows,
          totalPayroll: sumW('payroll'),
          totalImplants: sumW('implants'),
          totalSupplies: sumW('supplies'),
          totalRent: sumW('rent'),
          totalEquipIt: sumW('equipIt'),
          totalDebtService: sumW('debtService'),
          totalDisbursements: forecast.totals.outflows,
          netCashFlow: forecast.totals.netCashFlow,
          minimumHeadroom: forecast.minimumHeadroom
        }
      },
      telemetry: {
        startingCashBalance: forecast.openingCash,
        projectedEndingCash: forecast.totals.closingCash,
        net13wCashFlow: forecast.totals.netCashFlow,
        total13wReceipts: forecast.totals.inflows,
        total13wDisbursements: forecast.totals.outflows,
        minimumCashCovenant: forecast.minimumCashRequired,
        // headroom measured at the lowest projected week, not the ending week
        minimumCovenantHeadroom: forecast.minimumHeadroom,
        lowestProjectedCashWeek: forecast.minimumBalance.weekCode,
        lowestProjectedCash: forecast.minimumBalance.closingCash
      }
    };
  }, [isLiveMode, liveBundle, activeFacility, activeScenario, opexConfig]);

  const toggleSection = (sectionKey) => {
    setCollapsedSections(prev => ({
      ...prev,
      [sectionKey]: !prev[sectionKey]
    }));
  };

  const handleApproveAndFreeze = () => {
    try {
      const res = approveAndFreezeCashForecast('CF2026_Q4_13W', '00000000-0000-0000-0000-000000000001');
      setFreezeNotice(`Cryptographically sealed cash forecast with SHA-256: ${res.frozenHash.slice(0, 16)}...`);
      setTimeout(() => setFreezeNotice(null), 6000);
    } catch (err) {
      console.error('Freeze error:', err);
    }
  };

  const formatCurrency = (val) => {
    if (val === undefined || val === null) return isLiveMode ? 'Not set' : '$0';
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2, maximumFractionDigits: 2
    }).format(val);
  };

  if (!matrix || !telemetry) {
    return (
      <div className="cf-container">
        <div className="cf-loading">Loading 13-Week Cash Forecast Engine...</div>
      </div>
    );
  }

  return (
    <div className="cf-container">
      {/* Freeze Alert Banner */}
      {freezeNotice && (
        <div className="cf-freeze-banner">
          <CheckCircle size={18} className="text-emerald" />
          <span>{freezeNotice}</span>
          <button className="cf-btn-banner-close" onClick={() => setFreezeNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="cf-header-card">
        <div className="cf-header-left">
          <div className="cf-header-badges">
            <span className="cf-badge-facility">{facilityName}</span>
            <span className="cf-badge-phase">Phase E3 - Module 14</span>
            <span className="cf-badge-status">
              <Lock size={12} /> ACTIVE_FORECAST
            </span>
            <span className="cf-badge-covenant">
              Covenant: {formatCurrency(telemetry.minimumCashCovenant)} Min Floor
            </span>
          </div>
          <h2 className="cf-header-title">13-Week Cash Forecast & Liquidity Management</h2>
          <p className="cf-header-subtitle">
            Direct weekly cash flow projection driven by live surgical collections run-rate, payroll cadence, and Facility Baseline Inputs.
          </p>
        </div>

        <div className="cf-header-actions">
          <button className="cf-btn-secondary" onClick={() => setShowDrawer(true)}>
            <Sliders size={16} />
            <span>Liquidity & Covenant Tuning</span>
          </button>
          <button className="cf-btn-primary" onClick={handleApproveAndFreeze}>
            <ShieldCheck size={16} />
            <span>Approve & Freeze Seal</span>
          </button>
        </div>
      </div>

      {isLiveMode && (
        <FacilityBaselineInputsBar
          config={opexConfig}
          onUpdate={setOpexConfig}
          facilityId={facilityId}
          title="Facility Baseline Inputs — labelled ASSUMPTIONS for the 13-week forecast (no bank/GL feed connected)"
          extraFields={CASH_FORECAST_ASSUMPTION_FIELDS}
        />
      )}

      {isLiveMode && liveForecast && (
        <div className="cf-forecast-basis" data-testid="cash-forecast-basis" role="note"
          style={{ margin: '0 0 16px', padding: '12px 16px', borderRadius: 8, border: '1px solid var(--border-color, #cbd5e1)', background: 'var(--bg-card, #fff)', fontSize: '0.8rem' }}>
          <strong>{liveForecast.complete ? 'Forecast inputs complete' : 'Partial forecast: required inputs missing'}</strong>
          {' · '}Basis: open AR and payment history = actual; Facility Baseline Inputs = assumption (user-entered); collections and scheduled-case flows = forecast.
          {liveForecast.missingInputs.length > 0 && (
            <div style={{ marginTop: 6, color: '#b45309' }}>Missing: {liveForecast.missingInputs.join(', ')}</div>
          )}
          {liveForecast.warnings.map((w) => (
            <div key={w.code} style={{ marginTop: 4, color: '#b45309' }}>{w.message}{w.amount ? ` (${formatCurrency(w.amount)})` : ''}</div>
          ))}
          {liveForecast.shortfalls.length > 0 && (
            <div style={{ marginTop: 6, color: '#b91c1c', fontWeight: 600 }} data-testid="cash-shortfall-warning">
              Cash shortfall: {liveForecast.shortfalls.map((x) => `${x.weekCode} (${x.type === 'NEGATIVE_CASH' ? 'negative cash' : 'below minimum'}: ${formatCurrency(x.closingCash)})`).join('; ')}
            </div>
          )}
        </div>
      )}

      {/* Executive Liquidity Ribbon */}
      <div className="cf-ribbon-grid">
        {/* Card 1: Starting Operating Cash */}
        <div className="cf-ribbon-card">
          <div className="cf-card-top">
            <span className="cf-card-label">STARTING OPERATING CASH</span>
            <Landmark size={16} className="text-sky" />
          </div>
          <div className="cf-card-value font-mono">
            {formatCurrency(telemetry.startingCashBalance)}
          </div>
          <div className="cf-card-meta">
            <span className="cf-meta-pill neutral">{isLiveMode ? 'Facility Baseline Input' : 'Verified Bank Balance'}</span>
            <span className="cf-meta-sub">{matrix.weeks[0]?.startDate || 'Week 1'}</span>
          </div>
        </div>

        {/* Card 2: 13-Week Ending Cash */}
        <div className="cf-ribbon-card">
          <div className="cf-card-top">
            <span className="cf-card-label">13-WEEK ENDING CASH</span>
            <DollarSign size={16} className="text-emerald" />
          </div>
          <div className="cf-card-value font-mono text-emerald">
            {formatCurrency(telemetry.projectedEndingCash)}
          </div>
          <div className="cf-card-meta">
            <span className={`cf-meta-pill ${telemetry.net13wCashFlow >= 0 ? 'favorable' : 'unfavorable'}`}>
              <ArrowUpRight size={12} /> {formatCurrency(Math.abs(telemetry.net13wCashFlow))} {telemetry.net13wCashFlow >= 0 ? 'Build' : 'Burn'}
            </span>
            <span className="cf-meta-sub">{matrix.weeks[matrix.weeks.length - 1]?.startDate || 'Week 13'}</span>
          </div>
        </div>

        {/* Card 3: Total Cash Receipts */}
        <div className="cf-ribbon-card">
          <div className="cf-card-top">
            <span className="cf-card-label">13-WEEK TOTAL RECEIPTS</span>
            <CreditCard size={16} className="text-emerald" />
          </div>
          <div className="cf-card-value font-mono">
            {formatCurrency(telemetry.total13wReceipts)}
          </div>
          <div className="cf-card-meta">
            <span className="cf-meta-sub">
              Disbursements: {formatCurrency(telemetry.total13wDisbursements)}
            </span>
            <span className="cf-meta-pill neutral">{isLiveMode ? 'No Bank Feed' : 'DSO: 32 Days'}</span>
          </div>
        </div>

        {/* Card 4: Minimum Covenant Headroom */}
        <div className="cf-ribbon-card">
          <div className="cf-card-top">
            <span className="cf-card-label">COVENANT HEADROOM</span>
            <ShieldCheck size={16} className="text-emerald" />
          </div>
          <div className="cf-card-value font-mono text-emerald">
            {telemetry.minimumCovenantHeadroom == null
              ? 'Not set'
              : `${telemetry.minimumCovenantHeadroom >= 0 ? '+' : '-'}${formatCurrency(Math.abs(telemetry.minimumCovenantHeadroom))}`}
          </div>
          <div className="cf-card-meta">
            <span className={`cf-meta-pill ${telemetry.minimumCovenantHeadroom == null ? 'neutral' : telemetry.minimumCovenantHeadroom >= 0 ? 'favorable' : 'unfavorable'}`}>
              {telemetry.minimumCovenantHeadroom == null ? 'No Covenant Set' : telemetry.minimumCovenantHeadroom >= 0 ? 'Above Floor' : 'Below Floor'}
            </span>
            <span className="cf-meta-sub">Floor: {telemetry.minimumCashCovenant != null ? formatCurrency(telemetry.minimumCashCovenant) : 'Not set'}</span>
          </div>
        </div>

        {/* Card 5: Lowest Projected Cash Week */}
        <div className="cf-ribbon-card">
          <div className="cf-card-top">
            <span className="cf-card-label">LOWEST CASH WEEK</span>
            <Clock size={16} className="text-amber" />
          </div>
          <div className="cf-card-value font-mono">
            {telemetry.lowestProjectedCashWeek} <span className="cf-card-unit">({formatCurrency(telemetry.lowestProjectedCash)})</span>
          </div>
          <div className="cf-card-meta">
            <span className="cf-meta-pill neutral">Liquidity Trough</span>
            <span className="cf-meta-sub">Floor: {formatCurrency(telemetry.minimumCashCovenant)}</span>
          </div>
        </div>
      </div>

      {/* Scenario Switcher Toolbar */}
      <div className="cf-toolbar-card">
        <div className="cf-toolbar-group">
          <span className="cf-toolbar-label">Scenario Model:</span>
          <div className="cf-pill-toggle">
            <button
              className={`cf-toggle-btn ${activeScenario === CASH_SCENARIOS.BASELINE ? 'active' : ''}`}
              onClick={() => setActiveScenario(CASH_SCENARIOS.BASELINE)}
            >
              {isLiveMode
                ? (liveForecast?.collectionTiming?.insuranceLagDays?.value != null
                    ? `Baseline (${liveForecast.collectionTiming.insuranceLagDays.value}-Day DSO)`
                    : 'Baseline (Actual DSO)')
                : 'Baseline (32-Day DSO)'}
            </button>
            <button
              className={`cf-toggle-btn prompt ${activeScenario === CASH_SCENARIOS.PROMPT_PAY ? 'active' : ''}`}
              onClick={() => setActiveScenario(CASH_SCENARIOS.PROMPT_PAY)}
            >
              Prompt Pay Acceleration (-5 Days)
            </button>
            <button
              className={`cf-toggle-btn slow ${activeScenario === CASH_SCENARIOS.SLOW_COLLECTIONS ? 'active' : ''}`}
              onClick={() => setActiveScenario(CASH_SCENARIOS.SLOW_COLLECTIONS)}
            >
              Slow Collections (+7 Days DSO)
            </button>
          </div>
        </div>

        <div className="cf-toolbar-group ml-auto">
          <span className="cf-toolbar-label">Revolving Line of Credit:</span>
          <span className="cf-loc-badge">
            {telemetry.lineOfCreditLimit != null
              ? `$0 / ${formatCurrency(telemetry.lineOfCreditLimit)} Drawn (100% Available)`
              : 'Not Configured'}
          </span>
        </div>
      </div>

      {/* Weekly Cash Runway Strip */}
      <div className="cf-trajectory-card">
        <div className="cf-trajectory-header">
          <div className="cf-traj-title-group">
            <h3 className="cf-section-title">Weekly Cash Balance & Runway Trajectory</h3>
            <span className="cf-section-sub">
              13-week progression showing starting cash roll-forward, receipts vs disbursements, and covenant safety buffer
            </span>
          </div>
          <div className="cf-legend-group">
            <span className="cf-legend-item"><span className="cf-dot green"></span> Net Build</span>
            <span className="cf-legend-item"><span className="cf-dot red"></span> Payroll Week Burn</span>
            <span className="cf-legend-item"><span className="cf-dot blue"></span> Rent Week</span>
          </div>
        </div>

        <div className="cf-trajectory-scroll">
          <div className="cf-trajectory-grid">
            {matrix.weeks.map(w => {
              const isBuild = w.netOperatingCashFlow >= 0;
              return (
                <div key={w.weekCode} className={`cf-week-card ${w.isPayrollWeek ? 'payroll' : w.isRentWeek ? 'rent' : 'regular'}`}>
                  <div className="cf-week-top">
                    <span className="cf-week-code">{w.weekCode}</span>
                    <span className="cf-week-dates">{w.startDate.split('-')[1]}/{w.startDate.split('-')[2]}</span>
                  </div>

                  <div className="cf-week-badge-row">
                    {w.isPayrollWeek && <span className="cf-tag payroll">Payroll</span>}
                    {w.isRentWeek && <span className="cf-tag rent">Rent</span>}
                    {w.isDebtServiceWeek && <span className="cf-tag debt">Debt</span>}
                  </div>

                  <div className="cf-week-metrics">
                    <div className="cf-metric-row">
                      <span className="label">In:</span>
                      <span className="val font-mono text-emerald">{formatCurrency(w.totalReceipts)}</span>
                    </div>
                    <div className="cf-metric-row">
                      <span className="label">Out:</span>
                      <span className="val font-mono text-crimson">{formatCurrency(w.totalDisbursements)}</span>
                    </div>
                    <div className="cf-metric-row">
                      <span className="label">Net:</span>
                      <span className={`val font-mono font-bold ${isBuild ? 'text-emerald' : 'text-crimson'}`}>
                        {isBuild ? '+' : ''}{formatCurrency(w.netOperatingCashFlow)}
                      </span>
                    </div>
                    <div className="cf-metric-divider"></div>
                    <div className="cf-metric-row highlight">
                      <span className="label">End Cash:</span>
                      <span className="val font-mono font-extrabold">{formatCurrency(w.endingCash)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 13-Week Direct Statement Table */}
      <div className="cf-statement-card">
        <div className="cf-statement-header">
          <div className="cf-stmt-title-group">
            <h3 className="cf-section-title">13-Week Direct Cash Receipts & Disbursements Statement</h3>
            <span className="cf-section-sub">
              Treasury-aligned direct cash matrix verifying continuous roll-forward and debt covenant headroom
            </span>
          </div>
          <div className="cf-stmt-actions">
            <span className="cf-scenario-indicator">
              Viewing: <strong>{activeScenario}</strong>
            </span>
          </div>
        </div>

        <div className="cf-table-wrapper">
          <table className="cf-table">
            <thead>
              <tr>
                <th className="cf-th-line sticky-col">CASH FLOW LINE ITEM</th>
                {matrix.weeks.map(w => (
                  <th key={w.weekCode} className={`cf-th-week ${w.isPayrollWeek ? 'th-payroll' : ''}`}>
                    <span className="cf-th-wname">{w.weekCode}</span>
                    <span className="cf-th-wdates">{w.startDate.split('-')[1]}/{w.startDate.split('-')[2]}</span>
                  </th>
                ))}
                <th className="cf-th-total">13-WK TOTAL</th>
              </tr>
            </thead>
            <tbody>
              {/* SECTION 1: BEGINNING CASH */}
              <tr className="cf-row-beginning">
                <td className="sticky-col cf-td-label font-bold">
                  <span>BEGINNING OPERATING CASH</span>
                  <span className="cf-sublabel">Opening Bank Balance</span>
                </td>
                {matrix.weeks.map(w => (
                  <td key={w.weekCode} className="cf-td-val font-mono font-bold">
                    {formatCurrency(w.beginningCash)}
                  </td>
                ))}
                <td className="cf-td-total font-mono font-bold">
                  {formatCurrency(matrix.totals.startingCash)}
                </td>
              </tr>

              {/* SECTION 2: OPERATING CASH RECEIPTS */}
              <tr className="cf-section-header-row" onClick={() => toggleSection('receipts')}>
                <td colSpan={matrix.weeks.length + 2}>
                  <div className="cf-section-header-content">
                    {collapsedSections.receipts ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                    <span>1. OPERATING CASH RECEIPTS (COLLECTIONS)</span>
                  </div>
                </td>
              </tr>
              {!collapsedSections.receipts && (
                <>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Insurance collections — open AR (forecast at historical lag)' : 'Commercial Payer Collections (835 ERA)'}</span>
                      <span className="cf-line-code font-mono">REC_COMMERCIAL_835</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.commercial)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalCommercial)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Insurance collections — scheduled cases (forecast)' : 'Medicare & Medicaid Clean Claim EFT'}</span>
                      <span className="cf-line-code font-mono">REC_MEDICARE_EFT</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.medicare)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalMedicare)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Patient collections — scheduled cases (forecast)' : 'Point-of-Service (POS) Copays & Deductibles'}</span>
                      <span className="cf-line-code font-mono">REC_POS_PATIENT</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.pos)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalPos)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Patient collections — open patient AR (forecast)' : 'Patient AR Portal & Secondary Payments'}</span>
                      <span className="cf-line-code font-mono">REC_PATIENT_AR</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.patientAr)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalPatientAr)}</td>
                  </tr>
                </>
              )}
              <tr className="cf-row-subtotal green">
                <td className="sticky-col cf-td-label font-bold">TOTAL OPERATING RECEIPTS</td>
                {matrix.weeks.map(w => (
                  <td key={w.weekCode} className="cf-td-val font-mono font-bold text-emerald">
                    {formatCurrency(w.totalReceipts)}
                  </td>
                ))}
                <td className="cf-td-total font-mono font-extrabold text-emerald">
                  {formatCurrency(matrix.totals.totalReceipts)}
                </td>
              </tr>

              {/* SECTION 3: OPERATING CASH DISBURSEMENTS */}
              <tr className="cf-section-header-row" onClick={() => toggleSection('disbursements')}>
                <td colSpan={matrix.weeks.length + 2}>
                  <div className="cf-section-header-content">
                    {collapsedSections.disbursements ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                    <span>2. OPERATING CASH DISBURSEMENTS (PAYMENTS)</span>
                  </div>
                </td>
              </tr>
              {!collapsedSections.disbursements && (
                <>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span className="font-bold">{isLiveMode ? 'Payroll (assumption)' : 'Bi-Weekly Clinical & Staff Payroll'}</span>
                      <span className="cf-line-code font-mono">DISB_CLINICAL_PAYROLL</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className={`cf-td-val font-mono ${w.isPayrollWeek ? 'text-crimson font-bold' : ''}`}>
                        {formatCurrency(w.payroll)}
                      </td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalPayroll)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Variable clinical costs — scheduled cases (forecast)' : 'Surgical Implants & Hardware Vendor AP'}</span>
                      <span className="cf-line-code font-mono">DISB_IMPLANT_AP</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.implants)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalImplants)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Vendor payments (assumption)' : 'Sterile Supplies & Biologics Vendor AP'}</span>
                      <span className="cf-line-code font-mono">DISB_SUPPLIES_AP</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.supplies)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalSupplies)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Rent (assumption, 1st of month)' : 'Facility Operating Lease / Rent (1st of month)'}</span>
                      <span className="cf-line-code font-mono">DISB_FACILITY_RENT</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className={`cf-td-val font-mono ${w.isRentWeek ? 'font-bold' : ''}`}>
                        {formatCurrency(w.rent)}
                      </td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalRent)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Fixed OpEx + capex (assumption)' : 'Equipment Leases & IT/EHR Subscriptions'}</span>
                      <span className="cf-line-code font-mono">DISB_EQUIP_IT</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.equipIt)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalEquipIt)}</td>
                  </tr>
                  <tr className="cf-data-row">
                    <td className="sticky-col cf-td-label">
                      <span>{isLiveMode ? 'Debt service (assumption)' : 'Debt Service Amortization (Principal & Interest)'}</span>
                      <span className="cf-line-code font-mono">DISB_DEBT_SERVICE</span>
                    </td>
                    {matrix.weeks.map(w => (
                      <td key={w.weekCode} className="cf-td-val font-mono">{formatCurrency(w.debtService)}</td>
                    ))}
                    <td className="cf-td-total font-mono font-bold">{formatCurrency(matrix.totals.totalDebtService)}</td>
                  </tr>
                </>
              )}
              <tr className="cf-row-subtotal red">
                <td className="sticky-col cf-td-label font-bold">TOTAL OPERATING DISBURSEMENTS</td>
                {matrix.weeks.map(w => (
                  <td key={w.weekCode} className="cf-td-val font-mono font-bold text-crimson">
                    {formatCurrency(w.totalDisbursements)}
                  </td>
                ))}
                <td className="cf-td-total font-mono font-extrabold text-crimson">
                  {formatCurrency(matrix.totals.totalDisbursements)}
                </td>
              </tr>

              {/* SECTION 4: NET CASH FLOW */}
              <tr className="cf-row-netflow">
                <td className="sticky-col cf-td-label font-bold">
                  <span>NET OPERATING CASH FLOW (BURN / BUILD)</span>
                </td>
                {matrix.weeks.map(w => {
                  const isBuild = w.netOperatingCashFlow >= 0;
                  return (
                    <td key={w.weekCode} className={`cf-td-val font-mono font-bold ${isBuild ? 'text-emerald' : 'text-crimson'}`}>
                      {isBuild ? '+' : ''}{formatCurrency(w.netOperatingCashFlow)}
                    </td>
                  );
                })}
                <td className="cf-td-total font-mono font-extrabold text-emerald">
                  {Number(matrix.totals.netCashFlow || 0) >= 0 ? '+' : ''}{formatCurrency(matrix.totals.netCashFlow)}
                </td>
              </tr>

              {/* SECTION 5: ENDING CASH BALANCE */}
              <tr className="cf-row-ending">
                <td className="sticky-col cf-td-label font-extrabold">
                  <span>ENDING OPERATING CASH BALANCE</span>
                  <span className="cf-sublabel">Closing Weekly Liquidity</span>
                </td>
                {matrix.weeks.map(w => (
                  <td key={w.weekCode} className="cf-td-val font-mono font-extrabold text-emerald">
                    {formatCurrency(w.endingCash)}
                  </td>
                ))}
                <td className="cf-td-total font-mono font-black text-emerald">
                  {formatCurrency(matrix.totals.endingCash)}
                </td>
              </tr>

              {/* SECTION 6: COVENANT HEADROOM */}
              <tr className="cf-row-covenant">
                <td className="sticky-col cf-td-label">
                  <span className="font-bold">Minimum Debt Covenant Headroom</span>
                  <span className="cf-sublabel">
                    {telemetry.minimumCashCovenant != null
                      ? `Above ${formatCurrency(telemetry.minimumCashCovenant)} Required Reserve`
                      : 'Minimum Cash Covenant Not Configured'}
                  </span>
                </td>
                {matrix.weeks.map(w => (
                  <td key={w.weekCode} className="cf-td-val font-mono">
                    <span className="cf-headroom-pill favorable">
                      {w.headroom != null && Number(w.headroom) >= 0 ? '+' : ''}{formatCurrency(w.headroom)}
                    </span>
                  </td>
                ))}
                <td className="cf-td-total font-mono font-bold text-emerald">
                  {matrix.totals.minimumHeadroom != null
                    ? `${Number(matrix.totals.minimumHeadroom) >= 0 ? '+' : ''}${formatCurrency(matrix.totals.minimumHeadroom)} (Trough)`
                    : 'Not set (Trough)'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Slide-Out Liquidity & Covenant Tuning Drawer */}
      {showDrawer && (
        <div className="cf-drawer-overlay" onClick={() => setShowDrawer(false)}>
          <div className="cf-drawer-container" onClick={(e) => e.stopPropagation()}>
            <div className="cf-drawer-header">
              <div className="cf-drawer-title-group">
                <h3 className="cf-drawer-title">Treasury Liquidity & Covenant Tuning</h3>
                <div className="cf-drawer-badges-row">
                  <span className="cf-code-pill font-mono">CF2026_Q4_13W</span>
                  <span className="cf-category-pill">{activeFacility?.name || 'Active Facility'}</span>
                </div>
              </div>
              <button className="cf-btn-close" onClick={() => setShowDrawer(false)} title="Close Drawer">
                <X size={18} />
              </button>
            </div>

            <div className="cf-drawer-body">
              {/* Bank Facility Information */}
              <div className="cf-drawer-section">
                <h4>Primary Operating Facility & Accounts</h4>
                <div className="cf-drawer-stat-grid">
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">PRIMARY BANK</span>
                    <span className="stat-val text-sky">{isLiveMode ? 'Not Configured (No Bank Feed)' : 'First Florida Healthcare Bank'}</span>
                  </div>
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">ACCOUNT TYPE</span>
                    <span className="stat-val">Operating Checking + Auto-Sweep</span>
                  </div>
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">STARTING BALANCE</span>
                    <span className="stat-val font-mono">{formatCurrency(telemetry.startingCashBalance)}</span>
                  </div>
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">MINIMUM COVENANT</span>
                    <span className="stat-val font-mono text-amber">{formatCurrency(telemetry.minimumCashCovenant)}</span>
                  </div>
                </div>
              </div>

              {/* Revolving Line of Credit */}
              <div className="cf-drawer-section">
                <h4>Revolving Line of Credit (LOC)</h4>
                <div className="cf-drawer-stat-grid">
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">TOTAL FACILITY LIMIT</span>
                    <span className="stat-val font-mono">{formatCurrency(telemetry.lineOfCreditLimit)}</span>
                  </div>
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">AMOUNT DRAWN</span>
                    <span className="stat-val font-mono text-emerald">{telemetry.lineOfCreditLimit != null ? '$0.00 (Undrawn)' : 'Not Configured'}</span>
                  </div>
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">AVAILABLE LIQUIDITY</span>
                    <span className="stat-val font-mono text-sky">{formatCurrency(telemetry.availableLocLiquidity)}</span>
                  </div>
                  <div className="cf-drawer-stat-box">
                    <span className="stat-label">INTEREST RATE</span>
                    <span className="stat-val font-mono">{telemetry.lineOfCreditLimit != null ? 'SOFR + 2.25%' : 'Not Configured'}</span>
                  </div>
                </div>
              </div>

              {/* Receipts Timing Assumptions */}
              <div className="cf-drawer-section">
                <h4>Collections Aging Decay Distribution (ASCs)</h4>
                <div className="cf-aging-grid">
                  <div className="cf-aging-box">
                    <span className="timing">Week 0 (POS)</span>
                    <span className="pct font-mono">15%</span>
                  </div>
                  <div className="cf-aging-box">
                    <span className="timing">Week +2 (Medicare)</span>
                    <span className="pct font-mono">45%</span>
                  </div>
                  <div className="cf-aging-box">
                    <span className="timing">Week +4 (Commercial)</span>
                    <span className="pct font-mono">25%</span>
                  </div>
                  <div className="cf-aging-box">
                    <span className="timing">Week +6–8 (Secondary)</span>
                    <span className="pct font-mono">15%</span>
                  </div>
                </div>
              </div>

              {/* Cryptographic Provenance */}
              <div className="cf-drawer-section">
                <h4>Cryptographic Provenance Seal</h4>
                <div className="cf-seal-box font-mono">
                  <span className="seal-label">SHA-256 HASH:</span>
                  <span className="seal-val">{telemetry.frozenHash || 'Draft Version — Unsealed'}</span>
                </div>
              </div>
            </div>

            <div className="cf-drawer-footer">
              <button className="cf-btn-secondary" onClick={() => setShowDrawer(false)}>
                Close
              </button>
              <button className="cf-btn-primary" onClick={() => { setShowDrawer(false); handleApproveAndFreeze(); }}>
                Save & Seal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
