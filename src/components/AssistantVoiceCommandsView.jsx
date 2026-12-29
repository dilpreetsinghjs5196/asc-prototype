import React, { useEffect, useMemo, useState } from 'react';
import {
  Mic,
  Search,
  Copy,
  Check,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Database,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Loader2,
  Layers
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

const LIB_PAGE_SIZE = 50;
let cachedLibrary10k = null;

export default function AssistantVoiceCommandsView({ onAskAssistant }) {
  const [libraryMode, setLibraryMode] = useState('core'); // 'core' | 'full10k'
  const [search, setSearch] = useState('');
  const [activeSection, setActiveSection] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [autoSend, setAutoSend] = useState(true);
  const [copiedId, setCopiedId] = useState(null);

  // Full 10,000-question library (lazy-fetched once when tab is opened)
  const [libData, setLibData] = useState(cachedLibrary10k);
  const [libLoading, setLibLoading] = useState(false);
  const [libError, setLibError] = useState('');
  const [libModuleId, setLibModuleId] = useState('ALL');
  const [libIntentIdx, setLibIntentIdx] = useState('ALL');
  const [libPage, setLibPage] = useState(1);

  useEffect(() => {
    if (libraryMode !== 'full10k' || libData) return;
    let cancelled = false;
    setLibLoading(true);
    setLibError('');
    const base = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/';
    const url = `${base.replace(/\/?$/, '/')}data/assistant-voice-commands-10k.json`;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading 10,000-question library`);
        return res.json();
      })
      .then((json) => {
        if (!json || !Array.isArray(json.items) || !Array.isArray(json.modules)) {
          throw new Error('Invalid 10,000-question library format');
        }
        cachedLibrary10k = json;
        if (!cancelled) setLibData(json);
      })
      .catch((err) => {
        if (!cancelled) setLibError(err?.message || 'Unable to load the 10,000-question library.');
      })
      .finally(() => {
        if (!cancelled) setLibLoading(false);
      });
    return () => { cancelled = true; };
  }, [libraryMode, libData]);

  // Reset pagination whenever filters change
  useEffect(() => {
    setLibPage(1);
  }, [search, statusFilter, libModuleId, libIntentIdx, libraryMode]);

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

  const libModuleById = useMemo(() => {
    const map = new Map();
    if (libData?.modules) {
      for (const m of libData.modules) map.set(m.id, m);
    }
    return map;
  }, [libData]);

  const selectedLibModule = libModuleId === 'ALL' ? null : libModuleById.get(Number(libModuleId)) || null;

  const filteredLibItems = useMemo(() => {
    if (libraryMode !== 'full10k' || !libData?.items) return [];
    const q = search.trim().toLowerCase();
    const modFilter = libModuleId === 'ALL' ? null : Number(libModuleId);
    const intFilter = libIntentIdx === 'ALL' ? null : Number(libIntentIdx);
    const out = [];
    for (const row of libData.items) {
      const [id, mId, iIdx, text] = row;
      if (modFilter !== null && mId !== modFilter) continue;
      if (intFilter !== null && iIdx !== intFilter) continue;
      const mod = libModuleById.get(mId);
      if (statusFilter !== 'ALL' && mod?.dataStatus !== statusFilter) continue;
      if (activeSection !== 'ALL' && mod?.sectionId !== activeSection) continue;
      if (q) {
        const intent = mod?.intents?.[iIdx];
        const hit =
          text.toLowerCase().includes(q) ||
          id.toLowerCase().includes(q) ||
          (mod?.title || '').toLowerCase().includes(q) ||
          (intent?.code || '').toLowerCase().includes(q) ||
          (intent?.title || '').toLowerCase().includes(q);
        if (!hit) continue;
      }
      out.push(row);
    }
    return out;
  }, [libraryMode, libData, libModuleById, libModuleId, libIntentIdx, statusFilter, activeSection, search]);

  const totalLibPages = Math.max(1, Math.ceil(filteredLibItems.length / LIB_PAGE_SIZE));
  const safeLibPage = Math.min(libPage, totalLibPages);
  const pageStart = (safeLibPage - 1) * LIB_PAGE_SIZE;
  const pageItems = useMemo(
    () => filteredLibItems.slice(pageStart, pageStart + LIB_PAGE_SIZE),
    [filteredLibItems, pageStart]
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

  const isFull10k = libraryMode === 'full10k';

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
            Browse the <strong>400 core commands</strong> or switch to the full{' '}
            <strong>10,000-question acceptance-test library</strong> (40 modules × 10 intents × 25 date & context
            variations). Click <strong>Ask SHA</strong> on any question to send it directly to the assistant.
          </p>
        </div>

        <div className="vc-stats-grid">
          {isFull10k ? (
            <>
              <div className="vc-stat-card">
                <span className="vc-stat-value">{(libData?.total ?? 10000).toLocaleString()}</span>
                <span className="vc-stat-label">Total Questions</span>
              </div>
              <div className="vc-stat-card">
                <span className="vc-stat-value">{libData?.moduleCount ?? 40}</span>
                <span className="vc-stat-label">Modules (01–40)</span>
              </div>
              <div className="vc-stat-card vc-stat-live">
                <span className="vc-stat-value">{libData?.intentCount ?? 400}</span>
                <span className="vc-stat-label">Semantic Intents</span>
              </div>
              <div className="vc-stat-card vc-stat-partial">
                <span className="vc-stat-value">25</span>
                <span className="vc-stat-label">Contexts / Intent</span>
              </div>
            </>
          ) : (
            <>
              <div className="vc-stat-card">
                <span className="vc-stat-value">{VOICE_COMMANDS_STATS.questions}</span>
                <span className="vc-stat-label">Core Commands</span>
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
            </>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="vc-mode-tabs" role="tablist" aria-label="Voice command library view">
        <button
          type="button"
          role="tab"
          aria-selected={!isFull10k}
          className={`vc-mode-tab ${!isFull10k ? 'active' : ''}`}
          onClick={() => setLibraryMode('core')}
        >
          <Sparkles size={15} /> Core Commands
          <span className="vc-mode-count">{VOICE_COMMANDS_STATS.questions}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isFull10k}
          className={`vc-mode-tab ${isFull10k ? 'active' : ''}`}
          onClick={() => setLibraryMode('full10k')}
        >
          <Layers size={15} /> Full Test Library
          <span className="vc-mode-count">10,000</span>
        </button>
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
            placeholder={
              isFull10k
                ? 'Search all 10,000 questions or IDs (e.g., ASC-Q00014, November 2026, turnover, EBITDA)...'
                : 'Search all 400 core voice commands (e.g., turnover, EBITDA, 9.5 million, denials, SIS)...'
            }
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

        {isFull10k && libData?.modules && (
          <>
            <select
              className="vc-status-select vc-module-select"
              value={libModuleId}
              onChange={(e) => {
                setLibModuleId(e.target.value);
                setLibIntentIdx('ALL');
              }}
              aria-label="Filter by module"
            >
              <option value="ALL">All 40 Modules</option>
              {libData.modules.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.code}. {m.title}
                </option>
              ))}
            </select>

            {selectedLibModule && (
              <select
                className="vc-status-select vc-intent-select"
                value={libIntentIdx}
                onChange={(e) => setLibIntentIdx(e.target.value)}
                aria-label="Filter by intent"
              >
                <option value="ALL">All 10 Intents</option>
                {selectedLibModule.intents.map((intent, idx) => (
                  <option key={intent.code} value={String(idx)}>
                    {intent.code} — {intent.title}
                  </option>
                ))}
              </select>
            )}
          </>
        )}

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

        <label className="vc-autosend-label">
          <input
            type="checkbox"
            checked={autoSend}
            onChange={(e) => setAutoSend(e.target.checked)}
          />
          Auto-send on click
        </label>

        <span className="vc-result-count">
          {isFull10k ? (
            filteredLibItems.length === 0 ? (
              <>Showing <strong>0</strong> of {(libData?.total ?? 10000).toLocaleString()}</>
            ) : (
              <>
                Showing <strong>{(pageStart + 1).toLocaleString()}–{Math.min(pageStart + LIB_PAGE_SIZE, filteredLibItems.length).toLocaleString()}</strong> of{' '}
                <strong>{filteredLibItems.length.toLocaleString()}</strong>
              </>
            )
          ) : (
            <>Showing <strong>{visibleQuestionCount}</strong> of {VOICE_COMMANDS_STATS.questions}</>
          )}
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

      {/* Content */}
      {isFull10k ? (
        libLoading ? (
          <div className="vc-empty vc-loading">
            <Loader2 size={18} className="vc-spin" /> Loading all 10,000 voice assistant test questions…
          </div>
        ) : libError ? (
          <div className="vc-empty vc-error">
            <AlertCircle size={18} /> {libError}
          </div>
        ) : filteredLibItems.length === 0 ? (
          <div className="vc-empty">
            No questions in the 10,000-question library match your current filter. Try clearing the search or choosing another module.
          </div>
        ) : (
          <div className="vc-lib-panel">
            <div className="vc-lib-list" role="list" aria-label="10,000 voice assistant questions">
              {pageItems.map(([id, mId, iIdx, question]) => {
                const mod = libModuleById.get(mId);
                const intent = mod?.intents?.[iIdx];
                const meta = STATUS_META[mod?.dataStatus] || STATUS_META.live;
                const StatusIcon = meta.Icon;
                const isCopied = copiedId === id;
                return (
                  <div key={id} className="vc-lib-row" role="listitem">
                    <div className="vc-lib-meta">
                      <span className="vc-lib-id">{id}</span>
                      {mod && (
                        <span className="vc-lib-mod">
                          {mod.code}. {mod.title}
                        </span>
                      )}
                      {intent && <span className="vc-lib-intent">{intent.code}</span>}
                      <span className={`vc-status-badge ${meta.className}`}>
                        <StatusIcon size={11} /> {meta.label}
                      </span>
                    </div>
                    <div className="vc-lib-body">
                      <span className="vc-q-text">{question}</span>
                      <div className="vc-q-actions">
                        <button
                          type="button"
                          className="vc-btn-copy"
                          onClick={() => handleCopy(id, question)}
                          title="Copy question"
                        >
                          {isCopied ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                        <button
                          type="button"
                          className="vc-btn-ask"
                          onClick={() => handleAsk(question, mod?.domainKey || '')}
                          title="Ask Assistant SHA"
                        >
                          <Sparkles size={13} /> Ask SHA
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <nav className="vc-pagination" aria-label="Pagination">
              <button
                type="button"
                className="vc-page-btn"
                disabled={safeLibPage <= 1}
                onClick={() => setLibPage(1)}
                aria-label="First page"
              >
                <ChevronsLeft size={15} />
              </button>
              <button
                type="button"
                className="vc-page-btn"
                disabled={safeLibPage <= 1}
                onClick={() => setLibPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                <ChevronLeft size={15} /> Prev
              </button>
              <span className="vc-page-info">
                Page <strong>{safeLibPage}</strong> of <strong>{totalLibPages}</strong>
              </span>
              <button
                type="button"
                className="vc-page-btn"
                disabled={safeLibPage >= totalLibPages}
                onClick={() => setLibPage((p) => Math.min(totalLibPages, p + 1))}
                aria-label="Next page"
              >
                Next <ChevronRight size={15} />
              </button>
              <button
                type="button"
                className="vc-page-btn"
                disabled={safeLibPage >= totalLibPages}
                onClick={() => setLibPage(totalLibPages)}
                aria-label="Last page"
              >
                <ChevronsRight size={15} />
              </button>
            </nav>
          </div>
        )
      ) : filteredCategories.length === 0 ? (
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
