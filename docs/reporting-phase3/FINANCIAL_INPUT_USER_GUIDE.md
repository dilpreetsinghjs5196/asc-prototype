# Financial and Operational Inputs: User Guide

Where: **Report Center → Report inputs → Financial Inputs Center**. What you can do depends on your role; the server enforces it even if a button is visible.

## Who does what

| You are | You can |
|---|---|
| Finance | enter and submit financial inputs, import files |
| CFO, facility / org admin | enter, submit, approve or reject financial inputs (not your own) |
| Scheduler, clinical manager | enter and submit operational planning assumptions |
| Clinical director, admins | approve or reject operational assumptions (not your own) |
| Everyone else in the facility | view operational assumptions; financial inputs only with financial report access |

## Enter an input

1. Open the **Inputs** tab and choose the item (for example *Rent*, *Revenue growth %*, *Planned staffed hours per room per day*).
2. Enter the value, the effective date and, for monthly items, the month; for forecasts, the forecast year (1 to 5).
3. Choose the **source** (general ledger, bank statement, loan agreement, management estimate, ...) and add a reference.
4. Forecasts and planning figures must be marked **Assumption**.
5. Save (DRAFT), then **Submit** for approval.

## Approve or reject

Pending items show **Approve** and **Reject** to approvers. You cannot approve an item you created or last changed. Rejecting requires a reason. Approving a new version replaces the old one from that moment; the old version stays in history.

## Scenarios

Conservative and optimistic forecasts each need their own approved *Scenario revenue-growth adjustment* (label CONSERVATIVE or OPTIMISTIC, in percentage points). Without it, that scenario is shown as not provided.

## Import from Excel or CSV

1. **Import** tab → choose file (values only are read; formulas and macros are ignored).
2. Map columns (key, value, dates, source, label). The preview flags invalid rows, money parsing problems and forecast rows marked as actuals.
3. Import: all rows are saved as DRAFT in one step, or none are; rows identical to existing ones are skipped. Then submit them.

## Settings previously kept in this browser

**Local review** lists values found in this browser (old facility settings, old Report Center inputs, old operational inputs). They are candidates only. Choose a category where asked, correct the date, select the rows and import. Nothing is uploaded without this step. A block schedule kept in the browser cannot be imported here; enter blocks in the OR block schedule.

## Operating room schedule

Opening hours, closures, overtime and surgeon blocks are entered in the existing OR screens (room staffing windows, closures, block schedule). Report Center shows how many rooms and blocks it found. Days without staffing hours have no available time, and utilization for them is shown as unavailable.

## What reports do with inputs

Only approved inputs effective on the report date are used. A missing input makes the dependent figures **Unavailable**; nothing is guessed. Assumptions are labelled in every format. Reproducing an old report uses the inputs that were approved at that time.

## History

The **History** tab lists every save, submission, approval, rejection, supersession, import and denied attempt with user, role and time.
