import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NAVIGATION_GROUPS,
  WORKSPACES,
  resolveTabId,
  getWorkspaceForTab,
  canRoleSeeNavItem
} from '../src/data/navigationConfig.js';
import {
  DEFAULT_WORKSPACE_FILTERS,
  mergeWorkspaceFilters,
  pickRelevantWorkspaceFilters
} from '../src/utils/workspaceFilterUtils.js';
import {
  isSyntheticFallbackAllowed,
  resolveLiveOrEmpty
} from '../src/utils/liveDataGuard.js';

test('Phase 3 Route Inventory: zero unmapped App.jsx activeTab routes', () => {
  const appSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  const appTabs = [...new Set([...appSrc.matchAll(/activeTab\s*===\s*'([^']+)'/g)].map((m) => m[1]))];

  const mapped = new Set();
  for (const g of NAVIGATION_GROUPS) {
    for (const item of g.items) {
      mapped.add(item.tabId);
      for (const sub of item.subTabs || []) {
        mapped.add(sub);
      }
    }
  }

  const NON_SIDEBAR_APP_ROUTES = new Set(['module_summary']);
  const unmapped = appTabs.filter((tab) => !NON_SIDEBAR_APP_ROUTES.has(tab) && !mapped.has(resolveTabId(tab)));
  assert.deepEqual(unmapped, [], `Unmapped App.jsx routes found: ${unmapped.join(', ')}`);
});

test('Phase 3 Workspaces: 15 consolidated workspaces with plain-English metadata and tab resolution', () => {
  assert.equal(WORKSPACES.length, 15);
  for (const ws of WORKSPACES) {
    assert.ok(ws.id && ws.title, 'Workspace must have id and title');
    assert.ok(ws.description && ws.whyItMatters, `Workspace ${ws.id} must have plain-English description & whyItMatters`);
    assert.ok(Array.isArray(ws.tabs) && ws.tabs.length >= 2, `Workspace ${ws.id} must consolidate at least 2 tabs`);
    assert.ok(Array.isArray(ws.relevantFilters) && ws.relevantFilters.includes('facilityId'));
  }

  assert.equal(getWorkspaceForTab('surgeon_financial_scorecard')?.id, 'surgeon_intelligence');
  assert.equal(getWorkspaceForTab('ai_agent')?.id, 'administration');
  assert.equal(getWorkspaceForTab('reports')?.id, 'report_center');
  assert.equal(getWorkspaceForTab('surgeon_management')?.id, 'surgeon_intelligence');
});

test('Phase 3 Shared Filter Context: preserves facility/date across tabs and picks workspace-relevant filters', () => {
  const merged = mergeWorkspaceFilters(DEFAULT_WORKSPACE_FILTERS, {
    facilityId: 'fac-naples-01',
    dateRange: { start: '2026-01-01', end: '2026-01-31' },
    surgeonId: 'Dr. Smith'
  });
  assert.equal(merged.facilityId, 'fac-naples-01');
  assert.equal(merged.dateRange.start, '2026-01-01');
  assert.equal(merged.surgeonId, 'Dr. Smith');

  const orRelevant = pickRelevantWorkspaceFilters(merged, ['facilityId', 'dateRange', 'operatingRoomId']);
  assert.equal(orRelevant.facilityId, 'fac-naples-01');
  assert.equal('surgeonId' in orRelevant, false);
});

test('Phase 3 Dummy-Data Guard: blocks synthetic fallbacks in production mode', () => {
  assert.equal(isSyntheticFallbackAllowed({ isProduction: true, allowSyntheticPreview: true, isTest: false }), false);
  assert.equal(isSyntheticFallbackAllowed({ isProduction: false, appEnv: 'production', allowSyntheticPreview: true }), false);
  assert.equal(isSyntheticFallbackAllowed({ isProduction: false, appEnv: 'development', allowSyntheticPreview: true }), true);

  const prodEmpty = resolveLiveOrEmpty([], [{ id: 'fake' }], { isProduction: true, allowSyntheticPreview: true });
  assert.deepEqual(prodEmpty, []);

  const liveData = [{ id: 'real-1' }];
  assert.deepEqual(resolveLiveOrEmpty(liveData, [{ id: 'fake' }], { isProduction: true }), liveData);
});

test('Phase 3 RBAC & Maestro Purple-Ban compliance across WorkspaceTabBar and App.jsx', () => {
  const schedulerGroup = NAVIGATION_GROUPS.find((g) => g.id === 'financial_intelligence');
  assert.equal(canRoleSeeNavItem('biller', schedulerGroup.items[0], schedulerGroup), false);
  assert.equal(canRoleSeeNavItem('cfo', schedulerGroup.items[0], schedulerGroup), true);

  const appSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.ok(appSrc.includes('WorkspaceFilterProvider'));
  assert.ok(appSrc.includes('<WorkspaceTabBar'));

  const tabBarJsx = fs.readFileSync(path.resolve('src/components/WorkspaceTabBar.jsx'), 'utf8').toLowerCase();
  const tabBarCss = fs.readFileSync(path.resolve('src/components/WorkspaceTabBar.css'), 'utf8').toLowerCase();
  for (const banned of ['purple', 'violet', 'magenta', 'fuchsia', '#7c3aed', '#8b5cf6']) {
    assert.equal(tabBarJsx.includes(banned), false, `Banned token ${banned} in WorkspaceTabBar.jsx`);
    assert.equal(tabBarCss.includes(banned), false, `Banned token ${banned} in WorkspaceTabBar.css`);
  }
});
