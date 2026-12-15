/**
 * Pure utilities for extracting and filtering RBAC-rendered sidebar menu items
 * and searching structured NAVIGATION_GROUPS.
 */
import { NAVIGATION_GROUPS, canRoleSeeNavItem, resolveTabId } from '../data/navigationConfig.js';

function cleanSectionLabel(rawText) {
  return String(rawText || '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function collectSidebarMenuEntries(navElement) {
  if (!navElement || typeof navElement.querySelectorAll !== 'function') return [];
  const entries = [];
  let currentSection = 'Navigation';
  const nodes = navElement.querySelectorAll('.sidebar-section-header, .sidebar-section-label, .menu-item');

  nodes.forEach((el, idx) => {
    const isSectionNode =
      el.classList?.contains('sidebar-section-header') ||
      el.classList?.contains('sidebar-section-label');

    if (isSectionNode) {
      const labelChild = el.classList?.contains('sidebar-section-header')
        ? el.querySelector?.('.sidebar-section-label')
        : null;
      const cleanSection = cleanSectionLabel(labelChild?.textContent || el.textContent);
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

export function collectNavigationGroupEntries({
  groups = NAVIGATION_GROUPS,
  role = null,
  activeTab = ''
} = {}) {
  const resolvedActive = resolveTabId(activeTab);
  const entries = [];

  (Array.isArray(groups) ? groups : []).forEach((group) => {
    (Array.isArray(group?.items) ? group.items : []).forEach((item) => {
      if (role && !canRoleSeeNavItem(role, item, group)) return;
      const isSubTabActive = Array.isArray(item.subTabs) && item.subTabs.includes(resolvedActive);
      entries.push({
        id: `nav-${group.id}-${item.tabId}`,
        tabId: item.tabId,
        label: item.label,
        section: group.label,
        groupId: group.id,
        subTabs: item.subTabs || [],
        isActive: Boolean(resolvedActive && (item.tabId === resolvedActive || isSubTabActive))
      });
    });
  });

  return entries;
}

export function filterSidebarMenuEntries(entries = [], query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  return (Array.isArray(entries) ? entries : []).filter((item) => {
    const subTabsText = Array.isArray(item.subTabs) ? item.subTabs.join(' ') : '';
    const hay = `${item.label || ''} ${item.section || ''} ${item.tabId || ''} ${subTabsText}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
}

export function searchNavigationGroups(query = '', options = {}) {
  const entries = collectNavigationGroupEntries(options);
  return filterSidebarMenuEntries(entries, query);
}
