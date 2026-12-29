// Supabase Edge Function: send-assistant-email
// Secure, Zero-PHI outbound email delivery for Assistant SHA conversation summaries.
// Required Supabase Secrets (NEVER VITE_*): RESEND_API_KEY, ASSISTANT_EMAIL_FROM
// Optional: ALLOWED_ORIGINS (comma-separated origins)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const MAX_RECIPIENTS = 5;
const MAX_BODY_BYTES = 64 * 1024;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX_PER_HOUR = 10;
const userBuckets = new Map<string, number[]>();

const redactPhiText = (text: string): string =>
  String(text || '')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED-SSN]')
    .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[REDACTED-PHONE]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED-EMAIL]')
    .replace(/\bMRN[-:\s#]*[A-Z0-9-]{4,}\b/gi, '[REDACTED-MRN]')
    .replace(/\bDOB[-:\s]*\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/gi, '[REDACTED-DOB]');

const buildCorsHeaders = (req: Request) => {
  const allowedRaw = (Deno.env.get('ALLOWED_ORIGINS') || '').trim();
  const origin = req.headers.get('origin') || '';
  let allowOrigin = '';
  if (allowedRaw) {
    const list = allowedRaw.split(',').map((o) => o.trim()).filter(Boolean);
    if (origin && list.includes(origin)) allowOrigin = origin;
  } else if (origin) {
    allowOrigin = origin;
  }
  return {
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store'
  };
};

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!supabaseUrl || !supabaseAnonKey) {
      return new Response(JSON.stringify({ ok: false, error: 'EMAIL_NOT_CONFIGURED', fallback: 'mailto' }), {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const userId = userData.user.id;
    const now = Date.now();
    const recent = (userBuckets.get(userId) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
    if (recent.length >= RATE_MAX_PER_HOUR) {
      return new Response(JSON.stringify({ ok: false, error: 'Rate limit exceeded (10 emails/hour).' }), {
        status: 429,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const rawText = await req.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: 'Payload too large (max 64KB).' }), {
        status: 413,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const payload = JSON.parse(rawText || '{}');
    const toList = (Array.isArray(payload.to) ? payload.to : [payload.to])
      .map((e: unknown) => String(e || '').trim().toLowerCase())
      .filter(Boolean);
    if (toList.length === 0 || toList.length > MAX_RECIPIENTS || toList.some((e: string) => /[\r\n]/.test(e) || !EMAIL_RE.test(e))) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid recipient list (max 5 valid email addresses).' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const facilityId = payload.facilityId ? String(payload.facilityId).trim() : null;
    if (facilityId) {
      const { data: membership, error: memErr } = await userClient
        .from('facility_memberships')
        .select('id, role, is_active')
        .eq('facility_id', facilityId)
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();
      if (memErr || !membership) {
        return new Response(JSON.stringify({ ok: false, error: 'Forbidden for requested facility.' }), {
          status: 403,
          headers: { ...cors, 'Content-Type': 'application/json' }
        });
      }
    }

    const resendKey = Deno.env.get('RESEND_API_KEY') || '';
    const fromAddr = Deno.env.get('ASSISTANT_EMAIL_FROM') || '';
    if (!resendKey || !fromAddr) {
      return new Response(JSON.stringify({ ok: false, error: 'EMAIL_NOT_CONFIGURED', fallback: 'mailto' }), {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const safeSubject = redactPhiText(String(payload.subject || 'ASC Command Center Summary')).replace(/[\r\n]+/g, ' ').slice(0, 180);
    const safeBody = redactPhiText(String(payload.body || '').trim());
    if (!safeBody) {
      return new Response(JSON.stringify({ ok: false, error: 'Email body is required.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let providerRes: Response;
    try {
      providerRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        signal: controller.signal,
        body: JSON.stringify({
          from: fromAddr,
          to: toList,
          subject: safeSubject,
          text: safeBody
        })
      });
    } finally {
      clearTimeout(timer);
    }

    const providerJson = await providerRes.json().catch(() => ({}));
    if (!providerRes.ok) {
      return new Response(JSON.stringify({ ok: false, error: providerJson?.message || `Email provider error (${providerRes.status})` }), {
        status: 502,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    recent.push(now);
    userBuckets.set(userId, recent);

    return new Response(JSON.stringify({ ok: true, id: providerJson?.id || 'sent', mode: 'edge_function' }), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String((err as Error)?.message || 'Email function error') }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }
});
