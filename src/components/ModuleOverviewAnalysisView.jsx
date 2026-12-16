import React, { useMemo, useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  TrendingUp,
  Download,
  Copy,
  Printer,
  Clock,
  UserCheck,
  Target,
  Activity,
  Loader2,
  BookOpen,
  X,
  Calculator
} from 'lucide-react';
import { analyzeModule, buildGeminiDeepDivePrompt } from '../services/moduleAnalysis/index.js';
import { sendMessageToGemini } from '../lib/gemini.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import TermTooltip from './TermTooltip';
import './ModuleOverviewAnalysisView.css';

function buildMarkdownBrief(analysis, geminiText) {
  if (!analysis) return '';
  const kpiLines = (analysis.kpis || [])
    .map((k) => `- **${k.label}:** ${k.value}${k.target ? ` (Target: ${k.target})` : ''}${k.delta ? ` — ${k.delta}` : ''}`)
    .join('\n');
  const rcLines = (analysis.rootCauses || [])
    .map((r) => `- **${r.driver}** (${r.severity.toUpperCase()}): ${r.count} cases | ${r.sharePct}% share | $${r.dollarImpact.toLocaleString()} impact — ${r.detail}`)
    .join('\n');
  const recLines = (analysis.recommendations || [])
    .map((r, idx) => [
      `### ${idx + 1}. [${r.priority}] ${r.title}`,
      `- **Impact:** ${r.quantifiedImpact} | **Owner:** ${r.ownerRole} | **Timeframe:** ${r.timeframe}`,
      `- **Rationale:** ${r.rationale}`,
      ...r.playbookSteps.map((s, sIdx) => `  ${sIdx + 1}. ${s}`)
    ].join('\n'))
    .join('\n\n');

  return [
    `# ${analysis.title} — Overview & AI Analysis`,
    `**Facility:** ${analysis.facilityName} | **Domain:** ${analysis.domain} | **Health Score:** ${analysis.healthScore}/100 (${analysis.healthStatus?.label})`,
    `\n## Executive Thesis\n${analysis.executiveThesis}`,
    `\n## Key Metrics\n${kpiLines}`,
    `\n## Root-Cause & Leakage Breakdown\n${rcLines}`,
    `\n## Prioritized Recommendations & Playbooks\n${recLines}`,
    geminiText ? `\n## Gemini AI Deep Dive\n${geminiText}` : ''
  ].join('\n');
}

function buildPointDrilldown(item, kind, analysis) {
  const calc = item?.calculation || {};
  if (kind === 'rootCause') {
    const defaultInputs = [
      { label: 'Affected Cases', value: String(item.count ?? 0) },
      { label: 'Share of Scope', value: `${item.sharePct ?? 0}%` },
      { label: 'Estimated Dollar Impact', value: `$${Number(item.dollarImpact || 0).toLocaleString('en-US')}` },
      { label: 'Severity', value: String(item.severity || 'medium').toUpperCase() },
      { label: 'Facility Scope', value: `${analysis.activeCaseCount} active / ${analysis.totalCaseCount} total cases (${analysis.facilityName})` }
    ];
    return {
      kindLabel: 'Root-Cause Driver',
      title: item.driver,
      severity: item.severity || 'medium',
      headlineMetric: `$${Number(item.dollarImpact || 0).toLocaleString('en-US')} impact`,
      whatItIs: calc.whatItIs || item.detail || `${item.driver} driver identified within ${analysis.title}.`,
      formula: calc.formula || `Share % = (${item.count ?? 0} affected cases / active scope); Impact = $${Number(item.dollarImpact || 0).toLocaleString('en-US')}`,
      dataSource: calc.dataSource || `${analysis.title} — ${analysis.facilityName} live dataset`,
      inputs: Array.isArray(calc.inputs) && calc.inputs.length > 0 ? calc.inputs : defaultInputs
    };
  }

  const defaultOutlierInputs = [
    { label: 'Entity', value: item.entity },
    { label: 'Metric', value: item.metric },
    { label: 'Observed Value', value: String(item.value ?? '—') },
    { label: 'Target / Benchmark', value: String(item.benchmark ?? '—') },
    ...(item.impact ? [{ label: 'Scope / Impact', value: item.impact }] : []),
    ...(item.note ? [{ label: 'Context Note', value: item.note }] : []),
    { label: 'Facility Scope', value: `${analysis.activeCaseCount} active / ${analysis.totalCaseCount} total cases (${analysis.facilityName})` }
  ];
  return {
    kindLabel: 'Outlier & Anomaly',
    title: `${item.entity} — ${item.metric}`,
    severity: item.severity || 'medium',
    headlineMetric: `${item.value} (Target: ${item.benchmark})`,
    whatItIs: calc.whatItIs || item.note || `${item.entity} flagged for ${item.metric} (${item.value}) compared to target (${item.benchmark}).`,
    formula: calc.formula || `${item.metric} computed across ${item.impact || `${analysis.activeCaseCount} active cases`} vs. benchmark (${item.benchmark}).`,
    dataSource: calc.dataSource || `${analysis.title} — ${analysis.facilityName} live dataset`,
    inputs: Array.isArray(calc.inputs) && calc.inputs.length > 0 ? calc.inputs : defaultOutlierInputs
  };
}

