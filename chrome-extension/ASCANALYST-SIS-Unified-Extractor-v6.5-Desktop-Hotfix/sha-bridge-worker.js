// Classic MV3 service worker module for Assistant SHA <-> SIS Unified Connector v6.5.
// Loaded via importScripts() inside unified-worker.js. NO ES module import/export syntax.
// Reuses existing helpers from binding.js and ledger-cloud.js (gridDate, alignGridDate,
// waitForVerifiedBookingGrid, bookingGridProbe, pauseFor, unifiedBinding, unifiedTarget, unifiedVerify).
// Never stores SIS passwords, never bypasses login/MFA/CAPTCHA, never writes canonical DB tables.

const SHA_MAX_DAYS = 31;
const SHA_MAX_BLOCK_DAYS = 31;
const SHA_MAX_TRACKER_PAGES = 15;
const SHA_MAX_TRACKER_BYTES = 3500000;
const SHA_VISUAL_REF_TTL_MS = 120000;
const SHA_MAX_SAFE_ELEMENTS = 80;
const SHA_MAX_VISION_B64_CHARS = 260000;
const SHA_FORBIDDEN_CLICK_PATTERN = /\b(create|new case|add case|add|save|delete|remove|submit|post|void|cancel|logout|sign out|log out|edit|update|approve|charge|bill|pay|refund|reset|confirm|override|finalize|complete|unlock|lock|archive|purge|transfer|merge)\b/i;
const SHA_ALLOWED_ORIGINS = [
  'https://asc-management.japnaazsoftware.com'
];

// Read-only navigation allowlist matching SIS Complete desktop sidebar labels.
const SHA_TRACKER_LABELS = {
  financial_clearance: ['Financial Clearance'],
  coding_queue: ['Cases to Code'],
  charge_queue: ['Charge Entry'],
  insurance_billing: ['Insurance Billing'],
  patient_statements: ['Patient Statements'],
  reconciliation: ['Balance/Reconciliation', 'Balance / Reconciliation'],
  inventory_queue: ['Inventory Reconciliation'],
  rcm: ['Revenue Cycle Management'],
  remittance: ['Remittance Posting'],
  case_requests: ['Case Requests'],
  rfi: ['RFI'],
  block_schedule: ['Block Schedule'],
  schedule_grid: ['Schedule Grid']
};

function shaIsAllowedAscOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (SHA_ALLOWED_ORIGINS.includes(parsed.origin)) return true;
  if (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return true;
  }
  return false;
}

function shaValidateIso(value) {
  const s = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const dt = new Date(s + 'T00:00:00Z');
  if (!Number.isFinite(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) return null;
  return s;
}

function shaExpandDaysBounded(startIso, endIso, maxDays = SHA_MAX_DAYS) {
  const start = shaValidateIso(startIso);
  const end = shaValidateIso(endIso || startIso);
  if (!start || !end) throw Error('INVALID_DATE');
  if (end < start) throw Error('INVALID_DATE_RANGE');
  const limit = Math.max(1, Number(maxDays) || SHA_MAX_DAYS);
  const days = [];
  for (let t = Date.parse(start + 'T00:00:00Z'); t <= Date.parse(end + 'T00:00:00Z'); t += 86400000) {
    if (days.length >= limit) throw Error(`DATE_RANGE_EXCEEDS_${limit}_DAYS`);
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

function shaExpandDays(startIso, endIso) {
  return shaExpandDaysBounded(startIso, endIso, SHA_MAX_DAYS);
}

function shaParseGridRows(iso, probeRows) {
  const rows = Array.isArray(probeRows) ? probeRows : [];
  const isSurgeonLine = (s) =>
    /^Dr\.?\s+/i.test(s) ||
    /,\s*(?:M\.?D\.?|D\.?O\.?|D\.?P\.?M\.?|D\.?D\.?S\.?|D\.?M\.?D\.?|PA-?C|N\.?P\.?|CRNA)\b/i.test(s);
  const isMetaOnlyLine = (s) =>
    /^\d{1,3}$/.test(s) ||
    /^(?:male|female|other|m|f|u|unknown|mrn|dob|age|case|or|room|suite)$/i.test(s) ||
    /^\d{1,3}\s*(?:yrs?|y\/o|yo|years?)(?:\s*[mf])?$/i.test(s) ||
    /^(?:age|room|or|suite|count|cases?|qty|dur(?:ation)?)\s*[:#]?\s*\d+$/i.test(s) ||
    /^\d{1,2}:\d{2}(?:\s*[AP]M)?(?:\s*[-–]\s*\d{1,2}:\d{2}(?:\s*[AP]M)?)?$/i.test(s) ||
    /^\d+(?:\.\d+)?\s*(?:hrs?|hours?|mins?|minutes?|cases?)$/i.test(s);

  return rows.map((row, idx) => {
    const title = String(row?.title || '').trim();
    const parts = title.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
    const hasGenderLine = parts.some((p) => /^(?:male|female|m|f)$/i.test(p));

    let fallbackMrn = '';
    let mrnLineIdx = -1;
    for (let li = 0; li < parts.length; li++) {
      const lm = parts[li].match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
      if (lm) {
        fallbackMrn = lm[1];
        mrnLineIdx = li;
        break;
      }
      if (/^MRN\s*:?$/i.test(parts[li]) && li + 1 < parts.length && /^\d{2,12}$/.test(parts[li + 1])) {
        fallbackMrn = parts[li + 1];
        mrnLineIdx = li + 1;
        break;
      }
    }
    if (!fallbackMrn) {
      const digitCands = [];
      for (let li = 0; li < parts.length; li++) {
        if (!/^\d{2,12}$/.test(parts[li])) continue;
        const prev = li > 0 ? parts[li - 1] : '';
        const next = li + 1 < parts.length ? parts[li + 1] : '';
        if (/\b(?:age|room|or|suite|count|cases?|qty|bed|bay|dur(?:ation)?)\s*:?$/i.test(prev)) continue;
        if (/^(?:yrs?|y\/o|yo|years?|mins?|minutes?|hrs?|hours?|cases?)\b/i.test(next)) continue;
        digitCands.push({ val: parts[li], idx: li, len: parts[li].length });
      }
      const longCands = digitCands.filter((c) => c.len >= 4);
      if (longCands.length) {
        const pick = longCands.find((c) => !/^(?:19|20)\d{2}$/.test(c.val)) || longCands[0];
        fallbackMrn = pick.val;
        mrnLineIdx = pick.idx;
      } else if (digitCands.length === 1) {
        const only = digitCands[0];
        const looksLikeAge = hasGenderLine && Number(only.val) > 0 && Number(only.val) <= 120;
        if (!looksLikeAge && only.len >= 3) {
          fallbackMrn = only.val;
          mrnLineIdx = only.idx;
        }
      }
    }

    const contentParts = parts.filter(
      (p, li) => li !== mrnLineIdx && !/^MRN\s*[:#]?\s*\d{2,12}$/i.test(p) && !isMetaOnlyLine(p)
    );
    let surgeonIdx = contentParts.findIndex(isSurgeonLine);
    let patientIdx = -1;
    for (let ci = 0; ci < contentParts.length; ci++) {
      if (ci === surgeonIdx) continue;
      patientIdx = ci;
      break;
    }
    if (surgeonIdx < 0) {
      const lastFirstIdx = contentParts.findIndex(
        (p, ci) => ci !== patientIdx && /^[A-Za-z][A-Za-z'-]+,\s+[A-Za-z][A-Za-z'.-]*(?:\s+[A-Za-z]\.?)?$/.test(p)
      );
      if (lastFirstIdx >= 0 && contentParts.length >= 3) surgeonIdx = lastFirstIdx;
    }
    const remainingIdx = [];
    for (let ci = 0; ci < contentParts.length; ci++) {
      if (ci !== patientIdx && ci !== surgeonIdx) remainingIdx.push(ci);
    }
    const procIdx = remainingIdx.length ? remainingIdx[0] : -1;
    if (surgeonIdx < 0 && remainingIdx.length >= 2) surgeonIdx = remainingIdx[1];

    const fallbackPatient = patientIdx >= 0
      ? contentParts[patientIdx].replace(/^Patient\s*(?:Name)?\s*:\s*/i, '').replace(/\s+\d{1,3}\s*(?:yrs?|y\/o|years?)\b.*$/i, '').trim()
      : '';
    const fallbackProc = procIdx >= 0 ? contentParts[procIdx] : '';
    const fallbackSurgeon = surgeonIdx >= 0 ? contentParts[surgeonIdx].replace(/^(?:Surgeon|Physician)\s*:\s*/i, '') : '';

    return {
      date: iso,
      title,
      appointmentId: row?.appointment_id || null,
      position: Number.isInteger(row?.position) ? row.position : idx,
      orRoom: String(row?.orRoom || '').trim(),
      startTime: row?.startTime || null,
      endTime: row?.endTime || null,
      durationMinutes: Number.isFinite(Number(row?.durationMinutes)) && Number(row?.durationMinutes) > 0
        ? Number(row.durationMinutes)
        : null,
      mrn: String(row?.mrn || fallbackMrn || '').trim(),
      patientName: String(row?.patientName || fallbackPatient || '').trim(),
      procedureName: String(row?.procedure || fallbackProc || '').trim(),
      surgeonName: String(row?.surgeon || fallbackSurgeon || '').trim(),
      status: String(row?.status || 'Scheduled').trim()
    };
  });
}

async function detectSisAuthGate(tabId, expectedOrigin) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return { gated: true, reason: 'TAB_CLOSED', message: 'SIS tab was closed.' };
  }
  const tabUrl = String(tab?.url || '');
  if (!tabUrl || !/^https:\/\//i.test(tabUrl)) {
    return { gated: true, reason: 'AUTH_REQUIRED', message: 'SIS tab is not on an HTTPS siscomplete.cloud page.' };
  }
  let currentOrigin = '';
  try {
    currentOrigin = new URL(tabUrl).origin;
  } catch {
    return { gated: true, reason: 'AUTH_REQUIRED', message: 'Invalid SIS tab URL.' };
  }
  if (expectedOrigin && currentOrigin !== expectedOrigin) {
    return {
      gated: true,
      reason: 'OFF_ORIGIN_LOGIN',
      message: 'SIS redirected away from the bound origin (sign-in or SSO required).'
    };
  }
  if (/\/(login|signin|sign-in|sso|mfa|verify|auth)\b/i.test(tabUrl)) {
    return {
      gated: true,
      reason: 'LOGIN_ROUTE',
      message: 'SIS is showing a login or verification page. Please sign in manually in Chrome.'
    };
  }

  try {
    const [probe] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const hasPassword = [...document.querySelectorAll('input[type="password"]')].some(
          (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
        );
        const hasCaptcha = Boolean(
          document.querySelector(
            'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, .cf-turnstile'
          )
        );
        const bodySample = String(document.body?.innerText || '').slice(0, 2500);
        const hasMfa =
          /\b(multi-factor|two-factor|2fa|verification code|enter (?:your )?(?:otp|code)|authenticator app)\b/i.test(
            bodySample
          ) && document.querySelectorAll('input[type="text"], input[type="tel"], input[type="number"], input[autocomplete="one-time-code"]').length > 0;
        const hasLoginHeading =
          /\b(sign in to sis|log in to sis|session expired|please sign in)\b/i.test(bodySample);
        return { hasPassword, hasCaptcha, hasMfa, hasLoginHeading };
      }
    });
    const res = probe?.result || {};
    if (res.hasCaptcha) {
      return {
        gated: true,
        reason: 'CAPTCHA_REQUIRED',
        message: 'Human verification (CAPTCHA) detected on SIS. Please complete it directly in Chrome.'
      };
    }
    if (res.hasMfa) {
      return {
        gated: true,
        reason: 'MFA_REQUIRED',
        message: 'Multi-factor authentication is required on SIS. Please complete MFA directly in Chrome.'
      };
    }
    if (res.hasPassword || res.hasLoginHeading) {
      return {
        gated: true,
        reason: 'LOGIN_REQUIRED',
        message: 'SIS sign-in is required. Please log in manually in Chrome and retry.'
      };
    }
  } catch (err) {
    return {
      gated: true,
      reason: 'SCRIPT_BLOCKED',
      message: `Cannot inspect SIS tab (${err?.message || 'navigation in progress'}).`
    };
  }
  return { gated: false, reason: null, message: null };
}

async function resolveBoundSisTab(openIfClosed) {
  const binding = await unifiedBinding();
  if (!binding?.origin) {
    return {
      ok: false,
      authRequired: false,
      error: 'Bind an authorized SIS facility in the ASCANALYST v6.5 extension popup first.'
    };
  }

  // 1. Prefer the explicitly verified target tab in this session.
  try {
    const existing = await unifiedTarget();
    if (existing?.id) {
      return { ok: true, tab: existing, binding, opened: false };
    }
  } catch {
    // Fall through to scanning open tabs matching the exact bound origin.
  }

  // 2. Scan existing SIS tabs matching the bound origin.
  const tabs = await chrome.tabs.query({ url: [`${binding.origin}/*`] });
  for (const t of tabs) {
    if (!t?.id) continue;
    const gate = await detectSisAuthGate(t.id, binding.origin);
    if (gate.gated) {
      return {
        ok: false,
        authRequired: true,
        tab: t,
        binding,
        reason: gate.reason,
        error: gate.message
      };
    }
    try {
      await unifiedVerify(t.id);
      await chrome.storage.session.set({ unifiedTargetTab: t.id });
      return { ok: true, tab: t, binding, opened: false };
    } catch {
      // Keep scanning other matching tabs.
    }
  }

  // 3. Optionally open a tab to the bound SIS origin when requested.
  if (openIfClosed) {
    const created = await chrome.tabs.create({ url: binding.origin, active: true });
    return {
      ok: false,
      authRequired: true,
      opened: true,
      tab: created,
      binding,
      reason: 'OPENED_FOR_LOGIN',
      error: 'Opened SIS in Chrome. Sign in manually if prompted, navigate to the Schedule Grid, and verify the facility in the extension popup.'
    };
  }

  return {
    ok: false,
    authRequired: false,
    binding,
    error: 'No verified SIS Schedule Grid tab is open for the bound facility.'
  };
}

async function shaCheckLegacyBusy() {
  const s = await chrome.storage.session.get(['batchState', 'monthState', 'sisJob']);
  if (s.batchState?.running) return 'A daily SIS batch extraction is currently running.';
  if (s.monthState?.running) return 'A monthly/range SIS extraction is currently running.';
  if (s.sisJob?.state === 'running') return 'A tracker extraction job is currently running.';
  if (typeof upcomingScanRunning !== 'undefined' && upcomingScanRunning) {
    return 'An upcoming bookings scan is currently running.';
  }
  return null;
}

async function shaHandlePing(payload) {
  const binding = await unifiedBinding();
  const busyReason = await shaCheckLegacyBusy();
  const isDeep = payload?.deep === true;
  let tabConnected = false;
  let gridIso = null;
  let authRequired = false;
  let ascTabsCount = 0;
  let lastVerifyError = null;
  let timedOut = false;
  try {
    const ascTabs = await chrome.tabs.query({
      url: [
        'http://localhost/*',
        'https://localhost/*',
        'http://127.0.0.1/*',
        'https://127.0.0.1/*',
        'https://asc-management.japnaazsoftware.com/*'
      ]
    });
    ascTabsCount = Array.isArray(ascTabs) ? ascTabs.length : 0;
  } catch {
    ascTabsCount = 0;
  }
  if (binding?.origin) {
    if (!isDeep) {
      // Fast pre-flight handshake: never block on executeScript in background/throttled SIS tabs.
      try {
        const tabs = await chrome.tabs.query({ url: [`${binding.origin}/*`] });
        tabConnected = Array.isArray(tabs) && tabs.length > 0;
      } catch (err) {
        tabConnected = false;
        lastVerifyError = String(err?.message || err);
      }
    } else {
      const deepProbe = (async () => {
        const resolved = await resolveBoundSisTab(false);
        if (resolved.ok && resolved.tab?.id) {
          tabConnected = true;
          try {
            const g = await gridDate(resolved.tab.id);
            gridIso = g?.iso || null;
          } catch (err) {
            gridIso = null;
            lastVerifyError = String(err?.message || err);
          }
        } else {
          if (resolved.authRequired) authRequired = true;
          lastVerifyError = resolved.error || resolved.reason || 'Bound SIS tab could not be verified.';
        }
      })();
      let timerId;
      const outcome = await Promise.race([
        deepProbe.then(() => 'done').catch((err) => {
          lastVerifyError = String(err?.message || err);
          return 'error';
        }),
        new Promise((resolve) => { timerId = setTimeout(() => resolve('timeout'), 3500); })
      ]);
      clearTimeout(timerId);
      if (outcome === 'timeout') {
        timedOut = true;
        if (!lastVerifyError) {
          lastVerifyError = 'Deep SIS tab verification timed out (tab may be sleeping or navigating).';
        }
      }
    }
  }
  return {
    ok: true,
    data: {
      version: '6.5.1',
      bound: Boolean(binding?.origin),
      facility: binding?.facility || null,
      boundOrigin: binding?.origin || null,
      tabConnected,
      ascTabsCount,
      gridIso,
      authRequired,
      lastVerifyError,
      timedOut,
      busy: Boolean(busyReason),
      busyReason
    }
  };
}

async function shaHandleOpenDate(payload) {
  const targetDate = shaValidateIso(payload?.date || payload?.startDate);
  if (!targetDate) return { ok: false, error: 'A valid YYYY-MM-DD date is required.' };

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(true);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { opened: Boolean(resolved.opened), reason: resolved.reason || null, targetDate },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    await chrome.tabs.update(tabId, { active: true }).catch(() => {});
    return {
      ok: false,
      authRequired: true,
      data: { reason: gate.reason, targetDate },
      error: gate.message
    };
  }

  await chrome.tabs.update(tabId, { active: true }).catch(() => {});
  if (resolved.tab.windowId) {
    await chrome.windows.update(resolved.tab.windowId, { focused: true }).catch(() => {});
  }

  const g = await gridDate(tabId);
  if (!g?.iso) {
    return {
      ok: true,
      data: {
        targetDate,
        currentDate: null,
        aligned: false,
        message: 'Focused the SIS tab, but Schedule Grid date picker is not currently visible. Navigate to Schedule Grid first.'
      }
    };
  }

  const aligned = await alignGridDate(tabId, targetDate);
  return {
    ok: true,
    data: {
      targetDate,
      currentDate: aligned?.iso || null,
      aligned: aligned?.iso === targetDate,
      eventCount: Number(aligned?.events || 0)
    }
  };
}

