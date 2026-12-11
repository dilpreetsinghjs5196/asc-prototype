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
  BookOpen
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

  useEffect(() => {
    setGeminiInsight('');
    setGeminiError('');
    setGeminiLoading(false);
  }, [tabId, appContext?.activeFacility?.id]);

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
            <span className="moa-case-scope">{analysis.activeCaseCount} active / {analysis.totalCaseCount} total cases</span>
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
              <div key={idx} className="moa-driver-item">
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
                <p className="moa-driver-detail">{rc.detail}</p>
              </div>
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
              <div key={idx} className="moa-outlier-item">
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
                {(out.impact || out.note) && (
                  <div className="moa-outlier-footer">
                    {out.impact && <span className="moa-impact-chip">{out.impact}</span>}
                    {out.note && <span className="moa-outlier-note">{out.note}</span>}
                  </div>
                )}
              </div>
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
    </div>
  );
}
