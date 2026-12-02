# J4 SUPPORT AND INCIDENT PROCESS

## Purpose
Support triage, SEV1–SEV4 severity SLAs, L1->L2->L3 on-call escalation routing, incident containment, and blameless postmortem RCA closure process.

## Scope
- Define production requirements for customer support intake, severity classification, on-call escalation, and incident postmortems.
- Preserve compatibility with the current ASCANALYST product and Phase 18–19 (`I0`–`J3`) architecture.
- Use deterministic, auditable rules and `sha256_sup_...` provenance seals for all tickets, escalations, SLA audits, and VP Ops closures.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 18–19 (`I0`–`J3`) QA & Operations infrastructure, `App.jsx` `OPERATIONS (PHASE 19)` sidebar, and `supabase/migrations/150`–`166` multi-tenant RLS patterns.
- **MISSING (Implemented in J4)**:
  - Database schema (`167_support_and_incident_process.sql` / `_down.sql`) for SLA policies, 5 lifecycle domains, support/incident tickets, escalation logs, SLA audit runs, and VP Ops closure sign-offs.
  - Deterministic support & incident engine (`src/services/supportAndIncidentService.js` + `src/lib/supportAndIncidentService.js`).
  - Interactive Support & Incident Console (`src/components/SupportIncidentView.jsx` + `.css`) wired into `src/App.jsx` under `OPERATIONS (PHASE 19)`.
  - Automated 12-test verification suite (`tests/support-and-incident.test.js`).

## Target State
- Dedicated `Support & Incidents (J4)` console under `OPERATIONS (PHASE 19)` in `App.jsx`.
- 5 canonical lifecycle domains (`SUP_INTAKE_TRIAGE`, `SUP_SEVERITY_SLA`, `SUP_ESCALATION_ONCALL`, `SUP_INCIDENT_MITIGATION`, `SUP_POSTMORTEM_RCA`) covering SEV1–SEV4 SLAs (`SEV1 <= 15m`, `SEV2 <= 60m`) and `L1_SUPPORT -> L2_APP_OPS -> L3_ENGINEERING` routing.
- Live ticket triage form, incident escalation probe, and sequential 2-stage closure (`PENDING -> INCIDENT_CMDR_VERIFIED -> VP_OPS_CLOSED`).

## Data Model / Schema
Implemented in `supabase/migrations/167_support_and_incident_process.sql`:
- `public.sup_configs`: Per-facility SLA policy (`sev1_response_sla_min`, `sev2_response_sla_min`, `sev1_resolve_sla_hours`, `require_rca_for_sev1_sev2`, `max_open_sev1_sev2`) with `chk_sup_thresholds`.
- `public.sup_domain_tracks`: 5 support & incident lifecycle domain summaries per facility.
- `public.sup_incident_tickets`: Support/incident tickets with severity, escalation tier, response minutes, RCA completion flag, status, and `sha256_ticket_seal`.
- `public.sup_escalation_logs`: Immutable triage, escalation & RCA closure audit log with `sha256_event_seal`.
- `public.sup_sla_runs`: Historical SLA audit runs with `sla_compliance_pct` and `sha256_run_seal`.
- `public.sup_signoff_approvals`: Immutable two-stage closure audit log (`INCIDENT_CMDR_VERIFIED`, `VP_OPS_CLOSED`).
- `public.vw_sup_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Response SLA (`evaluateTriageResponseSla`)**: Enforces `SEV1 <= 15m`, `SEV2 <= 60m`, `SEV3 <= 240m`, `SEV4 <= 1440m` (`ERR_SUP_RESPONSE_SLA_BREACH`).
2. **Escalation Routing (`evaluateEscalationRouting`)**: Requires `SEV1_CRITICAL` -> `L3_ENGINEERING` and `SEV2_HIGH` -> `L2_APP_OPS`/`L3_ENGINEERING` (`ERR_SUP_ESCALATION_MISSING`).
3. **Incident Containment (`evaluateIncidentContainment`)**: Enforces open SEV1/SEV2 <= `max_open_sev1_sev2` (`ERR_SUP_ACTIVE_SEV1_SEV2`).
4. **Postmortem RCA (`evaluatePostmortemRcaGate`)**: Requires RCA completed for SEV1/SEV2 (`ERR_SUP_RCA_REQUIRED`).
5. **Fail-Closed VP Ops Closure**: Open SEV1/SEV2 tickets or missing RCAs block closure (`ERR_SUP_BLOCKED_BY_OPEN_INCIDENT`). Stage transitions must follow `PENDING -> INCIDENT_CMDR_VERIFIED -> VP_OPS_CLOSED` (`ERR_SUP_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_SUP_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all SLA configs, domains, tickets, logs, runs, and sign-offs per ASC.
- On-call tokens are masked via `maskSupSecret` (`sup_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_sup_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/supportAndIncidentService.js` (re-exported by `src/lib/supportAndIncidentService.js`):
- Evaluators: `evaluateTriageResponseSla`, `evaluateEscalationRouting`, `evaluateIncidentContainment`, `evaluatePostmortemRcaGate`, `evaluateOpsIncidentClosureReadiness`.
- Workflow & Queries: `getSupConfig`, `updateSupConfig`, `getSupTelemetry`, `getSupDomains`, `getSupTickets`, `getSupLogs`, `getSupRuns`, `getSupSignoffs`, `createSupTicket`, `executeSupSlaRun`, `injectSupIncidentProbe`, `approveSupSignoff`.

## UI / Workflow Requirements
- `src/components/SupportIncidentView.jsx` & `.css`:
  - KPI Telemetry Strip (Domains Nominal, Tickets Closed, SLA Compliance %, Open SEV1/SEV2, Ops Health).
  - 5-Stage Support & Incident Lifecycle cards.
  - Filterable Support & Incident Queue (by Severity and Status).
  - Triage New Incident form, Incident Escalation Probe, Response SLA Policy editor, 2-Stage Incident Closure panel, and Escalation Audit Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every ticket, escalation, SLA run, and closure records `sha256_sup_...` provenance seal, timestamp, and actor email/role.

## QA / Test Cases
- `tests/support-and-incident.test.js` (12 tests): `J4.1`–`J4.12` covering response SLA, escalation routing, containment, RCA gate, closure readiness, config validation, ticket creation + SLA audit, filtering, incident probe, sequential closure FSM, multi-tenant isolation, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 J4 tests and all Phase 18–19 (`I0`–`J4`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `167_support_and_incident_process.sql`.

## Dependencies
- Upstream: `J0`–`J3` (`163`–`166`), Phase 18 (`I0`–`IC`), `src/App.jsx`.

## Definition of Done
All 9 Phase J4 files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
