# Browser E2E Test Results (Phase 1B, Step 9)

## Environment
- Local Vite dev server (port 5199) driven through the Chrome DevTools protocol in an isolated browser context.
- **Backend deliberately unreachable** (`VITE_SUPABASE_URL=http://127.0.0.1:54321`, placeholder key). No real or production data was loaded, and nothing was sent to external testing services.
- The app ran on its built-in demo/offline data after the demo-auth fallback.

## Route sweep (all sidebar routes)
| Check | Result |
|---|---|
| Routes discovered (`.menu-item`) | **158** |
| Rendered without ErrorBoundary / crash | **158 / 158** |
| Network failure handling | All routes still rendered with the backend refused. 17 routes logged handled fetch errors (`Failed to load …: [object Object]`). Logging only; no crash. Error objects are logged as `[object Object]`, which is a diagnostics defect |
| Literal `undefined` / `NaN` text visible | 2 routes: **AI Evidence & Citations** (24 occurrences), **Financial Test Cases** (1). Open defects |
| Login under network failure | Shows "Authenticating…" for about 10 s, then falls back to demo session. No user-facing error message (UX defect) |

Raw output: the sweep script result JSON was kept in the session scratchpad. It is not committed because it is regenerated on each run.

## Not covered (blocked or remaining)
| Area | Status | Blocker |
|---|---|---|
| Missing-data, prop, facility switching, date filtering, permissions per route | Not run | Requires a seeded backend with multiple synthetic facilities and users |
| 10 workflows: case import, case edit, payment, partial payment, denial, prepayment, reconciliation, surgeon scorecard, payer performance, authorized vs unauthorized export | Not run end-to-end | Writes and `fn_authorize_export` need a Supabase backend. No local Supabase/Docker and no staging project available |
| Committed Playwright suite | Not added | Playwright package not installed in the project (browsers cached only); adding a dependency was not authorized in this phase |

Export authorization and audit behaviour are covered at unit level (`secureExport.test.js`) and DB level (`rls_isolation.test.js`, migration 178).
