# Billing & Payment Modal Fix Plan

> **Task:**
> 1. Fix Billing & Payment modal (`Case #398` and all cases in `SurgeryScheduler.jsx`) not saving entered values and automatically closing.
> 2. Add a **List / Cards view toggle** to **Monthly Case Logs** in `SurgeryScheduler.jsx` (persisted in `localStorage`) so cases can be viewed as responsive cards without horizontal scrolling.
> **Phase:** Phase 1 — Plan updated (awaiting user approval before editing code).

---

## 1. Confirmed Root Causes (Cross-Verified by 3 Auditors)

### A. "Not Saving the Data" / Data Loss
1. **Silent column stripping masks missing/stale-cache DB columns (CRITICAL)**
   - [supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js#L13-L32), [supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js#L94-L136), [supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js#L5357-L5426)
   - `db.updateSurgeryBillingAndPayment` → `db.updateSurgery` → `executeWriteWithColumnFallback`.
   - On `42703` / `PGRST204` errors (missing migration `174`/`175`/`198` column or stale PostgREST schema cache), it silently deletes the missing column(s) — or **all 18 columns** in `MIGRATION_174_BILLING_COLUMNS` — retries, returns `{ error: null }`, and only emits a one-time `console.warn`.
   - `handleSaveBillingModal` ([SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L1501-L1518)) then fills `undefined` DB columns using `updatedRow?.field ?? billingPatch.field`, shows a green success toast, closes the modal, and lets values silently revert on reload (or stay `0` if the DB returned the old row value).
2. **Double `db.updateSurgery` DB write on every save**
   - [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L1500-L1522) calls `db.updateSurgeryBillingAndPayment` (which calls `db.updateSurgery`) and then immediately calls `await onUpdate(billingModalSurgery.id, normalizedPatch)`.
   - [App.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L8793-L8797) calls `db.updateSurgery(id, updates)` a **second time** instead of only syncing local state when already saved.
3. **Clearing fields cannot persist (`''` → `undefined`)**
   - [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L1475-L1498) & [supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js#L212-L289) skip empty strings/`undefined`/`null`, so clearing an existing number, `remittance_date`, `statement_date`, `prepayment_reference`, or `carc_codes` leaves the old DB value intact.
   - Clearing `prepayment_date` while `patient_prepayment > 0` silently replaces it with today's UTC date.
   - `openBillingModal` ([SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L1456)) defaults `prepayment_method` to `'CARD'` even when `patient_prepayment === 0`.
4. **Stale closure & destructive clamping in `patient_prepayment` `onChange`**
   - [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L4859-L4878) reads `billingForm.patient_prepayment` outside `setBillingForm((prev) => ...)`, and clamps `patient_balance` to `0` on every keystroke (overtyping and backspacing permanently alters `patient_balance` and `patient_paid`).
5. **Stale `formData` in underlying Edit Surgery Log form**
   - Saving the Billing modal updates `editingSurgery` ([SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L1523-L1525)) but **does not** sync `formData` (`patientPrepayment`, `prepaymentDate`, `prepaymentMethod`, `prepaymentReference`). Clicking **Save Changes** on the Edit form afterward can overwrite the saved billing values.
6. **`discount_amount` omitted from `App.jsx` `mappedSurgeries`**
   - [App.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L3220-L3252) copies all Migration `174`/`175` columns into `mappedSurgeries` but omits `discount_amount` (Migration `198`), resetting Edit Case `discountAmount` back to `0` on reload.
7. **Missing `ensureAuthSession()` in `db.updateSurgery`**
   - [supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js#L1132) omits `await this.ensureAuthSession()` (unlike sibling write helpers).
8. **Off-screen inline `billingToast`**
   - [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L2272-L2303) renders at the top of the page instead of `position: fixed`, hiding save error/success feedback when scrolled down.

### B. "Popup Automatically Closes"
1. **PRIMARY — Backdrop `onClick` closes on drag-select release**
   - [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L4700): `onClick={() => !billingSaving && setBillingModalSurgery(null)}` has no `onMouseDown` origin check. Dragging inside an input (e.g., highlighting `0` to type a new amount) and releasing slightly outside the modal fires `click` on the backdrop and discards all unsaved edits immediately.
2. **SECONDARY — Full `<SurgeryScheduler />` unmount on object-reference reload**
   - [App.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L3063), [L3602](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L3602), [L3814](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L3814): `loadDatabaseData`'s `useEffect` depends on `[authUser, activeFacility]` object references and calls `setLoading(true)`, unmounting the entire app tree if `loadFacilities` sets a new object reference for the same facility ID.

### C. Modal UI Defect (Visible in Screenshot)
- **`PREPAYMENT DATE / REF` clipping** ([SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L4849-L4915), [SurgeryScheduler.css](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.css#L130-L141)): 3-column grid inside a `640px` modal leaves only `82px` total (`54px` content width after `28px` padding) for `<input type="date">`, clipping `mm/dd/yyyy` and the calendar icon.

### D. Monthly Case Logs — Cards View Request
- Currently **Monthly Case Logs** ([SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L4163-L4645)) only renders a wide `<table className="data-table">`, clipping `Billing / Payment` and `Actions` horizontally on standard laptop viewports.
- Adding a **List / Cards toggle** (`LayoutGrid` / `List` icons, persisted in `localStorage` under `asc_case_log_view_mode`) lets users switch seamlessly between the table and responsive case cards showing every field (MRN, Date/Time, Status, Surgeon, CPTs/Cosmetic badge, Occupancy + Turnover badge, Tray Cost, Total Price, full Billing/Payment + Prepay + CARC breakdown, and all row action buttons) with shared search and pagination.

---

## 2. Proposed Changes (Phase 2 — After Approval)

1. **`src/lib/supabase.js`**
   - Add optional `{ strictColumns = false }` / return-metadata support in `executeWriteWithColumnFallback` and `updateSurgeryBillingAndPayment` so **any silently dropped billing column is surfaced loudly** (`SCHEMA_COLUMNS_MISSING` error listing exact missing columns + Migration 174/175/198 hint) instead of returning fake success.
   - Add `await this.ensureAuthSession();` at the start of `db.updateSurgery`.
   - Allow explicit `null` clearing in `normalizeSurgeryBillingPatch` for nullable numeric, date, text (`prepayment_reference`, `carc_codes`), and `prepayment_method` fields (while still ignoring `undefined`).
2. **`src/components/SurgeryScheduler.jsx`**
   - Track `billingBackdropMouseDownRef` (`onMouseDown={(e) => { billingBackdropMouseDownRef.current = e.target === e.currentTarget; }}`) and close on backdrop `onClick` **only** when both `mousedown` and `click` occurred directly on the backdrop and `!billingSaving`.
   - In `handleSaveBillingModal`:
     - Pass `strictColumns: true` to `db.updateSurgeryBillingAndPayment` and stop masking missing DB columns with `?? billingPatch.field`.
     - Map cleared inputs (`''`) to explicit `null` (preserving `0` as `0`) for nullable fields; stop silently replacing cleared `prepayment_date` with today's UTC date unless user sets it.
     - Stop double-writing to Supabase: use a state-only sync callback (`onUpdate(..., { skipPersist: true })` or `setSurgeries` update) after `db.updateSurgeryBillingAndPayment` succeeds.
     - Sync updated prepayment/billing fields into `formData` when `editingSurgery?.id === billingModalSurgery.id` so a subsequent Edit Case save cannot overwrite them.
   - In `openBillingModal`: do not force `prepayment_method = 'CARD'` when `patient_prepayment` is `0` (keep `''` with placeholder `"— Select Method —"`).
   - Fix `patient_prepayment` `onChange`: use `prev.patient_prepayment` inside `setBillingForm((prev) => ...)` and snapshot base `patient_paid` / `patient_balance` when the modal opens so overtyping + backspacing recalculates cleanly without destructive clamping.
   - Change `billingToast` to `position: 'fixed'` (bottom-right, high `zIndex`) so save errors/confirmations are always visible.
   - Fix `PREPAYMENT DATE / REF` clipping: widen modal `maxWidth` to `'720px'` (capped at `'95vw'`) and lay out the prepayment box as a responsive 2×2 grid (`Patient Prepayment ($)` + `Prepayment Method` on row 1, `Prepayment Date` + `Prepayment Reference #` on row 2) so the date picker has full room.
   - **Monthly Case Logs List / Cards toggle:**
     - Add `caseLogViewMode` state (`'list' | 'cards'`, default `'list'`, persisted in `localStorage` key `asc_case_log_view_mode`) with a crisp segmented toggle button right in the **Monthly Case Logs** header (`List` / `Cards`, teal active state — Zero-Purple).
     - Extract a shared case-display helper so both Table rows and Cards render identical CPTs, financials, turnover source pill (`Manual` / `Default 25m` / `Default gap`), Billing/Payment breakdown (Claim/Payment status, Ins paid/pend, Pat paid/bal, Prepay, CARC), and action buttons (`Edit`, `Billing & Payment`, `Notes`, `Timeline`, `Pre-Bill`, `Complete`, `Cancel`, `Delete`).
     - Render Cards in a responsive grid (`grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr))`) with shared month search, `Show:` selector, CSV export, and pagination controls.
3. **`src/components/SurgeryScheduler.css`**
   - Add scoped styles for `.case-log-view-toggle`, `.case-cards-grid`, `.case-log-card`, and responsive mobile polish (Zero-Purple teal/amber/slate palette, dark/light CSS variables).
4. **`src/App.jsx`**
   - Add `discount_amount` to `mappedSurgeries` ([App.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L3220-L3252)).
   - Update `SurgeryScheduler` `onUpdate` to accept an optional 3rd param `{ skipPersist = false }` so `handleSaveBillingModal` updates React state without issuing a duplicate DB write.
   - Guard `loadDatabaseData`'s `useEffect` against object-reference churn (depend on `authUser?.id` and `activeFacility?.id`, and only show full-app loading spinner on initial load / actual facility ID switch, never unmounting open modals on background reference refresh).
4. **Tests (`tests/billing-payment-modal.test.js`)**
   - Verify `normalizeSurgeryBillingPatch` preserves `0`, allows explicit `null` clearing, enforces `patient_paid >= patient_prepayment` only when intended, rejects invalid statuses.
   - Verify strict missing-column detection surfaces missing Migration `174`/`175`/`198` columns instead of faking success.
   - Verify `SurgeryScheduler.jsx` backdrop close requires `mousedown` on backdrop, no double write on billing save, `discount_amount` mapped in `App.jsx`, and clean prepayment recalculation math.
5. **Production DB Verification SQL (included in final report — user runs in Supabase SQL Editor if needed)**
   - Read-only check verifying all 18 columns from migrations `174`, `175`, and `198` exist on `public.surgeries`, plus `NOTIFY pgrst, 'reload schema';`.

---

## 3. Verification Plan
- Run new `tests/billing-payment-modal.test.js` + existing relevant test suites (`node --test`).
- Run ESLint on modified JS/JSX files.
- Run `python .agents/skills/vulnerability-scanner/scripts/security_scan.py .`.
- Run `npm run build` (and confirm `dist/` includes both the latest `App.jsx` and `SurgeryScheduler.jsx` fixes).
