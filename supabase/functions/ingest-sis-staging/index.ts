// Production Edge Function for controlled SIS batch staging.
// Requires Migration 196 (196_sis_staging_pipeline.sql), SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
// Stages only (status = PARTIAL_UNCERTIFIED); never certifies or writes canonical clinical/financial tables directly.

const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const MAX_BYTES = 4_500_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const rateBuckets = new Map<string, number[]>();

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin || origin === '*') return false;
  if (origin.startsWith('chrome-extension://')) {
    const extId = origin.slice('chrome-extension://'.length).trim();
    if (!/^[a-p]{32}$/.test(extId)) return false;
    const allowedExtIds = (Deno.env.get('ALLOWED_EXTENSION_IDS') || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== '*');
    // Fail-closed when ALLOWED_EXTENSION_IDS is configured; otherwise reject arbitrary IDs.
    return allowedExtIds.length > 0 && allowedExtIds.includes(extId);
  }
  const configured = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== '*');
  return configured.includes(origin);
}

function buildHeaders(origin: string | null, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...BASE_HEADERS, ...extra };
  if (isAllowedOrigin(origin) && origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Headers'] = 'authorization, x-client-info, apikey, content-type';
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

const reply = (
  payload: unknown,
  status = 200,
  origin: string | null = null,
  extraHeaders: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify(payload), {
    status,
    headers: buildHeaders(origin, extraHeaders),
  });

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((v) => canonicalStringify(v)).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.filter((k) => obj[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonicalStringify(obj[k])).join(',') + '}';
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (n) => n.toString(16).padStart(2, '0')).join('');
}

async function verifyDigest(o: Record<string, unknown>): Promise<boolean> {
  if (typeof o.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(o.sha256)) return false;
  const { sha256, ...rest } = o;
  if ((await sha256Hex(JSON.stringify(rest))) === sha256) return true;
  if ((await sha256Hex(canonicalStringify(rest))) === sha256) return true;
  return false;
}

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(userId) || [];
  const active = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (active.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(userId, active);
    return false;
  }
  active.push(now);
  rateBuckets.set(userId, active);
  return true;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('Origin');

  if (req.method === 'OPTIONS') {
    if (!isAllowedOrigin(origin)) {
      return reply({ error: 'ORIGIN_NOT_ALLOWED' }, 403, origin);
    }
    return new Response(null, { status: 204, headers: buildHeaders(origin) });
  }

  if (origin && !isAllowedOrigin(origin)) {
    return reply({ error: 'ORIGIN_NOT_ALLOWED' }, 403, origin);
  }

  try {
    if (req.method !== 'POST') return reply({ error: 'METHOD' }, 405, origin);

    const token = req.headers.get('Authorization');
    if (!token?.startsWith('Bearer ')) return reply({ error: 'AUTH' }, 401, origin);

    const reader = req.body?.getReader();
    if (!reader) return reply({ error: 'EMPTY' }, 400, origin);

    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return reply({ error: 'SIZE' }, 413, origin);
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }

    const b = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    if (
      !b ||
      b.schema_version !== '6.0-batch' ||
      b.status !== 'PARTIAL_UNCERTIFIED' ||
      !Array.isArray(b.records) ||
      b.records.length > 11 ||
      !(await verifyDigest(b))
    ) {
      return reply({ error: 'BATCH' }, 400, origin);
    }

    for (const rec of b.records as Record<string, unknown>[]) {
      if (
        !rec ||
        rec.schema_version !== '6.0-staging' ||
        rec.status !== 'PARTIAL_UNCERTIFIED' ||
        !Array.isArray(rec.rows) ||
        rec.row_count !== rec.rows.length ||
        !(await verifyDigest(rec))
      ) {
        return reply({ error: 'RECORD' }, 400, origin);
      }
    }

    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_ANON_KEY');
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key || !service) return reply({ error: 'CONFIG' }, 503, origin);

    const auth = await fetch(`${url}/auth/v1/user`, {
      headers: { Authorization: token, apikey: key },
    });
    if (!auth.ok) return reply({ error: 'AUTH' }, 401, origin);

    const user = (await auth.json()) as { id?: string };
    if (!user?.id) return reply({ error: 'AUTH' }, 401, origin);

    if (!checkRateLimit(user.id)) {
      return reply({ error: 'RATE_LIMITED', retry_after_seconds: 60 }, 429, origin, { 'Retry-After': '60' });
    }

    const rpcRes = await fetch(`${url}/rest/v1/rpc/ingest_sis_staging`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${service}`,
        apikey: service,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_payload: b, p_user_id: user.id }),
    });

    if (!rpcRes.ok) {
      const errBody = await rpcRes.text().catch(() => '');
      if (/idempotency conflict/i.test(errBody)) {
        return reply({ error: 'IDEMPOTENCY_CONFLICT' }, 409, origin);
      }
      if (/invalid batch|batch too large/i.test(errBody)) {
        return reply({ error: 'INVALID_BATCH' }, 400, origin);
      }
      if (/not authorized/i.test(errBody) || rpcRes.status === 401 || rpcRes.status === 403) {
        return reply({ error: 'STAGING_REJECTED' }, rpcRes.status === 401 ? 401 : 403, origin);
      }
      return reply({ error: 'STAGING_REJECTED' }, 403, origin);
    }

    return reply(await rpcRes.json(), 200, origin);
  } catch {
    return reply({ error: 'INVALID_REQUEST' }, 400, origin);
  }
});
