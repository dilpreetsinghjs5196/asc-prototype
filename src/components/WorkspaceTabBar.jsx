import React, { useState } from 'react';
import { HelpCircle, X, Filter, ArrowUpRight } from 'lucide-react';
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

  if (!workspace || !Array.isArray(workspace.tabs) || workspace.tabs.length <= 1) {
    return null;
  }

  const resolvedActive = resolveTabId(activeTab);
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
          </div>
          {showWhy && workspace.whyItMatters && (
            <p className="workspace-why-callout">{workspace.whyItMatters}</p>
          )}
        </div>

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

      <div className="workspace-tablist" role="tablist" aria-label={`${workspace.title} tabs`}>
        {workspace.tabs.map((tab) => {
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
