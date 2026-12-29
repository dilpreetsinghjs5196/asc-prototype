# Assistant SHA — Full App Vision, Voice/Text Control & Safe Auto-Fix Plan

> **Orchestration Phase:** Phase 1 — Planning (`project-planner` + `explorer-agent` discovery complete)
> **Status:** Awaiting User Approval before Phase 2 implementation
> **Workspace:** `d:\asc-prototype (2)\asc-prototype` (branch `feat/phase4-enterprise-ux-redesign`)

---

## 1. Executive Feasibility & Security Boundary

| Capability | Feasible? | How It Works Safely |
|---|---|---|
| **1. See the Whole Application (App Vision)** | **YES (100% in browser)** | Combines live `AppShell` state (`activeTab`, breadcrumb, facility, timeframe, date, surgeon profile, theme, clean mode) + a **Zero-PHI DOM screen snapshot** + a global **runtime error ring buffer** (`window.onerror`, `unhandledrejection`, `ErrorBoundary`). |
| **2. Control Any Part of the App (Text + Live Voice)** | **YES (100% in browser)** | Native Gemini **Function / Tool Calling** across both **Text Chat** (`generateContent` `tools` loop) and **Live AI Voice** (`BidiGenerateContent` WebSocket `toolCall` / `toolResponse`), RBAC-gated through `canRoleSeeNavItem` and `aiPermissionsService`. |
| **3. Automatically Fix Code When Problems Occur** | **Only via Safe Governed Workflows** | A deployed static Vite bundle (`dist/` on Hostinger) cannot edit `src/`, run tests, or rebuild itself—and autonomous unreviewed production code edits violate HIPAA change control and financial integrity. Delivered safely via **Mode A** (universal) and optional **Mode B** (local dev only). |

### Safe Auto-Fix Modes
- **Mode A — Universal (Production + Local Dev):** Runtime errors are captured automatically into a Zero-PHI diagnostic ring buffer. When an error occurs (or you ask Assistant SHA *"What's broken here?"* / *"Propose a fix"*), Assistant SHA diagnoses the root cause and creates a structured **Fix Proposal / GitHub Issue brief** (error stack, active page, repro steps, suspected file/component, proposed patch plan — Zero PHI, human-approved before any code change).
- **Mode B — Local Dev Only (`vite dev`, `apply: 'serve'` — Optional):** Adds a localhost-only (`127.0.0.1`) Vite middleware (`/__asc_dev_fix_proposal`) that writes human-approved fix tickets into `.agents/dev-fix-queue/` and triggers automated test checks. Strictly gated by `import.meta.env.DEV` and **completely excluded from production builds (`dist/`)**.

---

## 2. Verified Codebase Anchors (Phase 1 Discovery)

- **Shell State & Setters — `src/App.jsx` (`AppShell:979`)**
  - Navigation: `activeTab` / `setActiveTab` (`:1147`), `resolvedActiveTab` (`:1152`), `activeBreadcrumb` (`:1153-1156`), `handleNavSelect(tabId)` (`:1172-1184`), `expandedNavGroups` / `toggleNavGroup` (`:1148-1150`, `:1186-1188`), `dashboardSubTab` (`:1189`), `overviewAnalysisTab` (`:1801`), `window` `'asc-navigate-tab'` listener (`:1851-1872`).
  - Drilldown: `selectedSurgeon` / `setSelectedSurgeon` (`:1794`), `profileTab` (`:1796`), `selectedCase` / `setSelectedCase` (`:1793`), `selectedExecMetric` (`:1802`).
  - Facility: `facilities` (`:1037`), `activeFacility` / `setActiveFacility` (`:1038`) — always paired with `db.setActiveFacility(fac)`.
  - Timeframe & Filters: `timeFilter` / `setTimeFilter` (`:1190`), `filterDate` / `setFilterDate` (`:1191` — `Date` object), `selectedWeek` / `setSelectedWeek` (`:1192`), `handleTimeFilterChange` (`:1282-1288`), `handleDatePickerMonthChange` (`:1290-1303`), `cptSearchQuery` (`:1879`).
  - Appearance & Modals: `theme` / `setTheme` (`:1202`), `cleanMode` / `toggleCleanMode` (`:1041-1062`), `displayPrefs` / `updateDisplayPrefs` (`:1084`, `:1122-1125`), `showAscAnalyst` (`:2042`), `assistantOpen` / `toggleAssistant` (`:1088-1103`).
  - Assistant Mount: `<Chatbot isOpen={assistantOpen} onToggle={toggleAssistant} />` (`:7843`).
