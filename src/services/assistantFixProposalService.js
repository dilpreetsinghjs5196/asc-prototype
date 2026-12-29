/**
 * src/services/assistantFixProposalService.js
 * Zero-PHI structured code-fix proposal builder (Mode A universal) and
 * localhost dev-only Vite middleware client (Mode B).
 */
import { deidentifyTextForAI } from '../utils/phiMasking.js';

const VALID_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);

function sanitize(value, maxLen = 1200) {
  if (value == null) return '';
  const text = String(value).trim();
  if (!text) return '';
  const clean = deidentifyTextForAI(text);
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
}

function normalizeSeverity(severity) {
  const s = String(severity || '').trim().toLowerCase();
  return VALID_SEVERITIES.has(s) ? s : 'medium';
}

function buildMarkdownBrief(proposal, diagnostics = [], screenSnapshot = null) {
  const diagLines = Array.isArray(diagnostics) && diagnostics.length > 0
    ? diagnostics.slice(0, 5).map((d, i) => {
        const ts = sanitize(d?.timestamp || '', 40);
        const src = sanitize(d?.source || 'runtime', 40);
        const msg = sanitize(d?.message || '', 260);
        const stack = sanitize(d?.stackPreview || '', 260);
        return `${i + 1}. **[${src}]** (${ts}) — ${msg}${stack ? `\n   \`\`\`\n   ${stack}\n   \`\`\`` : ''}`;
      }).join('\n')
    : '_No recent runtime errors captured._';

  const snapshotBlock = screenSnapshot
    ? [
        `- **Heading:** ${sanitize(screenSnapshot.heading || '—', 140)}`,
        `- **Breadcrumb:** ${sanitize(screenSnapshot.breadcrumb || '—', 180)}`,
        `- **Active Tabs:** ${Array.isArray(screenSnapshot.activeTabs) && screenSnapshot.activeTabs.length > 0 ? screenSnapshot.activeTabs.map((t) => sanitize(t, 60)).join(', ') : '—'}`,
        `- **KPIs Visible:** ${Array.isArray(screenSnapshot.kpis) ? screenSnapshot.kpis.length : 0}`,
        `- **Tables Visible:** ${Array.isArray(screenSnapshot.tables) ? screenSnapshot.tables.length : 0}`,
        `- **Alerts Visible:** ${Array.isArray(screenSnapshot.alerts) && screenSnapshot.alerts.length > 0 ? screenSnapshot.alerts.map((a) => sanitize(a, 140)).join(' | ') : 'None'}`
      ].join('\n')
    : '_No DOM snapshot available._';

  return [
    `# Fix Proposal: ${proposal.title}`,
    '',
    `- **ID:** \`${proposal.id}\``,
    `- **Status:** \`${proposal.status}\``,
    `- **Severity:** \`${proposal.severity.toUpperCase()}\``,
    `- **Created At:** ${proposal.createdAt}`,
    `- **Active Tab:** \`${proposal.activeTab}\``,
    `- **Facility:** ${proposal.facilityName}`,
    `- **Period:** ${proposal.periodLabel}`,
    `- **Diagnostics Count:** ${proposal.diagnosticsCount}`,
    '',
    '## Issue Summary',
    proposal.issueSummary,
    '',
    '## Suspected Area',
    proposal.suspectedArea,
    '',
    '## Proposed Fix',
    proposal.proposedFix,
    '',
    '## Screen Context (De-Identified)',
    snapshotBlock,
    '',
    '## Recent Runtime Diagnostics (De-Identified)',
    diagLines,
    ''
  ].join('\n');
}

/**
 * Create a sanitized, structured fix proposal ready for human approval (Mode A)
 * or optional localhost dev-fix queue submission (Mode B).
 */
export function createFixProposal({
  issueSummary = '',
  suspectedArea = '',
  proposedFix = '',
  severity = 'medium',
  appViewState = {},
  diagnostics = [],
  screenSnapshot = null
} = {}) {
  const safeSeverity = normalizeSeverity(severity);
  const safeIssue = sanitize(issueSummary, 1600) || 'Unspecified runtime or UI issue';
  const safeArea = sanitize(suspectedArea, 400) || 'Application module';
  const safeFix = sanitize(proposedFix, 2400) || 'Inspect suspected area and apply targeted fix.';

  const activeTab = sanitize(appViewState?.activeTab || 'unknown', 80) || 'unknown';
  const facilityName = sanitize(appViewState?.facilityName || 'Unknown Facility', 120) || 'Unknown Facility';
  const periodLabel = sanitize(appViewState?.periodLabel || 'Current Period', 120) || 'Current Period';

  const shortArea = safeArea.replace(/\s+/g, ' ').slice(0, 48);
  const shortIssue = safeIssue.replace(/\s+/g, ' ').slice(0, 60);
  const title = sanitize(shortArea ? `${shortArea}: ${shortIssue}` : shortIssue, 100);

  const safeDiagnostics = Array.isArray(diagnostics) ? diagnostics.slice(0, 10) : [];
  const proposal = {
    id: `fix-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    severity: safeSeverity,
    title,
    issueSummary: safeIssue,
    suspectedArea: safeArea,
    proposedFix: safeFix,
    activeTab,
    facilityName,
    periodLabel,
    diagnosticsCount: safeDiagnostics.length,
    markdownBrief: '',
    status: 'PENDING_APPROVAL'
  };

  proposal.markdownBrief = buildMarkdownBrief(proposal, safeDiagnostics, screenSnapshot);
  return proposal;
}

/**
 * Submit a sanitized fix proposal to the localhost-only Vite dev middleware.
 * Never performs any network request in production or non-DEV environments.
 */
export async function submitFixProposalToDevBridge(proposal) {
  const isDev = Boolean(import.meta.env && import.meta.env.DEV);
  if (!isDev) {
    return { ok: false, reason: 'dev_bridge_disabled_in_production' };
  }

  if (!proposal || typeof proposal !== 'object') {
    return { ok: false, reason: 'invalid_proposal' };
  }

  const payload = {
    id: sanitize(proposal.id || `fix-${Date.now()}`, 80),
    createdAt: sanitize(proposal.createdAt || new Date().toISOString(), 40),
    severity: normalizeSeverity(proposal.severity),
    title: sanitize(proposal.title, 120),
    issueSummary: sanitize(proposal.issueSummary, 1600),
    suspectedArea: sanitize(proposal.suspectedArea, 400),
    proposedFix: sanitize(proposal.proposedFix, 2400),
    activeTab: sanitize(proposal.activeTab, 80),
    facilityName: sanitize(proposal.facilityName, 120),
    periodLabel: sanitize(proposal.periodLabel, 120),
    diagnosticsCount: Number(proposal.diagnosticsCount) || 0,
    markdownBrief: sanitize(proposal.markdownBrief, 8000),
    status: 'PENDING_APPROVAL'
  };

  try {
    const res = await fetch('/__asc_dev_fix_proposal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        reason: data?.error || `http_${res.status}`,
        status: res.status
      };
    }

    return {
      ok: true,
      id: data.id || payload.id,
      ticketPath: data.ticketPath,
      markdownPath: data.markdownPath
    };
  } catch (err) {
    return {
      ok: false,
      reason: 'network_error',
      error: sanitize(err?.message || 'Unable to reach dev fix queue', 200)
    };
  }
}
