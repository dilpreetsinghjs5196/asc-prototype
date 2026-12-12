# Export Security Remediation (Phase 1B, Step 4)

## Controls implemented
| Requirement | Implementation |
|---|---|
| Server-enforced authorization | `public.fn_authorize_export(facility, type, contains_phi)` (migration 178). SECURITY DEFINER, uses `auth.uid()`, revoked from PUBLIC/anon. |
| Membership check | Requires an active `facility_memberships` row (super_admin fallback). Otherwise returns `NOT_A_FACILITY_MEMBER`, `UNAUTHENTICATED` or `FACILITY_REQUIRED`. |
| Role-based PHI | `phi_allowed` only for super_admin, org_admin, facility_admin, billing_rcm and biller. |
| Minimisation / masking | `src/utils/secureExport.js` drops PHI columns by default, using explicit `phiHeaders` plus header patterns (name, MRN, DOB, SSN, address, phone, email, member ID, guarantor, notes). |
| Explicit authorization for PHI | PHI is included only if the server returns `phi_allowed` **and** `VITE_ENABLE_PHI_EXPORTS=true`. The flag defaults to off. |
| Audit logging | Every export calls `db.logExportAuditEvent` (176) with row count, removed columns, role and filters. **If the audit write fails, no file is produced (fail closed).** |
| CSV formula injection | Cells starting with `= + - @ TAB CR` are prefixed with `'`; real numbers are kept; all cells RFC 4180 quoted; CRLF; BOM. |
| Secure generation | Blob plus object URL, revoked immediately. No `data:` URIs. |
| Feedback | `ExportStatusToast` (mounted in App). No `alert()`. |

## Components remediated
- **Directly wired:**
  - PatientBalancesView (Patient Name, MRN, Guarantor)
  - SurgeryScheduler monthly CSV (Patient MRN)
- **Via `secureLegacyCsvExport`:** 16 report views. Each now unquotes legacy cells and re-sanitises them.
  - PaymentAdjustment, Edi835Remittance, AppealsWorkflow, PatientArRecovery, MissingSecondaryPayment, DenialRecoveryPrioritization
  - ClaimsModel, DenialsModel, ArAging, RevenueLeakage, Edi837Ingestion, CarcRarcModel
  - UnbilledCaseDetection, FinancialCompleteness, ContributionPerOrHour, RecoveryEvidenceTimeline, PayerUnderpaymentPatterns
- **SisChromeExtractorPanel:** alignment-audit CSV ("Field Diffs" treated as PHI).

## Unsafe pathways disabled by default
- **Browser SQL dump.** Requires `VITE_ENABLE_SQL_EXPORT=true` **and** a server-confirmed admin role.
- **SQL PHI-restricted list.** Extended for indirect identifiers:
  - surgery_financial_snapshots, case_surgeons, case_staff_assignments
  - agent_tasks, agent_runs, agent_approvals
  - staff_credentials, staff_time_off, staff_shifts, surgeon_time_off
  - These are in addition to patients, surgeries, claims, audit_logs and `*_phi`.

## Remaining
- Export sites without PHI references are not yet sanitised:
  - SurgeonManagement, surgeon scorecards, StaffManagement, AuditLogViewer
  - DecisionLedger, CalculationVersioning, ModuleOverview, AIAnalyst, BlockUtilization, ExcelCsvImport, RecommendationOutcomeTracking
  - App surgeon-performance CSV
- **AuditLogViewer and StaffManagement need review** for workforce PII.
- XLSX/PDF/print exports were not covered.
- PHI-flag governance is an organisational decision.

## Tests
- `tests/secureExport.test.js` (9)
- `tests/db/rls_isolation.test.js` (+2 for migration 178)
