# ASCANALYST — Live Data Validation & Dummy-Data Audit Report

## 1. Hardcoded / Mock Data Inventory & Isolation Status
| Symbol / File | Purpose | Live-Mode Isolation | Risk |
|---|---|---|---|
| `INITIAL_SURGERIES` (`src/App.jsx:321-350`) | Initial state while loading | Replaced on load; active only on DB error or Naples empty (`:2070-2078`, `:2555-2561`) with explicit `dbFallbackNotice` banner (`90d4158`) | Low (banner visible) |
| `MOCK_PATIENTS` (`src/App.jsx:378-427`) | Initial patient state | Replaced by `setPatients(loadedPatients || [])` (`:2221`) | Low |
| `MOCK_SUPPLY_BREAKDOWN` (`src/App.jsx:306-312`) | Supply fallback | Used when `dynamicSupplyBreakdown.length === 0` (`:1632`) — **recommend showing explicit empty state instead of mock breakdown** | Medium |
| `MOCK_OR_*_PIE` (`src/App.jsx:924-941`) | OR pie fallbacks | Masked by `[]` truthiness at `:1236-1238` — **recommend removing unused mock constants** | Low |
| `DEFAULT_FACILITIES` (`src/lib/supabase.js:5511-5546`) | Facility list fallback | Used when `db.getFacilities()` fails; `db.isOfflineFallback` flags it (`90d4158`) | Low |
| `SEED_CP_SAT_CANDIDATE_CASES` (`CpSatSchedulerView.jsx:37`) | CP-SAT demo seed | Gated behind `isLiveMode = Array.isArray(surgeries)` | Isolated |
| `SEED_SCENARIOS` (`scenarioModelingService.js:98+`) | Telemetry fallback | Static seed percentages computed on `40320`m; live mode uses `buildLiveBoardAndScenarioBundle` (`540`m) | Medium (update seed telemetry to `540`m) |

## 2. Environment & Production Safety
- `src/lib/env.js` & `vite.config.js` block `development`, `staging`, and `test` from connecting to production (`isutllqthmakvwgduaos`).
- Stale `localStorage.asc_auth_user` without a GoTrue JWT is cleared in non-demo mode (`90d4158`).
- `ReportCenterView.jsx` surfaces Migration `187` SQL view errors upfront (`90d4158`).