async function shaHandleExtractDateGrid(payload) {
  let days;
  try {
    days = shaExpandDays(payload?.startDate || payload?.date, payload?.endDate || payload?.startDate || payload?.date);
  } catch (err) {
    return { ok: false, error: err?.message || `Invalid date range (max ${SHA_MAX_DAYS} days).` };
  }

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(false);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { reason: resolved.reason || null, startDate: days[0], endDate: days[days.length - 1] },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    return {
      ok: false,
      authRequired: true,
      data: { reason: gate.reason, startDate: days[0], endDate: days[days.length - 1] },
      error: gate.message
    };
  }

  await unifiedVerify(tabId);
  const startGrid = await gridDate(tabId);
  const originalIso = startGrid?.iso || null;
  if (!originalIso) {
    return {
      ok: false,
      error: 'SIS Schedule Grid is not currently visible in the bound tab. Open Schedule Grid and retry.'
    };
  }

  const dayResults = [];
  const rawCases = [];
  let restoreError = null;
  let currentIso = originalIso;

  try {
    if (originalIso && days[0] && originalIso !== days[0]) {
      try {
        const aligned = await alignGridDate(tabId, days[0]);
        currentIso = aligned?.iso || (await gridDate(tabId))?.iso || null;
        if (!currentIso) {
          return {
            ok: false,
            error: `Could not read SIS Schedule Grid date after aligning to ${days[0]}.`,
            data: { startDate: days[0], endDate: days[days.length - 1], dayResults }
          };
        }
      } catch (alignErr) {
        const msg = String(alignErr?.message || alignErr);
        return {
          ok: false,
          error: `Could not align SIS Schedule Grid to ${days[0]}: ${msg}`,
          data: {
            startDate: days[0],
            endDate: days[days.length - 1],
            currentDate: originalIso,
            alignError: msg,
            dayResults: days.map((d) => ({ date: d, kind: 'unavailable', rowCount: 0, reason: msg }))
          }
        };
      }
    }

    for (let i = 0; i < days.length; i++) {
      const iso = days[i];
      if (i > 0 && i % 5 === 0) {
        const midGate = await detectSisAuthGate(tabId, resolved.binding.origin);
        if (midGate.gated) {
          return {
            ok: false,
            authRequired: true,
            data: { reason: midGate.reason, completedDays: dayResults },
            error: midGate.message
          };
        }
      }

      if (currentIso && iso < currentIso) {
        dayResults.push({
          date: iso,
          kind: 'skipped_closed',
          rowCount: 0,
          reason: `SIS calendar skipped closed day ${iso} (next open: ${currentIso})`
        });
        continue;
      }

      if (currentIso !== iso) {
        if (currentIso && currentIso < iso) {
          const prevIso = currentIso;
          try {
            const clickedNext = await chrome.scripting.executeScript({
              target: { tabId },
              func: () => {
                const btn = document.querySelector('#crIconAddDay');
                if (!btn || !btn.getClientRects().length) return false;
                btn.click();
                return true;
              }
            });
            if (clickedNext?.[0]?.result) {
              const nextGrid = await waitForGridDay(tabId, prevIso, 7000).catch(() => null);
              currentIso = nextGrid?.iso || (await gridDate(tabId))?.iso || prevIso;
            } else {
              const aligned = await alignGridDate(tabId, iso);
              currentIso = aligned?.iso || (await gridDate(tabId))?.iso || prevIso;
            }
          } catch (alignErr) {
            dayResults.push({
              date: iso,
              kind: 'unavailable',
              rowCount: 0,
              reason: String(alignErr?.message || alignErr)
            });
            continue;
          }
          if (currentIso === prevIso) {
            dayResults.push({
              date: iso,
              kind: 'unavailable',
              rowCount: 0,
              reason: `SIS calendar stalled on ${prevIso} while advancing to ${iso}`
            });
            continue;
          }
          if (currentIso && iso < currentIso) {
            dayResults.push({
              date: iso,
              kind: 'skipped_closed',
              rowCount: 0,
              reason: `SIS calendar skipped closed day ${iso} (next open: ${currentIso})`
            });
            continue;
          }
        } else {
          try {
            const aligned = await alignGridDate(tabId, iso);
            currentIso = aligned?.iso || (await gridDate(tabId))?.iso || currentIso;
          } catch (alignErr) {
            dayResults.push({
              date: iso,
              kind: 'unavailable',
              rowCount: 0,
              reason: String(alignErr?.message || alignErr)
            });
            continue;
          }
        }
        if (currentIso !== iso) {
          dayResults.push({
            date: iso,
            kind: 'unavailable',
            rowCount: 0,
            reason: `SIS calendar displayed ${currentIso || 'unknown'} instead of ${iso}`
          });
          continue;
        }
      }

      const verified = await waitForVerifiedBookingGrid(tabId, iso, {
        minWait: 650,
        stableMs: 500,
        timeout: 18000
      });

      const parsedRows = shaParseGridRows(iso, verified?.rows);
      dayResults.push({
        date: iso,
        kind: verified?.kind || 'not_ready',
        rowCount: parsedRows.length,
        reason: verified?.reason || null
      });
      for (const item of parsedRows) {
        rawCases.push(item);
      }
    }
  } finally {
    if (originalIso) {
      try {
        const afterGrid = await gridDate(tabId);
        if (afterGrid?.iso && afterGrid.iso !== originalIso) {
          await alignGridDate(tabId, originalIso);
        }
      } catch (err) {
        restoreError = String(err?.message || err);
      }
    }
  }

  const hasCptOrFinancial = rawCases.some((c) =>
    (Array.isArray(c.cptCodes) && c.cptCodes.length > 0) ||
    Boolean(c.charges || c.invoice || c.totalBalance || c.deposit)
  );
  const rawPayload = {
    source: 'sis_unified_v6_5_extension',
    extractionMode: hasCptOrFinancial ? 'FULL' : 'PARTIAL_GRID_ONLY',
    extractedAt: new Date().toISOString(),
    facility: resolved.binding.facility,
    facilityId: resolved.binding.facilityId || null,
    origin: resolved.binding.origin,
    dateRange: { startDate: days[0], endDate: days[days.length - 1] },
    dayResults,
    cases: rawCases.map((c) => ({
      date: c.date,
      orRoom: c.orRoom || '',
      startTime: c.startTime || null,
      endTime: c.endTime || null,
      durationMinutes: c.durationMinutes ?? null,
      mrn: c.mrn || '',
      patientName: c.patientName || '',
      surgeonName: c.surgeonName || '',
      procedureName: c.procedureName || '',
      status: c.status || 'Scheduled',
      appointmentId: c.appointmentId || null,
      title: c.title || ''
    })),
    rawTables: rawCases.length > 0
      ? [{
        headers: ['date', 'or_room', 'start_time', 'end_time', 'duration_minutes', 'mrn', 'patient_name', 'surgeon', 'procedure', 'status', 'appointment_id'],
        rows: rawCases.map((c) => [
          c.date,
          c.orRoom || '',
          c.startTime || '',
          c.endTime || '',
          c.durationMinutes ?? '',
          c.mrn || '',
          c.patientName || '',
          c.surgeonName || '',
          c.procedureName || '',
          c.status || 'Scheduled',
          c.appointmentId || ''
        ])
      }]
      : []
  };

  return {
    ok: true,
    data: {
      startDate: days[0],
      endDate: days[days.length - 1],
      restoredDate: restoreError ? null : originalIso,
      restoreError,
      dayResults,
      rawPayload
    }
  };
}

async function shaClickSidebarMenu(tabId, labels) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (allowedLabels) => {
      const norm = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const forbidden = /\b(create|save|delete|remove|submit|post|void|cancel|add case|new case|logout|sign out)\b/i;
      const wanted = (allowedLabels || []).map(norm).filter(Boolean);
      const visible = (el) => {
        try {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.left < 360 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
        } catch {
          return false;
        }
      };
      const candidates = [...document.querySelectorAll('sis-desktop-sidebar div.desktop-nav-button, sis-desktop-sidebar .desktop-nav-button, .desktop-nav-button, .submenu-item, nav a, nav button, nav li, aside a, aside button, aside li, [role="navigation"] a, [role="navigation"] button, [role="navigation"] li, .sidebar a, .sidebar button, .sidebar li, .side-nav a, .side-nav li, .left-menu a, .left-menu li, ul li, a, button')];
      const matches = [];
      for (const el of candidates) {
        if (!visible(el)) continue;
        if (el.closest('table, [role="grid"], [role="dialog"], .modal')) continue;
        const text = norm(el.innerText || el.textContent || '');
        if (!text || text.length > 80 || forbidden.test(text)) continue;
        const exact = wanted.some((lbl) => text === lbl);
        const prefix = wanted.some((lbl) => {
          if (!text.startsWith(lbl)) return false;
          const tail = text.slice(lbl.length).trim();
          return tail === '' || /^[\d\s|/,+()-]+$/.test(tail);
        });
        if (exact || prefix) {
          matches.push({ el, exact, len: text.length });
        }
      }
      if (!matches.length) return { ok: false, reason: 'SIDEBAR_ITEM_NOT_FOUND' };
      matches.sort((a, b) => (a.exact === b.exact ? a.len - b.len : a.exact ? -1 : 1));
      const target = matches[0].el;
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
      target.click();
      return { ok: true, label: (target.innerText || '').trim().slice(0, 60) };
    },
    args: [labels]
  });
  return res?.result || { ok: false, reason: 'CLICK_FAILED' };
}

async function shaExtractTrackerTables(tabId) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const visible = (el) => {
        try {
          return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
        } catch {
          return false;
        }
      };
      const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      const loading = [...document.querySelectorAll('.loading, .spinner, [aria-busy="true"], .p-datatable-loading-overlay, .ag-overlay-loading-wrapper')].some(
        (el) => visible(el)
      );

      const tables = [];
      const findTableTitle = (el) => {
        try {
          const prev = el.previousElementSibling;
          if (prev && /h1|h2|h3|h4|h5|div|span|p/i.test(prev.tagName)) {
            const t = clean(prev.innerText || prev.textContent).slice(0, 60);
            if (t && t.length <= 50) return t;
          }
          const card = el.closest('section, .card, .panel, .p-panel, [class*="section" i]');
          const h = card?.querySelector('h1, h2, h3, h4, .card-title, .panel-title, .p-panel-title');
          if (h) return clean(h.innerText || h.textContent).slice(0, 60);
        } catch {
          // ignore
        }
        return '';
      };

      for (const table of document.querySelectorAll('table')) {
        if (!visible(table)) continue;
        const allRows = [...table.rows].filter((r) => visible(r) && r.closest('table') === table);
        if (allRows.length < 1) continue;
        const headerRow = allRows[0];
        const headerCells = [...headerRow.cells];
        if (!headerCells.length) continue;
        const headers = headerCells.map((c) => clean(c.innerText || c.textContent));
        const dataRows = allRows.slice(1).map((r) => [...r.cells].map((c) => clean(c.innerText || c.textContent)));
        if (headers.some(Boolean)) {
          tables.push({ title: findTableTitle(table), headers, rows: dataRows });
        }
      }

      // Fallback for ARIA / PrimeNG / AG-Grid tables rendered without native <table>
      if (!tables.length) {
        const grids = [...document.querySelectorAll('[role="grid"]')].filter(visible);
        const leafGrids = grids.filter((g) => !grids.some((o) => o !== g && g.contains(o)));
        for (const grid of leafGrids) {
          const headerCells = [...grid.querySelectorAll('[role="columnheader"]')].filter(visible);
          const headers = headerCells.map((c) => clean(c.innerText || c.textContent));
          const rowEls = [...grid.querySelectorAll('[role="row"]')].filter(
            (r) => visible(r) && !r.querySelector('[role="columnheader"]')
          );
          const rows = rowEls
            .map((r) => [...r.querySelectorAll('[role="gridcell"], [role="cell"]')].map((c) => clean(c.innerText || c.textContent)))
            .filter((cells) => cells.length > 0);
          if (headers.length && rows.length) {
            tables.push({ title: findTableTitle(grid), headers, rows });
          }
        }
      }

      // Prefer the widest/largest data table on the page (keep allTables up to 5 for Inventory multi-table capture)
      tables.sort((a, b) => (b.rows.length * Math.max(1, b.headers.length)) - (a.rows.length * Math.max(1, a.headers.length)));
      const best = tables[0] || { headers: [], rows: [] };
      const allTables = tables.filter((t) => t.headers.length > 0 && t.rows.length > 0).slice(0, 5);
      const sigRows = best.rows.slice(0, 5).map((r) => r.join('|')).concat(best.rows.slice(-2).map((r) => r.join('|')));
      return {
        path: location.pathname,
        loading,
        headers: best.headers,
        rows: best.rows,
        allTables,
        tableCount: tables.length,
        signature: `${best.headers.join('|')}#${best.rows.length}#${sigRows.join('||')}`
      };
    }
  });
  return res?.result || { path: '', loading: false, headers: [], rows: [], tableCount: 0, signature: '' };
}

