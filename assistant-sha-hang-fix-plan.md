# Assistant SHA Hang / Stuck Root-Cause Audit & Fix Plan

Generated via 3-agent `/orchestrate` investigation on `2026-12-23`:
- **Agent 1:** `Chatbot.jsx` State Machine, Tool Loop & Speech Deadlock Auditor
- **Agent 2:** Gemini Text, TTS & Live Audio WebSocket Auditor
- **Agent 3:** SIS Bridge, Tools & Engine Hang Auditor

---

## Ranked Root Causes (Verified with Exact `file:line`)

### CRITICAL
1. **Dropped Live Tool Calls #5+ Cause Permanent Deadlock** (`src/lib/geminiLiveAudio.js:22,418`)
   - `functionCalls.slice(0, 4)` silently drops calls #5+ without sending a `functionResponse` for their `callId`, so Gemini Live waits forever.
2. **No Timeout on `onToolCall` / `handleControlToolCall` + Hard-Muted Mic + Boolean Race** (`src/components/Chatbot.jsx:205-312`, `src/lib/geminiLiveAudio.js:68,299,387-461`, `src/lib/gemini.js:353`, `src/services/assistantControlRegistry.js:1054`)
   - If any tool stalls, Text Chat stays stuck on spinner, Live Voice stays mic-muted on `"⚙️ Running tool..."`, and `activeCommandAck` stays stuck forever.
   - `toolCallInFlight` is a boolean (not a counter), so concurrent batches unlock the mic early and interleave responses.
   - `liveStatus` is never restored after a tool finishes (`Chatbot.jsx:210,310`, `geminiLiveAudio.js:444-446`).
3. **Missing Live Model Cooldown → Up to 250.5s (~4.2 min) Reconnect Storm** (`src/lib/geminiLiveAudio.js:23,26,345-355,541-557`, `src/components/Chatbot.jsx:1953-1968`)
   - No `failedLiveModelUntil` map, `LIVE_SETUP_TIMEOUT_MS = 15000` × 4 models × 4 attempts (3 reconnects).
4. **~54 KB Oversized Live `setup` Frame + 100% Duplicated Prompt Drops Actual Facility Data** (`src/components/Chatbot.jsx:352,1309-1377,1794-1842`)
   - `prepareContextData` puts ~16–21 KB of instructions BEFORE any facility data, so `rawContext.slice(0, 12000)` in Live Voice sends **100% duplicate instructions and ZERO live numbers**, triggering `Setup timeout for gemini-3.1-flash-live-preview`.
5. **32× Redundant Synchronous `buildLiveOrAndBlockUtilization` Per Single Question** (`src/services/assistantDomainQueryService.js:592-601,661-670`, `src/services/assistantOptimizationService.js:567-575,694-712,818`, `src/services/moduleAnalysis/analysisHelpers.js:287,298-300`)
   - Single `executive_dashboard` fallback triggers **32×** `buildLiveOrAndBlockUtilization`, **16×** `buildLiveManagementPnlAndCash`, **11×** RCM, **11×** DQ, plus **4×** `buildProactiveBriefing` on Live Voice startup — freezing the main UI thread.
6. **`speakMessage` `<audio>` Has No Watchdog + `stopSpeaking()` Orphans `onEnd` → Locks `liveBusyRef = true`** (`src/components/Chatbot.jsx:990-1055,2123,2178-2194`)
   - Clicking **Listen** during a voice turn or a stalled blob `<audio>` leaves `liveBusyRef.current = true` permanently (mute/language controls cannot recover).
7. **Untimeouted `db.getSettings()`, `refreshDatabaseContext` Outside `try/finally`, & Unbounded `supabase.rpc` / Audit Calls**
   - `src/lib/gemini.js:56-65,522`: `getSettingsAndKey()` hangs Live startup & TTS indefinitely if `db.getSettings()` stalls.
   - `src/components/Chatbot.jsx:2297-2301`: `refreshDatabaseContext()` runs before `try { ... } finally { setIsLoading(false); }`.
   - `src/components/Chatbot.jsx:429-609`: 20 parallel queries with no in-flight dedupe (`refreshInFlightRef`), `3000ms` race returning empty `fallbackBundle` missing Phase 3 keys.
   - `src/services/sisStagingService.js:24` & `src/services/assistantControlRegistry.js:1473..2229`: unbounded `supabase.rpc` & blocking `logSisAuditEvent`.

