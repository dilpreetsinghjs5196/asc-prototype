# Assistant SHA — Direct SIS Date-Wise Check (Option 3: Chrome Extension Bridge + Local Playwright Agent)

## Overview
Option 3 enables **Assistant SHA** (both Text Chat and Live AI Voice) to open, inspect, and compare date-wise operational schedules from **SIS Complete (`https://*.siscomplete.cloud`)** against the active ASC facility dataset using two complementary execution paths:

1. **Option 1 — Unified Connector v6.5 Bidirectional Chrome Extension Bridge**
   - Directory: [`chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/`](chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/)
   - Reuses existing verified helpers already loaded in `unified-worker.js` via `ledger-worker.js` → `ledger-cloud.js`: `gridDate`, `alignGridDate`, `waitForVerifiedBookingGrid`, `bookingGridProbe`, `unifiedBinding`, `unifiedTarget`, `unifiedVerify`, `unifiedOrigin`.
   - Adds `asc_bridge.js` (content script on pinned ASC origins) and `sha-bridge-worker.js` (classic MV3 service worker handler).
   - Best for interactive checks in the user's already-authenticated Chrome profile.

2. **Option 2 — Local Playwright Chrome Agent Companion**
   - Directory: [`scripts/sis-chrome-agent/`](scripts/sis-chrome-agent/)
   - Uses a persistent local Google Chrome profile (`userDataDir`) so the administrator completes SIS login/MFA manually once.
   - Exposes a hardened localhost-only HTTP bridge (`127.0.0.1`) with bearer token authentication, strict `Origin` checking, 64 KB body limit, and a single-flight mutex.
   - Also supports unattended nightly/scheduled CLI extraction that seals payloads as `schema_version: "6.0-batch"` (`PARTIAL_UNCERTIFIED`) with SHA-256 digests.

3. **Fallback — Cloud-Staged Batches**
   - If neither the extension nor the local Playwright agent is reachable, `src/services/sisLiveAgentBridge.js` checks existing cloud-staged batches through `sisStagingService.js` (`fn_sis_list_staged_batches`).

---

## Architecture Flow

```text
Assistant SHA (Text Chat / Live AI Voice)
  │  calls one of 3 read/stage-only tools (gated by sis_integration RBAC)
  ▼
src/services/assistantControlRegistry.js
  │  open_sis_portal_for_date
  │  check_sis_date_data
  │  compare_sis_vs_asc_date
  ▼
src/services/sisLiveAgentBridge.js
  ├─ 1. Chrome Extension Bridge (postMessage -> asc_bridge.js -> sha-bridge-worker.js)
  ├─ 2. Local Playwright Chrome Agent (http://127.0.0.1:<port>, bearer token)
  └─ 3. Cloud-Staged Fallback (sisStagingService.listCloudStagedBatches)
  │
  ▼  Raw schedule payload (kept strictly local in browser / sessionStorage)
runAutoMatchOnStagedPayload()  ──▶  Human-in-the-Loop SIS Staging Preview UI
  │
  ▼  buildDeidentifiedSisDiffSummary()  (STRICT ALLOWLIST — ZERO PHI)
Assistant SHA receives counts & non-PHI operational totals only
```

---

## New Assistant SHA Tools (3 Tools — Total 12 Tools)

| Tool | Purpose | Mutates Canonical DB? | Max Date Span |
| :--- | :--- | :--- | :--- |
| `open_sis_portal_for_date` | Opens/focuses bound SIS Schedule Grid and aligns to target ISO date | No | 1 day |
| `check_sis_date_data` | Reads date-wise schedule data via Extension / Local Agent / Cloud fallback and returns a Zero-PHI summary | No (stages preview only if requested) | 7 days |
| `compare_sis_vs_asc_date` | Extracts SIS schedule, runs `runAutoMatchOnStagedPayload()` locally, stages for human review in `sis_integration`, and returns Zero-PHI diff counts | No (HITL review required) | 7 days |

