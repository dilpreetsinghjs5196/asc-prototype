# ASCANALYST Extractor v3.0 — Monthly Batch + Approval Import

## Install
1. Extract ZIP and open Chrome > chrome://extensions.
2. Disable/remove the earlier version. Enable Developer Mode > Load unpacked; select `ASCANALYST-Extractor-v3.0`.
3. Refresh the authorized SIS tab. Work with minimum required patient data under your organization’s policies.

## Daily processing
Navigate to SIS Schedule Grid on the target date. Click **Process all scheduled surgeries**. This preserves daily batch functionality and PDF extraction.

## Entire month
1. In SIS Schedule Grid, use SIS's date selector to show **the first selectable day of the target month** (for example, August 3, 2026, if August 1–2 are disabled).
2. In ASCANALYST's **Process entire month**, choose the same month/year.
3. Click **Process entire month**. The extension reads that day's cases, extracts invoice PDFs, and uses SIS's `#crIconAddDay` to advance. Dates skipped by the SIS picker are recorded in the audit, not assumed empty, and no whole-browser page reload is deliberately requested.
4. Wait for completion; download monthly CSV and audit. If the SIS session/date navigation breaks, extraction stops and retains completed work in session storage. Keep the same Chrome tab open while running.
5. Do not assume disabled dates have no cases. Check unverified dates in the audit. Month runs are limited to 2026, to match the supplied master workbook.

## Update existing Excel master workbook
1. Extract the current invoice, complete a daily batch, or complete a monthly run.
2. Choose **Current extracted invoice**, **Completed surgery batch**, or **Completed monthly extraction** in Excel import source.
3. Select the original 14-tab `.xlsx` file. Proposed missing surgeries appear as **unchecked approval choices**.
4. Check only cases whose MRN, date, and procedure are correct. Click **Download updated XLSX**.
5. Open **SIS Import Review** in the downloaded file. Unapproved/conflicting cases remain in the audit.

Approved new cases fill a vacant preformatted row in the matching month and **2026** sheets; existing records are not shifted. If both worksheets do not have a safe blank row, a case is not inserted and is flagged. Only DOS, MRN, surgeon, CPT and description are added; ledger charges are not treated as collected revenue. Existing formulas, populated rows, and workbook package parts are retained. Dashboard formulas are not reconstructed and may not include added blank-template records automatically; validate its totals in Excel.

### Limitations and verification
- Month processing has been syntax checked and PDF parsing tested against the supplied sample, but **not live-tested across a complete month in SIS**.
- Browser-saved session state can be lost if Chrome or the extension service worker session storage resets. Run controlled small tests before a complete month.
- This workbook merge conservatively fills existing blank formatted slots and does not shift chart/data ranges or expand formula ranges. Recalculate and validate the Dashboard, annual totals, and surgeon contribution after import.
- Do not use this extension for records you are not authorized to access; store downloads securely.

## v3.0 date reader fix
- Fixed the injected date reader: month name lookup now lives inside the function executed in the SIS tab.
- Reads the visible Schedule Grid heading within `#crDatePicker .date-picker-display`, with textContent fallback.
- No changes to previously working daily batch, PDF parser, or Excel import logic.

## v3.1 monthly MRN review handling
Monthly extraction records schedule appointments without a readable MRN as NEEDS_REVIEW and does not open them or infer their patient identity. It continues to process MRN-identified cases and the remaining dates; monthly CSV/audit reports include review entries. A month with review records must not be treated as fully verified.


## v3.4 Excel safeguards
Approved new records are inserted before the monthly and annual section subtotal rows. Workbook formula references are shifted, section SUM formulas rebuilt, Dashboard monthly counts and totals become formulas, and Excel is asked to recalculate on opening. Pre-existing financial amounts are preserved and new financial amounts are left empty until validated. User approval remains mandatory. Review the generated SIS Import Review worksheet and validate the Dashboard in Excel before financial use.


## v3.4 checkpoint behavior
Monthly progress is backed up to chrome.storage.local after each completed date and when stopped. To resume, navigate SIS to the first unprocessed date AFTER the last completed date, pick the same month, and click **Resume saved month**. This is user-assisted recovery; it does not automatically choose the next SIS date. Do not share extension storage with unauthorized users.

Complex worksheet structures (conditional formatting, data validation and drawings in target sheets) now cause that record to stay review-only rather than risk workbook corruption. Missing annual month sections remain audit-only.
