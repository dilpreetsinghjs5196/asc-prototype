# Report Generation History

Reuses migration 138 tables, extended additively by 181.

| Table | Written by | Content |
|---|---|---|
| `rpt_executions` | `fn_record_report_run` | facility, report id/version, calculation version, period, as-of, filters (JSON, no PHI), status COMPLETED/FAILED, row count, completeness, phi_included, error message, generated_by_uid, timestamps |
| `rpt_export_artifacts` | same, success only | format PDF/XLSX/CSV, file name, byte size, SHA-256 of the exact bytes downloaded, watermark flag (set when completeness ≠ COMPLETE) |
| `rpt_access_audit` | same, including denials | action, actor, report, outcome |

Files themselves are **not stored** server-side (no public storage). Regenerate re-runs from current data; the SHA-256 lets anyone prove a file in hand matches the recorded run.

Ordering in `exportReport`: authorize → generate → audit (176) → record (181) → download. If audit or history fails, nothing downloads (fail closed). Generation failures are recorded as FAILED.

`fn_list_report_runs(facility, limit ≤ 200)`: member-only, filtered to access levels the caller's role holds.
