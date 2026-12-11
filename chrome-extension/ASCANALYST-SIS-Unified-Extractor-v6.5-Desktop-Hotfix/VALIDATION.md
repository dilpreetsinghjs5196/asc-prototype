# v6.3 hotfix validation
153 local assertions (55 + 13 + 23 + 36 + 26); separate real PDF sample test not run because no authorized ledger PDF supplied. Live Chrome/SIS test and production backend validation pending.

# v6.1 validation record — 1 December 2026

## Executed
- `node test.js`: 55 synthetic tracker parser assertions passed.
- `node test-core.js`: 13 route, encryption, digest and tamper assertions passed.
- `node test-engine.js`: 23 financial normalization, route and schedule assertions passed.
- `node test-unified.js`: 33 combined service-worker VM, facility binding, date-range, staging acknowledgement and synthetic PDF ledger assertions passed.
- JavaScript syntax checks (`node --check`): passed across the packaged JavaScript files.
- Manifest/HTML script references and archive integrity: checked in packaging.

Total: **124 local assertions**, including prior tracker regression assertions. They are not 124 end-to-end browser tests. The staging test uses an in-memory fake response; no database or actual cloud endpoint was contacted.

## Attempted but blocked
An unpacked-extension test in Chromium 144 through Playwright failed to observe the service worker. A separate attempt to open `chrome://extensions/` returned `ERR_BLOCKED_BY_ADMINISTRATOR`. The environment therefore did not establish browser install/render/runtime acceptance. The combined worker did load in a Node VM using mocked Chrome APIs; actual Chrome acceptance remains necessary.

## Not independently tested
- Live SIS navigation, authentication, layout or facility name selectors, all pages/filters, full date backfill, full month or booking scan.
- Real SIS Patient Ledger PDF samples in this release (the new PDF test is synthetic), Excel round-trip/recalculation, source control totals.
- Current Supabase database/migrations, staging SQL and Deno endpoint deployment, legacy direct API contracts, F/G canonical import, actual tenant permissions.
- Release security/compliance review and data retention policy; multi-ASC deployment; long-running browser reliability and resource limits.

Historical `LEGACY-README.md` describes old versions and storage behavior; use this release's README for current instructions. Baseline source was v4.27 and v6.0 RC, not v4.30. No actual SIS or ASCANALYST credentials or patient data were used for tests.

## v6.2 additions
Executed 26 synthetic assertions for CSV quoting, malformed rows, explicit mapping, identifier preservation, signed money and pagination range controls. Prior 124 local assertions rerun successfully. Pagination DOM interaction and report import UI were not tested in installed Chrome; no actual SIS exports were used. No backend deployment.

## v6.4
153 existing regression assertions plus 11 synthetic facility matcher assertions passed (164 total). JavaScript syntax checked. Actual SIS banner and installed browser remain unverified.

## v6.5 layout hotfix validation
Re-ran all six existing Node test suites: 164 assertions passed. Static HTML/CSS rendered in headless Chromium using inline styles and no SIS/extension APIs; the actual tab-navigation script was run for the monthly panel. At viewport widths 1440 and 390 CSS pixels, all three workspaces matched viewport width with no page-level horizontal overflow; desktop main width was 1288 pixels and the report/sync grid collapsed to one column on narrow viewports. Browser policy blocked file URL navigation; inline rendering was used instead. This is not installed-extension or live SIS acceptance testing. No changes to extraction logic or production gates.
