import React, { useEffect, useState } from 'react';
import { HelpCircle, X, Filter, ArrowUpRight, Search, Database } from 'lucide-react';
import { useWorkspaceFilters } from '../context/WorkspaceFilterContext.jsx';
import { resolveTabId } from '../data/navigationConfig.js';
import './WorkspaceTabBar.css';

export default function WorkspaceTabBar({
  workspace,
  activeTab,
  onSelectTab
}) {
  const { filters, clearDrilldown } = useWorkspaceFilters();
  const [showWhy, setShowWhy] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [tabQuery, setTabQuery] = useState('');

  useEffect(() => {
    setTabQuery('');
    setShowSource(false);
  }, [workspace?.id]);

  if (!workspace || !Array.isArray(workspace.tabs) || workspace.tabs.length <= 1) {
    return null;
  }

  const resolvedActive = resolveTabId(activeTab);
  const normalizedQuery = tabQuery.trim().toLowerCase();
  const visibleTabs = normalizedQuery
    ? workspace.tabs.filter(
        (tab) =>
          tab.label.toLowerCase().includes(normalizedQuery) ||
          resolvedActive === tab.tabId
      )
    : workspace.tabs;
  const activeFilterChips = [];
  if (filters.surgeonId) activeFilterChips.push(`Surgeon: ${filters.surgeonId}`);
  if (filters.payerId) activeFilterChips.push(`Payer: ${filters.payerId}`);
  if (filters.cptCode) activeFilterChips.push(`CPT: ${filters.cptCode}`);
  if (filters.operatingRoomId) activeFilterChips.push(`OR: ${filters.operatingRoomId}`);

  return (
    <section className="workspace-shell-bar" aria-label={`${workspace.title} workspace navigation`}>
      <div className="workspace-shell-header">
        <div className="workspace-shell-summary">
          <div className="workspace-shell-title-row">
            <span className="workspace-shell-badge">{workspace.title}</span>
            {workspace.tabs.length >= 8 && (
              <span className="workspace-tab-count-pill">{workspace.tabs.length} views</span>
            )}
            <p className="workspace-shell-desc">{workspace.description}</p>
            {workspace.whyItMatters && (
              <button
                type="button"
                className="workspace-why-btn"
                onClick={() => setShowWhy((v) => !v)}
                aria-expanded={showWhy}
                title="Why this workspace matters to an ASC"
              >
                <HelpCircle size={13} aria-hidden="true" />
                <span>Why it matters</span>
              </button>
            )}
            <button
              type="button"
              className="workspace-why-btn"
              onClick={() => setShowSource((v) => !v)}
              aria-expanded={showSource}
              title="View data source and authority classifications"
            >
              <Database size={12} aria-hidden="true" />
              <span>Data &amp; Sources</span>
            </button>
          </div>
          {showWhy && workspace.whyItMatters && (
            <p className="workspace-why-callout">{workspace.whyItMatters}</p>
          )}
          {showSource && (
            <p className="workspace-why-callout workspace-source-callout">
              <strong>Authoritative Sources:</strong> Live facility Supabase tables scoped to active facility &amp; reporting period.{' '}
              <strong>Status Guide:</strong> <em>Actual</em> = recorded/posted cases; <em>Estimated</em> = modeled/contract-expected; <em>Unavailable / No Activity</em> = missing source records (never displayed as verified $0).
            </p>
          )}
        </div>

        <div className="workspace-header-right">
          {workspace.tabs.length >= 10 && (
            <div className="workspace-tab-filter-wrap">
              <Search size={13} className="workspace-tab-filter-icon" aria-hidden="true" />
              <input
                type="search"
                className="workspace-tab-filter-input"
                value={tabQuery}
                onChange={(e) => setTabQuery(e.target.value)}
                placeholder="Filter tabs..."
                aria-label={`Filter ${workspace.title} tabs`}
              />
            </div>
          )}

          {(filters.drilldownContext || activeFilterChips.length > 0) && (
            <div className="workspace-context-chips">
              {filters.drilldownContext && (
                <span className="workspace-drilldown-chip">
                  <ArrowUpRight size={12} aria-hidden="true" />
                  <span>
                    Drilldown{filters.drilldownContext.label ? `: ${filters.drilldownContext.label}` : ''}
                  </span>
                  <button
                    type="button"
                    className="workspace-chip-clear"
                    onClick={clearDrilldown}
                    aria-label="Clear drilldown context"
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </span>
              )}
              {activeFilterChips.map((chip) => (
                <span key={chip} className="workspace-filter-chip">
                  <Filter size={11} aria-hidden="true" />
                  <span>{chip}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="workspace-tablist" role="tablist" aria-label={`${workspace.title} tabs`}>
        {visibleTabs.map((tab) => {
          const isActive = resolvedActive === tab.tabId;
          return (
            <button
              key={tab.tabId}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`workspace-tab-btn${isActive ? ' active' : ''}`}
              onClick={() => onSelectTab(tab.tabId)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
