# Realtime Live Multi-Agent Architecture Plan

## Goal
Wire all 8 orchestration agents, Tool Gateway (12 tools), AI Analyst, Chatbot, and a new Supabase Realtime event runner to live active-facility data with non-destructive, schema-resilient fallbacks and Maestro zero-purple UI compliance.

## Architecture Summary (End-to-End Live Realtime Flow)
1. **Realtime Subscription (`src/lib/supabase.js`)**: `subscribeFacilityRealtime(facilityId, onEvent)` subscribes via `supabase.channel` (`postgres_changes`) to `surgeries`, `claims`, `edi_835_claim_payments`, `sis_sync_batches`, `staff_shifts`, and `staff_time_off`, degrading gracefully to manual/poll triggers if Realtime replication is disabled on remote tables.
2. **Event-Driven Runner (`src/services/realtimeAgentRunner.js`)**: Debounces facility events, assembles live `systemContext` (`surgeries`, `patients`, `cptCodes`, `surgeons`, `staffList`, `operatingRooms`, `orBlockSchedule`, `orBlockDefinitions`, `roomStaffingWindows`, `payers`, `payerContracts`, `caseImplantUsage`, `facilityImplantPricing`), executes `AgentOrchestrator`, and emits recommendations to `NotificationCenter`.
3. **8-Agent Pipeline (`src/agents/*`)**: `AgentOrchestrator` forwards all upstream context keys (`patient`, `procedure`, `cpt`, `costs`, `orTime`, `staff`, `schedule`, `optimization`, `billing`); agents resolve live facility records and pricing (`db.calculateCaseReimbursement`, `db.resolveCPTPricing`, `db.resolveASCProcedurePricing`), preserving mock fallbacks only when live facility data is omitted (tests).
4. **AI Gateway, Analyst & Chatbot**: `aiToolGatewayService`, `aiAnalystService`, `Chatbot`, and `gemini.js` consume live facility state, enforce Safe Harbor PHI masking (`phiMasking.js`), keep `gemini-proxy` payloads `<64KB`, and require an active facility ID rather than hardcoded UUIDs or `SEED_*` data in live mode.

## Guardrails
- **Non-Destructive Only**: Never delete cases, never auto-apply SQL migrations to live DB, and never break existing test-mode fallbacks when live data is absent.
- **Visual Compliance**: Keep Maestro Clinical Design System zero-purple palette across `NotificationCenter`, `MultiAgentConsole`, `AIAnalystView`, `AIToolGatewayView`, and `Chatbot`.

## Ordered Implementation Tasks

### [x] Task 1 (Wave A) — `backend-specialist`: Fix Orchestrator Context Forwarding & Billing Pricing API
- **Inputs**: `src/agents/AgentOrchestrator.js`, `src/agents/billing/BillingAgent.js`, `src/lib/supabase.js` (`calculateCaseReimbursement`, `resolveCPTPricing`, `resolveASCProcedurePricing`)
- **Changes**: Forward `costs`, `orTime`, `staff`, `schedule`, `optimization`, and `billing` in `AgentOrchestrator.executePipeline` (`taskContext`); replace nonexistent `db.calculateExpectedReimbursement` in `BillingAgent.js` with `db.calculateCaseReimbursement` / `db.resolveCPTPricing` / `db.resolveASCProcedurePricing`.
- **Verify**: `node src/agents/AgentOrchestrator.test.js`

### [x] Task 2 (Wave A) — `backend-specialist`: Wire All 8 Logical Agents to Live Facility Data
- **Inputs**: `src/agents/patient/PatientIntakeAgent.js`, `src/agents/CPTAgent.js`, `src/agents/cost/CostAgent.js`, `src/agents/staff/StaffAgent.js`, `src/agents/orTime/ORTimeAgent.js`, `src/agents/scheduling/SchedulingAgent.js`, `src/agents/optimization/OROptimizationAgent.js`
- **Changes**: Match live `patients` + check `hp_cleared`/`labs_cleared`/`prior_auth_status`; pass upstream reimbursement & live contract/preference-card rates into `FinancialEngine` (`CostAgent`); replace static stubs in `StaffAgent` & `SchedulingAgent` using live `staffList`/`staff_shifts`/`staff_time_off`/`operatingRooms`/`orBlockSchedule`/`room_staffing_windows`; compute live historical averages & candidate pools in `ORTimeAgent` & `OROptimizationAgent` (test fallbacks only if live arrays absent).
- **Verify**: `node --test tests/ai-*.test.js tests/scheduling-optimizer-tests.test.js`

