# Browser Defect Resolution (Phase 1C, Step 2)

Environment: Vite dev server `http://127.0.0.1:5199`, demo auth, Supabase URL pointed at an **unreachable** local backend (`http://127.0.0.1:54321`, nothing listening) so every live call fails deterministically. Chrome DevTools automation, isolated context. Sweep = 158 sidebar routes.

## 1. Routes rendering `undefined` / `NaN`

### 1a. AI Evidence & Citations — **real defect, fixed**
| Item | Detail |
|---|---|
| Component | `src/components/AIEvidenceCitationsView.jsx` |
| Symptom | Citation cards showed `undefined` for field path / claimed value |
| Root cause | The **live** mapper (≈ line 92) built citation objects without `fieldPath` or `claimedValue`, and asserted `VERIFIED`, `confidenceScore: 98` and a synthetic `verificationHash` that no verification step produced. |
| Fix | Live rows now carry `sourceRecordKey: surgeries#<id>`, `statementContext`, `fieldPath: 'surgeries.expectedNetRevenue'`, `claimedValue`, `calculationFormula`; status is `UNVERIFIED`, `confidenceScore: null`, `verificationHash: null`. The card renders “Not scored” and “Not recorded” for missing values; the pill shows “Unverified” unless genuinely `VERIFIED`. No mock data was substituted. |
| Production impact | Yes — any facility with live surgeries saw `undefined` text and a false “Verified 98%” claim. |
| Test | Route re-swept: 0 `undefined`/`NaN`. `vite build` pass. Full unit suite pass. |

### 1b. Financial Test Cases — **false positive, no change**
The detector matched the literal test description “zero NaN/negative leakage”. Rendered values were numeric. No code change.

## 2. Handled fetch errors (“17 routes”)
**Finding:** the original Phase 1B sweep logged console errors asynchronously and attributed each to the *next* route visited, so the 17-route list was off by one. The Phase 1C sweep (detached in-page runner, per-route network capture) attributes correctly.

**Result of the corrected sweep:** 0 crashes, 0 `undefined`/`NaN`, 84 failed requests, 12 handled console errors — **all** `status 0 / ERR_CONNECTION_REFUSED` against the deliberately unreachable backend. No 4xx/5xx was observed because no backend existed. See `NETWORK_ERROR_INVENTORY.csv` for each endpoint.

**True error sources** (components that log on fetch failure): BlockScheduleModelView, CPTManagement (×2), InstructionPanel, OTCostManagement, PatientManagement, RoomStaffingWindowsView, StaffManagement, SurgeonFinancialScorecardView, SurgeonImplantVarianceView, SurgeonIntelligenceView, SurgeonManagement.

**Diagnostic defect fixed:** these components logged `console.error(err)` with Supabase error objects that serialised as `[object Object]`, hiding status/code. New `src/utils/describeDataError.js` formats `HTTP <status> | code=<code> | <message> | hint=<hint>`; 12 call sites and `src/lib/supabase.js:2948` now use it. Errors still surface; nothing is swallowed or replaced with mock data.

**Production impact:** unknown until run against a real backend. These paths fail only on network failure or RLS denial; with the Phase 1B RLS changes (176), a user lacking membership would now see these handled errors instead of other facilities' data — intended.

## 3. Additional defect found by workflow tests — WF-1C-01 (silent save failure)
| Item | Detail |
|---|---|
| Path | `db.updateSurgeryBillingAndPayment` → `db.updateSurgery` → `PATCH /rest/v1/surgeries` |
| Root cause | Pre-existing policy `Tenant Scoped Surgeries Update` (migration 009) blocks non-admin roles (biller, coder, …) from updating `Completed` / `Billed` / `Void` cases. PostgREST returns **200 with zero rows**; `updateSurgery` returned `null` and the UI reported success. |
| Fix (client) | `updateSurgery` now throws `RLS_UPDATE_FILTERED` with an explanatory message when the update returns zero rows. |
| Open decision | Product must decide whether billers may post payments on completed cases (needs a billing-column RPC) or posting is admin-only. Tracked in readiness doc. |
| Test | `tests/db/workflow_integration.test.js` “WF-1C-01” proves the filter; W3/W4 prove posting works for facility admins. |