async function shaClickSafeNextPage(tabId) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const visible = (el) => {
        try {
          return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
        } catch {
          return false;
        }
      };
      const isEnabled = (el) =>
        !el.disabled &&
        !el.hasAttribute('disabled') &&
        el.getAttribute('aria-disabled') !== 'true' &&
        !el.classList.contains('disabled') &&
        !el.classList.contains('p-disabled') &&
        !el.classList.contains('k-state-disabled');

      const selectors = [
        '.p-paginator-next',
        '.pagination button',
        '.pagination a',
        '.pager button',
        '.pager a',
        '[class*="paginat"] button',
        '[class*="paginat"] a',
        'button[aria-label*="next" i]',
        'a[aria-label*="next" i]',
        'button[title*="next" i]',
        'a[title*="next" i]'
      ];
      const candidates = [...new Set(document.querySelectorAll(selectors.join(',')))];
      for (const el of candidates) {
        if (!visible(el) || !isEnabled(el)) continue;
        const label = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.textContent].filter(Boolean).join(' ').trim().toLowerCase();
        if (/\b(save|submit|create|delete|post|print|preview|export|previous|prev|first|last)\b/i.test(label)) continue;
        if (el.classList.contains('p-paginator-next') || /\b(next page|go to next page|next)\b/.test(label)) {
          el.scrollIntoView({ block: 'nearest' });
          el.click();
          return { clicked: true, label: label.slice(0, 40) || 'next' };
        }
      }
      return { clicked: false };
    }
  });
  return res?.result || { clicked: false };
}

async function shaProbeBlockSchedule(tabId, fallbackIso = null) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (fbIso) => {
      const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      const visible = (el) => {
        try {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
        } catch {
          return false;
        }
      };
      const path = String(location.pathname || '');
      const onRoute = /\/blockschedule\b/i.test(path);
      const blockEventsRaw = [...document.querySelectorAll('a.fc-timegrid-event.block-event')].filter(visible);
      const fallbackEventsRaw = onRoute
        ? [...document.querySelectorAll('a.fc-timegrid-event:not(.case-event)')].filter(visible)
        : [];
      const eventEls = blockEventsRaw.length > 0 ? blockEventsRaw : fallbackEventsRaw;
      const laneEls = [...document.querySelectorAll('.fc-timegrid-slot-lane[data-time]')].filter(visible);
      const isBlockSchedulePage = onRoute || blockEventsRaw.length > 0;
      const loading = [...document.querySelectorAll('.loading, .spinner, [aria-busy="true"], .p-blockui, .ngx-spinner-overlay')].some(visible);

      const fullMonths = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
      const abbrMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const toIso = (raw) => {
        const text = clean(raw);
        if (!text || text.length > 200) return null;
        let y = 0; let m = 0; let d = 0;
        let match = text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
        if (match) { m = fullMonths.indexOf(match[1].toLowerCase()) + 1; d = Number(match[2]); y = Number(match[3]); }
        else {
          match = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
          if (match) { m = abbrMonths.indexOf(match[1].toLowerCase().slice(0, 3)) + 1; d = Number(match[2]); y = Number(match[3]); }
          else {
            match = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
            if (match) { y = Number(match[1]); m = Number(match[2]); d = Number(match[3]); }
            else {
              match = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
              if (match) { m = Number(match[1]); d = Number(match[2]); y = Number(match[3]); }
            }
          }
        }
        if (!y || m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      };

      const headerMap = new Map();
      const rooms = [];
      let headerDateIso = null;
      for (const th of document.querySelectorAll('th[data-resource-id]')) {
        const rid = th.getAttribute('data-resource-id');
        const label = clean(th.innerText || th.textContent);
        if (rid && label) {
          headerMap.set(rid, label);
          if (!rooms.includes(label)) rooms.push(label);
        }
        if (!headerDateIso) {
          headerDateIso = toIso(th.getAttribute('data-date'));
        }
      }

      const pickerEl = document.querySelector('#crDatePicker .date-picker-display') || document.querySelector('#crDatePicker');
      const inputEl = document.querySelector('sis-date-calendar#scheduleGridDate input');
      const dateIso = toIso(pickerEl?.innerText || pickerEl?.textContent) || toIso(inputEl?.value) || headerDateIso || toIso(fbIso);

      // Build vertical time ticks strictly from .fc-timegrid-slot-lane[data-time] (sub-pixel aligned with events)
      const parseTimeMins = (t) => {
        const m = String(t || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
        if (!m) return null;
        return Number(m[1]) * 60 + Number(m[2]);
      };
      const formatMins = (total) => {
        const clamped = Math.max(0, Math.min(24 * 60, Math.round(total)));
        const h = Math.floor(clamped / 60);
        const mm = clamped % 60;
        return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      };

      const laneRows = laneEls
        .map((el) => {
          const mins = parseTimeMins(el.getAttribute('data-time'));
          if (mins == null) return null;
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, mins };
        })
        .filter(Boolean)
        .sort((a, b) => a.top - b.top);

      // Compute mode step size between consecutive lane times (default 15 min)
      const stepCounts = new Map();
      for (let i = 1; i < laneRows.length; i++) {
        const diff = laneRows[i].mins - laneRows[i - 1].mins;
        if (diff > 0 && diff <= 120) {
          stepCounts.set(diff, (stepCounts.get(diff) || 0) + 1);
        }
      }
      let slotStepMins = 15;
      let bestStepCount = 0;
      for (const [diff, cnt] of stepCounts.entries()) {
        if (cnt > bestStepCount) {
          bestStepCount = cnt;
          slotStepMins = diff;
        }
      }

      const ticks = laneRows.map((l) => ({ y: l.top, mins: l.mins }));
      if (laneRows.length > 0) {
        const last = laneRows[laneRows.length - 1];
        ticks.push({ y: last.bottom, mins: last.mins + slotStepMins });
      }

      const nearestTickMins = (y) => {
        if (!ticks.length) return null;
        let best = ticks[0];
        let bestDist = Math.abs(ticks[0].y - y);
        for (let i = 1; i < ticks.length; i++) {
          const d = Math.abs(ticks[i].y - y);
          if (d < bestDist) {
            bestDist = d;
            best = ticks[i];
          }
        }
        return best.mins;
      };

      const nonSurgeonBlockRe = /\b(vacation|vac\b|pto|out\s+of\s+office|ooo|off\s+duty|day\s+off|closed|holiday|maintenance|released|release|open\s*time|open\s*block|unavailable|cancelled|canceled|no\s+block|blocked|hold|meeting|conference|admin|cleaning)\b/i;
      const blocks = [];
      for (let idx = 0; idx < eventEls.length; idx++) {
        const el = eventEls[idx];
        const titleNode = el.querySelector('#schedule-event-title, .fc-event-title, .fc-event-main') || el;
        const ownerName = clean(titleNode.innerText || titleNode.textContent);
        if (!ownerName || nonSurgeonBlockRe.test(ownerName) || /\b(?:off|out)\s*$/i.test(ownerName)) continue;

        const td = el.closest('td[data-resource-id]');
        const rid = td?.getAttribute('data-resource-id') || '';
        const roomName = (rid && headerMap.get(rid)) || '';
        const blkDate = toIso(td?.getAttribute('data-date')) || dateIso;
        if (!blkDate || !roomName) continue;

        const rect = el.getBoundingClientRect();
        let startMins = nearestTickMins(rect.top);
        let endMins = nearestTickMins(rect.bottom);
        if (startMins == null || endMins == null) continue;
        if (endMins <= startMins) endMins = startMins + slotStepMins;

        const startTime = formatMins(startMins);
        const endTime = formatMins(endMins);
        blocks.push({
          id: `sis-blk-${blkDate}-${roomName.replace(/\s+/g, '')}-${startTime.replace(':', '')}-${idx}`,
          date: blkDate,
          roomName,
          ownerName,
          startTime,
          endTime,
          durationMinutes: endMins - startMins,
          status: 'Active'
        });
      }

      return {
        isBlockSchedulePage,
        dateIso,
        rooms,
        laneCount: laneRows.length,
        loading,
        blocks
      };
    },
    args: [fallbackIso]
  });
  return res?.result || { isBlockSchedulePage: false, dateIso: null, rooms: [], laneCount: 0, loading: false, blocks: [] };
}

async function shaWaitForBlockScheduleReady(tabId, targetIso, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  let last = await shaProbeBlockSchedule(tabId, targetIso);
  while (Date.now() < deadline) {
    if (!last.loading && last.laneCount > 0 && (!targetIso || !last.dateIso || last.dateIso === targetIso)) {
      await pauseFor(350);
      return await shaProbeBlockSchedule(tabId, targetIso);
    }
    await pauseFor(300);
    last = await shaProbeBlockSchedule(tabId, targetIso);
  }
  return last;
}

async function shaHandleExtractBlockSchedule(payload) {
  let days;
  try {
    const startRaw = payload?.startDate || payload?.date;
    const endRaw = payload?.endDate || startRaw;
    days = shaExpandDaysBounded(startRaw, endRaw, SHA_MAX_BLOCK_DAYS);
  } catch (err) {
    return { ok: false, error: err?.message || `Invalid date range (max ${SHA_MAX_BLOCK_DAYS} days).` };
  }

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(false);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { reason: resolved.reason || null, startDate: days[0], endDate: days[days.length - 1] },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    return {
      ok: false,
      authRequired: true,
      data: { reason: gate.reason, startDate: days[0], endDate: days[days.length - 1] },
      error: gate.message
    };
  }

  await unifiedVerify(tabId);

  // Navigate to Block Schedule if not already on it
  let initialProbe = await shaProbeBlockSchedule(tabId, null);
  if (!initialProbe.isBlockSchedulePage) {
    const clicked = await shaClickSidebarMenu(tabId, SHA_TRACKER_LABELS.block_schedule);
    if (!clicked?.ok) {
      return {
        ok: false,
        data: { startDate: days[0], endDate: days[days.length - 1] },
        error: 'Could not locate "Block Schedule" in the SIS left sidebar.'
      };
    }
    const navDeadline = Date.now() + 6000;
    while (Date.now() < navDeadline) {
      await pauseFor(400);
      initialProbe = await shaProbeBlockSchedule(tabId, null);
      if (initialProbe.isBlockSchedulePage && !initialProbe.loading && initialProbe.dateIso) break;
    }
  }

  const startGrid = await gridDate(tabId);
  const originalIso = startGrid?.iso || initialProbe.dateIso || null;
  if (!originalIso) {
    return {
      ok: false,
      error: 'SIS Block Schedule date header is not visible. Open Block Schedule in SIS and retry.'
    };
  }

  const dayResults = [];
  const allBlocks = [];
  const seenBlockKeys = new Set();
  const seenDates = new Set();
  let restoreError = null;
  let currentIso = originalIso;

  const pushBlocks = (list) => {
    let added = 0;
    for (const blk of list || []) {
      const k = `${blk.date}|${blk.roomName}|${blk.ownerName}|${blk.startTime}|${blk.endTime}`.toLowerCase();
      if (seenBlockKeys.has(k)) continue;
      seenBlockKeys.add(k);
      allBlocks.push(blk);
      added += 1;
    }
    return added;
  };

  try {
    // Move to the first requested date (or fail with honest error instead of masking as skipped_closed)
    if (currentIso !== days[0]) {
      try {
        const aligned = await alignGridDate(tabId, days[0]);
        currentIso = aligned?.iso || (await gridDate(tabId))?.iso || null;
        if (!currentIso) {
          return {
            ok: false,
            error: `Could not read SIS Block Schedule date after aligning to ${days[0]}.`,
            data: { startDate: days[0], endDate: days[days.length - 1], dayResults }
          };
        }
      } catch (alignErr) {
        const msg = String(alignErr?.message || alignErr);
        return {
          ok: false,
          error: `Could not align SIS Block Schedule to ${days[0]}: ${msg}`,
          data: {
            startDate: days[0],
            endDate: days[days.length - 1],
            currentDate: originalIso,
            alignError: msg,
            dayResults: days.map((d) => ({ date: d, kind: 'unavailable', rowCount: 0, reason: msg }))
          }
        };
      }
    }

    for (let i = 0; i < days.length; i++) {
      const iso = days[i];
      if (i > 0 && i % 5 === 0) {
        const midGate = await detectSisAuthGate(tabId, resolved.binding.origin);
        if (midGate.gated) {
          return {
            ok: false,
            authRequired: true,
            data: { reason: midGate.reason, completedDays: dayResults },
            error: midGate.message
          };
        }
      }

      if (currentIso && iso < currentIso) {
        dayResults.push({
          date: iso,
          kind: 'skipped_closed',
          rowCount: 0,
          reason: `SIS calendar advanced past ${iso} to ${currentIso}`
        });
        continue;
      }

      if (currentIso !== iso) {
        if (currentIso && currentIso < iso) {
          const prevIso = currentIso;
          try {
            const clickedNext = await chrome.scripting.executeScript({
              target: { tabId },
              func: () => {
                const btn = document.querySelector('#crIconAddDay');
                if (!btn || !btn.getClientRects().length) return false;
                btn.click();
                return true;
              }
            });
            if (!clickedNext?.[0]?.result) {
              throw Error('SIS next-day arrow #crIconAddDay unavailable');
            }
            const nextGrid = await waitForGridDay(tabId, prevIso, 7000).catch(() => null);
            currentIso = nextGrid?.iso || (await gridDate(tabId))?.iso || prevIso;
          } catch (navErr) {
            dayResults.push({
              date: iso,
              kind: 'unavailable',
              rowCount: 0,
              reason: String(navErr?.message || navErr)
            });
            continue;
          }

          if (currentIso === prevIso) {
            dayResults.push({
              date: iso,
              kind: 'unavailable',
              rowCount: 0,
              reason: `SIS calendar stayed on ${prevIso}`
            });
            continue;
          }
        } else {
          try {
            const aligned = await alignGridDate(tabId, iso);
            currentIso = aligned?.iso || currentIso;
          } catch (alignErr) {
            dayResults.push({
              date: iso,
              kind: 'unavailable',
              rowCount: 0,
              reason: String(alignErr?.message || alignErr)
            });
            continue;
          }
        }
      }

      if (currentIso > iso) {
        dayResults.push({
          date: iso,
          kind: 'skipped_closed',
          rowCount: 0,
          reason: `SIS calendar skipped to ${currentIso}`
        });
        continue;
      }

      if (seenDates.has(iso)) continue;
      seenDates.add(iso);

      const probe = await shaWaitForBlockScheduleReady(tabId, iso, 6000);
      const count = pushBlocks(probe.blocks);
      dayResults.push({
        date: iso,
        kind: count > 0 ? 'blocks' : 'empty',
        rowCount: count
      });
    }
  } finally {
    if (originalIso) {
      try {
        const afterGrid = await gridDate(tabId);
        if (afterGrid?.iso && afterGrid.iso !== originalIso) {
          await alignGridDate(tabId, originalIso);
        }
      } catch (err) {
        restoreError = String(err?.message || err);
      }
    }
  }

  const rawPayload = {
    source: 'sis_unified_v6_5_block_schedule',
    detectedTracker: 'BLOCK_SCHEDULE',
    extractedAt: new Date().toISOString(),
    facility: resolved.binding.facility,
    facilityId: resolved.binding.facilityId || null,
    origin: resolved.binding.origin,
    dateRange: { startDate: days[0], endDate: days[days.length - 1] },
    dayResults,
    blocks: allBlocks
  };

  return {
    ok: true,
    data: {
      startDate: days[0],
      endDate: days[days.length - 1],
      dateCount: days.length,
      restoredDate: restoreError ? null : originalIso,
      restoreError,
      dayResults,
      blockCount: allBlocks.length,
      rawPayload
    }
  };
}