All three tools:
- Require `canRoleSeeNavItem` / `checkTabRbac('sis_integration', userRole)`.
- Reject date ranges over `MAX_INTERACTIVE_SIS_DAYS = 7` and invalid calendar dates.
- Never auto-commit to `public.surgeries`.
- Log non-PHI audit events when `bridge.logSisAuditEvent` is connected.

---

## Zero-PHI Allowlist Projection

Because `deidentifyTextForAI()` does not detect arbitrary free-text patient names or bare MRNs, `buildDeidentifiedSisDiffSummary()` uses a **strict allowlist** instead of passing raw extracted rows to Gemini:

Allowed fields (`SAFE_DIFF_FIELDS`):
- Date bounds & transport: `startDate`, `endDate`, `dateCount`, `source`, `status`, `authRequired`, `message`
- Extracted counts: `totalExtracted`, `blocksCount`, `casesCount`, `preferenceCardsCount`, `billingCount`
- Match counts: `newCount`, `updateCount`, `matchedCount`, `conflictCount`, `cleanMatchCount`, `exceptionCount`, `highExceptionCount`
- Exception code counts: `byCode` (integer counts keyed by standardized code like `UNMAPPED_SURGEON`, `FIELD_CONFLICT`)
- Alignment summary integers: `alignmentSummary` (numeric counters only)
- Per-day non-PHI rollups: `days[]` with `{ date, kind, rowCount, reason }` (`reason` sanitized via `deidentifyTextForAI`)

Recursively forbidden keys (never sent to Gemini): `patientName`, `patient_name`, `firstName`, `lastName`, `mrn`, `dob`, `ssn`, `phone`, `email`, `address`, `rawText`, `rawHtml`, `rawTables`, `rows`, `title`, `appointment_id`, `cases`, `blocks`, `billingAndClearance`, `preferenceCards`, `details`.

---

## Security & HIPAA Guardrails

1. **No SIS Credential Storage / No Bypass**: Neither extension nor local agent stores SIS usernames/passwords, solves CAPTCHAs, or bypasses MFA/SSO. On detecting a password/MFA/CAPTCHA/login screen or off-origin redirect, automation stops immediately and returns `{ ok: false, authRequired: true }`.
2. **Pinned Origins Only**: Removed wildcard `https://*.vercel.app/*` from v1.0 `manifest.json` and `popup.js`; v6.5 `asc_bridge.js` uses pinned origins only (`http://localhost:*/*`, `http://127.0.0.1:*/*`, `https://asc-management.japnaazsoftware.com/*`).
3. **Sender & Window Validation**: Both `asc_bridge.js` files check `event.source === window && event.origin === window.location.origin` and `sender?.id === chrome.runtime.id`. `sha-bridge-worker.js` validates `sender.id` and sender origin before dispatching any action.
4. **Clipboard Minimization (v1.0)**: `chrome-extension/popup.js` no longer unconditionally copies PHI snapshots to the clipboard; clipboard is used only as a fallback when no ASC tab is open or direct delivery fails.
5. **Edge Function Origin Allowlist**: `supabase/functions/ingest-sis-staging/index.ts` restricts `chrome-extension://` origins via `ALLOWED_EXTENSION_IDS` env var (exact ID match, no wildcards) and never sends `Access-Control-Allow-Origin: *`.
6. **Localhost-Only Agent Config**: `setLocalAgentConfig()` rejects non-loopback URLs (`127.0.0.1` / `localhost` only).
7. **Session Staging Purge**: `sessionStorage.removeItem('asc_sis_staged_payload')` runs on logout and facility switch to prevent cross-session/cross-facility leakage.
8. **Human-in-the-Loop Only**: Assistant SHA cannot call commit RPCs or modify `public.surgeries`.

---

## Verification Matrix

- Unit & Integration Tests:
  - `node --test tests/sis-live-agent-bridge.test.js tests/assistant-app-control.test.js tests/sis-auto-match-pipeline.test.js tests/assistant-speech.test.js`
- Linting:
  - `npx eslint src/services/sisLiveAgentBridge.js src/services/assistantControlRegistry.js`
- Static Security Scans:
  - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py src/services`
  - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py scripts/sis-chrome-agent`
- Production Build:
  - `npm run build`
