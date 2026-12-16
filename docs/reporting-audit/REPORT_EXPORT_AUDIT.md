# Report Export Capabilities, Filtering & Scheduled Delivery Audit

**Scope:** PDF (`jspdf` v4.2.1), Excel (`xlsx` v0.20.3), CSV, JSON, Markdown, Print (`window.print()` & `@media print`), SQL exports, Enterprise Reports (`H0–H9`), global/view filtering, and scheduled report execution.

---

## 1. Export Technology Inventory

| Format | Packages / Mechanisms Used | Observed Implementations | What Works | Critical Missing Elements |
|---|---|---|---|---|
| **PDF** | `jspdf` (`4.2.1`), **0** `html2canvas` usages | [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L681-L790) (`downloadNotesAsPDF`) — **only 1 PDF generator in the entire app** | Vector text layout for single-case Pre-Op/Post-Op notes + generation timestamp + `logExportAuditEvent` call | Zero PDF exports for financial statements (P&L, Cash, BvA), RCM/AR aging, OR/block reports, Surgeon/Payer scorecards, or multi-case logs. Notes PDF omits facility name, reporting filters, and HIPAA confidentiality notice. |
| **Excel (`.xlsx`)** | `xlsx` (`0.20.3`) | [PatientManagement.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/PatientManagement.jsx#L360-L388) — **only 1 `.xlsx` exporter** (`excelParser.js`, `CPTUpload.jsx`, `OTCostManagement.jsx` are import-only) | Respects `!canViewPHI` masking and calls `db.logExportAuditEvent` | Raw `json_to_sheet` dump with zero report title row, facility header, reporting period, filter banner, KPI summary, totals row, or confidentiality footer. No financial/RCM/OR `.xlsx` exports exist. |
| **CSV** | Native JS Blob downloads | [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx#L4045-L4140) (monthly cases + **only CSV with a `TOTAL` row**) + **~24 flat CSV exporters** across RCM, Surgeon, Ledger, Claims, Aging, Audit, and Settings views | Clean detail rows exported from active filtered state | `~24` RCM/Surgeon CSVs emit **raw flat headers + rows only**: missing facility name, report title, period, timestamp, applied filters, KPI summary, financial totals row, and confidentiality notice. `SurgeryScheduler` CSV & `PatientBalancesView` CSV export raw MRNs/names **without PHI permission check or `logExportAuditEvent`**. |
| **Print (`window.print()`)** | Native `window.print()` + 8 `@media print` CSS files | `BoardReportingView.jsx`, `RoiValueReportView.jsx`, `ModuleOverviewAnalysisView.jsx`, `IntegrationFrameworkView.jsx`, and `showOverview` drawers of `SurgeonFinancialScorecardView`, `SurgeonImplantVarianceView`, `SurgeonIntelligenceView`, `StaffManagement`, `SurgeonManagement` | Hides UI navigation Chrome cleanly | Prints current visible browser DOM only; injects no print header (facility/period/filters), timestamp, or HIPAA confidentiality banner. **140+ views** have no print stylesheet. |
| **Markdown (`.md`)** | `buildMarkdownBrief` (`ModuleOverviewAnalysisView.jsx:26-52, 125-136`) | Available on Overview & AI Analysis view for every module | Includes title, facility name, health score, thesis, KPIs, root causes, playbook recommendations | Omits reporting date range, applied filters, timestamp, detail records, and confidentiality notice. |
| **Enterprise Report Stubs (H0–H9)** | `ReportingArchitectureView`, `DailyAdminBriefView`, `WeeklyRevenueLeakageReportView`, `MonthlyCfoReportView`, `SurgeonScorecardReportView`, `PayerScorecardReportView`, `CptEconomicsReportView`, `OrBlockReportView`, `DenialArReportView`, `BoardPackageReportView` | `Generate` / `Dispatch` handlers in `src/services/*ReportService.js` | Simulates file naming & SHA-256 provenance badges in memory | **ZERO actual file export or print button exists in any of H0–H9.** Clicking Dispatch creates a fake in-memory metadata row (`file_name: "*.pdf"`, hardcoded `byte_size`, `DELIVERED`) with no file built or downloaded. |
| **SQL Dump (`.sql`)** | `src/utils/sqlExporter.js` (active in `Settings.jsx:306`) | Exports `facilities`, `patients`, `surgeries`, `audit_logs`, `users`, `facility_memberships`, etc. as plaintext SQL `INSERT` statements | Includes facility & timestamp SQL comments | `databaseBackup.js` was quarantined for HIPAA, yet plaintext `sqlExporter.js` remains active; calls `db.logExportAuditEvent` with wrong positional arguments (breaking audit metadata). |

---

## 2. Section 8 Export Completeness Checklist

Evaluating all **72** reports that expose *some* export/print trigger (`38.3%` of 188; `116` have `None`):

| Required Metadata / Content Element | Compliance Across App Exports |
|---|---|
| **Facility Name** | Partial (`PatientManagement` filename, `ModuleOverviewAnalysisView` MD, `sqlExporter`; absent in ~24 CSVs & `SurgeryScheduler` PDF/CSV) |
| **Report Title** | Partial (`SurgeryScheduler` PDF, `ModuleOverviewAnalysisView` MD; absent in all CSV/XLSX dumps) |
| **Reporting Period & Applied Filters** | **Absent across virtually all exports** (filename may contain month/date; filters & period headers never embedded inside CSV/XLSX/Print) |
| **Generation Timestamp** | Partial (`SurgeryScheduler` notes PDF & `sqlExporter`; absent in CSVs & XLSX) |
| **Summary KPIs** | Present only in Markdown Brief (`ModuleOverviewAnalysisView`) & browser Print screens; **absent in all CSV/XLSX files** |
| **Detailed Records** | Present in CSVs & XLSX; absent in Markdown briefs & Print summaries |
| **Financial / Operational Totals** | Present **only** in `SurgeryScheduler` monthly CSV (`TOTAL` row); **absent in all 24+ RCM/Surgeon/Financial CSVs & XLSX** |
| **Confidentiality / HIPAA Notice** | **Missing from every PDF, XLSX, CSV, Markdown, and Print export in the codebase** |
| **Export Audit Logging (`logExportAuditEvent`)** | Present **only** in `PatientManagement`, `StaffManagement`, `SurgeonManagement`, `SurgeryScheduler` (notes PDF only), and `sqlExporter` (buggy args). **Absent across 24+ RCM/Financial CSVs.** |

---

## 3. Filtering Architecture Coverage (`App.jsx` vs. Database)

| Filter Dimension | Database / API Level (`supabase.js`) | Global `App.jsx` State | View-Local Client State | Notes |
|---|---|---|---|---|
| **Facility** | **Yes** (`.eq('facility_id', targetFac)`) | Yes (`activeFacility`) | Yes | Single facility only; zero `"ALL / Consolidated"` query |
| **Date Range (Start – End)** | **No** | **No** | Selected views only | `db.getSurgeries()` loads all rows (1,000-row PostgREST risk) |
| **Calendar Year / Month / Day / Week** | **No** | **Yes (Client JS)** | `SurgeryScheduler` (Month accordions) | Filtered in browser `useMemo` (`App.jsx:1130`); `CommandCenter` duplicates filtering (`L39-77`) |
| **Quarter (`Q1–Q4`)** | **No** | **No** | **No** | Missing across `App.jsx` and `supabase.js` |
| **Surgeon / Specialty / Payer / CPT / OR / Status** | Partial (`getCPTCodes` paginated; `getSurgeries` unfiltered) | **No global filters** | Local client filters per component | Inconsistent enum coverage (`SurgeryScheduler` vs `ClaimsModelView` vs `liveCaseLogAnalyticsService`) |

---

## 4. Scheduled Automated Reporting (`0%` Execution Backend)

- **UI / Metadata Stubs Only:** [supabase/migrations/138_reporting_architecture.sql](file:///d:/asc-prototype%20(2)/asc-prototype/supabase/migrations/138_reporting_architecture.sql#L68-L90) defines `public.rpt_schedules` (`cadence`, `cron_expression`, `delivery_channel`, `recipient_emails_json`), and `ReportingArchitectureView.jsx` (`reportingArchitectureService.js:703-803`) creates/toggles schedules **solely in browser memory**.
- **Zero Delivery Infrastructure:**
  - `0` `pg_cron` or `cron.schedule` definitions in SQL migrations.
  - `0` `net.http_post` / webhook dispatch triggers.
  - `0` email dependencies (Nodemailer, Resend, SendGrid, SES, SMTP) in `package.json` or Supabase.
  - Only 1 Supabase Edge Function (`gemini-proxy`) exists; no automated scheduled report generator/mailer exists.
