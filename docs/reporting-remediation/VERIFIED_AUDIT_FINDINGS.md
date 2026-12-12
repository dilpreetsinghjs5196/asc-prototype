# Verified Audit Findings

Audit findings from `docs/reporting-audit/` were treated as hypotheses. Status: **CONFIRMED**, **PARTIAL** (true in part / different mechanism), **REFUTED**, **NEW** (found during verification). Tiers: [S] static, [L] local runtime, [I] real-Postgres integration, [P] prod read-only.

## Security
| ID | Hypothesis | Result | Evidence |
|---|---|---|---|
| VF-SEC-01 | RLS uses `app.current_facility_id` which is never set → policies silently fail | **PARTIAL** | [I] 426 policies use it; 409 fail **closed** (users see nothing), 17 fail **open** (`excel_import_*`, `sis_*`, `hst_*` use `IS NULL OR …`). Negative control: anon read and deleted all SIS batches across facilities. |
| VF-SEC-02 | `USING (TRUE)` policies | **CONFIRMED** | [I] 46 TRUE policies incl. ALL-command writes to PUBLIC on preference-card children, `ai_evidence_sources`, guardrails. |
| VF-SEC-03 | anon-accessible policies | **CONFIRMED** | [I] 10 `auth.uid() IS NULL` policies on implant tables. [P] `sis_sync_batches` count visible to anon in production. |
| VF-SEC-04 | SECURITY DEFINER functions callable by anon / missing search_path | **CONFIRMED** | [I] 97/101 definer fns anon-executable, 22 without `search_path`. anon soft-archived another facility's case via `fn_delete_or_archive_surgery`; facility-A admin ran reimbursement RPC on facility-B case. |
| VF-SEC-05 | Views bypass RLS | **CONFIRMED** | [I] 182/183 views not `security_invoker` (owner rights → RLS bypass). |
| VF-SEC-06 | Export audit logging broken | **CONFIRMED** | [I] `fn_log_export_audit_event` failed: `column "event_id" of relation "audit_logs" does not exist`; JS caller also passed positional args to an object API. |
| VF-SEC-07 | Plaintext full DB export incl. PHI | **CONFIRMED** | [S] `sqlExporter.js` dumped every table incl. patients. |
| VF-SEC-08 | App root loads unmasked patients for all roles | **CONFIRMED** | [S] `getPatients(facId)` without masked view. |
| VF-SEC-09 | Client role fallback to localStorage when RPC fails | **CONFIRMED** | [S] `rbacService._fetchPermissionsForUser`. |
| VF-SEC-10 | AI context sends PHI | **CONFIRMED** | [S] `geminiLive.js` sent raw DB context. |
| VF-SEC-11 | Demo auth usable in production | **REFUTED** | [S] `src/config/env.js:73` forces `enableDemoAuth=false` in production builds. No change. |
| VF-SEC-12 | `v_patients_minimum_necessary` leaks | **REFUTED** | [I] already `security_invoker` with role masking. |

## Database / migrations
| ID | Finding | Result | Evidence |
|---|---|---|---|
| VF-DB-01 | `schema_setup.sql` lacks legacy columns migrations reference | **NEW** | [I] 54 migration failures on a fresh DB until test-only `tests/db/prod_parity_bootstrap.sql` added them. Fresh-environment rebuild is not reproducible from repo alone. |
| VF-DB-02 | 033 duplicates policy from 032 | **NEW** | [I] `policy "facility_implant_price_schedules_select" already exists` → whole 033 rolls back on a fresh DB. Not fixed (historical migration; would need a forward fix). |
| VF-DB-03 | 123 value exceeds column | **NEW** | [I] `'COMPLETED_WITH_EXCEPTIONS'` (25 chars) > `VARCHAR(24)`; consistent with [P] 404 on `import_pipeline_batches`. |
| VF-DB-04 | Reports truncated at 1,000 rows | **CONFIRMED** | [S] `db.getSurgeries` single unpaged select (PostgREST max-rows). Fixed with paging. |
| VF-DB-05 | 179 views unused by frontend | **CONFIRMED** | [S] only 5 of 183 views referenced in `src/`. |

## Financial (Phase 1C)
| ID | Hypothesis | Result | Evidence |
|---|---|---|---|
| VF-FIN-01 | Revenue precedence wrong (write-off deducted from net/expected twice) | **CONFIRMED** | [L] engine scenario tests; `legacyCaseRevenue` replaces inline math in App.jsx. |
| VF-FIN-02 | `totalDirectCost` typo hides costs | **CONFIRMED** | [S] App reads `fin.totalDirectCost`, engine emits `totalDirectCosts`. |
| VF-FIN-03 | Cancelled cases counted in KPIs | **CONFIRMED** | [S] App `executiveOverviewMetrics`, `CommandCenter` loops. |
| VF-FIN-04 | Contribution margin labelled EBITDA | **CONFIRMED** | [S] KPI drill-downs, App table header. |
| VF-FIN-05 | OpEx loaded without facilityId | **CONFIRMED** | [S] 9 report views called `loadFacilityOpexConfig()` with no id. |
| VF-FIN-06 | Cash flow = accrual EBITDA | **CONFIRMED** | [L] test asserted `closing_cash == EBITDA`. |
| VF-FIN-07 | DSO hardcoded 0 | **CONFIRMED** | [S] `ar_days_dso: 0`. |
| VF-FIN-08 | Payer denial rate hardcoded 0 | **CONFIRMED** | [S] scorecard ignored computed `firstPassDenialRatePct`. |
| VF-FIN-09 | AR 90+ collapses 91-120/120+ | **CONFIRMED** | [S] claim bucketing. |
| VF-FIN-10 | Hardcoded reference date | **CONFIRMED** | [S] `DEFAULT_REFERENCE_DATE='2026-12-10'`. |
| VF-FIN-11 | ROI falsy fallback replaces real 0 | **CONFIRMED** | [S] `Number(x) || 42000`. |
| VF-FIN-12 | Preference-card join uses wrong surgeon columns | **CONFIRMED** | [L] 2 baseline tests pass in isolation after fix. |
| VF-FIN-13 | Expense variance colors inverted for cost lines | **CONFIRMED** | [S] ManagementPnlView. |
| VF-FIN-14 | Break-even view static | **CONFIRMED / NOT FIXED** | [S] BreakEvenView SVG uses hardcoded labels. |
| VF-FIN-15 | FCOTS hardcoded 100% | **CONFIRMED / NOT FIXED** | [S] requires wheels-in timestamps; DATA BLOCKED. |
| VF-FIN-16 | Booking/CaseCompleteness/BlockRelease field mismatches; Vendor props | **NOT VERIFIED** | Out of time box; carried to remaining work. |

## SIS
| ID | Hypothesis | Result | Evidence |
|---|---|---|---|
| VF-SIS-01 | Dates shifted by UTC/browser timezone | **CONFIRMED** | [S] `toISOString().slice(0,10)` in extractor; [L] test shows 21:30 EST → next day in UTC. Fixed. |
| VF-SIS-02 | Edge Functions missing | **CONFIRMED** | [S] extension calls 4 functions absent from `supabase/functions/`. |
| VF-SIS-03 | `sis_sync_batches` anon-exposed | **CONFIRMED** | [P] + [I]. Fixed by 176 (undeployed). |
