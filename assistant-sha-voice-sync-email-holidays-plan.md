# Assistant SHA 5-Feature Upgrade Plan (Highlight, Voice Speed, Period Sync, Email, US Holidays)

Generated via 3-agent `/orchestrate` discovery on `2026-12-24`:
- **Agent 1:** Voice Speed, UI Highlighting & Modal-Period Sync Auditor
- **Agent 2:** Email Infrastructure & Security Auditor
- **Agent 3:** US Holiday Calendar & Memory Integration Auditor

---

## Feature-by-Feature Plan

### 1. Highlight UI Areas While Assistant SHA Speaks (Zero-Purple)
- **Create** `src/utils/assistantHighlight.js`:
  - `highlightElement(el, { label, scroll })`: clears previous highlight, adds `.sha-speaking-highlight`, `data-sha-highlight="true"`, `data-sha-highlight-label`, smoothly scrolls into view if offscreen, and sets a 25s auto-clear safety timer.
  - `highlightTargetByQuery(query)`: reuses `collectClickableKpiCards()`, `findVisibleModalRoot()`, headings, and `table` wrappers from `src/utils/runtimeTelemetry.js`.
  - `clearAssistantHighlights()`: removes highlight classes/attributes cleanly.
- **Styles** in `src/index.css` (teal `#0d9488` / dark `#2dd4bf` pulsing ring + `::after` pill badge, `prefers-reduced-motion` safe, **zero purple**).
- **Wiring** in `src/components/Chatbot.jsx`:
  - Highlight clicked KPI card → shift highlight to opened modal (`"SHA Explaining"`).
  - Highlight active timeframe control on `set_timeframe_filter` and main heading on `navigate_to_page`.
  - Throttle keyword highlighting during Text TTS & Live Voice `onOutputTranscript` when no modal is open.
  - Auto-clear on `stopSpeaking()`, TTS `finish()`, Live `onSpeakingChange(false)`, `onInterrupted`, `stopLiveVoice()`, modal close, and unmount.

### 2. Slow Down Assistant SHA Voice Speed (Clear Default + Adjustable Control)
- **Update** `src/utils/assistantSpeech.js`:
  - Add `ASSISTANT_SPEECH_SPEEDS` (`0.8x Slow`, `0.9x Clear`, `1.0x Normal`), `DEFAULT_SPEECH_SPEED = 0.85` (or `0.9`), and `buildSpeechPacingInstruction(speed)` (asks Gemini Live to speak at a calm, unhurried pace with brief pauses around numbers/dollars/sentences — avoids pitch distortion from slowing raw 24kHz PCM buffers).
- **Update** `src/components/Chatbot.jsx`:
  - Add persisted `speechSpeed` state + `speechSpeedRef` (`localStorage` key `asc_assistant_sha_voice_speed`).
  - Add compact **Speed** selector right beside the Voice selector (`0.8x` / `0.9x` / `1.0x`).
  - `playAudioUrl` (Gemini Neural TTS `<audio>`): set `el.preservesPitch = true` + `el.playbackRate = speechSpeedRef.current` (before & after `play()`) and scale watchdog timeouts by `1 / rate`.
  - `speakWithBrowserFallback`: set `utterance.rate = speechSpeedRef.current` and scale watchdog timeout by `1 / rate`.
  - `buildLiveSystemInstruction`: append `buildSpeechPacingInstruction(activeSpeed)`.

### 3. Fix Period / Filter vs Modal Mismatch ("November" showing "December")
**Exact root causes confirmed:**
1. **JS Date Rollover (`src/App.jsx:2356`)**: `new Date(2026, 10, 31)` silently overflows to **`Dec 1, 2026`** when current `filterDate` is on the 31st!
2. **Stale `timeFilter` closure (`src/App.jsx:2347-2360` + `1342-1355`)**: calling `handleTimeFilterChange(tf)` then `handleDatePickerMonthChange(nextDate)` reads the old `timeFilter` (does nothing when on `'Year'`/`'All'`).
3. **UTC shift (`src/App.jsx:2250`)**: `filterDate.toISOString().slice(0, 10)` shifts `2026-12-01` → `2026-11-30` in IST (`UTC+5:30`).
4. **`inspect_kpi_card` has no `timeFilter`/`year`/`month` args** (`src/services/assistantControlRegistry.js:780,2389`) and `clickAndInspectKpiCard` (`src/utils/runtimeTelemetry.js:580`) waits a blind `140ms` without verifying the modal's period heading matches.

**Minimal fix:**
- Fix `setTimeframe` in `src/App.jsx` to clamp day safely (`1` for `'Month'`, clamped `maxDay` for `'Day'`) using `effectiveTf` directly (never stale `handleDatePickerMonthChange`), and return `{ ok: true, periodLabel, filterDateIso }`.
- Replace `filterDate.toISOString().slice(0, 10)` with `formatLocalIsoDate(filterDate)` in `src/App.jsx:2250`.
- Add optional `timeFilter`, `year`, `month`, `day`, `week` params to `inspect_kpi_card`: apply timeframe FIRST, poll up to ~600ms for React DOM commit, then verify the opened modal's period text matches before returning (`periodMismatch: true` + `expectedPeriod` vs `actualModalPeriod` if mismatch persists — Gemini never speaks November over a December modal!).
- Update `Chatbot.jsx` instructions to pass `year` & `month` directly into `inspect_kpi_card` and trust only the returned modal figures/period.

