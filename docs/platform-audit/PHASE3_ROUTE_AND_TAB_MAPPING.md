# Phase 3 — Route & Tab Mapping

**Audit Baseline:** Commit `90b7589` (`src/data/navigationConfig.js` + `src/App.jsx`)

---

## 1. Existing Route Aliases (`TAB_ALIASES` in `src/data/navigationConfig.js`)
| Legacy Route | Canonical Target (`resolveTabId`) | Status |
|---|---|---|
| `ai_agent` | `ai_ops_analyst` | Active |
| `dq_financial_completeness` | `financial_completeness` | Active |
| `reports` | `report_center` | Active |

---

## 2. Proposed Additional Stage C Route Aliases & Tab Deep-Links
To preserve 100% backward compatibility with bookmarks, URLs, and existing tests when consolidating into the 15 workspaces:

| Legacy / Micro Route | Target Workspace | Target Tab Key | Notes |
|---|---|---|---|
| `surgeon_management` | Surgeon Intelligence (`surgeon_intelligence`) | `directory` | Resolves orphaned header title in `App.jsx` |
| `financial` | Financial Intelligence (`management_pnl`) | `overview` | Legacy section stub |
| `cpt` | CPT Intelligence (`cpt_intelligence`) | `overview` | Legacy section stub |
| `supply` | Supply & Implant Intelligence (`case_implant_usage`) | `overview` | Legacy section stub |
| `data` | Data Quality & Integration (`data_quality_framework`) | `overview` | Legacy section stub |
| `patients` | Surgical Case Management (`cases`) | `patients` | Links unmapped `patients` route into Case Mgmt |
| `recovery_cases` | Revenue Cycle Management (`revenue_leakage`) | `recovery_timeline` | Links `RecoveryEvidenceTimelineView` |
| `variance_validation` | Revenue Cycle Management (`revenue_leakage`) | `variance_validation` | Links `PaymentVarianceValidationView` |
| `payer_scorecard_report` | Report Center (`report_center`) | `PR-14` / `payer_scorecard_report` | Direct report preset |
| `cpt_economics_report` | Report Center (`report_center`) | `PR-15` / `cpt_economics_report` | Direct report preset |
| `or_block_report` | Report Center (`report_center`) | `PR-16` / `or_block_report` | Direct report preset |
| `denial_ar_report` | Report Center (`report_center`) | `PR-17` / `denial_ar_report` | Direct report preset |
| `board_reporting` | Report Center (`report_center`) | `board_package` | Consolidate with `board_package_report` |
| `calculation_versioning` | Administration (`facility_financial_settings`) | `calculation_versioning` | Governance tab |
| `reporting_architecture` | Administration (`qa_plan`) | `reporting_architecture` | Governance tab |
| `ai_permissions`, `ai_tool_definitions`, `ai_evidence_citations`, `ai_hallucination_rules`, `ai_human_approval`, `ai_voice_architecture` | AI Intelligence (`ai_analyst`) | `governance` | Consolidated AI Governance sub-tabs |
| `recommendation_evidence`, `recommendation_outcomes` | AI Intelligence (`recommendation_priority`) | `evidence` / `outcomes` | Consolidated Recommendation lifecycle tabs |
| `rcm_test_cases` .. `change_management` (13 QA/Ops playbooks) | Administration (`qa_plan`) | `playbooks` | Grouped under QA & Release Management workspace |

---

## 3. Shared Workspace Context Contract (Stage C)
When switching tabs inside any workspace or drilling down across workspaces, `WorkspaceContext` will preserve:
- `selectedFacilityId` (mandatory tenant scope)
- `selectedMonth` / `dateRange` (`startDate`, `endDate`)
- `surgeonId` / `specialty` / `cptCode` / `payerId` / `operatingRoomId` (filtered to only relevant controls per workspace)
- `activeWorkspaceTab` synced with URL query/hash or `App.jsx` state so browser back/forward navigation works cleanly.