async function shaHandleCaptureTracker(payload) {
  const tracker = String(payload?.tracker || '').trim().toLowerCase();
  if (!tracker || tracker === 'schedule_grid' || !Object.prototype.hasOwnProperty.call(SHA_TRACKER_LABELS, tracker)) {
    return { ok: false, error: `Unsupported SIS tracker "${tracker}".` };
  }
  if (tracker === 'block_schedule') {
    const startDate = shaValidateIso(payload?.startDate || payload?.date);
    const endDate = shaValidateIso(payload?.endDate || startDate);
    if (startDate) {
      const res = await shaHandleExtractBlockSchedule({ startDate, endDate: endDate || startDate });
      if (!res?.ok) return res;
      return {
        ok: true,
        data: {
          tracker: 'block_schedule',
          pagesCaptured: 1,
          rowCount: Number(res.data?.blockCount || 0),
          rawPayload: res.data?.rawPayload || null
        }
      };
    }
    const resolved = await resolveBoundSisTab(false);
    if (!resolved.ok) return { ok: false, authRequired: Boolean(resolved.authRequired), error: resolved.error };
    const vis = await gridDate(resolved.tab.id).catch(() => null);
    const fallbackDate = vis?.iso || new Date().toISOString().slice(0, 10);
    const res = await shaHandleExtractBlockSchedule({ startDate: fallbackDate, endDate: fallbackDate });
    if (!res?.ok) return res;
    return {
      ok: true,
      data: {
        tracker: 'block_schedule',
        pagesCaptured: 1,
        rowCount: Number(res.data?.blockCount || 0),
        rawPayload: res.data?.rawPayload || null
      }
    };
  }
  const maxPages = Math.min(SHA_MAX_TRACKER_PAGES, Math.max(1, Number(payload?.maxPages || 5) || 5));

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(false);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { tracker, reason: resolved.reason || null },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    return {
      ok: false,
      authRequired: true,
      data: { tracker, reason: gate.reason },
      error: gate.message
    };
  }

  await unifiedVerify(tabId);
  const clicked = await shaClickSidebarMenu(tabId, SHA_TRACKER_LABELS[tracker]);
  if (!clicked?.ok) {
    return {
      ok: false,
      data: { tracker },
      error: `Could not locate "${SHA_TRACKER_LABELS[tracker][0]}" in the SIS left sidebar.`
    };
  }

  // Wait up to 10s for the tracker view and table to finish loading
  const extractionWarnings = [];
  await pauseFor(900);
  let current;
  try {
    current = await shaExtractTrackerTables(tabId);
  } catch (err) {
    extractionWarnings.push({ stage: 'initial_table_extract', error: String(err?.message || err).slice(0, 240) });
    current = { headers: [], rows: [], loading: true, signature: '' };
  }
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && (current.loading || (!current.headers.length && !current.rows.length))) {
    await pauseFor(500);
    try {
      current = await shaExtractTrackerTables(tabId);
    } catch (err) {
      extractionWarnings.push({ stage: 'poll_table_extract', error: String(err?.message || err).slice(0, 240) });
    }
  }

  const combinedHeaders = current.headers || [];
  const combinedRows = [];
  const seenSignatures = new Set();
  let pagesCaptured = 0;

  for (let page = 1; page <= maxPages; page++) {
    const midGate = await detectSisAuthGate(tabId, resolved.binding.origin);
    if (midGate.gated) {
      return {
        ok: false,
        authRequired: true,
        data: { tracker, pagesCaptured, reason: midGate.reason, extractionWarnings },
        error: midGate.message
      };
    }

    if (page > 1) {
      const prevSig = current.signature;
      let nextBtn;
      try {
        nextBtn = await shaClickSafeNextPage(tabId);
      } catch (err) {
        extractionWarnings.push({ stage: 'next_page_click', page, error: String(err?.message || err).slice(0, 240) });
        break;
      }
      if (!nextBtn?.clicked) break;
      const waitUntil = Date.now() + 8000;
      let changed = false;
      while (Date.now() < waitUntil) {
        await pauseFor(450);
        try {
          const probe = await shaExtractTrackerTables(tabId);
          if (!probe.loading && probe.signature && probe.signature !== prevSig) {
            current = probe;
            changed = true;
            break;
          }
        } catch (err) {
          extractionWarnings.push({ stage: 'page_table_extract', page, error: String(err?.message || err).slice(0, 240) });
        }
      }
      if (!changed) break;
    }

    if (current.signature && seenSignatures.has(current.signature)) break;
    if (current.signature) seenSignatures.add(current.signature);
    if (current.rows.length > 0) {
      combinedRows.push(...current.rows);
      pagesCaptured += 1;
    } else if (page === 1 && current.headers.length > 0) {
      pagesCaptured = 1;
      break;
    } else {
      break;
    }

    if (new TextEncoder().encode(JSON.stringify(combinedRows)).length > SHA_MAX_TRACKER_BYTES) {
      break;
    }
  }

  const records = [];
  if (typeof SISAdapters !== 'undefined' && SISAdapters.schemas?.[tracker] && combinedHeaders.length && combinedRows.length) {
    try {
      const parsed = SISAdapters.parse(tracker, { headers: combinedHeaders, rows: combinedRows });
      records.push({
        schema_version: '6.0-staging',
        source: tracker,
        source_path: current.path || '',
        grain: SISAdapters.schemas[tracker].grain,
        as_of: new Date().toISOString(),
        status: 'PARTIAL_UNCERTIFIED',
        row_count: parsed.length,
        rows: parsed
      });
    } catch (err) {
      // Header shape differed; rawTables still carries full rows for staging preview.
      extractionWarnings.push({ stage: 'adapter_parse', error: String(err?.message || err).slice(0, 240) });
    }
  }

  const rawPayload = {
    source: 'sis_unified_v6_5_tracker',
    tracker,
    extractedAt: new Date().toISOString(),
    facility: resolved.binding.facility,
    facilityId: resolved.binding.facilityId || null,
    origin: resolved.binding.origin,
    pagesCaptured,
    records,
    rawTables: combinedHeaders.length ? [{ headers: combinedHeaders, rows: combinedRows }] : [],
    ...(extractionWarnings.length ? { extractionWarnings } : {})
  };

  return {
    ok: true,
    data: {
      tracker,
      pagesCaptured,
      rowCount: combinedRows.length,
      ...(extractionWarnings.length ? { extractionWarnings } : {}),
      rawPayload
    }
  };
}

async function shaHandleStartLedgerBatch(payload) {
  const targetDate = shaValidateIso(payload?.date || payload?.startDate);
  if (!targetDate) return { ok: false, error: 'A valid YYYY-MM-DD date is required.' };

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(false);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { targetDate, reason: resolved.reason || null },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    return {
      ok: false,
      authRequired: true,
      data: { targetDate, reason: gate.reason },
      error: gate.message
    };
  }

  await unifiedVerify(tabId);
  let cur = await gridDate(tabId);
  if (!cur?.iso) {
    const nav = await shaClickSidebarMenu(tabId, SHA_TRACKER_LABELS.schedule_grid);
    if (!nav?.ok) {
      return { ok: false, error: 'Schedule Grid is not visible and could not be opened from the sidebar.' };
    }
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !cur?.iso) {
      await pauseFor(450);
      cur = await gridDate(tabId).catch(() => null);
    }
    if (!cur?.iso) {
      return { ok: false, error: 'Opened Schedule Grid but date picker did not load in time.' };
    }
  }

  if (cur.iso !== targetDate) {
    try {
      await alignGridDate(tabId, targetDate);
    } catch (err) {
      return {
        ok: false,
        data: { targetDate, currentDate: cur.iso },
        error: `Could not align SIS Schedule Grid to ${targetDate}: ${err?.message || err}`
      };
    }
  }
  const verifiedGrid = await waitForVerifiedBookingGrid(tabId, targetDate, { minWait: 900, stableMs: 650, timeout: 22000 });
  if (!verifiedGrid || verifiedGrid.kind === 'not_ready') {
    return {
      ok: false,
      data: {
        targetDate,
        gridKind: verifiedGrid?.kind || 'not_ready',
        observedDate: verifiedGrid?.iso || null
      },
      error: verifiedGrid?.reason || `SIS Schedule Grid for ${targetDate} did not stabilize in time. Confirm the date is open in SIS and retry.`
    };
  }

  if (typeof startBatch !== 'function') {
    return { ok: false, error: 'Ledger batch engine (startBatch) is unavailable in extension worker.' };
  }
  const started = await startBatch(tabId);
  return {
    ok: Boolean(started?.ok),
    data: {
      startDate: targetDate,
      endDate: targetDate,
      running: Boolean(started?.ok),
      message: started?.message || (started?.ok ? `Started case & ledger extraction for ${targetDate}.` : 'Batch did not start.')
    },
    ...(started?.ok ? {} : { error: started?.message || 'Batch did not start.' })
  };
}

async function shaHandleStartLedgerRange(payload) {
  const startDate = shaValidateIso(payload?.startDate || payload?.date);
  const endDate = shaValidateIso(payload?.endDate || startDate);
  if (!startDate || !endDate) return { ok: false, error: 'Valid YYYY-MM-DD startDate and endDate are required.' };
  if (endDate < startDate) return { ok: false, error: 'endDate must be on or after startDate.' };

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(false);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { startDate, endDate, reason: resolved.reason || null },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    return {
      ok: false,
      authRequired: true,
      data: { startDate, endDate, reason: gate.reason },
      error: gate.message
    };
  }

  await unifiedVerify(tabId);
  let cur = await gridDate(tabId);
  if (!cur?.iso) {
    const nav = await shaClickSidebarMenu(tabId, SHA_TRACKER_LABELS.schedule_grid);
    if (!nav?.ok) {
      return { ok: false, error: 'Schedule Grid is not visible and could not be opened from the sidebar.' };
    }
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !cur?.iso) {
      await pauseFor(450);
      cur = await gridDate(tabId).catch(() => null);
    }
    if (!cur?.iso) {
      return { ok: false, error: 'Opened Schedule Grid but date picker did not load in time.' };
    }
  }

  await chrome.storage.session.set({ unifiedTargetTab: tabId });

  try {
    if (typeof startRange === 'function') {
      const started = await startRange({ start: startDate, end: endDate, resume: Boolean(payload?.resume) });
      return {
        ok: Boolean(started?.ok),
        data: {
          mode: 'range',
          startDate,
          endDate,
          running: Boolean(started?.ok),
          message: started?.message || (started?.ok ? `Started case & ledger range extraction (${startDate} to ${endDate}).` : 'Range batch did not start.')
        },
        ...(started?.ok ? {} : { error: started?.message || 'Range batch did not start.' })
      };
    }
    if (startDate === endDate && typeof startBatch === 'function') {
      const started = await startBatch(tabId);
      return {
        ok: Boolean(started?.ok),
        data: {
          mode: 'daily',
          startDate,
          endDate,
          running: Boolean(started?.ok),
          message: started?.message || (started?.ok ? `Started case & ledger extraction for ${startDate}.` : 'Batch did not start.')
        },
        ...(started?.ok ? {} : { error: started?.message || 'Batch did not start.' })
      };
    }
    if (typeof startMonth === 'function' && startDate.slice(0, 7) === endDate.slice(0, 7)) {
      const started = await startMonth({ month: startDate.slice(0, 7), resume: Boolean(payload?.resume) });
      return {
        ok: Boolean(started?.ok),
        data: {
          mode: 'month',
          startDate,
          endDate,
          running: Boolean(started?.ok),
          message: started?.message || (started?.ok ? `Started monthly ledger extraction (${startDate.slice(0, 7)}).` : 'Monthly batch did not start.')
        },
        ...(started?.ok ? {} : { error: started?.message || 'Monthly batch did not start.' })
      };
    }
    return { ok: false, error: 'Ledger range engine (startRange) is unavailable in extension worker.' };
  } catch (err) {
    return {
      ok: false,
      data: { startDate, endDate },
      error: String(err?.message || err)
    };
  }
}