function getAffectedCasesForPoint(point, rawSurgeries, activeCases) {
  const title = String(point?.title || '').toLowerCase();
  if (/turnover/.test(title)) {
    return activeCases.filter((c) => Number(c.turnover_time ?? 20) > 25);
  }
  if (/cancel/.test(title)) {
    return rawSurgeries.filter((s) => {
      const st = String(s.status || '').toLowerCase();
      return st === 'cancelled' || st === 'canceled' || s.marginType === 'cancelled';
    });
  }
  if (/negative-margin|low-margin/.test(title)) {
    return activeCases.filter((c) => {
      const rev = Number(c.revenue ?? c.expected_reimbursement ?? 0);
      const cost =
        Number(c.supplies ?? c.supplies_cost ?? 0) +
        Number(c.implants ?? c.implants_cost ?? 0) +
        Number(c.labor ?? c.actual_labor_cost ?? 0) +
        Number(c.roomCost ?? c.actual_room_cost ?? 0);
      const margin = c.margin !== undefined && c.margin !== null ? Number(c.margin) : rev - cost;
      return margin < 0;
    });
  }
  if (/implant/.test(title)) {
    const highImp = activeCases.filter((c) => {
      const rev = Number(c.revenue ?? c.expected_reimbursement ?? 0);
      const imp = Number(c.implants ?? c.implants_cost ?? 0);
      return rev > 0 && imp / rev > 0.35;
    });
    return highImp.length > 0
      ? highImp
      : activeCases.filter((c) => Number(c.implants ?? c.implants_cost ?? 0) > 0 || Number(c.supplies ?? c.supplies_cost ?? 0) > 0);
  }
  if (/missing cpt|coding/.test(title)) {
    return activeCases.filter((c) => !c.cpt_codes && !c.code);
  }
  if (/dr\.\s|surgeon/i.test(title)) {
    const docName = String(point?.title || '').split('—')[0].trim().toLowerCase();
    const byDoc = activeCases.filter((c) => String(c.doctor || c.doctor_name || '').toLowerCase().includes(docName));
    if (byDoc.length > 0) return byDoc;
  }
  if (/^cpt\s+/i.test(title)) {
    const cpt = String(point?.title || '').split('—')[0].replace(/^cpt\s+/i, '').trim().toLowerCase();
    const byCpt = activeCases.filter((c) => {
      const raw = String(c.code || c.cpt_codes || '').toLowerCase();
      return cpt === 'unmapped' ? (!c.code && !c.cpt_codes) : raw.includes(cpt);
    });
    if (byCpt.length > 0) return byCpt;
  }
  return activeCases;
}

function StatusIcon({ tone, size = 18 }) {
  if (tone === 'emerald') return <CheckCircle2 size={size} className="moa-text-emerald" />;
  if (tone === 'red') return <ShieldAlert size={size} className="moa-text-red" />;
  return <AlertTriangle size={size} className="moa-text-amber" />;
}

