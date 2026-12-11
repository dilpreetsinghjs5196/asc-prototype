import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, X, CornerDownLeft } from 'lucide-react';
import { collectSidebarMenuEntries, filterSidebarMenuEntries } from '../utils/sidebarMenuSearchUtils';

function HighlightMatch({ text, query }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="sidebar-search-highlight">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export default function SidebarMenuSearch({ navRef, activeTab, roleKey }) {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState([]);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    const syncEntries = () => {
      if (navRef?.current) {
        setEntries(collectSidebarMenuEntries(navRef.current));
      }
    };
    syncEntries();
    const timer = setTimeout(syncEntries, 120);
    return () => clearTimeout(timer);
  }, [navRef, activeTab, roleKey]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const filtered = useMemo(() => filterSidebarMenuEntries(entries, query), [entries, query]);

  const selectEntry = (entry) => {
    if (!entry?.element) return;
    entry.element.click();
    entry.element.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    setQuery('');
    setHighlightIdx(0);
  };

  const handleInputKeyDown = (e) => {
    if (e.key === 'Escape') {
      setQuery('');
      setHighlightIdx(0);
      inputRef.current?.blur();
      return;
    }
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectEntry(filtered[highlightIdx] || filtered[0]);
    }
  };

  return (
    <div className="sidebar-search-wrapper">
      <div className="sidebar-search-input-box">
        <Search size={14} className="sidebar-search-icon" />
        <input
          ref={inputRef}
          type="text"
          className="sidebar-search-input"
          placeholder="Search menus... (Ctrl+K)"
          aria-label="Search sidebar menus"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setHighlightIdx(0);
          }}
          onKeyDown={handleInputKeyDown}
        />
        {query && (
          <button
            type="button"
            className="sidebar-search-clear"
            aria-label="Clear menu search"
            onClick={() => {
              setQuery('');
              setHighlightIdx(0);
              inputRef.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {query.trim().length > 0 && (
        <div className="sidebar-search-results" role="listbox" aria-label="Menu search results">
          <div className="sidebar-search-results-meta">
            <span>Matching Menus</span>
            <span className="sidebar-search-count">{filtered.length}</span>
          </div>

          {filtered.length === 0 ? (
            <div className="sidebar-search-empty">
              No menu found matching &ldquo;{query.trim()}&rdquo;
            </div>
          ) : (
            <div className="sidebar-search-results-list">
              {filtered.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === highlightIdx}
                  className={`sidebar-search-result-item ${idx === highlightIdx ? 'focused' : ''} ${item.isActive ? 'active' : ''}`}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => selectEntry(item)}
                >
                  <div className="sidebar-search-result-main">
                    <span className="sidebar-search-result-label">
                      <HighlightMatch text={item.label} query={query} />
                    </span>
                    <span className="sidebar-search-result-section">{item.section}</span>
                  </div>
                  <CornerDownLeft size={12} className="sidebar-search-result-enter" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