async function shaHandleGetLedgerBatchStatus() {
  const batchState = typeof batchRead === 'function'
    ? await batchRead()
    : ((await chrome.storage.session.get('batchState')).batchState || {});
  const monthState = typeof monthRead === 'function'
    ? await monthRead()
    : ((await chrome.storage.session.get('monthState')).monthState || {});
  const useMonth = Boolean(
    monthState?.running ||
    (!batchState?.running && (
      (monthState?.finishedAt && (!batchState?.finishedAt || monthState.finishedAt > batchState.finishedAt)) ||
      (!batchState?.processed?.length && Array.isArray(monthState?.processed) && monthState.processed.length > 0)
    ))
  );
  const state = useMonth ? monthState : batchState;
  const processed = Array.isArray(state?.processed) ? state.processed : [];
  const completeCount = processed.filter((r) => r?.status === 'COMPLETE').length;
  const pendingInvoiceCount = processed.filter((r) => r?.status === 'INVOICE_PENDING').length;
  const needsReviewCount = processed.filter((r) => r?.status === 'NEEDS_REVIEW').length;
  const failedCount = processed.filter((r) => r?.status === 'FAILED').length;
  const binding = await unifiedBinding();

  const batchDayIso = typeof normalizeSISDate === 'function'
    ? (normalizeSISDate(state?.dateLabel) || '')
    : '';
  const visitedDates = Array.isArray(state?.visitedDates) ? state.visitedDates : [];
  const rangeStart = state?.start || (visitedDates.length ? visitedDates[0] : (batchDayIso || ''));
  const rangeEnd = state?.end || (visitedDates.length ? visitedDates[visitedDates.length - 1] : (batchDayIso || ''));
  const ledgerRecords = processed.map((r) => {
    const details = r.caseDetails?.ok ? r.caseDetails : null;
    const itemDayIso = r.dayISO || batchDayIso || '';
    const itemScheduleDate = r.scheduleDate || state?.dateLabel || itemDayIso;
    return {
      dayISO: itemDayIso,
      scheduleDate: itemScheduleDate,
      mrn: r.mrn || details?.mrn || '',
      caseId: r.caseId || null,
      caseIdStatus: r.caseIdStatus || null,
      caseIdReason: r.caseIdReason || null,
      invoiceStatus: r.invoiceStatus || null,
      title: r.title || '',
      status: r.status || 'UNKNOWN',
      surgeon: r.surgeon || details?.physician || '',
      refPhysician: r.refPhysician || details?.refPhysician || '',
      primaryInsurance: r.primaryInsurance || details?.primaryInsurance || '',
      procedure: r.procedure || details?.procedure || '',
      cptCodes: Array.isArray(r.cptCodes) ? r.cptCodes : (Array.isArray(details?.cptCodes) ? details.cptCodes : []),
      preOpDiagnosis: r.preOpDiagnosis || details?.preOpDiagnosis || '',
      anesthesia: r.anesthesia || details?.anesthesia || '',
      orRoom: r.orRoom || details?.orRoom || '',
      startTime: r.startTime || details?.startTime || '',
      actualStartTime: r.actualStartTime || details?.actualStartTime || '',
      actualEndTime: r.actualEndTime || details?.actualEndTime || '',
      wheelsIn: r.wheelsIn || details?.wheelsIn || '',
      wheelsOut: r.wheelsOut || details?.wheelsOut || '',
      turnoverTime: r.turnoverTime || details?.turnoverTime || '',
      durationMinutes: r.durationMinutes ?? details?.durationMinutes ?? null,
      orTimeBooked: r.orTimeBooked || details?.orTimeBooked || '',
      deposit: r.deposit || details?.deposit || '',
      failedStage: r.failedStage || null,
      reason: r.reason || null,
      caseDetails: details,
      invoice: r.invoice || null
    };
  });

  const rawPayload = (!state?.running && processed.length > 0)
    ? {
      source: useMonth ? 'sis_unified_v6_5_ledger_range' : 'sis_unified_v6_5_ledger_batch',
      schema_version: '6.5-ledger-batch',
      extractedAt: new Date().toISOString(),
      facility: binding?.facility || null,
      facilityId: binding?.facilityId || null,
      origin: binding?.origin || null,
      dateLabel: state.dateLabel || state.month || '',
      ...(rangeStart && rangeEnd ? { dateRange: { startDate: rangeStart, endDate: rangeEnd } } : {}),
      ...(useMonth ? { visitedDates, skippedDates: Array.isArray(state?.skippedDates) ? state.skippedDates : [] } : {}),
      records: ledgerRecords
    }
    : null;

  return {
    ok: true,
    data: {
      mode: useMonth ? (state?.mode || 'month') : 'daily',
      running: Boolean(state?.running),
      done: Number(state?.done ?? processed.length),
      total: Number(state?.total ?? 0),
      ...(useMonth ? {
        daysDone: Number(state?.daysDone ?? visitedDates.length),
        daysTotal: Number(state?.daysTotal ?? 0),
        activeDate: state?.activeDate || null,
        month: state?.month || null,
        rangeStart: state?.start || null,
        rangeEnd: state?.end || null,
        visitedDatesCount: visitedDates.length,
        skippedDatesCount: Array.isArray(state?.skippedDates) ? state.skippedDates.length : 0
      } : {}),
      completeCount,
      pendingInvoiceCount,
      needsReviewCount,
      failedCount,
      stopped: Boolean(state?.stopped),
      finishedAt: state?.finishedAt || null,
      error: state?.error || null,
      dateLabel: state?.dateLabel || state?.current || '',
      ...(rawPayload ? { rawPayload } : {})
    }
  };
}

async function shaHandleStopLedgerBatch() {
  if (typeof cancelRequested !== 'undefined') {
    cancelRequested = true;
  }
  if (typeof monthCancel !== 'undefined') {
    monthCancel = true;
  }
  await chrome.storage.session.set({ ascanalystStop: true });
  return {
    ok: true,
    data: {
      stopRequested: true,
      message: 'Stop requested for the active SIS case & ledger extraction.'
    }
  };
}

function shaBytesToBase64(bytes) {
  const CHUNK = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

async function shaScanZeroPhiDom(tabId) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (maxSafeElements, forbiddenSource) => {
      const forbidden = new RegExp(forbiddenSource, 'i');
      const vw = window.innerWidth || document.documentElement.clientWidth || 1;
      const vh = window.innerHeight || document.documentElement.clientHeight || 1;

      // Clear prior ephemeral visual refs before assigning fresh ones
      for (const old of document.querySelectorAll('[data-asc-ref]')) {
        old.removeAttribute('data-asc-ref');
        old.removeAttribute('data-asc-kind');
      }

      const scrub = (raw, maxLen = 80) => {
        let s = String(raw || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (!s) return '';
        s = s
          .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
          .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[SSN]')
          .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, '[PHONE]')
          .replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, '[DATE]')
          .replace(/\b\d{5,12}\b/g, '[ID]')
          .replace(/\b[A-Z][a-zA-Z'-]+,\s*[A-Z][a-zA-Z'-]+\s+\d{1,3}\s*(?:yrs?|y\/o|years?)\b/gi, '[PATIENT]')
          .replace(/\b\d{1,3}\s*(?:yrs?|y\/o|years?)\b/gi, '[AGE]');
        return s.slice(0, maxLen);
      };

      const looksLikePatientLabel = (raw) => {
        const s = String(raw || '').trim();
        if (!s) return false;
        if (/\b\d{1,3}\s*(?:yrs?|y\/o|years?)\b/i.test(s)) return true;
        if (/^[A-Za-z'-]+,\s+[A-Za-z'-]+/.test(s) && /\d/.test(s)) return true;
        if (/\bmrn\b|\bdob\b|\bssn\b/i.test(s)) return true;
        return false;
      };

      const isVisible = (el) => {
        try {
          if (!el || el.nodeType !== 1) return false;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return false;
          if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) return false;
          const cs = getComputedStyle(el);
          return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
        } catch {
          return false;
        }
      };

      const isEnabled = (el) =>
        !el.disabled &&
        !el.hasAttribute('disabled') &&
        el.getAttribute('aria-disabled') !== 'true' &&
        !el.classList.contains('disabled') &&
        !el.classList.contains('p-disabled') &&
        !el.classList.contains('k-state-disabled');

      const clipRect = (r) => {
        const x1 = Math.max(0, Math.floor(r.left));
        const y1 = Math.max(0, Math.floor(r.top));
        const x2 = Math.min(vw, Math.ceil(r.right));
        const y2 = Math.min(vh, Math.ceil(r.bottom));
        if (x2 - x1 < 4 || y2 - y1 < 4) return null;
        return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      };

      const routePath = String(location.pathname || '/').replace(/\/\d+/g, '/[ID]').slice(0, 120);

      let activeHeading = '';
      for (const h of document.querySelectorAll('h1, h2, .page-title, .header-title')) {
        if (!isVisible(h)) continue;
        const txt = scrub(h.innerText || h.textContent, 80);
        if (txt) {
          activeHeading = txt;
          break;
        }
      }

      const activeTabs = [];
      for (const tab of document.querySelectorAll('[role="tab"][aria-selected="true"], .nav-tabs .active, .p-tabview-selected')) {
        if (activeTabs.length >= 6 || !isVisible(tab)) continue;
        const lbl = scrub(tab.innerText || tab.textContent, 50);
        if (lbl && !activeTabs.includes(lbl)) activeTabs.push(lbl);
      }

      const openModals = [];
      for (const modal of document.querySelectorAll('[role="dialog"], .modal.show, .p-dialog')) {
        if (openModals.length >= 4 || !isVisible(modal)) continue;
        const titleEl = modal.querySelector('.modal-title, .p-dialog-title, h1, h2, h3, [class*="title" i]');
        const title = scrub(titleEl ? (titleEl.innerText || titleEl.textContent) : 'Dialog', 60) || 'Dialog';
        openModals.push(title);
      }

      // Table summaries: HEADERS + ROW COUNT ONLY (zero cell values)
      const tableSummaries = [];
      for (const tbl of document.querySelectorAll('table')) {
        if (tableSummaries.length >= 5 || !isVisible(tbl)) continue;
        const allRows = [...tbl.rows].filter((r) => r.closest('table') === tbl);
        if (!allRows.length) continue;
        const headers = [...allRows[0].cells].slice(0, 14).map((c) => scrub(c.innerText || c.textContent, 40)).filter(Boolean);
        const bodyCount = tbl.tBodies?.length
          ? [...tbl.tBodies].reduce((acc, tb) => acc + tb.rows.length, 0)
          : Math.max(0, allRows.length - 1);
        if (headers.length || bodyCount > 0) {
          tableSummaries.push({ headers, rowCount: bodyCount });
        }
      }
      if (!tableSummaries.length) {
        for (const grid of document.querySelectorAll('[role="grid"]')) {
          if (tableSummaries.length >= 5 || !isVisible(grid)) continue;
          const headers = [...grid.querySelectorAll('[role="columnheader"]')].slice(0, 14).map((c) => scrub(c.innerText || c.textContent, 40)).filter(Boolean);
          const rowCount = [...grid.querySelectorAll('[role="row"]')].filter((r) => !r.querySelector('[role="columnheader"]')).length;
          if (headers.length || rowCount > 0) {
            tableSummaries.push({ headers, rowCount });
          }
        }
      }

      // Collect PHI mask rectangles (fail-closed comprehensive coverage)
      const phiMaskSelectors = [
        'table tbody',
        '[role="grid"] [role="row"]:not(:has([role="columnheader"]))',
        '.fc-timegrid-event',
        '.fc-daygrid-event',
        '.case-event',
        '.fc-event',
        '.case-details-div',
        '.patient-header',
        '.patient-info',
        '.patient-banner',
        '[class*="patient" i]',
        '[class*="facesheet" i]',
        '[class*="ledger" i]',
        '[class*="invoice" i]',
        '[class*="mrn" i]',
        '[class*="dob" i]',
        '[class*="chart" i]',
        '[class*="claim" i]',
        'input',
        'textarea',
        'select',
        'iframe',
        'embed',
        'object',
        '[role="dialog"] .modal-body',
        '.p-dialog-content',
        '.mat-dialog-content'
      ];
      const phiMaskRects = [];
      const seenMaskKeys = new Set();
      const pushMask = (r) => {
        const clipped = clipRect(r);
        if (!clipped) return;
        const key = `${clipped.x}:${clipped.y}:${clipped.w}:${clipped.h}`;
        if (seenMaskKeys.has(key)) return;
        seenMaskKeys.add(key);
        phiMaskRects.push(clipped);
      };

      for (const el of document.querySelectorAll(phiMaskSelectors.join(','))) {
        if (!isVisible(el)) continue;
        pushMask(el.getBoundingClientRect());
      }

      // Also mask calendar body cells/events inside .fc-view-harness excluding .fc-col-header
      for (const harness of document.querySelectorAll('.fc-view-harness')) {
        if (!isVisible(harness)) continue;
        for (const child of harness.querySelectorAll('a, button, div[class*="event"], td[data-date], .fc-timegrid-col-events')) {
          if (child.closest('.fc-col-header')) continue;
          if (!isVisible(child)) continue;
          const txt = String(child.innerText || '').trim();
          if (txt.length > 0 || child.classList.contains('fc-timegrid-col-events')) {
            pushMask(child.getBoundingClientRect());
          }
        }
      }

      // Mask any open Case Details popup completely so Patient Name & MRN are ALWAYS 100% redacted
      for (const icon of document.querySelectorAll('i#iconFacesheet')) {
        if (!isVisible(icon)) continue;
        let node = icon.closest('li') || icon;
        for (let i = 0; i < 18 && node && node !== document.body; i++, node = node.parentElement) {
          const txt = String(node.innerText || '');
          if (/Case Details/i.test(txt) && /Patient Name/i.test(txt)) {
            if (isVisible(node)) pushMask(node.getBoundingClientRect());
            break;
          }
        }
      }

      // Mask any standalone text blocks containing patient-like tokens (email/phone/SSN/age)
      const userMenu = document.querySelector('.user-profile, .header-user, [class*="user-name" i], [class*="logged-in" i]');
      if (userMenu && isVisible(userMenu)) {
        pushMask(userMenu.getBoundingClientRect());
      }

      // Map [data-resource-id] headers to clean OR room names (never patient text)
      const resourceRoomMap = {};
      for (const hdr of document.querySelectorAll('th[data-resource-id], .fc-col-header-cell[data-resource-id]')) {
        const rid = hdr.getAttribute('data-resource-id');
        if (!rid) continue;
        const rawHdr = String(hdr.innerText || hdr.textContent || '').replace(/\s+/g, ' ').trim();
        const roomMatch = rawHdr.match(/\b(OR\s*\d+|Suite\s*\d+|Room\s*\d+)\b/i);
        resourceRoomMap[rid] = roomMatch ? roomMatch[1].replace(/\s+/g, ' ').toUpperCase() : scrub(rawHdr.split('\n')[0], 20) || 'OR ?';
      }

      // Safe read-only interactive controls ONLY (sidebar, date arrows, surgery cards, facesheet, tabs/pagination)
      const safeElements = [];
      const seenEls = new Set();
      let refId = 1;

      const addSafeEl = (el, { role, label, region, kind, rect, cardIndex = null, elementId = null, allowOffscreen = false }) => {
        if (safeElements.length >= maxSafeElements) return;
        if (!el || seenEls.has(el)) return;
        const rawRect = el.getBoundingClientRect();
        const clipped = rect || clipRect(rawRect);
        if (!clipped && !allowOffscreen) return;
        seenEls.add(el);
        el.setAttribute('data-asc-ref', String(refId));
        el.setAttribute('data-asc-kind', kind);
        safeElements.push({
          refId,
          role: scrub(role, 24) || 'button',
          label: scrub(label, 64),
          region,
          kind,
          ...(cardIndex !== null ? { cardIndex } : {}),
          ...(elementId ? { elementId } : {}),
          rect: clipped || null
        });
        refId += 1;
      };

      const isRendered = (el) => {
        try {
          if (!el || el.nodeType !== 1) return false;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return false;
          const cs = getComputedStyle(el);
          return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
        } catch {
          return false;
        }
      };

      // Priority 1: Schedule Grid date navigation arrows (#crIconLeft, #crIconAddDay)
      const prevDayBtn = document.querySelector('#crIconLeft');
      if (prevDayBtn && isVisible(prevDayBtn) && isEnabled(prevDayBtn)) {
        addSafeEl(prevDayBtn, { role: 'button', label: 'Previous Day (<)', region: 'toolbar', kind: 'date_nav', elementId: '#crIconLeft' });
      }
      const nextDayBtn = document.querySelector('#crIconAddDay');
      if (nextDayBtn && isVisible(nextDayBtn) && isEnabled(nextDayBtn)) {
        addSafeEl(nextDayBtn, { role: 'button', label: 'Next Day (>)', region: 'toolbar', kind: 'date_nav', elementId: '#crIconAddDay' });
      }

      // Priority 2: Open Case Details read-only Facesheet button (#iconFacesheet) & active modal controls
      for (const icon of document.querySelectorAll('i#iconFacesheet')) {
        if (safeElements.length >= maxSafeElements) break;
        if (!isVisible(icon)) continue;
        const target = icon.closest('label') || icon;
        addSafeEl(target, { role: 'button', label: 'Open Facesheet (Read-Only)', region: 'modal', kind: 'facesheet_open' });
      }
      for (const el of document.querySelectorAll('[role="dialog"] button, .modal button, .p-dialog button')) {
        if (safeElements.length >= maxSafeElements) break;
        if (seenEls.has(el) || !isVisible(el) || !isEnabled(el)) continue;
        const inDialogFooter = Boolean(el.closest('.modal-footer, .p-dialog-footer, .modal-header, .p-dialog-header'));
        if (el.closest('[role="dialog"] .modal-body, .p-dialog-content, .mat-dialog-content') && !inDialogFooter) continue;
        const rawLabel = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.textContent]
          .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        if (!rawLabel || rawLabel.length > 90 || forbidden.test(rawLabel) || looksLikePatientLabel(rawLabel)) continue;
        const clipped = clipRect(el.getBoundingClientRect());
        if (!clipped) continue;
        const role = (el.getAttribute('role') || 'button').toLowerCase();
        addSafeEl(el, { role, label: rawLabel, region: 'modal', kind: 'control', rect: clipped });
      }

      // Priority 3: Rendered Surgery Cards on Schedule Grid (excludes .block-event; STRICT Zero-PHI labels)
      let cardEls = [...document.querySelectorAll('.fc-timegrid-event.case-event')].filter((e) => isRendered(e) && !e.classList.contains('block-event') && !e.closest('.block-event'));
      if (!cardEls.length) {
        cardEls = [...document.querySelectorAll('.fc-timegrid-event:not(.block-event), .case-event:not(.block-event)')].filter((e) => isRendered(e) && !e.classList.contains('block-event') && !e.closest('.block-event'));
      }
      const roomsSet = new Set();
      const cardCap = Math.max(20, maxSafeElements - 20);
      let cardIdx = 0;
      for (const card of cardEls) {
        if (cardIdx >= cardCap || safeElements.length >= maxSafeElements) break;
        const col = card.closest('[data-resource-id]');
        const rid = col?.getAttribute('data-resource-id') || '';
        const orRoom = (rid && resourceRoomMap[rid]) || 'OR ?';
        if (orRoom !== 'OR ?') roomsSet.add(orRoom);
        const timeEl = card.querySelector('.fc-event-time');
        const timeRaw = String(timeEl?.innerText || timeEl?.textContent || '').trim();
        const timeMatch = timeRaw.match(/\b(\d{1,2}:\d{2}(?:\s*[AP]M)?)\b/i);
        const startTime = timeMatch ? timeMatch[1].toUpperCase() : '';
        const cardLabel = `Surgery Card #${cardIdx + 1} (${orRoom}${startTime ? ', ' + startTime : ''})`;
        addSafeEl(card, {
          role: 'surgery_card',
          label: cardLabel,
          region: 'schedule_grid',
          kind: 'surgery_card',
          cardIndex: cardIdx,
          allowOffscreen: true
        });
        cardIdx += 1;
      }

      const scheduleGridSummary = (cardEls.length > 0 || document.querySelector('#crDatePicker, .fc-timegrid'))
        ? { surgeryCardCount: cardEls.length, rooms: Array.from(roomsSet).slice(0, 20) }
        : null;

      // Priority 4: Tabs, pagination, and calendar toolbar controls (reserved before sidebar links)
      const priorityToolbarSelectors = [
        '[role="tab"]', '.nav-tabs a', '.nav-tabs button', '.p-tabview-nav a',
        '.nav-link', '.mat-tab-label', '.mdc-tab', '[class*="tab-item" i]', '[class*="case-tab" i]',
        '.p-paginator button', '.pagination button', '.pagination a',
        '#crDatePicker button', '.fc-toolbar button'
      ];
      for (const el of document.querySelectorAll(priorityToolbarSelectors.join(','))) {
        if (safeElements.length >= maxSafeElements) break;
        if (seenEls.has(el) || !isVisible(el) || !isEnabled(el)) continue;
        if (el.tagName === 'LI' && el.querySelector('a, button')) continue;
        if (el.closest('table tbody, [role="gridcell"], .fc-timegrid-event, .fc-daygrid-event, .case-event, .fc-event, form, .case-details-div')) continue;
        const rawLabel = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.textContent]
          .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        if (!rawLabel || rawLabel.length > 90 || forbidden.test(rawLabel) || looksLikePatientLabel(rawLabel)) continue;
        const clipped = clipRect(el.getBoundingClientRect());
        if (!clipped) continue;
        const role = (el.getAttribute('role') || (el.tagName === 'A' ? 'link' : 'button')).toLowerCase();
        const region = el.closest('.p-paginator, .pagination, #crDatePicker, .fc-toolbar') ? 'toolbar' : 'main';
        addSafeEl(el, { role, label: rawLabel, region, kind: 'control', rect: clipped });
      }

      // Priority 5: Left-sidebar navigation pass (SIS uses <sis-desktop-sidebar><div class="desktop-nav-button">...)
      const sidebarCandidates = document.querySelectorAll('sis-desktop-sidebar div.desktop-nav-button, sis-desktop-sidebar .desktop-nav-button, .desktop-nav-button, .submenu-item, a, button, li, [role="menuitem"], .sidebar a, .sidebar button, .side-nav a, .left-menu a');
      for (const el of sidebarCandidates) {
        if (safeElements.length >= maxSafeElements) break;
        if (seenEls.has(el) || !isVisible(el) || !isEnabled(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.left >= 360) continue;
        if (el.tagName === 'LI' && el.querySelector('a, button')) continue;
        if (el.closest('table, [role="grid"], [role="dialog"], .modal, .fc-timegrid-event, .case-event, .fc-event, form')) continue;
        const rawLabel = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.textContent]
          .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        if (!rawLabel || rawLabel.length > 64) continue;
        if (forbidden.test(rawLabel) || looksLikePatientLabel(rawLabel)) continue;
        const role = (el.getAttribute('role') || (el.tagName === 'A' ? 'link' : 'button')).toLowerCase();
        addSafeEl(el, { role, label: rawLabel, region: 'sidebar', kind: 'nav', rect: clipRect(r) });
      }

      // Priority 6: Remaining standard safe controls (header, toolbars, generic safe buttons)
      const safeSelectors = [
        'nav a', 'nav button', 'nav li',
        'aside a', 'aside button', 'aside li',
        '[role="navigation"] a', '[role="navigation"] button',
        'header button', '.toolbar button',
        'button[aria-label]', 'button[title]', 'a[role="button"]'
      ];

      for (const el of document.querySelectorAll(safeSelectors.join(','))) {
        if (safeElements.length >= maxSafeElements) break;
        if (seenEls.has(el) || !isVisible(el) || !isEnabled(el)) continue;
        // Skip nested duplicate if a child link/button inside this li will be matched
        if (el.tagName === 'LI' && el.querySelector('a, button')) continue;
        // Never allow clicking inside patient data rows, calendar events, forms, or dialog bodies
        if (el.closest('table tbody, [role="gridcell"], .fc-timegrid-event, .fc-daygrid-event, .case-event, .fc-event, form, .case-details-div')) continue;
        const inDialogFooter = Boolean(el.closest('.modal-footer, .p-dialog-footer, .modal-header, .p-dialog-header'));
        if (el.closest('[role="dialog"] .modal-body, .p-dialog-content, .mat-dialog-content') && !inDialogFooter) continue;

        const rawLabel = [
          el.getAttribute('aria-label'),
          el.getAttribute('title'),
          el.innerText,
          el.textContent
        ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

        if (!rawLabel || rawLabel.length > 90) continue;
        if (forbidden.test(rawLabel)) continue;
        if (looksLikePatientLabel(rawLabel)) continue;

        const clipped = clipRect(el.getBoundingClientRect());
        if (!clipped) continue;

        const role = (el.getAttribute('role') || (el.tagName === 'A' ? 'link' : 'button')).toLowerCase();
        const region = el.closest('[role="dialog"], .modal, .p-dialog')
          ? 'modal'
          : el.closest('aside, nav, [role="navigation"], .sidebar, .side-nav, .left-menu')
            ? 'sidebar'
            : el.closest('header')
              ? 'header'
              : el.closest('.toolbar, .fc-toolbar, .p-paginator, .pagination, #crDatePicker')
                ? 'toolbar'
                : 'main';

        addSafeEl(el, { role, label: rawLabel, region, kind: 'control', rect: clipped });
      }

      return {
        ok: true,
        viewport: { width: vw, height: vh, dpr: window.devicePixelRatio || 1 },
        routePath,
        activeHeading,
        activeTabs,
        openModals,
        tableSummaries,
        scheduleGridSummary,
        safeElements,
        phiMaskRects
      };
    },
    args: [SHA_MAX_SAFE_ELEMENTS, SHA_FORBIDDEN_CLICK_PATTERN.source]
  });

  return res?.result || { ok: false, error: 'DOM_SCAN_FAILED' };
}

