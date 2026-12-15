// Report Center list logic (search, category, priority/all, favorites first). Pure, so the
// workflow is testable without a browser. Favorites and these filters are personal UI
// preferences (browser-local); they never grant access: canRoleAccess and the server decide.
export function filterReports(registry, { showAll = false, category = 'ALL', search = '', favorites = [] } = {}) {
  const q = String(search || '').toLowerCase();
  return (showAll ? registry : registry.filter((r) => r.reportId.startsWith('PR-')))
    .filter((r) => category === 'ALL' || r.category === category)
    .filter((r) => !q || `${r.name} ${r.reportId} ${r.inventoryId}`.toLowerCase().includes(q))
    .sort((a, b) => Number(favorites.includes(b.reportId)) - Number(favorites.includes(a.reportId)) || a.reportId.localeCompare(b.reportId));
}