export default function ModuleOverviewAnalysisView({
  tabId,
  appContext,
  onBack,
  onNavigate,
  backLabel
}) {
  const analysis = useMemo(() => analyzeModule(tabId, appContext), [tabId, appContext]);

  const [geminiInsight, setGeminiInsight] = useState('');
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiError, setGeminiError] = useState('');
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [selectedPoint, setSelectedPoint] = useState(null);
  const [casesModalState, setCasesModalState] = useState(null);
  const [activeCaseSearch, setActiveCaseSearch] = useState('');

  const rawSurgeries = useMemo(() => (
    Array.isArray(appContext?.filteredSurgeries)
      ? appContext.filteredSurgeries
      : (Array.isArray(appContext?.surgeries) ? appContext.surgeries : [])
  ), [appContext?.filteredSurgeries, appContext?.surgeries]);

  const activeCases = useMemo(() => (
    rawSurgeries.filter((s) => {
      const st = String(s.status || '').toLowerCase();
      return st !== 'cancelled' && st !== 'canceled' && s.marginType !== 'cancelled' && st !== 'void';
    })
  ), [rawSurgeries]);

  useEffect(() => {
    setGeminiInsight('');
    setGeminiError('');
    setGeminiLoading(false);
    setSelectedPoint(null);
    setCasesModalState(null);
    setActiveCaseSearch('');
  }, [tabId, appContext?.activeFacility?.id]);

  useEffect(() => {
    if (!selectedPoint && !casesModalState) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (casesModalState) setCasesModalState(null);
        else setSelectedPoint(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedPoint, casesModalState]);

  if (!analysis) {
    return (
      <div className="moa-container">
        <div className="moa-empty-card">
          <p>No analysis profile registered for this view.</p>
          {onBack && (
            <button type="button" className="moa-btn moa-btn-secondary" onClick={onBack}>
              <ArrowLeft size={15} />
              <span>Return</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleRunGeminiDeepDive = async () => {
    setGeminiLoading(true);
    setGeminiError('');
    try {
      const prompt = deidentifyTextForAI(buildGeminiDeepDivePrompt(analysis));
      const response = await sendMessageToGemini(prompt, [], null);
      if (typeof response === 'string' && response.trim()) {
        setGeminiInsight(response.trim());
      } else {
        setGeminiError('AI service returned an empty response. Deterministic analysis remains active above.');
      }
    } catch (err) {
      setGeminiError(err?.message || 'Unable to reach Gemini proxy. Deterministic analysis remains active.');
    } finally {
      setGeminiLoading(false);
    }
  };

  const handleCopyBrief = async () => {
    try {
      const md = buildMarkdownBrief(analysis, geminiInsight);
      await navigator.clipboard.writeText(md);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2200);
    } catch {
      setCopiedNotice(false);
    }
  };

  const handleDownloadBrief = () => {
    const md = buildMarkdownBrief(analysis, geminiInsight);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${analysis.tabId}-overview-ai-analysis.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleNavigateTarget = (targetTab) => {
    if (!targetTab) return;
    if (onNavigate) {
      onNavigate(targetTab);
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('asc-navigate-tab', { detail: targetTab }));
    }
  };

  const scoreTone = analysis.healthStatus?.tone || 'teal';

  return (
    <div className="moa-container">
      {/* Top Action Header */}
      <div className="moa-header">
        <div className="moa-header-titles">
          <div className="moa-badge-row">
            <span className="moa-badge moa-badge-teal">{analysis.domain}</span>
            <span className="moa-badge moa-badge-blue">OVERVIEW &amp; AI ANALYSIS</span>
            <span className="moa-badge moa-badge-slate">{analysis.facilityName}</span>
          </div>
          <h2 className="moa-title">{analysis.title} — Overview &amp; AI Analysis</h2>
          <p className="moa-subtitle">{analysis.subtitle}</p>
        </div>

        <div className="moa-header-actions">
          {onBack && (
            <button type="button" className="moa-btn moa-btn-secondary" onClick={onBack}>
              <ArrowLeft size={15} />
              <span>{backLabel || `Back to ${analysis.title}`}</span>
            </button>
          )}
          <button
            type="button"
            className="moa-btn moa-btn-primary"
            onClick={handleRunGeminiDeepDive}
            disabled={geminiLoading}
          >
            {geminiLoading ? <Loader2 size={15} className="moa-spin" /> : <Sparkles size={15} />}
            <span>{geminiLoading ? 'Synthesizing...' : (geminiInsight ? 'Refresh Gemini Deep Dive' : 'Generate Gemini Deep Dive')}</span>
          </button>
          <button type="button" className="moa-btn moa-btn-secondary" onClick={handleCopyBrief}>
            <Copy size={14} />
            <span>{copiedNotice ? 'Copied!' : 'Copy Brief'}</span>
          </button>
          <button type="button" className="moa-btn moa-btn-secondary" onClick={handleDownloadBrief}>
            <Download size={14} />
            <span>Export .md</span>
          </button>
          <button type="button" className="moa-btn moa-btn-secondary" onClick={() => window.print()}>
            <Printer size={14} />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Executive Health & Thesis Banner */}
      <div className={`moa-thesis-banner moa-border-${scoreTone}`}>
        <div className="moa-health-score-box">
          <div className={`moa-score-ring moa-ring-${scoreTone}`}>
            <span className="moa-score-number">{analysis.healthScore}</span>
            <span className="moa-score-denom">/100</span>
          </div>
          <div className="moa-score-meta">
            <span className={`moa-status-pill moa-pill-${scoreTone}`}>
              <StatusIcon tone={scoreTone} size={14} />
              <span>{analysis.healthStatus?.label}</span>
            </span>
            <button
              type="button"
              className="moa-case-scope moa-case-scope-btn"
              onClick={() => {
                setActiveCaseSearch('');
                setCasesModalState({
                  kicker: 'Active Surgical Scope',
                  title: `Active Cases — ${appContext?.activeFacility?.name || 'Naples Surgery Center'}`,
                  cases: activeCases
                });
              }}
              title="Click to inspect active cases in scope"
            >
              <span>{analysis.activeCaseCount} active / {analysis.totalCaseCount} total cases</span>
              <span className="moa-scope-link">View →</span>
            </button>
          </div>
        </div>

        <div className="moa-thesis-content">
          <div className="moa-thesis-label">
            <Activity size={16} className="moa-text-teal" />
            <span>Live Diagnostic Synthesis</span>
          </div>
          <p className="moa-thesis-text">{analysis.executiveThesis}</p>
        </div>
      </div>

      {/* KPI Scorecard Grid */}
      <div className="moa-kpi-grid">
        {(analysis.kpis || []).map((kpi, idx) => (
          <div key={idx} className={`moa-kpi-card moa-kpi-accent-${kpi.status || 'blue'}`}>
            <div className="moa-kpi-label">
              <TermTooltip term={kpi.label} definition={kpi.detail || undefined}>{kpi.label}</TermTooltip>
            </div>
            <div className="moa-kpi-value">{kpi.value}</div>
            <div className="moa-kpi-footer">
              {kpi.target && <span>Target: {kpi.target}</span>}
              {kpi.delta && <span className="moa-kpi-delta">{kpi.delta}</span>}
            </div>
          </div>
        ))}
      </div>

      {/* Optional Gemini AI Deep Dive Panel */}
      {(geminiInsight || geminiError || geminiLoading) && (
        <div className="moa-card moa-gemini-card">
          <div className="moa-card-header">
            <div className="moa-card-title-group">
              <Sparkles size={18} className="moa-text-teal" />
              <h3>Gemini Executive Deep Dive (Grounded in Verified Metrics)</h3>
            </div>
            <span className="moa-badge moa-badge-teal">PHI-Deidentified</span>
          </div>
          {geminiLoading && (
            <div className="moa-gemini-loading">
              <Loader2 size={18} className="moa-spin moa-text-teal" />
              <span>Generating grounded strategic synthesis via gemini-proxy...</span>
            </div>
          )}
          {geminiError && !geminiLoading && (
            <div className="moa-gemini-error">{geminiError}</div>
          )}
          {geminiInsight && !geminiLoading && (
            <div className="moa-gemini-body">
              {geminiInsight.split(/\n{2,}/).map((para, i) => (
                <p key={i} className="moa-gemini-paragraph">{para}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Root-Cause Breakdown & Outlier Watchlist */}
      <div className="moa-two-col">
        <div className="moa-card">
          <div className="moa-card-header">
            <div className="moa-card-title-group">
              <TrendingUp size={18} className="moa-text-blue" />
              <h3>Root-Cause &amp; Leakage Breakdown</h3>
            </div>
            <span className="moa-muted-tag">{(analysis.rootCauses || []).length} Drivers</span>
          </div>
          <div className="moa-driver-list">
            {(analysis.rootCauses || []).map((rc, idx) => (
              <button
                key={idx}
                type="button"
                className="moa-driver-item moa-clickable-item"
                onClick={() => setSelectedPoint(buildPointDrilldown(rc, 'rootCause', analysis))}
              >
                <div className="moa-driver-top">
                  <span className="moa-driver-name">{rc.driver}</span>
                  <span className={`moa-sev-badge moa-sev-${rc.severity}`}>{rc.severity.toUpperCase()}</span>
                </div>
                <div className="moa-driver-metrics">
                  <span>{rc.count} cases</span>
                  <span>•</span>
                  <span>{rc.sharePct}% share</span>
                  <span>•</span>
                  <strong>${Number(rc.dollarImpact || 0).toLocaleString('en-US')} impact</strong>
                </div>
                <div className="moa-progress-track">
                  <div
                    className={`moa-progress-fill moa-fill-${rc.severity}`}
                    style={{ width: `${Math.min(100, Math.max(4, rc.sharePct))}%` }}
                  />
                </div>
                <div className="moa-item-bottom-row">
                  <p className="moa-driver-detail">{rc.detail}</p>
                  <span className="moa-drill-cue">
                    <Calculator size={12} aria-hidden="true" />
                    <span>How it's calculated</span>
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="moa-card">
          <div className="moa-card-header">
            <div className="moa-card-title-group">
              <Target size={18} className="moa-text-amber" />
              <h3>Outlier &amp; Anomaly Watchlist</h3>
            </div>
            <span className="moa-muted-tag">{(analysis.outliersAndAnomalies || []).length} Flagged</span>
          </div>
          <div className="moa-outlier-list">
            {(analysis.outliersAndAnomalies || []).map((out, idx) => (
              <button
                key={idx}
                type="button"
                className="moa-outlier-item moa-clickable-item"
                onClick={() => setSelectedPoint(buildPointDrilldown(out, 'outlier', analysis))}
              >
                <div className="moa-outlier-top">
                  <div>
                    <div className="moa-outlier-entity">{out.entity}</div>
                    <div className="moa-outlier-metric">{out.metric}</div>
                  </div>
                  <div className="moa-outlier-values">
                    <span className={`moa-outlier-val moa-sev-text-${out.severity}`}>{out.value}</span>
                    <span className="moa-outlier-bench">Target: {out.benchmark}</span>
                  </div>
                </div>
                <div className="moa-item-bottom-row">
                  <div className="moa-outlier-footer">
                    {out.impact && <span className="moa-impact-chip">{out.impact}</span>}
                    {out.note && <span className="moa-outlier-note">{out.note}</span>}
                  </div>
                  <span className="moa-drill-cue">
                    <Calculator size={12} aria-hidden="true" />
                    <span>How it's calculated</span>
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Benchmark Variance Table */}
      <div className="moa-card">
        <div className="moa-card-header">
          <div className="moa-card-title-group">
            <ShieldAlert size={18} className="moa-text-teal" />
            <h3>Benchmark Variance Matrix</h3>
          </div>
        </div>
        <div className="moa-table-wrap">
          <table className="moa-table">
            <thead>
              <tr>
                <th>Benchmark Metric</th>
                <th>Current Facility</th>
                <th>Facility Target</th>
                <th>Industry Top Quartile</th>
                <th>Variance / Status</th>
              </tr>
            </thead>
            <tbody>
              {(analysis.benchmarkVariances || []).map((b, idx) => (
                <tr key={idx}>
                  <td className="moa-td-strong">{b.metric}</td>
                  <td>{b.current}</td>
                  <td>{b.facilityTarget}</td>
                  <td>{b.industryBenchmark}</td>
                  <td>
                    <span className={`moa-status-pill moa-pill-${b.status || 'neutral'}`}>
                      {b.gapLabel}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Actionable Recommendations & Playbooks */}
      <div className="moa-card">
        <div className="moa-card-header">
          <div className="moa-card-title-group">
            <Sparkles size={18} className="moa-text-teal" />
            <h3>Actionable Recommendations &amp; Execution Playbooks</h3>
          </div>
          <span className="moa-muted-tag">Prioritized by ROI &amp; Urgency</span>
        </div>
        <div className="moa-rec-grid">
          {(analysis.recommendations || []).map((rec) => (
            <div key={rec.id} className={`moa-rec-card moa-rec-${rec.priority.toLowerCase()}`}>
              <div className="moa-rec-top">
                <div className="moa-rec-badges">
                  <span className={`moa-prio-badge moa-prio-${rec.priority.toLowerCase()}`}>{rec.priority}</span>
                  <span className="moa-impact-pill">{rec.quantifiedImpact}</span>
                </div>
                {rec.action && (
                  <button
                    type="button"
                    className="moa-btn moa-btn-action"
                    onClick={() => handleNavigateTarget(rec.action.targetTab)}
                  >
                    <span>{rec.action.label}</span>
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>

              <h4 className="moa-rec-title">{rec.title}</h4>
              <p className="moa-rec-rationale">{rec.rationale}</p>

              <div className="moa-rec-meta">
                <span><UserCheck size={13} /> {rec.ownerRole}</span>
                <span><Clock size={13} /> {rec.timeframe}</span>
              </div>

              {rec.playbookSteps && rec.playbookSteps.length > 0 && (
                <div className="moa-playbook">
                  <div className="moa-playbook-label">Execution Playbook</div>
                  <ol className="moa-playbook-steps">
                    {rec.playbookSteps.map((step, sIdx) => (
                      <li key={sIdx}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* How This Module Works */}
      <div className="moa-card">
        <div className="moa-card-header">
          <div className="moa-card-title-group">
            <BookOpen size={18} className="moa-text-blue" />
            <h3>How {analysis.title} Works</h3>
          </div>
        </div>
        <ul className="moa-how-list">
          {(analysis.howItWorks || []).map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      </div>

      {/* Root Cause & Outlier Calculation Modal */}
      {selectedPoint && (
        <div
          className="moa-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="moa-drill-modal-title"
          onClick={() => setSelectedPoint(null)}
        >
          <div className="moa-modal" onClick={(e) => e.stopPropagation()}>
            <div className="moa-modal-header">
              <div>
                <div className="moa-modal-kicker">
                  <span>{selectedPoint.kindLabel}</span>
                  <span className={`moa-sev-badge moa-sev-${selectedPoint.severity}`}>
                    {String(selectedPoint.severity).toUpperCase()}
                  </span>
                </div>
                <h3 id="moa-drill-modal-title" className="moa-modal-title">
                  {selectedPoint.title}
                </h3>
                <div className="moa-modal-headline">{selectedPoint.headlineMetric}</div>
              </div>
              <button
                type="button"
                className="moa-modal-close"
                aria-label="Close calculation details"
                onClick={() => setSelectedPoint(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="moa-modal-body">
              <div className="moa-modal-section">
                <div className="moa-modal-section-label">What This Point Means</div>
                <p className="moa-modal-text">{selectedPoint.whatItIs}</p>
              </div>

              <div className="moa-modal-section">
                <div className="moa-modal-section-label">Calculation Formula</div>
                <div className="moa-formula-box">{selectedPoint.formula}</div>
              </div>

              <div className="moa-modal-section">
                <div className="moa-modal-section-label">Live Input Breakdown</div>
                <div className="moa-inputs-grid">
                  {selectedPoint.inputs.map((inp, idx) => {
                    const isScopeCell = /facility scope|active cases/i.test(inp.label || '');
                    const isAffectedCell = /affected cases|high-implant cases|negative-margin cases|cases missing cpt|^cases$/i.test(inp.label || '');
                    if (isScopeCell) {
                      return (
                        <button
                          key={idx}
                          type="button"
                          className="moa-input-cell moa-input-cell-clickable"
                          onClick={() => {
                            setActiveCaseSearch('');
                            setCasesModalState({
                              kicker: 'Active Surgical Scope',
                              title: `Active Cases — ${appContext?.activeFacility?.name || 'Naples Surgery Center'}`,
                              cases: activeCases
                            });
                          }}
                          title="Click to view active cases"
                        >
                          <span className="moa-input-label">{inp.label}</span>
                          <span className="moa-input-value">{inp.value}</span>
                          <span className="moa-input-action">View {analysis.activeCaseCount} active cases →</span>
                        </button>
                      );
                    }
                    if (isAffectedCell) {
                      const matchedCases = getAffectedCasesForPoint(selectedPoint, rawSurgeries, activeCases);
                      return (
                        <button
                          key={idx}
                          type="button"
                          className="moa-input-cell moa-input-cell-clickable"
                          onClick={() => {
                            setActiveCaseSearch('');
                            setCasesModalState({
                              kicker: 'Affected Cases Breakdown',
                              title: `${selectedPoint.title} — Affected Cases`,
                              cases: matchedCases
                            });
                          }}
                          title="Click to view affected cases"
                        >
                          <span className="moa-input-label">{inp.label}</span>
                          <span className="moa-input-value">{inp.value}</span>
                          <span className="moa-input-action">View {matchedCases.length} affected case{matchedCases.length === 1 ? '' : 's'} →</span>
                        </button>
                      );
                    }
                    return (
                      <div key={idx} className="moa-input-cell">
                        <span className="moa-input-label">{inp.label}</span>
                        <span className="moa-input-value">{inp.value}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="moa-modal-section">
                <div className="moa-modal-section-label">Data Source</div>
                <div className="moa-source-pill">{selectedPoint.dataSource}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active / Affected Cases Scope Modal */}
      {casesModalState && (
        <div
          className="moa-modal-backdrop moa-modal-backdrop-top"
          role="dialog"
          aria-modal="true"
          aria-labelledby="moa-active-cases-title"
          onClick={() => setCasesModalState(null)}
        >
          <div className="moa-modal moa-modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="moa-modal-header">
              <div>
                <div className="moa-modal-kicker">
                  <span>{casesModalState.kicker}</span>
                  <span className="moa-sev-badge moa-sev-low">{casesModalState.cases.length} CASES</span>
                </div>
                <h3 id="moa-active-cases-title" className="moa-modal-title">
                  {casesModalState.title}
                </h3>
              </div>
              <button
                type="button"
                className="moa-modal-close"
                aria-label="Close cases list"
                onClick={() => setCasesModalState(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="moa-modal-body">
              <div className="moa-cases-toolbar">
                <input
                  type="search"
                  className="moa-cases-search"
                  value={activeCaseSearch}
                  onChange={(e) => setActiveCaseSearch(e.target.value)}
                  placeholder="Filter by surgeon, OR, CPT, date, or status..."
                  aria-label="Filter cases"
                />
                <span className="moa-muted-tag">
                  Showing {casesModalState.cases.filter((c) => {
                    const q = activeCaseSearch.trim().toLowerCase();
                    if (!q) return true;
                    const text = [c.date, c.or, c.or_room, c.doctor, c.doctor_name, c.cpt_codes, c.code, c.status].join(' ').toLowerCase();
                    return text.includes(q);
                  }).length} of {casesModalState.cases.length} cases
                </span>
              </div>

              <div className="moa-table-wrap moa-cases-table-wrap">
                <table className="moa-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>OR</th>
                      <th>Surgeon</th>
                      <th>CPT</th>
                      <th>Duration</th>
                      <th>Turnover</th>
                      <th>Status</th>
                      <th>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {casesModalState.cases.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                          No matching cases in the current filter window.
                        </td>
                      </tr>
                    ) : (
                      casesModalState.cases
                        .filter((c) => {
                          const q = activeCaseSearch.trim().toLowerCase();
                          if (!q) return true;
                          const text = [c.date, c.or, c.or_room, c.doctor, c.doctor_name, c.cpt_codes, c.code, c.status].join(' ').toLowerCase();
                          return text.includes(q);
                        })
                        .map((c, i) => {
                          const rawCpt = c.code || (Array.isArray(c.cpt_codes) ? c.cpt_codes[0] : String(c.cpt_codes || '').replace(/[\[\]"']/g, '').split(',')[0]) || 'Unmapped';
                          const rev = Number(c.revenue ?? c.expected_reimbursement ?? 0);
                          return (
                            <tr key={c.id || i}>
                              <td>{c.date || '—'}</td>
                              <td>{c.or || (c.or_room ? `OR ${c.or_room}` : 'OR 1')}</td>
                              <td className="moa-td-strong">{c.doctor || c.doctor_name || 'Unassigned'}</td>
                              <td>{rawCpt}</td>
                              <td>{Number(c.actual_duration_minutes || c.duration_minutes || 0)}m</td>
                              <td>{Number(c.turnover_time ?? 20)}m</td>
                              <td>{String(c.status || 'Active').toUpperCase()}</td>
                              <td>${Math.round(rev).toLocaleString('en-US')}</td>
                            </tr>
                          );
                        })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