async function shaRedactScreenshotDataUrl(dataUrl, scan) {
  // Fail-closed: never emit an unredacted screenshot if any precondition fails.
  if (
    !dataUrl ||
    typeof dataUrl !== 'string' ||
    !scan?.ok ||
    !scan.viewport?.width ||
    !scan.viewport?.height ||
    !Array.isArray(scan.phiMaskRects) ||
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    return null;
  }

  let bitmap = null;
  try {
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    bitmap = await createImageBitmap(blob);

    const outW = Math.min(1024, Math.max(1, bitmap.width));
    const scale = outW / Math.max(1, bitmap.width);
    const outH = Math.max(1, Math.round(bitmap.height * scale));
    const sx = outW / Math.max(1, scan.viewport.width);
    const sy = outH / Math.max(1, scan.viewport.height);

    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(bitmap, 0, 0, outW, outH);

    // 1. Paint solid opaque slate #0f172a masks over ALL PHI / data-bearing regions (+4px padding)
    for (const r of scan.phiMaskRects) {
      const x = Math.max(0, Math.floor(r.x * sx) - 4);
      const y = Math.max(0, Math.floor(r.y * sy) - 4);
      const w = Math.min(outW - x, Math.ceil(r.w * sx) + 8);
      const h = Math.min(outH - y, Math.ceil(r.h * sy) + 8);
      if (w <= 0 || h <= 0) continue;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x, y, w, h);
      if (w >= 90 && h >= 26) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('PHI REDACTED', x + w / 2, y + h / 2);
      }
    }

    // 2. Draw crisp numbered teal #0d9488 bounding boxes & badges on allowlisted safe read-only controls
    const safeEls = Array.isArray(scan.safeElements) ? scan.safeElements : [];
    for (const el of safeEls) {
      const r = el.rect;
      if (!r) continue;
      const x = Math.max(0, Math.floor(r.x * sx));
      const y = Math.max(0, Math.floor(r.y * sy));
      const w = Math.min(outW - x, Math.ceil(r.w * sx));
      const h = Math.min(outH - y, Math.ceil(r.h * sy));
      if (w <= 0 || h <= 0) continue;

      ctx.strokeStyle = '#0d9488';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);

      const badgeText = String(el.refId);
      const bw = Math.max(18, badgeText.length * 8 + 8);
      const bh = 16;
      const bx = x;
      const by = y >= bh ? y - bh : y;
      ctx.fillStyle = '#0d9488';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + bw / 2, by + bh / 2);
    }

    let outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.62 });
    let bytes = new Uint8Array(await outBlob.arrayBuffer());
    let b64 = shaBytesToBase64(bytes);

    if (b64.length > SHA_MAX_VISION_B64_CHARS) {
      outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.42 });
      bytes = new Uint8Array(await outBlob.arrayBuffer());
      b64 = shaBytesToBase64(bytes);
    }
    if (b64.length > SHA_MAX_VISION_B64_CHARS) {
      return null;
    }

    return {
      mimeType: 'image/jpeg',
      data: b64,
      width: outW,
      height: outH,
      redactedBoxCount: scan.phiMaskRects.length
    };
  } catch {
    return null;
  } finally {
    try {
      bitmap?.close?.();
    } catch {
      // ignore
    }
  }
}