- **Navigation & RBAC:** `src/data/navigationConfig.js` (`NAVIGATION_GROUPS`, `TAB_ALIASES`, `resolveTabId`, `canRoleSeeNavItem`, `normalizeNavRole`).
- **Cross-Workspace Filters:** `src/context/WorkspaceFilterContext.jsx` (`useWorkspaceFilters`, `filters`, `updateFilters`, `openDrilldown`, `clearDrilldown`, `resetFilters`).
- **AI Governance:** `src/services/aiPermissionsService.js` (`RISK_TIERS`, `AI_PERMISSIONS`, `hasAiPermission`, `createActionProposal`) and `src/services/aiToolGatewayService.js` (`dispatchToolCall`, `checkToolAuthorization`, provenance hashing).
- **Gemini Clients (Currently No Tool Calling):**
  - `src/lib/gemini.js` (`createModelInstance:108`, `sendMessageToGemini:133`) — needs `tools` + `onToolCall` loop.
  - `src/lib/geminiLiveAudio.js` (`createGeminiLiveSession:29`, WebSocket `setup:287`, `onmessage:316`) — needs `tools` in `setup`, `msg.toolCall` / `msg.toolCallCancellation` handling, and `sendToolResponse(functionResponses)`.
- **Error Boundaries (No Global Error Hook Yet):**
  - `src/components/ErrorBoundary.jsx` (`componentDidCatch:18-21`) — wrapped around root `<App />` (`src/main.jsx:16-18`), `<PayerMasterDirectory />` (`src/App.jsx:5491`), `<MedicareRateExplorer />` (`src/App.jsx:7632`).
  - `src/components/AIOperationsAnalyst.jsx` (`:5-29`) — inline boundary.
  - No `window.onerror` or `unhandledrejection` ring buffer exists today.

---

## 3. Architecture & File-by-File Implementation Plan

### New Files
1. **`src/utils/runtimeTelemetry.js`**
   - Global `installRuntimeTelemetry()` registering idempotent `window` `error` and `unhandledrejection` listeners.
   - `recordRuntimeError({ source, message, stack, componentStack, route, meta })` storing up to 50 recent sanitized (Zero-PHI) errors/warnings in an in-memory ring buffer.
   - `getRecentRuntimeDiagnostics(limit = 10)` returning redacted runtime errors + timestamps + active tab.
   - `getDomScreenSnapshot()` collecting concise, Zero-PHI visible workspace structure (page heading, breadcrumb, active sub-tab labels, KPI card titles/values, table column headers & row counts, visible alert banners — scrubbing SSNs, emails, phone numbers, and patient names via `deidentifyTextForAI`).
2. **`src/services/assistantControlRegistry.js`**
   - Exports Gemini-compatible `ASSISTANT_CONTROL_TOOL_DECLARATIONS` (`functionDeclarations`) and `executeAssistantControlTool(toolName, args, controlBridge, sessionContext)`:
     - `get_current_screen_state` — live `appViewState` + `getDomScreenSnapshot()` + `getRecentRuntimeDiagnostics()`.
     - `navigate_to_page` — fuzzy-resolves page label/alias/tabId against `NAVIGATION_GROUPS` + `TAB_ALIASES`, validates via `canRoleSeeNavItem(role, tabId)` before calling `controlBridge.navigateToTab(tabId)`.
     - `set_timeframe_filter` — updates `timeFilter` (`Day` | `Week` | `Month` | `Year` | `All`), `filterDate` (`YYYY-MM` or `YYYY-MM-DD`), and optional `week`.
     - `switch_facility` — matches facility name/id against `facilities` and updates both `setActiveFacility` and `db.setActiveFacility` (RBAC-checked to assigned facilities).
     - `open_surgeon_profile` / `close_surgeon_profile` — opens or closes `selectedSurgeon` 360° profile view.
     - `set_ui_preferences` — toggles `theme` (`light` | `dark`), `cleanMode`, `fontScale`, `brightness`, or collapses Assistant SHA.
     - `trigger_app_action` — opens approved modals/views (e.g., `open_ai_analyst_modal`, `open_report_center`, `reset_workspace_filters`, `refresh_data`).
     - `diagnose_and_propose_fix` — packages live screen context + runtime error diagnostics into a **pending human-approved Fix Proposal** (Tier 3 `PROPOSED_MUTATION` — never edits code silently).
   - Logs every tool invocation to an audit buffer (and `db.logAuditEvent` when available).
3. **`src/services/assistantFixProposalService.js`**
   - Zero-PHI diagnostic packager generating structured fix briefs (`title`, `severity`, `activeTab`, `rootCauseHypothesis`, `suspectedFiles`, `suggestedFixSteps`, `reproductionContext`, `markdownBrief`).
   - Copy-ready GitHub Issue / PR markdown generator (**Mode A**, works everywhere including Hostinger production).
   - Local dev-only bridge submitter (`submitFixProposalToDevBridge`) strictly gated behind `import.meta.env.DEV` (**Mode B**, only if approved).