### [x] Task 3 (Wave B) — `backend-specialist`: Live-Wire AI Tool Gateway (12 Tools) & AI Analyst Service
- **Inputs**: `src/services/aiToolGatewayService.js`, `src/services/aiAnalystService.js`, `src/services/liveCaseLogAnalyticsService.js`
- **Changes**: Pass `sessionContext.liveContext` through `dispatchToolCall` into all 12 tool handlers and compute `calculateGatewayTelemetry` from live executions (removing `3412`/`99.4` & `SEED_*` in live mode); add `caseImplantUsage` & `facilityImplantPricing` to live aggregations in `aiAnalystService.js`.
- **Verify**: `node --test tests/ai-tool-gateway.test.js tests/ai-analyst-architecture.test.js`

### [x] Task 4 (Wave B) — `security-auditor` + `backend-specialist`: Fix Chatbot Context Payload & Gemini Facility Auth
- **Inputs**: `src/components/Chatbot.jsx`, `src/lib/gemini.js`, `src/utils/phiMasking.js`
- **Changes**: Summarize/bound `surgeries` in `Chatbot.prepareContextData` (`<64KB` for `gemini-proxy`), fix fields (`start_time`, `supplies_cost`, `expected_reimbursement`, `cpt_codes`), add `payers`/`claims`/`operating_rooms`/`staff` summaries, remove stripped `settings.gemini_api_key` check; remove hardcoded `'00000000-...-0002'` fallback in `gemini.js` when facility context is active.
- **Verify**: `node --test tests/security-hipaa-audit.test.js tests/security-e2e-audit.test.js`

### [x] Task 5 (Wave C) — `backend-specialist`: Add Supabase Realtime Listener & Event-Driven Agent Runner
- **Inputs**: `src/lib/supabase.js`, `src/services/notificationCenterService.js`, `src/components/NotificationCenter.jsx`
- **Changes**: Export `subscribeFacilityRealtime` in `supabase.js` with resilient channel error/timeout handling; create `src/services/realtimeAgentRunner.js` to run `AgentOrchestrator` on live DB changes and push structured AI alerts into `NotificationCenter` (`NOTIFICATION_CATEGORIES` + zero-purple UI).
- **Verify**: `node --test tests/realtime-agents.test.js`

### [x] Task 6 (Wave D) — `frontend-specialist`: Wire Live Facility Props & 8-Agent Console Across UI Views
- **Inputs**: `src/App.jsx`, `src/components/AIOperationsAnalyst.jsx`, `src/components/MultiAgentConsole.jsx`, `src/components/AIAnalystView.jsx`, `src/components/AIToolGatewayView.jsx`
- **Changes**: Pass `surgeons`, `staffList`, `operatingRooms`, `orBlockSchedule`, `orBlockDefinitions`, `roomStaffingWindows`, `payers`, `payerContracts`, `caseImplantUsage`, `facilityImplantPricing`, and `activeFacility` from `App.jsx` into all AI views + `NotificationCenter`; update `MultiAgentConsole.runSimulation` to run all 8 agents with live logs & resolved surgeon (no `'AI Auto-Assigned'` or `27130`/`$16,250` mocks); replace `usr_director`/`facility_admin` in `AIAnalystView.jsx` with active session identity and pass `liveContext` in `AIToolGatewayView.jsx`.
- **Verify**: `npx eslint src/App.jsx src/components/MultiAgentConsole.jsx src/components/AIOperationsAnalyst.jsx src/components/AIAnalystView.jsx src/components/AIToolGatewayView.jsx src/components/NotificationCenter.jsx src/components/Chatbot.jsx`

### [x] Task 7 (Gate) — `qa-automation-engineer` + `security-auditor`: End-to-End Verification & Security Audit
- **Inputs**: `tests/realtime-agents.test.js` (new), `tests/*.test.js`, `src/`
- **Changes**: Add unit/integration tests covering 8-agent live pipeline, gateway `liveContext`, bounded Chatbot context, and Realtime fallback resilience; run full test, lint, and production build gates.
- **Verify**: `npm test; npm run lint; npm run build`
