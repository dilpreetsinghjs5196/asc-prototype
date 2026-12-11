/**
 * Pure utilities for extracting and filtering RBAC-rendered sidebar menu items.
 */
export function collectSidebarMenuEntries(navElement) {
  if (!navElement || typeof navElement.querySelectorAll !== 'function') return [];
  const entries = [];
  let currentSection = 'Navigation';
  const nodes = navElement.querySelectorAll('.sidebar-section-header, .menu-item');

  nodes.forEach((el, idx) => {
    if (el.classList?.contains('sidebar-section-header')) {
      const cleanSection = String(el.textContent || '')
        .replace(/^[^\p{L}\p{N}]+/u, '')
        .trim();
      if (cleanSection) currentSection = cleanSection;
      return;
    }
    if (el.classList?.contains('menu-item')) {
      const label = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!label) return;
      entries.push({
        id: `sb-menu-${idx}`,
        label,
        section: currentSection,
        isActive: Boolean(el.classList.contains('active')),
        element: el
      });
    }
  });

  return entries;
}

export function filterSidebarMenuEntries(entries = [], query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  return (Array.isArray(entries) ? entries : []).filter((item) => {
    const hay = `${item.label || ''} ${item.section || ''}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
}
