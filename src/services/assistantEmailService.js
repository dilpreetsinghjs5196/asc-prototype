/**
 * Zero-PHI Assistant SHA Email Draft & Send Service.
 *
 * Security & Honesty Guarantees:
 * - Strictly scrubs subject & body via `deidentifyTextForAI` (NEVER scrubs recipient `to` addresses!).
 * - Strict recipient email validation (max 5 addresses, rejects CR/LF header injection).
 * - NEVER auto-sends on voice noise: `draft_assistant_email` creates a HITL confirmation draft.
 * - NEVER fakes "Email sent!" — returns `{ ok: true, mode: 'edge_function' }` ONLY on HTTP 2xx,
 *   otherwise returns honest `not_configured` with pre-filled `mailto:` + Copy Brief fallback.
 */
import { supabase } from '../lib/supabase.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const MAX_RECIPIENTS = 5;
const MAX_MAILTO_BODY_CHARS = 1800;

export function validateRecipients(rawInput = '') {
  if (!Array.isArray(rawInput) && /[\r\n]/.test(String(rawInput || ''))) {
    return {
      ok: false,
      valid: [],
      invalid: [String(rawInput).replace(/[\r\n]+/g, ' ').slice(0, 80)],
      error: 'Invalid email address: newline characters are not allowed.'
    };
  }
  const tokens = Array.isArray(rawInput)
    ? rawInput
    : String(rawInput || '').split(/[,;\s]+/);

  const valid = [];
  const invalid = [];
  const seen = new Set();

  for (const raw of tokens) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    if (/[\r\n]/.test(clean) || !EMAIL_RE.test(clean)) {
      invalid.push(clean.slice(0, 80));
      continue;
    }
    const lower = clean.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      valid.push(lower);
    }
  }

  if (valid.length > MAX_RECIPIENTS) {
    return {
      ok: false,
      valid: valid.slice(0, MAX_RECIPIENTS),
      invalid,
      error: `Maximum ${MAX_RECIPIENTS} recipients allowed per email.`
    };
  }
  return {
    ok: invalid.length === 0,
    valid,
    invalid,
    error: invalid.length > 0 ? `Invalid email address(es): ${invalid.join(', ')}` : null
  };
}