async function shaExtractOpenCaseDetails(tabId) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const visible = (e) => {
        try { return !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; } catch { return false; }
      };
      const clean = (v) => String(v ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
      const icons = [...document.querySelectorAll('i#iconFacesheet')].filter(visible);
      let root = null;
      let raw = '';
      for (const icon of icons) {
        let node = icon.closest('li') || icon;
        for (let i = 0; i < 18 && node && node !== document.body; i++, node = node.parentElement) {
          const t = String(node.innerText || '').replace(/\u00a0/g, ' ');
          if (!/Case Details/i.test(t) || !/Patient Name/i.test(t)) continue;
          root = node;
          raw = t;
          break;
        }
        if (root) break;
      }
      if (!root) return { ok: false };
      const lines = raw.split(/\r?\n/).map(clean).filter(Boolean);
      const labels = ['Patient Name', 'MRN', 'Physician', 'Ref. Physician', 'Ref Physician', 'Anes. Type', 'Anes Type', 'Procedure', 'CPT', 'CPT Code', 'CPT Codes', 'Procedure Code', 'Procedure Codes', 'Diagnosis', 'Pre-Op Diagnosis', 'Pre-Op Dx', 'Preop Diagnosis', 'Preop Dx', 'ICD-10', 'ICD10', 'ICD-10 Code', 'ICD-10 Codes', 'Start Time', 'Actual Start', 'Actual Start Time', 'Actual End', 'Actual End Time', 'Wheels In', 'Wheels Out', 'OR Time In', 'OR Time Out', 'OR In', 'OR Out', 'Turnover', 'Turnover Time', 'Duration', 'Deposit', 'OR', 'Room', 'Location', 'Insurance', 'Primary Ins.', 'Primary Insurance', 'Payer', 'Status'];
      const isLabel = (x) => labels.some((l) => new RegExp('^' + l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?$', 'i').test(x));
      const valueAfter = (names) => {
        for (const name of names) {
          const re = new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?\\s*(.*)$', 'i');
          for (let i = 0; i < lines.length; i++) {
            const m = lines[i].match(re);
            if (!m) continue;
            if (clean(m[1])) return clean(m[1]);
            for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
              if (isLabel(lines[j])) break;
              if (clean(lines[j])) return clean(lines[j]);
            }
          }
        }
        return '';
      };
      const durationRaw = valueAfter(['Duration']);
      const parseDurationMins = (val) => {
        const s = clean(val || '');
        if (!s) return null;
        const hm = s.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?![a-z])(?:\s*(?:,|and)?\s*(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?![a-z]))?/i);
        if (hm) return Math.round(Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0));
        const cm = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
        if (cm) return Math.round(Number(cm[1]) * 60 + Number(cm[2]) + Number(cm[3] || 0) / 60);
        const dm = s.match(/(\d+(?:\.\d+)?)\s*(?:Minutes?|Mins?|Min|m)(?![a-z])/i);
        return dm ? Math.round(Number(dm[1])) : null;
      };
      const durationMinutes = parseDurationMins(durationRaw);
      const orTimeBooked = durationMinutes == null
        ? ''
        : durationMinutes % 60 === 0
          ? `${durationMinutes / 60}HRS`
          : durationMinutes < 60
            ? `${durationMinutes}MINS`
            : `${Math.floor(durationMinutes / 60)}HR ${durationMinutes % 60}MINS`;
      const mrn = valueAfter(['MRN']).match(/\d{2,12}/)?.[0] || '';
      const procedure = valueAfter(['Procedure']);
      const cptRaw = valueAfter(['CPT Codes', 'CPT Code', 'CPT', 'Procedure Codes', 'Procedure Code']);
      const cptSet = new Set();
      for (const m of cptRaw.matchAll(/\b(\d{4}[0-9A-Za-z])\b/g)) cptSet.add(m[1].toUpperCase());
      for (const m of raw.matchAll(/\b(?:CPT(?:\s*Codes?)?|Procedure\s*Codes?)\s*[:#]?\s*([0-9A-Za-z]{5})\b/gi)) cptSet.add(m[1].toUpperCase());
      if (!cptSet.size && procedure) {
        for (const m of procedure.matchAll(/(?:^|[\s(\[-])(\d{5})(?=$|[\s)\],;:-])/g)) cptSet.add(m[1]);
      }
      const preOpDiagnosis = valueAfter(['Pre-Op Diagnosis', 'Pre-Op Dx', 'Preop Diagnosis', 'Preop Dx', 'ICD-10 Codes', 'ICD-10 Code', 'ICD-10', 'ICD10', 'Diagnosis']);
      const wheelsIn = valueAfter(['Wheels In', 'OR Time In', 'OR In']);
      const wheelsOut = valueAfter(['Wheels Out', 'OR Time Out', 'OR Out']);
      const actualStartTime = valueAfter(['Actual Start Time', 'Actual Start']) || wheelsIn;
      const actualEndTime = valueAfter(['Actual End Time', 'Actual End']) || wheelsOut;
      const turnoverTime = valueAfter(['Turnover Time', 'Turnover']);
      return {
        ok: true,
        facesheetAvailable: true,
        details: {
          patientName: valueAfter(['Patient Name']),
          mrn,
          physician: valueAfter(['Physician']),
          refPhysician: valueAfter(['Ref. Physician', 'Ref Physician']),
          anesthesia: valueAfter(['Anes. Type', 'Anes Type']),
          procedure,
          cptCodes: [...cptSet],
          preOpDiagnosis,
          startTime: valueAfter(['Start Time']),
          actualStartTime,
          actualEndTime,
          wheelsIn,
          wheelsOut,
          turnoverTime,
          durationRaw,
          durationMinutes,
          orTimeBooked,
          deposit: valueAfter(['Deposit']),
          orRoom: valueAfter(['OR', 'Room', 'Location']),
          primaryInsurance: valueAfter(['Primary Insurance', 'Primary Ins.', 'Insurance', 'Payer']),
          caseStatus: valueAfter(['Status'])
        }
      };
    }
  });
  return res?.result || { ok: false };
}

async function shaBuildVisualExtraction(tabId, binding, dateIso) {
  const extractionWarnings = [];
  // 1. Open Case Details popup (highest detail when user or SHA clicked a surgery card)
  try {
    const cd = await shaExtractOpenCaseDetails(tabId);
    if (cd?.ok && cd.details) {
      const d = cd.details;
      const rawPayload = {
        source: 'sis_unified_v6_5_visual_case_details',
        extractedAt: new Date().toISOString(),
        facility: binding?.facility || null,
        facilityId: binding?.facilityId || null,
        origin: binding?.origin || null,
        ...(dateIso ? { dateRange: { startDate: dateIso, endDate: dateIso } } : {}),
        ...(extractionWarnings.length ? { extractionWarnings } : {}),
        cases: [{
          date: dateIso || '',
          orRoom: d.orRoom || '',
          startTime: d.startTime || null,
          actualStartTime: d.actualStartTime || null,
          actualEndTime: d.actualEndTime || null,
          wheelsIn: d.wheelsIn || null,
          wheelsOut: d.wheelsOut || null,
          turnoverTime: d.turnoverTime || null,
          durationMinutes: d.durationMinutes ?? null,
          orTimeBooked: d.orTimeBooked || '',
          mrn: d.mrn || '',
          patientName: d.patientName || '',
          surgeonName: d.physician || '',
          refPhysician: d.refPhysician || '',
          procedureName: d.procedure || '',
          cptCodes: Array.isArray(d.cptCodes) ? d.cptCodes : [],
          preOpDiagnosis: d.preOpDiagnosis || '',
          anesthesia: d.anesthesia || '',
          primaryInsurance: d.primaryInsurance || '',
          deposit: d.deposit || '',
          status: d.caseStatus || 'Scheduled'
        }]
      };
      // Strictly Zero-PHI operational summary (NO patientName, NO mrn)
      const extractedCaseSummary = {
        date: dateIso || null,
        orRoom: d.orRoom || '',
        startTime: d.startTime || null,
        actualStartTime: d.actualStartTime || null,
        actualEndTime: d.actualEndTime || null,
        wheelsIn: d.wheelsIn || null,
        wheelsOut: d.wheelsOut || null,
        turnoverTime: d.turnoverTime || null,
        durationMinutes: d.durationMinutes ?? null,
        orTimeBooked: d.orTimeBooked || '',
        surgeon: d.physician || '',
        refPhysician: d.refPhysician || '',
        procedure: d.procedure || '',
        cptCodes: Array.isArray(d.cptCodes) ? d.cptCodes : [],
        hasDiagnosis: Boolean(d.preOpDiagnosis),
        anesthesia: d.anesthesia || '',
        primaryInsurance: d.primaryInsurance || '',
        deposit: d.deposit || '',
        caseStatus: d.caseStatus || 'Scheduled',
        hasPatientName: Boolean(d.patientName),
        hasMrn: Boolean(d.mrn),
        facesheetAvailable: Boolean(cd.facesheetAvailable)
      };
      return { kind: 'case_details', rowCount: 1, rawPayload, extractedCaseSummary, ...(extractionWarnings.length ? { extractionWarnings } : {}) };
    }
  } catch (err) {
    extractionWarnings.push({ stage: 'case_details', error: String(err?.message || err).slice(0, 240) });
  }

  // 1b. Block Schedule FullCalendar grid (Zero-PHI: surgeon names, rooms, start/end times only)
  try {
    const blkProbe = await shaProbeBlockSchedule(tabId, dateIso);
    if (blkProbe?.isBlockSchedulePage) {
      const targetDate = blkProbe.dateIso || dateIso || null;
      const blocks = Array.isArray(blkProbe.blocks) ? blkProbe.blocks : [];
      return {
        kind: 'block_schedule',
        rowCount: blocks.length,
        ...(extractionWarnings.length ? { extractionWarnings } : {}),
        rawPayload: {
          source: 'sis_unified_v6_5_block_schedule',
          detectedTracker: 'BLOCK_SCHEDULE',
          extractedAt: new Date().toISOString(),
          facility: binding?.facility || null,
          facilityId: binding?.facilityId || null,
          origin: binding?.origin || null,
          ...(targetDate ? { dateRange: { startDate: targetDate, endDate: targetDate } } : {}),
          ...(extractionWarnings.length ? { extractionWarnings } : {}),
          blocks
        },
        extractedCaseSummary: null
      };
    }
  } catch (err) {
    extractionWarnings.push({ stage: 'block_schedule', error: String(err?.message || err).slice(0, 240) });
  }

  // 2. Visible Schedule Grid
  if (dateIso && typeof bookingGridProbe === 'function') {
    try {
      const probe = await bookingGridProbe(tabId);
      const parsedRows = shaParseGridRows(dateIso, probe?.rows);
      if (parsedRows.length > 0) {
        const rawPayload = {
          source: 'sis_unified_v6_5_visual_schedule_grid',
          extractionMode: 'PARTIAL_GRID_ONLY',
          extractedAt: new Date().toISOString(),
          facility: binding?.facility || null,
          facilityId: binding?.facilityId || null,
          origin: binding?.origin || null,
          dateRange: { startDate: dateIso, endDate: dateIso },
          ...(extractionWarnings.length ? { extractionWarnings } : {}),
          cases: parsedRows.map((c) => ({
            date: c.date,
            orRoom: c.orRoom || '',
            startTime: c.startTime || null,
            endTime: c.endTime || null,
            durationMinutes: c.durationMinutes ?? null,
            mrn: c.mrn || '',
            patientName: c.patientName || '',
            surgeonName: c.surgeonName || '',
            procedureName: c.procedureName || '',
            status: c.status || 'Scheduled',
            appointmentId: c.appointmentId || null,
            title: c.title || ''
          })),
          rawTables: [{
            headers: ['date', 'or_room', 'start_time', 'duration_minutes', 'mrn', 'patient_name', 'surgeon', 'procedure', 'status', 'appointment_id'],
            rows: parsedRows.map((c) => [
              c.date, c.orRoom || '', c.startTime || '', c.durationMinutes ?? '',
              c.mrn || '', c.patientName || '', c.surgeonName || '', c.procedureName || '',
              c.status || 'Scheduled', c.appointmentId || ''
            ])
          }]
        };
        return { kind: 'schedule_grid', rowCount: parsedRows.length, rawPayload, extractedCaseSummary: null, ...(extractionWarnings.length ? { extractionWarnings } : {}) };
      }
    } catch (err) {
      extractionWarnings.push({ stage: 'schedule_grid', error: String(err?.message || err).slice(0, 240) });
    }
  }

  // 3. Visible Tracker / Multi-Table View (e.g., Inventory: Implants, Supplies, Medications)
  try {
    const tbl = await shaExtractTrackerTables(tabId);
    const allTables = Array.isArray(tbl?.allTables) && tbl.allTables.length > 0
      ? tbl.allTables
      : (tbl?.headers?.length && tbl?.rows?.length ? [{ title: '', headers: tbl.headers, rows: tbl.rows }] : []);
    if (allTables.length > 0) {
      const totalRows = allTables.reduce((acc, t) => acc + t.rows.length, 0);
      return {
        kind: allTables.length > 1 ? 'multi_table' : 'tracker_table',
        rowCount: totalRows,
        ...(extractionWarnings.length ? { extractionWarnings } : {}),
        rawPayload: {
          source: 'sis_unified_v6_5_visual_extract',
          extractedAt: new Date().toISOString(),
          facility: binding?.facility || null,
          facilityId: binding?.facilityId || null,
          origin: binding?.origin || null,
          ...(extractionWarnings.length ? { extractionWarnings } : {}),
          rawTables: allTables.map((t) => ({ title: t.title || '', headers: t.headers, rows: t.rows }))
        },
        extractedCaseSummary: null
      };
    }
  } catch (err) {
    extractionWarnings.push({ stage: 'tracker_table', error: String(err?.message || err).slice(0, 240) });
  }

  return extractionWarnings.length ? { kind: null, rowCount: 0, rawPayload: null, extractedCaseSummary: null, extractionWarnings } : null;
}

async function shaHandleInspectSisVisual(payload) {
  const includeScreenshot = payload?.includeScreenshot !== false;
  const extractVisibleData = payload?.extractVisibleData === true;

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(false);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { reason: resolved.reason || null },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    return {
      ok: false,
      authRequired: true,
      data: { reason: gate.reason },
      error: gate.message
    };
  }

  await unifiedVerify(tabId);

  let scan = null;
  let redactedImage = null;
  let prevActiveTabId = null;
  const windowId = resolved.tab.windowId;

  if (includeScreenshot && windowId) {
    try {
      const [activeTab] = await chrome.tabs.query({ windowId, active: true });
      if (activeTab?.id && activeTab.id !== tabId) {
        prevActiveTabId = activeTab.id;
        await chrome.tabs.update(tabId, { active: true });
        await pauseFor(450);
      }
      scan = await shaScanZeroPhiDom(tabId);
      if (scan?.ok && scan.scheduleGridSummary && scan.scheduleGridSummary.surgeryCardCount === 0) {
        await pauseFor(450);
        scan = await shaScanZeroPhiDom(tabId);
      }
      if (scan?.ok) {
        const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 75 });
        redactedImage = await shaRedactScreenshotDataUrl(dataUrl, scan);
      }
    } catch {
      redactedImage = null;
    } finally {
      if (prevActiveTabId) {
        await chrome.tabs.update(prevActiveTabId, { active: true }).catch(() => {});
      }
    }
  }

  if (!scan?.ok) {
    scan = await shaScanZeroPhiDom(tabId);
  }
  if (!scan?.ok) {
    return { ok: false, error: scan?.error || 'Could not inspect SIS screen DOM.' };
  }

  let dateIso = null;
  try {
    const g = await gridDate(tabId);
    dateIso = g?.iso || null;
  } catch {
    dateIso = null;
  }

  const refs = {};
  for (const el of scan.safeElements || []) {
    refs[String(el.refId)] = {
      label: el.label,
      role: el.role,
      region: el.region,
      kind: el.kind || 'control',
      ...(el.cardIndex !== undefined ? { cardIndex: el.cardIndex } : {}),
      ...(el.elementId ? { elementId: el.elementId } : {})
    };
  }
  await chrome.storage.session.set({
    shaVisualRefMap: {
      tabId,
      origin: resolved.binding.origin,
      routePath: scan.routePath,
      createdAt: Date.now(),
      refs
    }
  });

  const extraction = extractVisibleData
    ? await shaBuildVisualExtraction(tabId, resolved.binding, dateIso)
    : null;

  return {
    ok: true,
    data: {
      routePath: scan.routePath,
      activeHeading: scan.activeHeading,
      dateIso,
      activeTabs: scan.activeTabs || [],
      openModals: scan.openModals || [],
      tableSummaries: scan.tableSummaries || [],
      scheduleGridSummary: scan.scheduleGridSummary ? { ...scan.scheduleGridSummary, dateIso } : null,
      extractedCaseSummary: extraction?.extractedCaseSummary || null,
      extractionKind: extraction?.kind || null,
      safeElements: (scan.safeElements || []).map(({ refId, role, label, region, kind }) => ({ refId, role, label, region, kind: kind || 'control' })),
      redactedImage,
      ...(extraction?.extractionWarnings?.length ? { extractionWarnings: extraction.extractionWarnings } : {}),
      ...(extraction?.rawPayload ? { rawPayload: extraction.rawPayload, rowCount: extraction.rowCount } : {})
    }
  };
}

