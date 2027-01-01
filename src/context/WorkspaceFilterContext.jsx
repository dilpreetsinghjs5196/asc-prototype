import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import {
  DEFAULT_WORKSPACE_FILTERS,
  mergeWorkspaceFilters,
  pickRelevantWorkspaceFilters
} from '../utils/workspaceFilterUtils.js';

// eslint-disable-next-line react-refresh/only-export-components
export { DEFAULT_WORKSPACE_FILTERS, mergeWorkspaceFilters, pickRelevantWorkspaceFilters };

const WorkspaceFilterContext = createContext(null);

export function WorkspaceFilterProvider({ children, initialFilters = {} }) {
  const [filters, setFilters] = useState(() => mergeWorkspaceFilters(DEFAULT_WORKSPACE_FILTERS, initialFilters));

  const updateFilters = useCallback((patch) => {
    setFilters((prev) => mergeWorkspaceFilters(prev, patch));
  }, []);

  const openDrilldown = useCallback((targetTabId, contextPayload = {}, navigateFn) => {
    setFilters((prev) => mergeWorkspaceFilters(prev, {
      ...contextPayload,
      drilldownContext: {
        targetTabId,
        sourceWorkspace: contextPayload.sourceWorkspace || null,
        recordId: contextPayload.recordId || null,
        label: contextPayload.label || null,
        timestamp: new Date().toISOString()
      }
    }));
    if (typeof navigateFn === 'function' && targetTabId) {
      navigateFn(targetTabId);
    }
  }, []);

  const clearDrilldown = useCallback(() => {
    setFilters((prev) => ({ ...prev, drilldownContext: null }));
  }, []);

  const resetFilters = useCallback((preserveFacility = true) => {
    setFilters((prev) => ({
      ...DEFAULT_WORKSPACE_FILTERS,
      facilityId: preserveFacility ? prev.facilityId : 'all'
    }));
  }, []);

  const value = useMemo(() => ({
    filters,
    updateFilters,
    openDrilldown,
    clearDrilldown,
    resetFilters
  }), [filters, updateFilters, openDrilldown, clearDrilldown, resetFilters]);

  return (
    <WorkspaceFilterContext.Provider value={value}>
      {children}
    </WorkspaceFilterContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWorkspaceFilters() {
  const ctx = useContext(WorkspaceFilterContext);
  if (!ctx) {
    return {
      filters: DEFAULT_WORKSPACE_FILTERS,
      updateFilters: () => {},
      openDrilldown: () => {},
      clearDrilldown: () => {},
      resetFilters: () => {}
    };
  }
  return ctx;
}