4. **`tests/assistant-app-control.test.js`**
   - Unit tests covering:
     - Fuzzy navigation matching across labels, aliases, and exact tab IDs.
     - RBAC denial when a restricted role (e.g., `viewer` / `scheduler`) attempts to navigate to admin/finance-only pages.
     - Timeframe, month/date, facility switching, surgeon profile open/close, and UI preference controls.
     - Zero-PHI redaction inside `getDomScreenSnapshot()` and `runtimeTelemetry` ring buffer cap.
     - Multi-turn `functionCall` → `functionResponse` tool-calling loop in `gemini.js`.
     - Strict `import.meta.env.DEV` exclusion guard for Mode B dev bridge.

### Modified Files
1. **`src/lib/gemini.js`**
   - Add optional `{ tools, onToolCall }` parameters to `sendMessageToGemini(message, history, contextData, options)`.
   - Implement a bounded multi-turn `functionCall` → `functionResponse` loop (max 4 hops) on the direct Gemini SDK path while preserving `lastWorkingModelName` and `MODEL_NOT_FOUND_COOLDOWN_MS`.
2. **`src/lib/geminiLiveAudio.js`**
   - Accept optional `tools` and `onToolCall` in `createGeminiLiveSession`.
   - Include `tools: [{ functionDeclarations: ... }]` in the WebSocket `setup` payload when provided.
   - Handle `msg.toolCall` (execute `onToolCall` and send `{ toolResponse: { functionResponses } }` back over the open WebSocket without dropping voice audio) and `msg.toolCallCancellation`.
3. **`src/components/ErrorBoundary.jsx`**
   - Forward `componentDidCatch(error, errorInfo)` into `recordRuntimeError(...)` so React crashes become immediately visible to Assistant SHA.
4. **`src/App.jsx`**
   - Call `installRuntimeTelemetry()` once on mount.
   - Construct memoized `appViewState` (live snapshot of current route, breadcrumb, facility, timeframe, date, surgeon, theme, cleanMode, displayPrefs) and `appControlBridge` (typed setters wired to existing handlers + `useWorkspaceFilters()`).
   - Pass `appViewState`, `appControlBridge`, `authUser`, `userRole`, and `facilities` to `<Chatbot />`.
5. **`src/components/Chatbot.jsx` & `src/components/Chatbot.css`**
   - Inject live `appViewState` + recent runtime error count into both Text Chat and Live AI Voice system instructions.
   - Pass `ASSISTANT_CONTROL_TOOL_DECLARATIONS` and `onToolCall` into both `sendMessageToGemini` and `createGeminiLiveSession`.
   - Render compact inline **Action Execution Chips** (e.g., `Navigated to Block Management`, `Set timeframe to Nov 2026`) and a **HITL Fix Proposal Card** (with `Copy Issue Brief` / `Dismiss`, and `Queue Local Fix Ticket` in dev mode only when Mode B is enabled).
   - Strictly Zero-Purple compliant (teal/emerald/slate tokens matching existing sidebar).
6. **`vite.config.js` *(Optional — Mode B Only, if approved)***
   - Add an `apply: 'serve'` dev-only middleware (`/__asc_dev_fix_proposal`) restricted to localhost (`127.0.0.1` / `::1`) writing sanitized JSON/Markdown fix tickets into `.agents/dev-fix-queue/`. Never bundled into `dist/`.

---

## 4. Phase 2 Orchestration Team (5 Agents)

| # | Agent | Responsibility |
|---|---|---|
| 1 | `backend-specialist` | `runtimeTelemetry.js`, `assistantControlRegistry.js`, `assistantFixProposalService.js`, `gemini.js` & `geminiLiveAudio.js` function-calling loops (and optional `vite.config.js` Mode B middleware). |
| 2 | `frontend-specialist` | `App.jsx` `appViewState` / `appControlBridge`, `ErrorBoundary.jsx` telemetry hook, `Chatbot.jsx` + `Chatbot.css` action chips & HITL Fix Proposal Card. |
| 3 | `security-auditor` | Audit RBAC gating, Zero-PHI snapshot/telemetry masking, separation of dev-only bridge from production builds, and run `security_scan.py`. |
| 4 | `test-engineer` | `tests/assistant-app-control.test.js`, full unit & reporting suites, `lint_runner.py`, and `npm run build`. |
| 5 | `browser` | Live Chrome verification at `http://localhost:4173` testing App Vision (`"What page am I on?"`), Text & Voice App Control (`navigate_to_page`, `set_timeframe_filter`, `set_ui_preferences`), and zero regressions. |

---

## 5. Verification & Exit Gate

- [ ] `node --test tests/assistant-app-control.test.js tests/assistant-speech.test.js`
- [ ] `node --test tests/reporting/*.test.js`
- [ ] `node --test tests/*.test.js`
- [ ] `python .agents/skills/vulnerability-scanner/scripts/security_scan.py .`
- [ ] `python .agents/skills/lint-and-validate/scripts/lint_runner.py .`
- [ ] `npm run build`
- [ ] Live Chrome verification at `http://localhost:4173` (verifying App Vision + live navigation/filter/theme control + runtime error inspection)
