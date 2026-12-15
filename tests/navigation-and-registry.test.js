import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NAVIGATION_GROUPS,
  TAB_ALIASES,
  normalizeNavRole,
  resolveTabId,
  getBreadcrumbForTab,
  canRoleSeeNavItem
} from '../src/data/navigationConfig.js';
import {
  collectNavigationGroupEntries,
  searchNavigationGroups
} from '../src/utils/sidebarMenuSearchUtils.js';
import {
  getMetricDefinition,
  listMetricDefinitions
} from '../src/utils/metricDefinitionRegistry.js';
import { ASC_TERM_GLOSSARY } from '../src/data/ascGlossary.js';

describe('Navigation Configuration (11-Group Sidebar)', () => {
  it('defines exactly 11 business-oriented navigation groups with valid structure and unique primary tabIds', () => {
    assert.equal(NAVIGATION_GROUPS.length, 11);

    const expectedGroupIds = [
      'executive_command_center',
      'surgery_scheduling',
      'surgeons_workforce',
      'or_operations',
      'financial_intelligence',
      'revenue_cycle_management',
      'contracts_procurement',
      'ai_intelligence',
      'reports',
      'data_integrations',
      'administration'
    ];
    assert.deepEqual(
      NAVIGATION_GROUPS.map((g) => g.id),
      expectedGroupIds
    );

    const seenPrimaryTabs = new Set();
    for (const group of NAVIGATION_GROUPS) {
      assert.ok(group.label && typeof group.label === 'string');
      assert.ok(group.icon && typeof group.icon === 'string');
      assert.ok(Array.isArray(group.roles) && group.roles.length > 0);
      assert.ok(Array.isArray(group.items) && group.items.length > 0);

      for (const item of group.items) {
        assert.ok(item.tabId && typeof item.tabId === 'string');
        assert.ok(item.label && typeof item.label === 'string');
        assert.equal(
          seenPrimaryTabs.has(item.tabId),
          false,
          `Duplicate primary tabId found: ${item.tabId}`
        );
        seenPrimaryTabs.add(item.tabId);
      }
    }
  });

  it('resolveTabId maps backward-compatible aliases and preserves canonical tabIds', () => {
    assert.equal(TAB_ALIASES.ai_agent, 'ai_ops_analyst');
    assert.equal(TAB_ALIASES.dq_financial_completeness, 'financial_completeness');
    assert.equal(TAB_ALIASES.reports, 'report_center');

    assert.equal(resolveTabId('ai_agent'), 'ai_ops_analyst');
    assert.equal(resolveTabId('  ai_agent  '), 'ai_ops_analyst');
    assert.equal(resolveTabId('dq_financial_completeness'), 'financial_completeness');
    assert.equal(resolveTabId('reports'), 'report_center');

    assert.equal(resolveTabId('dashboard'), 'dashboard');
    assert.equal(resolveTabId('claims_model'), 'claims_model');
    assert.equal(resolveTabId(''), '');
    assert.equal(resolveTabId(null), null);
    assert.equal(resolveTabId(undefined), undefined);
  });

  it('getBreadcrumbForTab resolves primary tabs, subTabs, and legacy aliases', () => {
    assert.deepEqual(getBreadcrumbForTab('dashboard'), {
      groupId: 'executive_command_center',
      groupLabel: 'Executive Command Center',
      tabId: 'dashboard',
      primaryTabId: 'dashboard',
      itemLabel: 'Executive Overview'
    });

    assert.deepEqual(getBreadcrumbForTab('cp_sat_optimizer'), {
      groupId: 'surgery_scheduling',
      groupLabel: 'Surgery & Scheduling',
      tabId: 'cp_sat_optimizer',
      primaryTabId: 'caselog_scheduling',
      itemLabel: 'Scheduling Optimization'
    });

    assert.deepEqual(getBreadcrumbForTab('ai_agent'), {
      groupId: 'ai_intelligence',
      groupLabel: 'AI Intelligence',
      tabId: 'ai_ops_analyst',
      primaryTabId: 'ai_analyst',
      itemLabel: 'Ask ASCANALYST'
    });

    assert.deepEqual(getBreadcrumbForTab('dq_financial_completeness'), {
      groupId: 'data_integrations',
      groupLabel: 'Data & Integrations',
      tabId: 'financial_completeness',
      primaryTabId: 'data_quality_framework',
      itemLabel: 'Data Quality'
    });

    assert.deepEqual(getBreadcrumbForTab('reports'), {
      groupId: 'reports',
      groupLabel: 'Reports',
      tabId: 'report_center',
      primaryTabId: 'report_center',
      itemLabel: 'Report Center'
    });

    assert.equal(getBreadcrumbForTab('non_existent_tab'), null);
    assert.equal(getBreadcrumbForTab(''), null);
  });

  it('canRoleSeeNavItem enforces group-level, item-level, and aliased role visibility', () => {
    assert.equal(normalizeNavRole('admin'), 'facility_admin');
    assert.equal(normalizeNavRole('finance'), 'cfo');
    assert.equal(normalizeNavRole('billing_rcm'), 'biller');
    assert.equal(normalizeNavRole('clinical_director'), 'clinical_manager');
    assert.equal(normalizeNavRole('read_only'), 'viewer');
    assert.equal(normalizeNavRole(''), 'viewer');

    const execGroup = NAVIGATION_GROUPS.find((g) => g.id === 'executive_command_center');
    const overviewItem = execGroup.items.find((i) => i.tabId === 'dashboard');
    const alertsItem = execGroup.items.find((i) => i.tabId === 'next_best_financial_action');

    assert.equal(canRoleSeeNavItem('viewer', overviewItem, execGroup), true);
    assert.equal(canRoleSeeNavItem('viewer', alertsItem, execGroup), false);
    assert.equal(canRoleSeeNavItem('clinical_director', alertsItem, execGroup), true);
    assert.equal(canRoleSeeNavItem('super_admin', alertsItem, execGroup), true);

    const reportsGroup = NAVIGATION_GROUPS.find((g) => g.id === 'reports');
    const reportCenterItem = reportsGroup.items.find((i) => i.tabId === 'report_center');
    const monthlyCfoItem = reportsGroup.items.find((i) => i.tabId === 'monthly_cfo_report');

    assert.equal(canRoleSeeNavItem('scheduler', reportCenterItem, reportsGroup), true);
    assert.equal(canRoleSeeNavItem('scheduler', monthlyCfoItem, reportsGroup), false);
    assert.equal(canRoleSeeNavItem('finance', monthlyCfoItem, reportsGroup), true);

    const adminGroup = NAVIGATION_GROUPS.find((g) => g.id === 'administration');
    const facilityItem = adminGroup.items.find((i) => i.tabId === 'facility_management');
    assert.equal(canRoleSeeNavItem('viewer', facilityItem, adminGroup), false);
    assert.equal(canRoleSeeNavItem('admin', facilityItem, adminGroup), true);
  });
});

