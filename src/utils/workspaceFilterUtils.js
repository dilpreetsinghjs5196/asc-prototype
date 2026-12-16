export const DEFAULT_WORKSPACE_FILTERS = {
  facilityId: 'all',
  reportingMonth: '',
  dateRange: { start: '', end: '' },
  surgeonId: '',
  specialty: '',
  cptCode: '',
  payerId: '',
  operatingRoomId: '',
  drilldownContext: null
};

/**
 * Pure filter-merge helper for tab switches and drill-downs.
 * Preserves facilityId and dateRange across workspaces while applying
 * any explicit drill-down context (surgeonId, payerId, operatingRoomId, etc.).
 */
export function mergeWorkspaceFilters(prevFilters, patch = {}) {
  const base = { ...DEFAULT_WORKSPACE_FILTERS, ...(prevFilters || {}) };
  return {
    ...base,
    ...patch,
    dateRange: patch.dateRange !== undefined
      ? { ...base.dateRange, ...patch.dateRange }
      : base.dateRange
  };
}

/**
 * Returns only the filter keys relevant to a given workspace,
 * preventing irrelevant controls from cluttering specialized workspaces.
 */
export function pickRelevantWorkspaceFilters(filters, relevantKeys = []) {
  const safeFilters = filters || DEFAULT_WORKSPACE_FILTERS;
  const picked = {};
  for (const key of relevantKeys) {
    if (key in safeFilters) {
      picked[key] = safeFilters[key];
    }
  }
  return picked;
}