async function shaHandleClickSisElement(payload) {
  const refId = Number(payload?.refId);
  if (!Number.isInteger(refId) || refId < 1 || refId > SHA_MAX_SAFE_ELEMENTS) {
    return { ok: false, error: `refId must be an integer between 1 and ${SHA_MAX_SAFE_ELEMENTS}.` };
  }
  const labelHint = String(payload?.labelHint || '').trim();
  if (labelHint && SHA_FORBIDDEN_CLICK_PATTERN.test(labelHint)) {
    return {
      ok: false,
      error: `Blocked by read-only policy: refusing to click "${labelHint.slice(0, 40)}".`
    };
  }
  const explicitExtract = typeof payload?.extractAfterClick === 'boolean' ? payload.extractAfterClick : undefined;

  const busyReason = await shaCheckLegacyBusy();
  if (busyReason) return { ok: false, error: busyReason };

  const resolved = await resolveBoundSisTab(false);
  if (!resolved.ok) {
    return {
      ok: false,
      authRequired: Boolean(resolved.authRequired),
      data: { reason: resolved.reason || null },
      error: resolved.error
    };
  }

  const tabId = resolved.tab.id;
  const gate = await detectSisAuthGate(tabId, resolved.binding.origin);
  if (gate.gated) {
    return {
      ok: false,
      authRequired: true,
      data: { reason: gate.reason },
      error: gate.message
    };
  }

  await unifiedVerify(tabId);

  const stored = await chrome.storage.session.get('shaVisualRefMap');
  const refMap = stored?.shaVisualRefMap;
  if (!refMap || refMap.tabId !== tabId || (Date.now() - Number(refMap.createdAt || 0)) > SHA_VISUAL_REF_TTL_MS) {
    return {
      ok: false,
      error: 'Visual element map expired or missing. Call inspect_sis_screen_visual first.'
    };
  }
  const refMeta = refMap.refs?.[String(refId)];
  if (!refMeta) {
    return {
      ok: false,
      error: `Element ref [${refId}] is not in the active safe read-only map. Call inspect_sis_screen_visual again.`
    };
  }

  let prevActiveTabId = null;
  const windowId = resolved.tab.windowId;
  try {
    if (windowId) {
      const [activeTab] = await chrome.tabs.query({ windowId, active: true }).catch(() => []);
      if (activeTab?.id && activeTab.id !== tabId) {
        prevActiveTabId = activeTab.id;
        await chrome.tabs.update(tabId, { active: true }).catch(() => {});
        await pauseFor(400);
      }
    }

    const [clickExec] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (targetRef, meta, forbiddenSource) => {
        const forbidden = new RegExp(forbiddenSource, 'i');
        const norm = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        const isRendered = (node) => {
          try {
            if (!node) return false;
            const r = node.getBoundingClientRect();
            const cs = getComputedStyle(node);
            return r.width >= 2 && r.height >= 2 && cs.visibility !== 'hidden' && cs.display !== 'none';
          } catch {
            return false;
          }
        };

        let el = document.querySelector(`[data-asc-ref="${targetRef}"]`);
        const kind = meta?.kind || el?.getAttribute('data-asc-kind') || 'control';

        // Semantic re-resolution if Angular/FullCalendar re-rendered and wiped data-asc-ref
        if (!el) {
          if (kind === 'surgery_card' && Number.isInteger(meta?.cardIndex)) {
            let cards = [...document.querySelectorAll('.fc-timegrid-event.case-event')].filter((e) => isRendered(e) && !e.classList.contains('block-event') && !e.closest('.block-event'));
            if (!cards.length) cards = [...document.querySelectorAll('.fc-timegrid-event:not(.block-event), .case-event:not(.block-event)')].filter((e) => isRendered(e) && !e.classList.contains('block-event') && !e.closest('.block-event'));
            el = cards[meta.cardIndex] || null;
          } else if (kind === 'date_nav' && (meta?.elementId === '#crIconLeft' || meta?.elementId === '#crIconAddDay')) {
            el = document.querySelector(meta.elementId);
          } else if (kind === 'facesheet_open') {
            const icon = [...document.querySelectorAll('i#iconFacesheet')].find(isRendered);
            el = icon ? (icon.closest('label') || icon) : null;
          } else if (kind === 'nav' && meta?.label) {
            const wanted = norm(meta.label);
            const nodes = [...document.querySelectorAll('sis-desktop-sidebar div.desktop-nav-button, sis-desktop-sidebar .desktop-nav-button, .desktop-nav-button, .submenu-item, a, button, li, [role="menuitem"]')];
            for (const n of nodes) {
              if (!isRendered(n)) continue;
              const r = n.getBoundingClientRect();
              if (r.left >= 360 || n.closest('table, [role="grid"], [role="dialog"], .modal, .fc-timegrid-event, .case-event, form')) continue;
              const txt = norm([n.getAttribute('aria-label'), n.getAttribute('title'), n.innerText, n.textContent].filter(Boolean).join(' '));
              if (!txt || forbidden.test(txt)) continue;
              if (txt === wanted || txt.startsWith(wanted)) { el = n; break; }
            }
          } else if (meta?.label) {
            const wanted = norm(meta.label);
            const nodes = [...document.querySelectorAll('[role="tab"], .nav-tabs a, .nav-tabs button, .p-paginator button, .pagination button, button, a')];
            for (const n of nodes) {
              if (!isRendered(n) || n.closest('table tbody, [role="gridcell"], .fc-timegrid-event, .case-event, form, .case-details-div')) continue;
              const txt = norm([n.getAttribute('aria-label'), n.getAttribute('title'), n.innerText, n.textContent].filter(Boolean).join(' '));
              if (!txt || forbidden.test(txt)) continue;
              if (txt === wanted) { el = n; break; }
            }
          }
        }

        if (!el) return { ok: false, error: 'ELEMENT_NOT_FOUND' };
        if (!isRendered(el)) return { ok: false, error: 'ELEMENT_NOT_VISIBLE' };
        if (el.disabled || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
          return { ok: false, error: 'ELEMENT_DISABLED' };
        }
        if (kind === 'surgery_card') {
          if (!el.matches('.fc-timegrid-event, .case-event')) {
            return { ok: false, error: 'SURGERY_CARD_MISMATCH' };
          }
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          el.click();
          return { ok: true, clickedLabel: meta?.label || 'Surgery Card', kind };
        }
        if (kind === 'facesheet_open') {
          if (!el.matches('#iconFacesheet') && !el.querySelector('#iconFacesheet')) {
            return { ok: false, error: 'FACESHEET_TARGET_MISMATCH' };
          }
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          el.click();
          return { ok: true, clickedLabel: 'Open Facesheet (Read-Only)', kind };
        }
        if (kind === 'date_nav') {
          if (!el.matches('#crIconLeft, #crIconAddDay')) {
            return { ok: false, error: 'DATE_NAV_MISMATCH' };
          }
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          el.click();
          return { ok: true, clickedLabel: el.id === 'crIconLeft' ? 'Previous Day (<)' : 'Next Day (>)', kind };
        }
        if (el.closest('table tbody, [role="gridcell"], .fc-timegrid-event, .fc-daygrid-event, .case-event, .fc-event, form, .case-details-div')) {
          return { ok: false, error: 'ELEMENT_IN_PHI_OR_FORM_REGION' };
        }
        const liveText = [
          el.getAttribute('aria-label'),
          el.getAttribute('title'),
          el.innerText,
          el.textContent
        ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        if (!liveText || forbidden.test(liveText)) {
          return { ok: false, error: 'BLOCKED_FORBIDDEN_ACTION' };
        }
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        el.click();
        return { ok: true, clickedLabel: liveText.slice(0, 64), kind };
      },
      args: [refId, refMeta, SHA_FORBIDDEN_CLICK_PATTERN.source]
    });

    const clickRes = clickExec?.result;
    if (!clickRes?.ok) {
      return { ok: false, error: `Could not safely click [${refId}]: ${clickRes?.error || 'UNKNOWN'}` };
    }

    if (refMeta.kind === 'surgery_card') {
      // Wait up to 1.2s for Case Details popup (#iconFacesheet); retry with bubbling MouseEvent if needed.
      await pauseFor(400);
      const [probe] = await chrome.scripting.executeScript({
        target: { tabId },
        func: (cardIndex) => {
          const hasFacesheet = [...document.querySelectorAll('i#iconFacesheet')].some((e) => e.getClientRects().length > 0);
          if (hasFacesheet) return true;
          if (Number.isInteger(cardIndex)) {
            let cards = [...document.querySelectorAll('.fc-timegrid-event.case-event')].filter((e) => e.getClientRects().length > 0 && !e.classList.contains('block-event') && !e.closest('.block-event'));
            if (!cards.length) cards = [...document.querySelectorAll('.fc-timegrid-event:not(.block-event), .case-event:not(.block-event)')].filter((e) => e.getClientRects().length > 0 && !e.classList.contains('block-event') && !e.closest('.block-event'));
            const target = cards[cardIndex];
            if (target) {
              target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            }
          }
          return false;
        },
        args: [refMeta.cardIndex]
      }).catch(() => []);
      if (!probe?.result) {
        await pauseFor(800);
      }
    } else {
      await pauseFor(900);
    }

    const postGate = await detectSisAuthGate(tabId, resolved.binding.origin);
    if (postGate.gated) {
      return {
        ok: false,
        authRequired: true,
        data: { clickedRefId: refId, reason: postGate.reason },
        error: postGate.message
      };
    }

    const afterScan = await shaScanZeroPhiDom(tabId);
    let dateIso = null;
    try {
      const g = await gridDate(tabId);
      dateIso = g?.iso || null;
    } catch {
      dateIso = null;
    }

    if (afterScan?.ok) {
      const newRefs = {};
      for (const el of afterScan.safeElements || []) {
        newRefs[String(el.refId)] = {
          label: el.label,
          role: el.role,
          region: el.region,
          kind: el.kind || 'control',
          ...(el.cardIndex !== undefined ? { cardIndex: el.cardIndex } : {}),
          ...(el.elementId ? { elementId: el.elementId } : {})
        };
      }
      await chrome.storage.session.set({
        shaVisualRefMap: {
          tabId,
          origin: resolved.binding.origin,
          routePath: afterScan.routePath,
          createdAt: Date.now(),
          refs: newRefs
        }
      });
    }

    const shouldExtract = explicitExtract !== false && (
      explicitExtract === true ||
      refMeta.kind === 'surgery_card' ||
      refMeta.kind === 'date_nav' ||
      /schedule\s*grid/i.test(refMeta.label || '')
    );
    const extraction = shouldExtract
      ? await shaBuildVisualExtraction(tabId, resolved.binding, dateIso)
      : null;

    const clickedLabel = refMeta.label || clickRes.clickedLabel || `Ref ${refId}`;
    return {
      ok: true,
      data: {
        clickedRefId: refId,
        clickedLabel,
        extractionKind: extraction?.kind || null,
        afterSnapshot: afterScan?.ok
          ? {
            routePath: afterScan.routePath,
            activeHeading: afterScan.activeHeading,
            dateIso,
            activeTabs: afterScan.activeTabs || [],
            openModals: afterScan.openModals || [],
            tableSummaries: afterScan.tableSummaries || [],
            scheduleGridSummary: afterScan.scheduleGridSummary ? { ...afterScan.scheduleGridSummary, dateIso } : null,
            extractedCaseSummary: extraction?.extractedCaseSummary || null,
            safeElements: (afterScan.safeElements || []).map(({ refId: r, role, label, region, kind }) => ({ refId: r, role, label, region, kind: kind || 'control' }))
          }
          : null,
        ...(extraction?.extractionWarnings?.length ? { extractionWarnings: extraction.extractionWarnings } : {}),
        ...(extraction?.rawPayload ? { rawPayload: extraction.rawPayload, rowCount: extraction.rowCount } : {})
      }
    };
  } finally {
    if (prevActiveTabId) {
      await chrome.tabs.update(prevActiveTabId, { active: true }).catch(() => {});
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.shaBridgeAction) return false;
  if (sender?.id !== chrome.runtime.id) return false;
  const senderUrl = sender?.tab?.url || sender?.url || '';
  if (!senderUrl.startsWith(chrome.runtime.getURL('')) && !shaIsAllowedAscOrigin(senderUrl)) {
    sendResponse({ ok: false, error: 'SENDER_ORIGIN_NOT_ALLOWED' });
    return false;
  }

  (async () => {
    switch (message.shaBridgeAction) {
      case 'PING':
        return await shaHandlePing(message.payload);
      case 'OPEN_SIS_DATE':
        return await shaHandleOpenDate(message.payload);
      case 'EXTRACT_DATE_GRID':
        return await shaHandleExtractDateGrid(message.payload);
      case 'CAPTURE_TRACKER':
        return await shaHandleCaptureTracker(message.payload);
      case 'EXTRACT_BLOCK_SCHEDULE':
        return await shaHandleExtractBlockSchedule(message.payload);
      case 'START_LEDGER_BATCH':
        return await shaHandleStartLedgerBatch(message.payload);
      case 'START_LEDGER_RANGE':
        return await shaHandleStartLedgerRange(message.payload);
      case 'GET_LEDGER_BATCH_STATUS':
        return await shaHandleGetLedgerBatchStatus();
      case 'STOP_LEDGER_BATCH':
        return await shaHandleStopLedgerBatch();
      case 'INSPECT_SIS_VISUAL':
        return await shaHandleInspectSisVisual(message.payload);
      case 'CLICK_SIS_ELEMENT':
        return await shaHandleClickSisElement(message.payload);
      case 'REINJECT_ASC_BRIDGE': {
        const res = await shaReinjectAscBridgeIntoOpenTabs();
        return { ok: true, data: { reconnectedTabs: res?.count || 0, version: '6.5.1' } };
      }
      default:
        return { ok: false, error: 'UNKNOWN_SHA_BRIDGE_ACTION' };
    }
  })()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));

  return true;
});

async function shaReinjectAscBridgeIntoOpenTabs() {
  let count = 0;
  try {
    const tabs = await chrome.tabs.query({
      url: [
        'http://localhost/*',
        'https://localhost/*',
        'http://127.0.0.1/*',
        'https://127.0.0.1/*',
        'https://asc-management.japnaazsoftware.com/*'
      ]
    });
    for (const t of tabs) {
      if (!Number.isInteger(t?.id)) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: t.id },
          files: ['asc_bridge.js']
        });
        count += 1;
      } catch {
        // skip tabs that reject injection
      }
    }
  } catch {
    // non-fatal best-effort reinjection
  }
  return { count };
}

chrome.runtime.onInstalled.addListener(() => {
  shaReinjectAscBridgeIntoOpenTabs().catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  shaReinjectAscBridgeIntoOpenTabs().catch(() => {});
});