describe('Sidebar Navigation Search', () => {
  it('searchNavigationGroups matches across labels, sections, tabIds, and subTabs with RBAC filtering', () => {
    assert.deepEqual(searchNavigationGroups(''), []);
    assert.deepEqual(searchNavigationGroups('   '), []);

    const subTabMatches = searchNavigationGroups('cp_sat_optimizer');
    assert.equal(subTabMatches.length, 1);
    assert.equal(subTabMatches[0].tabId, 'caselog_scheduling');
    assert.equal(subTabMatches[0].section, 'Surgery & Scheduling');

    const remitMatches = searchNavigationGroups('835 remittance');
    assert.equal(remitMatches.some((m) => m.tabId === 'claims_model'), true);

    const viewerCfoSearch = searchNavigationGroups('monthly cfo', { role: 'viewer' });
    assert.equal(viewerCfoSearch.length, 0);

    const cfoSearch = searchNavigationGroups('monthly cfo', { role: 'cfo' });
    assert.equal(cfoSearch.length, 1);
    assert.equal(cfoSearch[0].tabId, 'monthly_cfo_report');
  });

  it('collectNavigationGroupEntries marks active primary and aliased sub-tabs', () => {
    const entries = collectNavigationGroupEntries({ activeTab: 'ai_agent' });
    const askEntry = entries.find((e) => e.tabId === 'ai_analyst');
    assert.ok(askEntry);
    assert.equal(askEntry.isActive, true);
    assert.equal(entries.filter((e) => e.isActive).length, 1);
  });
});

describe('Metric Definition Registry', () => {
  it('getMetricDefinition resolves exact keys, case-insensitive keys, and titles', () => {
    const orUtil = getMetricDefinition('OR Utilization');
    assert.ok(orUtil);
    assert.equal(orUtil.term, 'OR Utilization');
    assert.equal(orUtil.category, 'OR & Scheduling');
    assert.equal(orUtil.unit, 'percent');
    assert.ok(orUtil.plainEnglishMeaning.length > 0);
    assert.ok(orUtil.calculationFormula.length > 0);
    assert.ok(orUtil.dataSource.includes('Supabase'));
    assert.ok(orUtil.benchmarkOrTarget.length > 0);
    assert.ok(orUtil.limitations.length > 0);

    const caseInsensitive = getMetricDefinition('  or utilization  ');
    assert.deepEqual(caseInsensitive, orUtil);

    const byTitle = getMetricDefinition('OR Utilization Rate');
    assert.deepEqual(byTitle, orUtil);

    assert.equal(getMetricDefinition('nonexistent_metric_xyz'), null);
    assert.equal(getMetricDefinition(''), null);
    assert.equal(getMetricDefinition(null), null);
  });

  it('listMetricDefinitions returns normalized definitions for every glossary term', () => {
    const defs = listMetricDefinitions();
    const glossaryKeys = Object.keys(ASC_TERM_GLOSSARY);
    assert.equal(defs.length, glossaryKeys.length);
    assert.ok(defs.length > 0);

    for (const def of defs) {
      assert.ok(def.term);
      assert.ok(def.category);
      assert.ok(def.plainEnglishMeaning);
      assert.ok(def.dataSource);
      assert.ok(def.unit);
      assert.ok(def.limitations);
    }
  });
});
