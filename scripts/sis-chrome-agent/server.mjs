/**
 * scripts/sis-chrome-agent/server.mjs
 * Hardened localhost-only HTTP bridge for the Local Playwright Chrome Agent.
 *   - Binds strictly to 127.0.0.1 / localhost
 *   - Validates strict Origin allowlist (never *)
 *   - Requires Bearer token (timing-safe comparison) when configured
 *   - Enforces 64 KB body limit and single-flight mutex
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import {
  MAX_BLOCK_SCHEDULE_DAYS,
  validateIsoDate,
  expandIsoDateRange,
  normalizeTrackerKey,
  isOriginAllowed,
  validateLoopbackHost,
  openSisDateWithPlaywright,
  extractSisDateRangeWithPlaywright,
  extractSisBlockScheduleWithPlaywright,
  captureSisTrackerWithPlaywright,
  inspectSisVisualWithPlaywright,
  clickSisSafeElementWithPlaywright
} from './agent-core.mjs';

const MAX_BODY_BYTES = 64 * 1024;

function safeTokenMatch(provided, expected) {
  if (!expected) return true;
  if (!provided || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendJson(res, status, body, origin, allowedOrigins) {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  };
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Headers'] = 'authorization, content-type';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers.Vary = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

export function startAgentServer(config) {
  const host = validateLoopbackHost(config.host || '127.0.0.1');
  const port = Number(config.port || 47821);
  const allowedOrigins = Array.isArray(config.allowedOrigins) ? config.allowedOrigins : [];
  const tokenEnvName = config.bearerTokenEnv || 'SIS_AGENT_TOKEN';
  const expectedToken = String(process.env[tokenEnvName] || '');
  let busy = false;

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || null;

    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      sendJson(res, 403, { ok: false, error: 'ORIGIN_NOT_ALLOWED' }, origin, allowedOrigins);
      return;
    }

    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {}, origin, allowedOrigins);
      return;
    }

    const authHeader = String(req.headers.authorization || '');
    const providedToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (expectedToken && !safeTokenMatch(providedToken, expectedToken)) {
      sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' }, origin, allowedOrigins);
      return;
    }

    if (req.url === '/health' && req.method === 'GET') {
      sendJson(
        res,
        200,
        {
          ok: true,
          service: 'asc-sis-chrome-agent',
          profileReady: fs.existsSync(config.userDataDir),
          busy
        },
        origin,
        allowedOrigins
      );
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' }, origin, allowedOrigins);
      return;
    }

    if (busy) {
      sendJson(res, 409, { ok: false, error: 'AGENT_BUSY' }, origin, allowedOrigins);
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const code = err?.message === 'BODY_TOO_LARGE' ? 413 : 400;
      sendJson(res, code, { ok: false, error: err?.message || 'BAD_REQUEST' }, origin, allowedOrigins);
      return;
    }

    busy = true;
    try {
      if (req.url === '/api/sis/open-date') {
        const date = validateIsoDate(body?.date);
        if (!date) {
          sendJson(res, 400, { ok: false, error: 'INVALID_DATE' }, origin, allowedOrigins);
          return;
        }
        const out = await openSisDateWithPlaywright(config, date);
        sendJson(res, out.ok ? 200 : 409, out, origin, allowedOrigins);
        return;
      }

      if (req.url === '/api/sis/check-date') {
        try {
          expandIsoDateRange(body?.startDate, body?.endDate, config.maxDaysPerInteractiveCheck || 7);
        } catch (err) {
          sendJson(res, 400, { ok: false, error: err?.message || 'INVALID_DATE_RANGE' }, origin, allowedOrigins);
          return;
        }
        const out = await extractSisDateRangeWithPlaywright(config, body.startDate, body.endDate, {
          saveBatch: true
        });
        sendJson(res, out.ok ? 200 : 409, out, origin, allowedOrigins);
        return;
      }

      if (req.url === '/api/sis/extract-block-schedule') {
        try {
          expandIsoDateRange(body?.startDate, body?.endDate, MAX_BLOCK_SCHEDULE_DAYS);
        } catch (err) {
          sendJson(res, 400, { ok: false, error: err?.message || 'INVALID_DATE_RANGE' }, origin, allowedOrigins);
          return;
        }
        const out = await extractSisBlockScheduleWithPlaywright(config, body.startDate, body.endDate, {
          saveBatch: true
        });
        sendJson(res, out.ok ? 200 : 409, out, origin, allowedOrigins);
        return;
      }

      if (req.url === '/api/sis/capture-tracker') {
        const canonical = normalizeTrackerKey(body?.tracker);
        if (!canonical) {
          sendJson(res, 400, { ok: false, error: 'UNKNOWN_TRACKER' }, origin, allowedOrigins);
          return;
        }
        const out = await captureSisTrackerWithPlaywright(config, canonical, {
          maxPages: Number(body?.maxPages || 5),
          saveBatch: true
        });
        sendJson(res, out.ok ? 200 : 409, out, origin, allowedOrigins);
        return;
      }

      if (req.url === '/api/sis/inspect-visual') {
        const out = await inspectSisVisualWithPlaywright(config, {
          includeScreenshot: body?.includeScreenshot !== false,
          extractVisibleData: Boolean(body?.extractVisibleData)
        });
        sendJson(res, out.ok ? 200 : 409, out, origin, allowedOrigins);
        return;
      }

      if (req.url === '/api/sis/click-element') {
        const out = await clickSisSafeElementWithPlaywright(config, {
          refId: Number(body?.refId),
          labelHint: String(body?.labelHint || ''),
          ...(typeof body?.extractAfterClick === 'boolean' ? { extractAfterClick: body.extractAfterClick } : {})
        });
        sendJson(res, out.ok ? 200 : 409, out, origin, allowedOrigins);
        return;
      }

      sendJson(res, 404, { ok: false, error: 'NOT_FOUND' }, origin, allowedOrigins);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err?.message || err) }, origin, allowedOrigins);
    } finally {
      busy = false;
    }
  });

  server.listen(port, host, () => {
    console.log(`[sis-chrome-agent] Listening on http://${host}:${port} (token ${expectedToken ? 'ENABLED' : 'NOT SET'})`);
  });

  return server;
}