### 4. Zero-PHI Email Draft & Send (HITL Confirmation + Real Edge Function + `mailto:` Fallback)
- **Zero existing email infrastructure found** (no npm mailer, no Edge Function, no `email_logs` table).
- **Create** `src/services/assistantEmailService.js`:
  - `validateRecipients(input)` (max 5 emails, strict format, CR/LF injection rejected — **never** run `deidentifyTextForAI` on `to`!).
  - `buildZeroPhiEmailDraft({ to, subject, summary, messages, appViewState })`: scrubs subject & body via `deidentifyTextForAI`, builds `markdownBrief` + URL-length-safe `mailto:` link.
  - `sendAssistantEmail(draft, { facilityId })`: invokes `supabase.functions.invoke('send-assistant-email', ...)` with timeout. **Honest status contract (never fakes "Sent!")**: returns `edge_function` success ONLY on HTTP 2xx, or `not_configured` (`mailto` + Copy Brief fallback) when Edge Function / `RESEND_API_KEY` secret isn't deployed.
- **Create** `supabase/functions/send-assistant-email/index.ts` (+ register in `supabase/config.toml` with `verify_jwt = true`):
  - Strict CORS + JWT auth + active `facility_memberships` check + rate limit + server-side PHI redaction + Resend HTTP API (`RESEND_API_KEY` & `ASSISTANT_EMAIL_FROM` server secrets only — **zero `VITE_*` email keys**). Returns `503 EMAIL_NOT_CONFIGURED` honestly if unconfigured.
- **Add Tool #27 `draft_assistant_email`** in `src/services/assistantControlRegistry.js` (update `tests/sis-live-agent-bridge.test.js:974` assertion `26 → 27`).
  - **HITL rule:** Tool NEVER auto-sends on voice noise — it only populates an editable `pendingEmailDrafts` preview card in `Chatbot.jsx` (mirroring `pendingProposals`) with **Send Email**, **Open Mail App (`mailto:`)**, **Copy Brief**, and **Dismiss** buttons.

### 5. US Federal Holidays Awareness & Persistent Memory
- **Create** `src/utils/usHolidays.js` (zero dependencies, timezone-safe `YYYY-MM-DD` math):
  - All **11 US Federal Holidays** (New Year's, MLK Day, Presidents' Day, Memorial Day, Juneteenth, Independence Day, Labor Day, Columbus/Indigenous Peoples' Day, Veterans Day, Thanksgiving, Christmas) + observed Fri/Mon rule (5 U.S.C. § 6103), incl. cross-year `Dec 31` observed New Year's Day!
  - Helpers: `getUsHolidaysForYear`, `getUsHolidayInfo`, `isUsHoliday`, `getUpcomingUsHolidays`, `findUsHolidayByNameOrMonth`, `buildUsHolidayContextBlock`.
- **Assistant SHA Memory** (zero breaking change to `DEFAULT_SIS_EXTRACTION_PLAYBOOKS` count `6` assertion in `tests/assistant-memory.test.js`):
  - Append a live dynamic US Federal Holiday calendar block inside `Chatbot.jsx` + `buildAssistantMemoryContextBlock()` so SHA always remembers current/upcoming holidays without stale hardcoded years.
- **Proactive Briefing & Domain Queries**:
  - `src/services/assistantProactiveService.js`: flag upcoming US holidays within 14 days (higher priority when active cases are scheduled on a holiday!).
  - `src/services/assistantDomainQueryService.js`: recognize holiday keywords/dates (`holiday`, `Thanksgiving`, `Christmas`, `July 4`, `Labor Day`, etc.) and report exact actual/observed date, booked case count on that date (Zero-PHI), and whether a `room_closure_events` entry exists.
  - `src/components/Chatbot.jsx`: load `db.getRoomClosureEvents(facId)` inside `refreshDatabaseContext()` safely (falls back to `[]`).
- **Scheduling & Block Calendar UI + Soft Guard**:
  - `src/utils/blockScheduleGuard.js`: emit soft overridable `US_HOLIDAY` warning when scheduling on a US federal holiday (actual or observed).
  - `src/components/SurgeryScheduler.jsx`: inline non-blocking holiday badge right under the Date input.
  - `src/components/ORBlockSchedule.jsx`: subtle holiday badge on calendar rows + modal header + month summary pill.

---

## Verification Plan
- New tests: `tests/assistant-upgrades.test.js` covering voice speed constants/pacing, highlight helper guards, date rollover clamp (`Nov 30` not `Dec 1`!), modal period mismatch detection, Zero-PHI email draft/validation (never redacting `to`), and all 11 US Federal Holidays + observed/cross-year `Dec 31` rule.
- Update `tests/sis-live-agent-bridge.test.js:974` tool count `26 → 27`.
- Run all Assistant SHA & SIS test suites, ESLint on edited files, `security_scan.py .`, and `npm run build`.