### HIGH
8. **`gemini.js` Cumulative Timeout (53s–99s+) & `recordAudit` Outside `try/catch`**
   - `src/lib/gemini.js:74,252,291,326-494`: `fetchWithTimeout` clears timer before `res.json()`, no overall turn deadline across 4 tool hops × 12s.
   - `src/services/assistantControlRegistry.js:2571`: `recordAudit` runs outside `try/catch` (circular/BigInt args reject unhandled).
   - `src/lib/geminiLiveAudio.js:209-222,274,291,363,447,500-526,583`: unguarded `socket.send` in `onopen`/`sendTextTurn`, silent `toolResponse` send errors, no `getUserMedia`/`resume` timeout, `source.start` not wrapped in `try/catch`, `onclose` doesn't reset tool lock.
   - `chrome-extension/.../sha-bridge-worker.js`: no `shaWithTimeout` or cancellation flag around `executeScript` / `captureVisibleTab` / `alignGridDate`.
   - `supabase/functions/gemini-proxy/index.ts:194-205`: no fetch timeout; hardcoded excluded `gemini-2.5-flash`.

---

## Minimal, Safe Fix Plan (4 Focused Steps)
1. **Fix `src/lib/geminiLiveAudio.js`:**
   - Send error `functionResponse` for any dropped overflow calls #5+.
   - Replace boolean `toolCallInFlight` with `activeToolCalls` counter + per-tool timeout (`withTimeout`) + restore `onStatus` in `finally` + reset state on `onclose`.
   - Add `failedLiveModelUntil` cooldown map + lower `LIVE_SETUP_TIMEOUT_MS` to `7000ms` + wrap `onopen`/`toolResponse`/`sendTextTurn` `ws.send` in `try/catch` + `source.start` `try/catch` + `getUserMedia`/`resume` timeouts + post-tool turn watchdog.
2. **Fix `src/lib/gemini.js` & `src/services/assistantControlRegistry.js`:**
   - Timeout `getSettingsAndKey()` (4s) & cache briefly; check `signal?.aborted` after; keep `fetchWithTimeout` active through `res.json()`; enforce overall turn deadline (35s) + per-tool timeout (25s UI/query, 130s SIS batch).
   - Lower TTS per-model timeout to `4000ms` and reuse cached `apiKey`.
   - Wrap `recordAudit` in `try/catch`; timeout/non-block `bridge.logSisAuditEvent` (3s) & `sisStagingService.js` RPC (8s).
3. **Fix `src/components/Chatbot.jsx`:**
   - Add `prepareContextData(..., { dataOnly: true })` so Live Voice `compactContext` contains **actual live facility data** (cutting Live `setup` frame from ~54 KB → ~18–22 KB!).
   - Move `refreshDatabaseContext()` inside `handleSend`'s `try/finally`, add `refreshInFlightRef` dedupe, cache `proactiveBriefing` on `bundle`, include Phase 3 empty arrays in `fallbackBundle`, add `playAudioUrl` watchdog + safe `onEnd` cleanup so `liveBusyRef` never locks, and restore `liveStatus` cleanly.
4. **Eliminate 32× CPU Freeze in `assistantOptimizationService.js` / `assistantDomainQueryService.js` / `analysisHelpers.js`:**
   - Compute `extractFacilitySnapshot` **once** inside `buildSystemWideAnalysis` and pass it into every analyzer.
   - Reuse the `optimizationPlan` already computed inside `buildSystemWideAnalysis` and pass precomputed `orUtil`/`pnlBundle`/`enterprise` inside `answerDomainQuestion` (cuts **32× → 1–2×** per question!).
   - Add unit tests + verify `node --test` + `eslint` + `npm run build`.