export function buildMailtoUrl({ to = [], subject = '', body = '' } = {}) {
  const recipients = Array.isArray(to) ? to.join(',') : String(to || '');
  const safeSubject = String(subject || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const fullBody = String(body || '');
  const truncated = fullBody.length > MAX_MAILTO_BODY_CHARS;
  const mailBody = truncated
    ? `${fullBody.slice(0, MAX_MAILTO_BODY_CHARS)}\n\n[Truncated for mail app URL limit — use Copy Brief in Assistant SHA for the full summary.]`
    : fullBody;
  return {
    url: `mailto:${encodeURIComponent(recipients).replace(/%2C/gi, ',')}?subject=${encodeURIComponent(safeSubject)}&body=${encodeURIComponent(mailBody)}`,
    truncated
  };
}

/**
 * Builds a sanitized, Zero-PHI email draft ready for HITL review in Chatbot.jsx.
 */
export function buildZeroPhiEmailDraft({
  to = '',
  subject = '',
  summary = '',
  messages = [],
  appViewState = {},
  includeTranscript = true,
  maxMessages = 10
} = {}) {
  const recip = validateRecipients(to);
  const facilityName = String(appViewState?.facilityName || 'Active Surgery Center').trim();
  const periodLabel = String(appViewState?.periodLabel || 'Current Period').trim();
  const activeTab = String(appViewState?.activeTab || 'dashboard').trim();
  const ts = new Date().toLocaleString();

  const rawSubject = String(subject || '').trim() ||
    `ASC Command Center Brief — ${facilityName} (${periodLabel})`;
  const safeSubject = deidentifyTextForAI(rawSubject).replace(/[\r\n]+/g, ' ').slice(0, 180);

  const sections = [
    `ASC Command Center — Assistant SHA Summary (Zero-PHI)`,
    `Facility: ${facilityName}`,
    `Period: ${periodLabel} | Screen: ${activeTab}`,
    `Generated: ${ts}`,
    '---'
  ];

  if (String(summary || '').trim()) {
    sections.push('', 'EXECUTIVE SUMMARY:', deidentifyTextForAI(String(summary).trim()));
  }

  if (includeTranscript && Array.isArray(messages) && messages.length > 0) {
    const recent = messages
      .filter((m) => m && m.id !== 1 && (m.type === 'user' || m.type === 'bot') && String(m.text || '').trim())
      .slice(-Math.max(1, maxMessages));
    if (recent.length > 0) {
      sections.push('', 'CONVERSATION HIGHLIGHTS (DE-IDENTIFIED):');
      for (const m of recent) {
        const speaker = m.type === 'user' ? 'User' : 'Assistant SHA';
        const cleanLine = deidentifyTextForAI(String(m.text).replace(/\s+/g, ' ').trim()).slice(0, 500);
        sections.push(`- ${speaker}: ${cleanLine}`);
      }
    }
  }

  sections.push(
    '',
    '---',
    'HIPAA Zero-PHI Notice: Automated summary scrubbed for SSNs, MRNs, DOBs, phone numbers, and embedded emails. Please verify no patient names or identifiers appear before sending.'
  );

  const body = deidentifyTextForAI(sections.join('\n'));
  const mailto = buildMailtoUrl({ to: recip.valid, subject: safeSubject, body });

  return {
    id: `email-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    status: 'PENDING_CONFIRMATION',
    to: recip.valid.join(', '),
    recipients: recip.valid,
    invalidRecipients: recip.invalid,
    subject: safeSubject,
    body,
    markdownBrief: `To: ${recip.valid.join(', ') || '(unspecified)'}\nSubject: ${safeSubject}\n\n${body}`,
    mailtoUrl: mailto.url,
    mailtoTruncated: mailto.truncated,
    createdAt: new Date().toISOString()
  };
}

/**
 * Attempts real server-side delivery via Supabase Edge Function `send-assistant-email`.
 * Never fabricates success — honestly reports `not_configured` when undeployed or missing API key.
 */
export async function sendAssistantEmail(draft, { facilityId = null } = {}) {
  const recip = validateRecipients(draft?.to || draft?.recipients || '');
  if (!recip.ok || recip.valid.length === 0) {
    return {
      ok: false,
      mode: 'validation_error',
      reason: recip.error || 'Please enter at least one valid recipient email address.'
    };
  }

  const safeSubject = deidentifyTextForAI(String(draft?.subject || '').replace(/[\r\n]+/g, ' ').trim()).slice(0, 180);
  const safeBody = deidentifyTextForAI(String(draft?.body || '').trim());
  if (!safeSubject || !safeBody) {
    return {
      ok: false,
      mode: 'validation_error',
      reason: 'Email subject and body are required.'
    };
  }

  let timer = null;
  try {
    let invokeFn = null;
    try {
      invokeFn = supabase?.functions?.invoke ? supabase.functions.invoke.bind(supabase.functions) : null;
    } catch {
      invokeFn = null;
    }
    if (!invokeFn) {
      return {
        ok: false,
        mode: 'not_configured',
        fallback: 'mailto',
        reason: 'Server email service is not configured yet. Click "Open Mail App" or "Copy Brief" to send immediately.'
      };
    }
    const invokePromise = invokeFn('send-assistant-email', {
      body: {
        to: recip.valid,
        subject: safeSubject,
        body: safeBody,
        facilityId: facilityId || null
      }
    });
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Email service timed out after 10s')), 10000);
    });
    const { data, error } = await Promise.race([invokePromise, timeoutPromise]);

    if (error) {
      const msg = String(error?.message || error || '');
      if (/404|not found|failed to send a request|EMAIL_NOT_CONFIGURED|503/i.test(msg)) {
        return {
          ok: false,
          mode: 'not_configured',
          fallback: 'mailto',
          reason: 'Backend email Edge Function (`send-assistant-email`) or RESEND_API_KEY is not deployed yet. Use "Open Mail App" or "Copy Brief".'
        };
      }
      return { ok: false, mode: 'error', reason: msg || 'Email delivery failed.' };
    }

    if (data?.ok && data?.id) {
      return { ok: true, mode: 'edge_function', messageId: data.id };
    }
    if (data?.error === 'EMAIL_NOT_CONFIGURED' || data?.fallback === 'mailto') {
      return {
        ok: false,
        mode: 'not_configured',
        fallback: 'mailto',
        reason: 'RESEND_API_KEY is not set in Supabase Secrets yet. Use "Open Mail App" or "Copy Brief".'
      };
    }
    return {
      ok: false,
      mode: 'error',
      reason: data?.error || 'Email service returned an unexpected response.'
    };
  } catch (err) {
    const msg = String(err?.message || err || '');
    return {
      ok: false,
      mode: /timeout|fetch|network|404/i.test(msg) ? 'not_configured' : 'error',
      fallback: 'mailto',
      reason: msg || 'Could not reach email service.'
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
