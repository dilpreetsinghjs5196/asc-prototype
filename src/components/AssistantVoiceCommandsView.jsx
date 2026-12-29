import React, { useMemo, useState } from 'react';
import {
  Mic,
  Search,
  Copy,
  Check,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Database,
  X
} from 'lucide-react';
import {
  VOICE_COMMAND_SECTIONS,
  VOICE_COMMAND_CATEGORIES,
  VOICE_COMMANDS_STATS
} from '../data/assistantVoiceCommandsCatalog.js';
import './AssistantVoiceCommandsView.css';

const STATUS_META = {
  live: { label: 'Live Data', className: 'vc-status-live', Icon: CheckCircle2 },
  partial: { label: 'Partial / Live Proxy', className: 'vc-status-partial', Icon: AlertCircle },
  requires_feed: { label: 'Needs Clinical Feed', className: 'vc-status-feed', Icon: Database }
};

export default function AssistantVoiceCommandsView({ onAskAssistant }) {
  const [search, setSearch] = useState('');
  const [activeSection, setActiveSection] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [autoSend, setAutoSend] = useState(true);
  const [copiedId, setCopiedId] = useState(null);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return VOICE_COMMAND_CATEGORIES.map((cat) => {
      if (activeSection !== 'ALL' && cat.sectionId !== activeSection) return null;
      if (statusFilter !== 'ALL' && cat.dataStatus !== statusFilter) return null;
      if (!q) return cat;
      const catMatch =
        cat.title.toLowerCase().includes(q) ||
        `${cat.id}`.includes(q) ||
        cat.sectionId.toLowerCase() === q;
      const matchingQuestions = catMatch
        ? cat.questions
        : cat.questions.filter((item) => item.toLowerCase().includes(q));
      if (matchingQuestions.length === 0) return null;
      return { ...cat, questions: matchingQuestions };
    }).filter(Boolean);
  }, [search, activeSection, statusFilter]);

  const visibleQuestionCount = useMemo(
    () => filteredCategories.reduce((sum, c) => sum + c.questions.length, 0),
    [filteredCategories]
  );

  const handleCopy = async (id, text) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch { /* ignore clipboard errors */ }
  };

  const handleAsk = (question, domainKey = '') => {
    if (typeof onAskAssistant === 'function') {
      onAskAssistant(question, { domainKey, autoSend });
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('asc_assistant_ask', { detail: { question, domainKey, autoSend } }));
    }
  };

  return (
    <div className="vc-container">
      {/* Header */}
      <div className="vc-hero">
        <div className="vc-hero-text">
          <div className="vc-hero-eyebrow">
            <Mic size={14} /> Assistant SHA · Zero-PHI Voice & Text Guide
          </div>
          <h1>Assistant SHA Voice Commands Library</h1>
          <p>
            Browse every question Assistant SHA can answer across executive strategy, surgical operations,
            OR utilization, surgeon scorecards, AI CFO, forecasting, revenue cycle, payer contracting,
            and governance. Click <strong>Ask SHA</strong> on any question to load it directly in the assistant.
          </p>
        </div>

        <div className="vc-stats-grid">
          <div className="vc-stat-card">
            <span className="vc-stat-value">{VOICE_COMMANDS_STATS.questions}</span>
            <span className="vc-stat-label">Commands</span>
          </div>
          <div className="vc-stat-card">
            <span className="vc-stat-value">{VOICE_COMMANDS_STATS.categories}</span>
            <span className="vc-stat-label">Categories</span>
          </div>
          <div className="vc-stat-card vc-stat-live">
            <span className="vc-stat-value">{VOICE_COMMANDS_STATS.liveCategories}</span>
            <span className="vc-stat-label">Full Live Data</span>
          </div>
          <div className="vc-stat-card vc-stat-partial">
            <span className="vc-stat-value">{VOICE_COMMANDS_STATS.partialCategories + VOICE_COMMANDS_STATS.requiresFeedCategories}</span>
            <span className="vc-stat-label">Partial / Needs Feed</span>
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="vc-toolbar">
        <div className="vc-search-wrap">
          <Search size={16} className="vc-search-icon" />
          <input
            type="text"
            className="vc-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search all 400 voice commands (e.g., turnover, EBITDA, 9.5 million, denials, SIS)..."
            aria-label="Search voice commands"
          />
          {search && (
            <button
              type="button"
              className="vc-clear-btn"
              onClick={() => setSearch('')}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <select
          className="vc-status-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by data status"
        >
          <option value="ALL">All Data Sources</option>
          <option value="live">Full Live Data Only</option>
          <option value="partial">Partial / Live Proxy</option>
          <option value="requires_feed">Needs Clinical Feed</option>
        </select>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.8rem',
            fontWeight: 600,
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            userSelect: 'none'
          }}
        >
          <input
            type="checkbox"
            checked={autoSend}
            onChange={(e) => setAutoSend(e.target.checked)}
          />
          Auto-send on click
        </label>

        <span className="vc-result-count">
          Showing <strong>{visibleQuestionCount}</strong> of {VOICE_COMMANDS_STATS.questions}
        </span>
      </div>

      {/* Section Filter Pills */}
      <div className="vc-section-pills" role="tablist" aria-label="Filter by section">
        <button
          type="button"
          className={`vc-pill ${activeSection === 'ALL' ? 'active' : ''}`}
          onClick={() => setActiveSection('ALL')}
        >
          All Sections (A–I)
        </button>
        {VOICE_COMMAND_SECTIONS.map((sec) => (
          <button
            key={sec.id}
            type="button"
            className={`vc-pill ${activeSection === sec.id ? 'active' : ''}`}
            onClick={() => setActiveSection(sec.id)}
          >
            {sec.id}. {sec.shortLabel}
          </button>
        ))}
      </div>

      {/* Category Cards */}
      {filteredCategories.length === 0 ? (
        <div className="vc-empty">
          No voice commands match your filter. Try clearing the search or choosing another section.
        </div>
      ) : (
        <div className="vc-grid">
          {filteredCategories.map((cat) => {
            const meta = STATUS_META[cat.dataStatus] || STATUS_META.live;
            const StatusIcon = meta.Icon;
            return (
              <section key={cat.id} className="vc-card">
                <div className="vc-card-header">
                  <div>
                    <span className="vc-cat-eyebrow">Section {cat.sectionId} · Category {cat.id}</span>
                    <h2>{cat.title}</h2>
                  </div>
                  <span className={`vc-status-badge ${meta.className}`}>
                    <StatusIcon size={12} /> {meta.label}
                  </span>
                </div>

                {cat.note && <p className="vc-cat-note">{cat.note}</p>}

                <ul className="vc-question-list">
                  {cat.questions.map((question, idx) => {
                    const qId = `${cat.id}.${idx + 1}`;
                    const isCopied = copiedId === qId;
                    return (
                      <li key={qId} className="vc-question-row">
                        <span className="vc-q-num">{idx + 1}.</span>
                        <span className="vc-q-text">{question}</span>
                        <div className="vc-q-actions">
                          <button
                            type="button"
                            className="vc-btn-copy"
                            onClick={() => handleCopy(qId, question)}
                            title="Copy question"
                          >
                            {isCopied ? <Check size={13} /> : <Copy size={13} />}
                          </button>
                          <button
                            type="button"
                            className="vc-btn-ask"
                            onClick={() => handleAsk(question, cat.domainKey)}
                            title="Ask Assistant SHA"
                          >
                            <Sparkles size={13} /> Ask SHA
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
