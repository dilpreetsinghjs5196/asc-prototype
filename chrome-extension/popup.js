/* global chrome */
let lastPayload = null;

const btnScan = document.getElementById('btn-scan');
const btnPush = document.getElementById('btn-push');
const btnDownload = document.getElementById('btn-download');
const statusBox = document.getElementById('status-box');
const summaryBox = document.getElementById('summary-box');
const summaryCounts = document.getElementById('summary-counts');
const summarySource = document.getElementById('summary-source');

function showStatus(msg, tone = 'ok') {
  statusBox.textContent = msg;
  statusBox.className = `ext-status ${tone === 'warn' ? 'warn' : tone === 'err' ? 'err' : ''}`.trim();
  statusBox.hidden = false;
}

const BILLING_SUB_SCOPE_IDS = [
  'chk-insurance-billing',
  'chk-remittance',
  'chk-patient-statements',
  'chk-balance-reconciliation',
  'chk-clearance'
];

const chkBilling = document.getElementById('chk-billing');
if (chkBilling) {
  chkBilling.addEventListener('change', () => {
    BILLING_SUB_SCOPE_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.checked = chkBilling.checked;
    });
  });
}

BILLING_SUB_SCOPE_IDS.forEach((id) => {
  const el = document.getElementById(id);
  if (!el || !chkBilling) return;
  el.addEventListener('change', () => {
    const subStates = BILLING_SUB_SCOPE_IDS.map((subId) => Boolean(document.getElementById(subId)?.checked));
    const anyChecked = subStates.some(Boolean);
    const allChecked = subStates.every(Boolean);
    chkBilling.checked = allChecked;
    chkBilling.indeterminate = anyChecked && !allChecked;
  });
});

function getSelectedScopes() {
  const insuranceBilling = Boolean(document.getElementById('chk-insurance-billing')?.checked);
  const remittancePosting = Boolean(document.getElementById('chk-remittance')?.checked);
  const patientStatements = Boolean(document.getElementById('chk-patient-statements')?.checked);
  const balanceReconciliation = Boolean(document.getElementById('chk-balance-reconciliation')?.checked);
  const financialClearance = Boolean(document.getElementById('chk-clearance')?.checked);
  const billingMaster = Boolean(document.getElementById('chk-billing')?.checked);

  return {
    blocks: Boolean(document.getElementById('chk-blocks')?.checked),
    cases: Boolean(document.getElementById('chk-cases')?.checked),
    preferenceCards: Boolean(document.getElementById('chk-prefs')?.checked),
    billingAndClearance: billingMaster
      || insuranceBilling
      || remittancePosting
      || patientStatements
      || balanceReconciliation
      || financialClearance,
    insuranceBilling,
    remittancePosting,
    patientStatements,
    balanceReconciliation,
    financialClearance
  };
}

btnScan.addEventListener('click', async () => {
  try {
    showStatus('Scanning active tab...');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      showStatus('No active browser tab found.', 'err');
      return;
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['extractors/sisCompleteExtractor.js']
    });

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (typeof window.__ASC_SIS_EXTRACTOR__ === 'function'
        ? window.__ASC_SIS_EXTRACTOR__(document, window.location.href)
        : null)
    });

    if (!result) {
      showStatus('Unable to read DOM from this page.', 'err');
      return;
    }

    if (result.isLikelyLoginScreen) {
      showStatus('SIS login screen detected. Please sign in to SIS Complete first, navigate to your schedule or report view, and click Scan again.', 'warn');
      return;
    }

    lastPayload = {
      ...result,
      requestedScopes: getSelectedScopes()
    };

    const buildStatNode = (value, label) => {
      const stat = document.createElement('div');
      stat.className = 'ext-stat';
      const valNode = document.createElement('div');
      valNode.className = 'ext-stat-val';
      valNode.textContent = String(value ?? 0);
      const lblNode = document.createElement('div');
      lblNode.className = 'ext-stat-lbl';
      lblNode.textContent = label;
      stat.append(valNode, lblNode);
      return stat;
    };

    summaryCounts.replaceChildren(
      buildStatNode(result.rawTablesCount, 'Tables / Grids Found'),
      buildStatNode(result.totalRowsDetected, 'Total Rows Captured')
    );
    const trackerLabel = result.detectedTracker ? ` · Tracker: ${result.detectedTracker}` : '';
    const pageLabel = result.pagination?.currentPage && result.pagination?.totalPages
      ? ` · Page ${result.pagination.currentPage}/${result.pagination.totalPages}`
      : '';
    summarySource.textContent = `Source: ${result.pageTitle || result.sourceUrl}${trackerLabel}${pageLabel}`;
    summaryBox.hidden = false;

    const enableActions = result.totalRowsDetected > 0;
    btnPush.disabled = !enableActions;
    btnDownload.disabled = !enableActions;

    if (enableActions) {
      showStatus(`Captured ${result.totalRowsDetected} row(s) across ${result.rawTablesCount} table(s)/grid(s). Ready to stage in ASC Analyst.`);
    } else {
      showStatus('No tables or schedule grids detected on this visible view. Open your OR Block Schedule, Case Schedule, Preference Card, or Billing view in SIS Complete and re-scan.', 'warn');
    }
  } catch (err) {
    showStatus(`Scan failed: ${err?.message || 'Restricted browser page (chrome:// or extension store cannot be scanned).'}`, 'err');
  }
});

btnPush.addEventListener('click', async () => {
  if (!lastPayload) return;
  const copyToClipboardFallback = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(lastPayload));
      return true;
    } catch {
      return false;
    }
  };

  try {
    const tabs = await chrome.tabs.query({
      url: [
        'http://localhost/*',
        'http://127.0.0.1/*',
        'https://asc-management.japnaazsoftware.com/*'
      ]
    });

    if (tabs.length === 0) {
      const copied = await copyToClipboardFallback();
      showStatus(
        copied
          ? 'No ASC tab found — snapshot copied to clipboard as fallback. Open ASC Analyst → SIS Integration → Chrome Extractor & Staging and click "Paste Clipboard".'
          : 'No open ASC Analyst tab found. Open ASC Analyst first, then push again (or use Download JSON).',
        'warn'
      );
      return;
    }

    const targetTab = tabs[0];
    await chrome.tabs.sendMessage(targetTab.id, {
      type: 'SIS_PUSH_TO_ASC',
      payload: lastPayload
    });
    await chrome.tabs.update(targetTab.id, { active: true });
    showStatus('Delivered directly to your open ASC Analyst tab! Review diffs before saving.');
  } catch (err) {
    const copied = await copyToClipboardFallback();
    showStatus(
      copied
        ? `Direct delivery unavailable (${err?.message || 'ASC bridge idle'}). Copied to clipboard as fallback — use "Paste Clipboard" inside SIS Integration.`
        : `Direct delivery failed (${err?.message || 'ASC bridge idle'}). Reload the ASC tab or use Download JSON.`,
      'warn'
    );
  }
});

btnDownload.addEventListener('click', () => {
  if (!lastPayload) return;
  const blob = new Blob([JSON.stringify(lastPayload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sis-complete-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});
