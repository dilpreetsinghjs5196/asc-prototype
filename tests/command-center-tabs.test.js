/**
 * ==============================================================================
 * Test Suite: command-center-tabs.test.js
 * Description: Verifies Executive Dashboard (CommandCenter) subtabs switch
 *              inline without redirecting away from activeTab === 'dashboard'.
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Executive Dashboard Inline Subtabs', () => {

  test('1. CommandCenter subtabs use handleSubTabSelect instead of redirecting via onTabChange', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/CommandCenter.jsx'), 'utf8');

    [
      "onClick={() => handleSubTabSelect('overview')}",
      "onClick={() => handleSubTabSelect('or')}",
      "onClick={() => handleSubTabSelect('surgeons')}",
      "onClick={() => handleSubTabSelect('patients')}",
      "onClick={() => handleSubTabSelect('cancellations')}",
      "onClick={() => handleSubTabSelect('ai')}"
    ].forEach(token => {
      assert.ok(jsx.includes(token), `Missing inline subtab handler: ${token}`);
    });

    assert.ok(jsx.includes('>OR Performance</button>'));
    assert.ok(jsx.includes("activeSubTab === 'or'"));
    assert.ok(jsx.includes("activeSubTab === 'surgeons'"));
    assert.ok(jsx.includes("activeSubTab === 'patients'"));
    assert.ok(jsx.includes("activeSubTab === 'cancellations'"));
    assert.ok(jsx.includes("activeSubTab === 'ai'"));
  });

  test('2. App.jsx wires dashboardSubTab into CommandCenter and gates lower overview row', () => {
    const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');

    assert.ok(appJsx.includes("const [dashboardSubTab, setDashboardSubTab] = useState('overview');"));
    assert.ok(appJsx.includes('activeSubTab={dashboardSubTab}'));
    assert.ok(appJsx.includes('onSubTabChange={setDashboardSubTab}'));
    assert.ok(appJsx.includes('patients={patients}'));
    assert.ok(appJsx.includes("dashboardSubTab === 'overview' && ("));
    assert.ok(appJsx.includes("(activeTab === 'or' || (activeTab === 'dashboard' && dashboardSubTab === 'or'))"));
    assert.ok(appJsx.includes("(activeTab === 'surgeons' || (activeTab === 'dashboard' && dashboardSubTab === 'surgeons'))"));
    assert.ok(appJsx.includes("(activeTab === 'patients' || (activeTab === 'dashboard' && dashboardSubTab === 'patients'))"));
    assert.ok(appJsx.includes("(activeTab === 'cancellations' || (activeTab === 'dashboard' && dashboardSubTab === 'cancellations'))"));
    assert.ok(appJsx.includes("(activeTab === 'ai_ops_analyst' || (activeTab === 'dashboard' && dashboardSubTab === 'ai'))"));
  });
});
