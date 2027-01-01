import React, { useState, useMemo } from 'react';
import {
  DollarSign,
  AlertTriangle,
  AlertCircle,
  Search,
  Filter,
  RefreshCw,
  ChevronRight,
  X,
  CheckCircle2,
  Sliders,
  ShieldAlert,
  Sparkles,
  BarChart2,
  Clock,
  FileText,
  FileCheck,
  Scale
} from 'lucide-react';
import {
  PAYER_CATEGORIES,
  PERFORMANCE_GRADES,
  PAYER_BENCHMARKS,
  SEED_PAYER_INTELLIGENCE_METRICS,
  calculateFacilityPayerKpis
} from '../services/payerIntelligenceService';
import { buildLivePayerMetrics } from '../services/liveCaseLogAnalyticsService';
import { resolveLiveOrEmpty } from '../utils/liveDataGuard';
import './PayerIntelligenceView.css';

export default function PayerIntelligenceView({
  surgeries,
  payers: propPayers = [],
  payerContracts = [],
  cptCodes = [],
  activeFacility: _activeFacility
}) {
  const [activeTab, setActiveTab] = useState('scorecard'); // 'scorecard', 'denials_underpayments', 'ar_aging'
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedGrade, setSelectedGrade] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPayer, setSelectedPayer] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  const isLiveMode = Array.isArray(surgeries);
  const payers = useMemo(() => {
    if (isLiveMode) {
      return buildLivePayerMetrics(surgeries, propPayers, payerContracts, cptCodes);
    }
    return resolveLiveOrEmpty([], SEED_PAYER_INTELLIGENCE_METRICS);
  }, [isLiveMode, surgeries, propPayers, payerContracts, cptCodes]);

  // Filtered payers list
  const filteredPayers = useMemo(() => {
    return payers.filter(p => {
      const matchesCategory = selectedCategory === 'ALL' || p.payerCategory === selectedCategory;
      const matchesGrade = selectedGrade === 'ALL' || p.performanceGrade === selectedGrade;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        p.payerName.toLowerCase().includes(q) ||
        p.payerCode.toLowerCase().includes(q) ||
        (p.primaryPayerStrength && p.primaryPayerStrength.toLowerCase().includes(q));

      return matchesCategory && matchesGrade && matchesSearch;
    });
  }, [payers, selectedCategory, selectedGrade, searchQuery]);

  const hasAny835Feed = useMemo(() => {
    if (!isLiveMode) return true;
    return filteredPayers.some(p => p.has835Feed);
  }, [isLiveMode, filteredPayers]);

  const avgOverturnRatePct = useMemo(() => {
    const withDenials = filteredPayers.filter(p => (p.firstPassDenialCount || 0) > 0 && p.denialOverturnRatePct > 0);
    if (withDenials.length === 0) return null;
    const avg = withDenials.reduce((sum, p) => sum + (p.denialOverturnRatePct || 0), 0) / withDenials.length;
    return Number(avg.toFixed(1));
  }, [filteredPayers]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Facility-wide KPI aggregations (reactive to active filters)
  const facilityKpis = useMemo(() => {
    return calculateFacilityPayerKpis(filteredPayers);
  }, [filteredPayers]);

  const formatCurrency = (val) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2, maximumFractionDigits: 2
    }).format(val || 0);
  };

  const formatNumber = (val) => {
    return new Intl.NumberFormat('en-US').format(val || 0);
  };

  return (
    <div className="payer-intel-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="payer-intel-toast">
          <CheckCircle2 size={16} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Payers & Contracts Executive Dashboard (All Live Data) */}
      {(() => {
        const fmtShortUsd = (n) => {
          const v = Number(n) || 0;
          if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
          if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
          return `$${Math.round(v).toLocaleString('en-US')}`;
        };
        const totalBilled = Math.max(0, Number(facilityKpis.totalBilled || 0));
        const totalCollected = Math.max(0, Number(facilityKpis.totalCollections || 0));
        const varianceAmt = totalCollected - totalBilled;
        const variancePct = totalBilled > 0 ? ((varianceAmt / totalBilled) * 100).toFixed(1) : '0.0';
        const uncollectedAmt = Math.max(0, totalBilled - totalCollected);
        const totalUnderpay = Math.max(0, Number(facilityKpis.totalUnderpayment || 0));
        const totalAged90 = Math.max(0, Number(facilityKpis.totalAgedArOver90 || 0));
        const totalAr = Math.max(0, Number(facilityKpis.totalAr || 0));
        const donutColors = ['#0f766e', '#0284c7', '#059669', '#d97706', '#06b6d4', '#475569'];

        const sortedByBilled = [...filteredPayers]
          .sort((a, b) => Number(b.totalBilledAmount || b.totalBilledCharges || b.billedCharges || 0) - Number(a.totalBilledAmount || a.totalBilledCharges || a.billedCharges || 0));
        const topMix = sortedByBilled.slice(0, 6);
        const mixTotal = Math.max(1, topMix.reduce((s, p) => s + Number(p.totalBilledAmount || p.totalBilledCharges || p.billedCharges || 0), 0));
        const gradientStops = topMix.reduce((acc, p, idx) => {
          const val = Number(p.totalBilledAmount || p.totalBilledCharges || p.billedCharges || 0);
          const pct = (val / mixTotal) * 100;
          const start = acc.cursor;
          const end = start + pct;
          acc.stops.push(`${donutColors[idx % donutColors.length]} ${start.toFixed(1)}% ${end.toFixed(1)}%`);
          acc.cursor = end;
          return acc;
        }, { cursor: 0, stops: [] }).stops.join(', ');

        const topVariance = [...filteredPayers]
          .map((p) => {
            const b = Number(p.totalBilledAmount || p.totalBilledCharges || p.billedCharges || 0);
            const c = Number(p.totalNetCollections || p.netCollections || 0);
            return { name: p.payerName, gap: Math.max(0, b - c), pct: b > 0 ? Math.round(((b - c) / b) * 100) : 0 };
          })
          .sort((a, b) => b.gap - a.gap)
          .slice(0, 5);
        const maxGap = Math.max(1, ...topVariance.map((v) => v.gap));
        const oppTotal = Math.max(1, uncollectedAmt + totalUnderpay + totalAged90);

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
            {/* 1. Hero Banner */}
            <div style={{
              background: 'linear-gradient(90deg, #059669 0%, #0f766e 58%, #064e3b 100%)',
              borderRadius: '14px',
              padding: '15px 18px',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(255,255,255,0.16)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Sparkles size={18} color="#93c5fd" />
                </div>
                <div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800, lineHeight: 1.15 }}>Payers &amp; Contracts</div>
                  <div style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.88)' }}>
                    Contract intelligence and payer performance. Analyze rates, realization, denials, and opportunities.
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem' }}>
                <span style={{ background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.28)', borderRadius: '999px', padding: '5px 12px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {filteredPayers.length} Active Payers
                </span>
              </div>
            </div>

            {/* 2. 6-Card KPI Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '10px' }}>
              {[
                { label: 'Active Payers', val: String(filteredPayers.length), sub: `${payers.length} total in portfolio`, color: '#0f766e' },
                { label: 'Billed Revenue', val: formatCurrency(totalBilled), sub: `Collected: ${fmtShortUsd(totalCollected)}`, color: '#0284c7' },
                { label: 'Billed vs. Collected', val: `${varianceAmt >= 0 ? '+' : '-'}${fmtShortUsd(Math.abs(varianceAmt))}`, sub: `${variancePct}% variance`, color: varianceAmt >= 0 ? '#059669' : '#dc2626' },
                { label: 'Denial Rate', val: `${facilityKpis.avgDenialRate}%`, sub: `Target ≤ ${PAYER_BENCHMARKS.MAX_DENIAL_RATE_PCT}%`, color: facilityKpis.avgDenialRate <= PAYER_BENCHMARKS.MAX_DENIAL_RATE_PCT ? '#059669' : '#d97706' },
                { label: 'Underpayment Var.', val: formatCurrency(totalUnderpay), sub: 'Contractual leakage', color: '#dc2626' },
                { label: 'Aged AR > 90 Days', val: formatCurrency(totalAged90), sub: `${facilityKpis.agedArOver90Pct}% of ${fmtShortUsd(totalAr)}`, color: '#b45309' }
              ].map((k) => (
                <div key={k.label} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{k.label}</span>
                  <span style={{ fontSize: '1.45rem', fontWeight: 800, color: k.color, overflowWrap: 'anywhere' }}>{k.val}</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{k.sub}</span>
                </div>
              ))}
            </div>

            {/* 3. Middle 3-Column Row: Payer Mix Donut + Contract Performance + Top Variance Issues */}
            <div className="payer-exec-grid">
              {/* Payer Mix Donut */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-primary)' }}>Payer Mix (Billed Revenue)</div>
                {topMix.length === 0 ? (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '20px 0' }}>No payer data available.</div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                    <div style={{
                      width: '128px',
                      height: '128px',
                      borderRadius: '50%',
                      background: `conic-gradient(${gradientStops})`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      <div style={{
                        width: '84px',
                        height: '84px',
                        borderRadius: '50%',
                        background: 'var(--bg-card)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textAlign: 'center',
                        padding: '4px'
                      }}>
                        <span style={{ fontSize: '0.875rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.15 }}>{fmtShortUsd(totalBilled)}</span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>Billed</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1, minWidth: '130px', fontSize: '0.8125rem' }}>
                      {topMix.map((p, idx) => {
                        const val = Number(p.totalBilledAmount || p.totalBilledCharges || p.billedCharges || 0);
                        const pct = Math.round((val / mixTotal) * 100);
                        return (
                          <div key={p.payerName} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                              <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: donutColors[idx % donutColors.length], flexShrink: 0 }} />
                              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-primary)' }}>{p.payerName}</span>
                            </span>
                            <span style={{ fontWeight: 700, color: 'var(--text-secondary)', flexShrink: 0 }}>{pct}%</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Contract Performance by Payer */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-primary)' }}>Contract Performance by Payer</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Top {Math.min(6, sortedByBilled.length)}</span>
                </div>
                <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                    <thead>
                      <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-card)', textAlign: 'left', fontSize: '0.8125rem' }}>
                        <th style={{ padding: '6px 5px' }}>Payer</th>
                        <th style={{ padding: '6px 5px', textAlign: 'right' }}>Billed</th>
                        <th style={{ padding: '6px 5px', textAlign: 'right' }}>Collected</th>
                        <th style={{ padding: '6px 5px', textAlign: 'right' }}>Realized</th>
                        <th style={{ padding: '6px 5px', textAlign: 'right' }}>Denial</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedByBilled.slice(0, 6).map((p) => {
                        const b = Number(p.totalBilledAmount || p.totalBilledCharges || p.billedCharges || 0);
                        const c = Number(p.totalNetCollections || p.netCollections || 0);
                        const real = p.realizationRatePct ?? (b > 0 ? Math.round((c / b) * 100) : 0);
                        const den = p.firstPassDenialRatePct ?? 0;
                        return (
                          <tr key={p.payerName} style={{ borderBottom: '1px solid var(--border-card)' }}>
                            <td style={{ padding: '7px 5px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>{p.payerName}</td>
                            <td style={{ padding: '7px 5px', textAlign: 'right', color: 'var(--text-primary)' }}>{fmtShortUsd(b)}</td>
                            <td style={{ padding: '7px 5px', textAlign: 'right', fontWeight: 700, color: '#059669' }}>{fmtShortUsd(c)}</td>
                            <td style={{ padding: '7px 5px', textAlign: 'right', fontWeight: 700, color: Number(real) >= 50 ? '#059669' : '#d97706' }}>{Number(real).toFixed(1)}%</td>
                            <td style={{ padding: '7px 5px', textAlign: 'right', color: Number(den) > 8 ? '#dc2626' : 'var(--text-secondary)' }}>{Number(den).toFixed(1)}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Top Payer Variance Issues */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-primary)' }}>Top Variance Gaps</div>
                {topVariance.length === 0 ? (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '16px 0' }}>No variance data.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    {topVariance.map((v, i) => (
                      <div key={v.name} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.82rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {i + 1}. {v.name}
                          </span>
                          <span style={{ fontWeight: 700, color: '#dc2626', flexShrink: 0 }}>{fmtShortUsd(v.gap)}</span>
                        </div>
                        <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(148,163,184,0.18)', overflow: 'hidden' }}>
                          <div style={{ width: `${Math.max(5, Math.round((v.gap / maxGap) * 100))}%`, height: '100%', background: 'linear-gradient(90deg, #d97706, #dc2626)', borderRadius: '999px' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 4. Dark Navy Bottom Payer Opportunity Summary */}
            <div style={{
              background: 'linear-gradient(90deg, #064e3b 0%, #0f766e 60%, #047857 100%)',
              borderRadius: '14px',
              padding: '16px 18px',
              color: '#fff',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '14px',
              alignItems: 'center'
            }}>
              <div>
                <div style={{ fontSize: '0.85rem', opacity: 0.88 }}>Total Uncollected &amp; At-Risk Exposure</div>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, lineHeight: 1.1 }}>{formatCurrency(uncollectedAmt)}</div>
                <div style={{ fontSize: '0.78rem', opacity: 0.8 }}>Billed minus collected across {filteredPayers.length} payers</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
                <div style={{ display: 'flex', height: '8px', borderRadius: '999px', overflow: 'hidden', background: 'rgba(255,255,255,0.14)' }}>
                  <div style={{ width: `${Math.round((uncollectedAmt / oppTotal) * 100)}%`, background: '#38bdf8' }} />
                  <div style={{ width: `${Math.round((totalUnderpay / oppTotal) * 100)}%`, background: '#f59e0b' }} />
                  <div style={{ width: `${Math.round((totalAged90 / oppTotal) * 100)}%`, background: '#34d399' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>• Uncollected Gap</span><strong>{fmtShortUsd(uncollectedAmt)}</strong></div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>• Underpayment Recovery</span><strong>{fmtShortUsd(totalUnderpay)}</strong></div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>• Aged AR &gt; 90 Days</span><strong>{fmtShortUsd(totalAged90)}</strong></div>
              </div>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setActiveTab('scorecard')} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 15px', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  Review Scorecard →
                </button>
                <button type="button" onClick={() => setActiveTab('denials_underpayments')} style={{ background: 'rgba(255,255,255,0.16)', color: '#fff', border: '1px solid rgba(255,255,255,0.3)', borderRadius: '8px', padding: '9px 15px', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  Denials &amp; Underpay
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Top 5-Card Executive Metric Ribbon */}
      <div className="payer-intel-ribbon">
        {/* Card 1: Total Portfolio Billed & Collections */}
        <div className="payer-ribbon-card primary">
          <div className="card-top">
            <span className="card-label">Total Billed Charges</span>
            <div className="icon-wrapper blue">
              <DollarSign size={18} />
            </div>
          </div>
          <div className="card-metric">{formatCurrency(facilityKpis.totalBilled)}</div>
          <div className="card-footer-info">
            <span>Collections: <strong>{formatCurrency(facilityKpis.totalCollections)}</strong></span>
            <span className="rate-badge">
              {facilityKpis.portfolioRealizationRate}% Realized
            </span>
          </div>
        </div>

        {/* Card 2: Average Days to Pay */}
        <div className="payer-ribbon-card">
          <div className="card-top">
            <span className="card-label">Adjudication Velocity</span>
            <div className="icon-wrapper emerald">
              <Clock size={18} />
            </div>
          </div>
          <div className="card-metric">
            {hasAny835Feed ? (
              <>{facilityKpis.avgDaysToPay} <span className="metric-unit">days</span></>
            ) : (
              <span className="metric-unit" style={{ fontSize: '1.05rem', fontWeight: 700 }}>N/A (No 835 Feed)</span>
            )}
          </div>
          <div className="card-footer-info">
            <span>Target: ≤ {PAYER_BENCHMARKS.MAX_DAYS_TO_PAY}d</span>
            <span className={`status-pill ${!hasAny835Feed ? 'pill-warn' : facilityKpis.avgDaysToPay <= PAYER_BENCHMARKS.MAX_DAYS_TO_PAY ? 'pill-good' : 'pill-warn'}`}>
              {!hasAny835Feed ? 'No 835 Feed' : (facilityKpis.avgDaysToPay <= PAYER_BENCHMARKS.MAX_DAYS_TO_PAY ? 'On Target' : 'Lagging')}
            </span>
          </div>
        </div>

        {/* Card 3: First-Pass Denial Rate */}
        <div className="payer-ribbon-card">
          <div className="card-top">
            <span className="card-label">First-Pass Denial Rate</span>
            <div className="icon-wrapper amber">
              <AlertTriangle size={18} />
            </div>
          </div>
          <div className="card-metric">{facilityKpis.avgDenialRate}%</div>
          <div className="card-footer-info">
            <span>Target: ≤ {PAYER_BENCHMARKS.MAX_DENIAL_RATE_PCT}%</span>
            <span className={`status-pill ${hasAny835Feed && avgOverturnRatePct !== null ? 'pill-good' : 'pill-warn'}`}>
              {hasAny835Feed && avgOverturnRatePct !== null ? `Overturn: ${avgOverturnRatePct}%` : 'N/A (No 835 Feed)'}
            </span>
          </div>
        </div>

        {/* Card 4: Contractual Underpayment Exposure */}
        <div className="payer-ribbon-card">
          <div className="card-top">
            <span className="card-label">Underpayment Variance</span>
            <div className="icon-wrapper crimson">
              <ShieldAlert size={18} />
            </div>
          </div>
          <div className="card-metric">{formatCurrency(facilityKpis.totalUnderpayment)}</div>
          <div className="card-footer-info">
            <span>Fee leakage</span>
            <span className="status-pill pill-warn">Actionable</span>
          </div>
        </div>

        {/* Card 5: Aged AR > 90 Days */}
        <div className="payer-ribbon-card">
          <div className="card-top">
            <span className="card-label">Aged AR &gt; 90 Days</span>
            <div className="icon-wrapper slate">
              <AlertCircle size={18} />
            </div>
          </div>
          <div className="card-metric">{formatCurrency(facilityKpis.totalAgedArOver90)}</div>
          <div className="card-footer-info">
            <span>Total: {formatCurrency(facilityKpis.totalAr)}</span>
            <span className={`status-pill ${facilityKpis.agedArOver90Pct <= PAYER_BENCHMARKS.MAX_AGED_AR_OVER_90_PCT ? 'pill-good' : 'pill-alert'}`}>
              {facilityKpis.agedArOver90Pct}% Exposure
            </span>
          </div>
        </div>
      </div>

      {/* Main Tab Navigation & Controls */}
      <div className="payer-intel-tabs-row">
        <div className="tab-buttons">
          <button
            className={`tab-btn ${activeTab === 'scorecard' ? 'active' : ''}`}
            onClick={() => setActiveTab('scorecard')}
          >
            <BarChart2 size={16} />
            <span>Payer Scorecard &amp; Economics Matrix</span>
          </button>
          <button
            className={`tab-btn ${activeTab === 'denials_underpayments' ? 'active' : ''}`}
            onClick={() => setActiveTab('denials_underpayments')}
          >
            <ShieldAlert size={16} />
            <span>Denial &amp; Underpayment Breakdown</span>
          </button>
          <button
            className={`tab-btn ${activeTab === 'ar_aging' ? 'active' : ''}`}
            onClick={() => setActiveTab('ar_aging')}
          >
            <Clock size={16} />
            <span>AR Aging &amp; Exposure Distribution</span>
          </button>
        </div>

        <div className="quick-actions">
          <button
            className="action-btn secondary"
            onClick={() => showToast('Payer metrics recalculated and synchronized.')}
          >
            <RefreshCw size={14} />
            <span>Refresh Metrics</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="payer-intel-filters-bar">
        <div className="search-box">
          <Search size={16} className="search-icon" />
          <input
            type="text"
            placeholder="Search payer name, code, or denial CARC..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button className="clear-search" onClick={() => setSearchQuery('')}>
              <X size={14} />
            </button>
          )}
        </div>

        <div className="filter-group">
          <label><Filter size={14} /> Category:</label>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
          >
            <option value="ALL">All Categories ({payers.length})</option>
            {Object.values(PAYER_CATEGORIES).map(cat => (
              <option key={cat.key} value={cat.key}>{cat.label}</option>
            ))}
          </select>
        </div>

        <div className="filter-group">
          <label><Sliders size={14} /> Performance Grade:</label>
          <select
            value={selectedGrade}
            onChange={(e) => setSelectedGrade(e.target.value)}
          >
            <option value="ALL">All Grades</option>
            {Object.values(PERFORMANCE_GRADES).map(grade => (
              <option key={grade.key} value={grade.key}>{grade.label}</option>
            ))}
          </select>
        </div>

        <div className="results-count">
          Showing <strong>{filteredPayers.length}</strong> of {payers.length} payers
        </div>
      </div>

      {/* TAB 1: Payer Scorecard & Economics Matrix */}
      {activeTab === 'scorecard' && (
        <div className="payer-intel-table-card">
          <div className="pi-table-header">
            <div>
              <h3>Payer Portfolio Economics &amp; Friction Scorecard</h3>
              <p>Comparative analysis of billed charges, cash realization rate, days to pay, denial rate, and friction index</p>
            </div>
          </div>

          <div className="pi-table-responsive">
            <table className="payer-table">
              <thead>
                <tr>
                  <th>Payer Entity &amp; Code</th>
                  <th>Category</th>
                  <th>Claims Volume</th>
                  <th>Billed Charges</th>
                  <th>Net Collections</th>
                  <th>Realization %</th>
                  <th>Days to Pay</th>
                  <th>First-Pass Denial</th>
                  <th>Underpayment Var</th>
                  <th>Friction Index (PFI)</th>
                  <th>Grade</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayers.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="empty-row">
                      <AlertCircle size={20} />
                      <span>
                        {isLiveMode && payers.length === 0
                          ? 'No surgical cases match the active facility/timeframe filter.'
                          : 'No payer records match the selected filter criteria.'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  filteredPayers.map(payer => {
                    const gradeConfig = PERFORMANCE_GRADES[payer.performanceGrade] || PERFORMANCE_GRADES.B;
                    const isOverturnHigh = payer.firstPassDenialRatePct > PAYER_BENCHMARKS.MAX_DENIAL_RATE_PCT;
                    const hasDays = payer.avgDaysToPay !== null && payer.avgDaysToPay !== undefined;
                    const isDaysHigh = hasDays && payer.avgDaysToPay > PAYER_BENCHMARKS.MAX_DAYS_TO_PAY;

                    return (
                      <tr key={payer.id} className={payer.performanceGrade === 'C' || payer.performanceGrade === 'D' ? 'highlight-friction' : ''}>
                        <td>
                          <div className="payer-identity">
                            <span className="payer-title">{payer.payerName}</span>
                            <span className="payer-code-badge">{payer.payerCode}</span>
                          </div>
                        </td>
                        <td>
                          <span className="category-pill">{payer.payerCategory}</span>
                        </td>
                        <td>
                          <div className="volume-cell">
                            <strong>{formatNumber(payer.claimsCount)}</strong>
                            <span className="sub-metric">{payer.cleanClaimsCount} clean ({payer.claimsCount > 0 ? ((payer.cleanClaimsCount / payer.claimsCount) * 100).toFixed(0) : 0}%)</span>
                          </div>
                        </td>
                        <td>{formatCurrency(payer.totalBilledAmount)}</td>
                        <td>
                          <strong>{formatCurrency(payer.totalNetCollections)}</strong>
                        </td>
                        <td>
                          <div className="progress-cell">
                            <div className="progress-bar-bg">
                              <div
                                className="progress-bar-fill"
                                style={{
                                  width: `${Math.min(100, payer.realizationRatePct)}%`,
                                  backgroundColor: payer.realizationRatePct >= 70 ? 'var(--color-emerald, #059669)' : 'var(--color-amber, #d97706)'
                                }}
                              />
                            </div>
                            <span className="progress-val">{payer.realizationRatePct}%</span>
                          </div>
                        </td>
                        <td>
                          <span className={`turnaround-pill ${isDaysHigh ? 'pill-slow' : 'pill-fast'}`}>
                            {hasDays ? `${payer.avgDaysToPay}d` : 'N/A (No 835 Feed)'}
                          </span>
                        </td>
                        <td>
                          <div className="denial-cell">
                            <span className={isOverturnHigh ? 'text-warn' : 'text-good'}>
                              {payer.firstPassDenialRatePct}%
                            </span>
                            <span className="sub-metric">({payer.firstPassDenialCount} claims)</span>
                          </div>
                        </td>
                        <td>
                          <span className={payer.totalUnderpaymentVariance > 30000 ? 'text-warn' : 'text-neutral'}>
                            {formatCurrency(payer.totalUnderpaymentVariance)}
                          </span>
                        </td>
                        <td>
                          <span className="pfi-metric">{payer.payerFrictionIndex}</span>
                        </td>
                        <td>
                          <span
                            className="grade-badge"
                            style={{
                              color: gradeConfig.color,
                              backgroundColor: gradeConfig.badgeBg,
                              borderColor: gradeConfig.badgeBorder
                            }}
                          >
                            {payer.performanceGrade}
                          </span>
                        </td>
                        <td>
                          <button
                            className="drilldown-btn"
                            onClick={() => setSelectedPayer(payer)}
                          >
                            <span>Dossier</span>
                            <ChevronRight size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Denial & Underpayment Breakdown */}
      {activeTab === 'denials_underpayments' && (
        <div className="payer-intel-grid">
          {/* Denial Reasons & Root Causes */}
          <div className="pi-dashboard-card">
            <div className="pi-card-header">
              <h3 className="pi-card-title">
                <ShieldAlert size={18} />
                Payer Denial Profiles &amp; Primary CARC Codes
              </h3>
              <span className="pi-card-sub">Top operational friction drivers impacting first-pass cash realization</span>
            </div>

            <div className="denial-reasons-list">
              {filteredPayers.length === 0 ? (
                <div className="empty-row" style={{ padding: '24px', textAlign: 'center' }}>
                  <span>{isLiveMode && payers.length === 0 ? 'No surgical cases in active period.' : 'No payer records match the selected filter criteria.'}</span>
                </div>
              ) : filteredPayers.map(payer => (
                <div key={payer.id} className="denial-payer-row">
                  <div className="row-left">
                    <span className="payer-name-tag">{payer.payerName}</span>
                    <span className="carc-tag">{payer.topDenialCarc}</span>
                  </div>
                  <div className="row-metrics">
                    <div className="metric-col">
                      <span className="col-label">Denial Rate</span>
                      <span className="col-val text-warn">{payer.firstPassDenialRatePct}%</span>
                    </div>
                    <div className="metric-col">
                      <span className="col-label">Overturn Rate</span>
                      <span className="col-val text-good">{payer.denialOverturnRatePct}%</span>
                    </div>
                    <div className="metric-col">
                      <span className="col-label">Unrecovered</span>
                      <span className="col-val">{formatCurrency(payer.unrecoveredDeniedAmount)}</span>
                    </div>
                  </div>
                  <div className="row-action">
                    <button
                      className="inline-btn"
                      onClick={() => {
                        setSelectedPayer(payer);
                      }}
                    >
                      Audit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Underpayment Opportunities */}
          <div className="pi-dashboard-card">
            <div className="pi-card-header">
              <h3 className="pi-card-title">
                <Scale size={18} />
                Contractual Underpayment &amp; Fee Leakage Analysis
              </h3>
              <span className="pi-card-sub">Systemic underpayments vs. negotiated fee schedules</span>
            </div>

            <div className="underpayment-summary-table">
              <table className="payer-table small">
                <thead>
                  <tr>
                    <th>Payer</th>
                    <th>Underpaid Claims</th>
                    <th>Variance ($)</th>
                    <th>Primary Dispute Opportunity</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayers.map(payer => (
                    <tr key={payer.id}>
                      <td><strong>{payer.payerName}</strong></td>
                      <td>{payer.underpaymentClaimsCount} ({payer.underpaymentRatePct}%)</td>
                      <td className="text-warn"><strong>{formatCurrency(payer.totalUnderpaymentVariance)}</strong></td>
                      <td><span className="dispute-text">{payer.disputeOpportunity}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AR Aging & Exposure Distribution */}
      {activeTab === 'ar_aging' && (
        <div className="payer-intel-table-card">
          <div className="pi-table-header">
            <div>
              <h3>Accounts Receivable (AR) Aging Distribution by Payer</h3>
              <p>Chronological distribution across 0-30, 31-60, 61-90, 91-120, and &gt;120 day aging buckets</p>
            </div>
          </div>

          <div className="pi-table-responsive">
            <table className="payer-table">
              <thead>
                <tr>
                  <th>Payer Entity</th>
                  <th>Current (0-30d)</th>
                  <th>31-60 Days</th>
                  <th>61-90 Days</th>
                  <th>91-120 Days</th>
                  <th>&gt;120 Days</th>
                  <th>Total AR</th>
                  <th>Aged &gt;90d %</th>
                  <th>Timely Filing Urgency</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayers.map(payer => {
                  const isHighExposure = payer.agedArOver90Pct > PAYER_BENCHMARKS.MAX_AGED_AR_OVER_90_PCT;
                  return (
                    <tr key={payer.id} className={isHighExposure ? 'highlight-friction' : ''}>
                      <td>
                        <strong>{payer.payerName}</strong>
                        <div className="sub-metric">{payer.payerCategory}</div>
                      </td>
                      <td>{formatCurrency(payer.arCurrent30)}</td>
                      <td>{formatCurrency(payer.ar31To60)}</td>
                      <td>{formatCurrency(payer.ar61To90)}</td>
                      <td>{formatCurrency(payer.ar91To120)}</td>
                      <td className={payer.arOver120 > 5000 ? 'text-warn' : ''}>
                        {formatCurrency(payer.arOver120)}
                      </td>
                      <td>
                        <strong>{formatCurrency(payer.totalArBalance)}</strong>
                      </td>
                      <td>
                        <span className={`status-pill ${isHighExposure ? 'pill-alert' : 'pill-good'}`}>
                          {payer.agedArOver90Pct}%
                        </span>
                      </td>
                      <td>
                        {payer.agedArOver90Pct > 20 ? (
                          <span className="urgency-pill high">Critical (90d Alert)</span>
                        ) : payer.agedArOver90Pct > 10 ? (
                          <span className="urgency-pill med">Elevated Aging</span>
                        ) : (
                          <span className="urgency-pill low">Standard</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="drilldown-btn"
                          onClick={() => setSelectedPayer(payer)}
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pinned Payer Drilldown Modal */}
      {selectedPayer && (
        <div className="payer-modal-backdrop" onClick={() => setSelectedPayer(null)}>
          <div className="payer-modal-container" onClick={(e) => e.stopPropagation()}>
            {/* Pinned Header */}
            <div className="payer-modal-header">
              <div className="modal-title-group">
                <span className="modal-eyebrow">Payer Intelligence Dossier</span>
                <h2>{selectedPayer.payerName} ({selectedPayer.payerCode})</h2>
                <div className="modal-badges">
                  <span className="category-pill">{selectedPayer.payerCategory}</span>
                  <span
                    className="grade-badge"
                    style={{
                      color: PERFORMANCE_GRADES[selectedPayer.performanceGrade]?.color,
                      backgroundColor: PERFORMANCE_GRADES[selectedPayer.performanceGrade]?.badgeBg,
                      borderColor: PERFORMANCE_GRADES[selectedPayer.performanceGrade]?.badgeBorder
                    }}
                  >
                    Grade {selectedPayer.performanceGrade}
                  </span>
                  <span className="pfi-badge">Payer Friction Index: {selectedPayer.payerFrictionIndex}</span>
                </div>
              </div>
              <button className="modal-close-btn" onClick={() => setSelectedPayer(null)}>
                <X size={20} />
              </button>
            </div>

            {/* Scrollable Modal Body */}
            <div className="payer-modal-body">
              {/* Financial Waterfall */}
              <div className="modal-section">
                <h3>Revenue Cycle &amp; Economic Waterfall</h3>
                <div className="waterfall-grid">
                  <div className="waterfall-item">
                    <span className="wf-label">Gross Billed Charges</span>
                    <span className="wf-val">{formatCurrency(selectedPayer.totalBilledAmount)}</span>
                    <span className="wf-sub">{selectedPayer.claimsCount} claims submitted</span>
                  </div>
                  <div className="waterfall-item">
                    <span className="wf-label">Contractual Write-offs</span>
                    <span className="wf-val text-neutral">-{formatCurrency(selectedPayer.totalContractualAdjustments)}</span>
                    <span className="wf-sub">Negotiated discounts</span>
                  </div>
                  <div className="waterfall-item highlighted">
                    <span className="wf-label">Net Collections Realized</span>
                    <span className="wf-val text-good">{formatCurrency(selectedPayer.totalNetCollections)}</span>
                    <span className="wf-sub">{selectedPayer.realizationRatePct}% Realization Rate</span>
                  </div>
                  <div className="waterfall-item">
                    <span className="wf-label">Underpayment Variance</span>
                    <span className="wf-val text-warn">{formatCurrency(selectedPayer.totalUnderpaymentVariance)}</span>
                    <span className="wf-sub">{selectedPayer.underpaymentClaimsCount} underpaid claims</span>
                  </div>
                </div>
              </div>

              {/* Turnaround & Operational Velocity */}
              <div className="modal-section">
                <h3>Operational Adjudication Velocity &amp; Timeliness</h3>
                <div className="metrics-triad">
                  <div className="triad-card">
                    <span className="triad-label">Avg Days to Pay</span>
                    <span className="triad-val">
                      {selectedPayer.avgDaysToPay !== null && selectedPayer.avgDaysToPay !== undefined
                        ? `${selectedPayer.avgDaysToPay} days`
                        : 'N/A (No 835 Feed)'}
                    </span>
                    <span className="triad-sub">From 837 claim to 835 remittance</span>
                  </div>
                  <div className="triad-card">
                    <span className="triad-label">ERA Adoption Rate</span>
                    <span className="triad-val">{selectedPayer.eraAdoptionPct}%</span>
                    <span className="triad-sub">Electronic vs. Paper EOBs</span>
                  </div>
                  <div className="triad-card">
                    <span className="triad-label">Prompt Pay Compliance</span>
                    <span className="triad-val">{selectedPayer.promptPayCompliancePct}%</span>
                    <span className="triad-sub">Paid within 30 statutory days</span>
                  </div>
                </div>
              </div>

              {/* Denial Profile & Top CARC */}
              <div className="modal-section">
                <h3>Denial Profile &amp; Appeal Performance</h3>
                <div className="denial-audit-card">
                  <div className="denial-audit-header">
                    <div>
                      <strong>Primary Denial CARC: {selectedPayer.topDenialCarc}</strong>
                      <p>First-pass denial frequency: {selectedPayer.firstPassDenialRatePct}% ({selectedPayer.firstPassDenialCount} encounters)</p>
                    </div>
                    <div className="overturn-stat">
                      <span className="overturn-pct">{selectedPayer.denialOverturnRatePct}%</span>
                      <span className="overturn-lbl">Appeal Overturn Rate</span>
                    </div>
                  </div>
                  <div className="denial-financials">
                    <span>Total Denied Charges: <strong>{formatCurrency(selectedPayer.totalDeniedAmount)}</strong></span>
                    <span>Unrecovered Dollars: <strong className="text-warn">{formatCurrency(selectedPayer.unrecoveredDeniedAmount)}</strong></span>
                  </div>
                </div>
              </div>

              {/* Negotiation & Actionable Recommendations */}
              <div className="modal-section">
                <h3>Contract Renegotiation &amp; Dispute Strategy</h3>
                <div className="strategy-box">
                  <Sparkles size={18} className="strategy-icon" />
                  <div>
                    <strong>Actionable Intelligence:</strong>
                    <p>{selectedPayer.disputeOpportunity}</p>
                    <ul className="strategy-points">
                      <li>Enforce clean claim 30-day statutory prompt-pay interest penalty on delinquent accounts.</li>
                      <li>Review fee schedule tables for modifier -50 and unlisted arthroscopy carveout non-payment.</li>
                      <li>Automate clearinghouse pre-bill authorization check to eliminate CARC-197 first-pass denials.</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>

            {/* Pinned Footer */}
            <div className="payer-modal-footer">
              <button
                className="modal-action-btn secondary"
                onClick={() => {
                  showToast(`Payer dossier for ${selectedPayer.payerName} exported to PDF/CSV.`);
                  setSelectedPayer(null);
                }}
              >
                <FileText size={16} />
                <span>Export Payer Dossier</span>
              </button>
              <button
                className="modal-action-btn primary"
                onClick={() => {
                  showToast(`Batch underpayment dispute package generated for ${selectedPayer.payerName} (${formatCurrency(selectedPayer.totalUnderpaymentVariance)}).`);
                  setSelectedPayer(null);
                }}
              >
                <FileCheck size={16} />
                <span>Generate Batch Dispute Package</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
