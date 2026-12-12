# Test Failure Resolution (Phase 1B, Step 3)

**Baseline:** 27 failures, made up of 25 tests plus 2 parent suites. **Now:** `npm test` **3017/3017 pass** (repeated runs stable); `npm run test:db` **42/42**; `vite build` pass. No test was skipped or deleted.

| Group | Count | Original behaviour | Corrected requirement | Reason |
|---|---|---|---|---|
| External spec paths | 12 | Read specs from a developer machine path (`e:/medicalAI/...`) | `tests/helpers/specPaths.js`: `$ASCANALYST_SPECS_DIR`, then the sibling repo, then the legacy path, then the in-repo `docs/phases` mirror. Existence and content assertions retained | Environment dependency, not a product defect |
| CSS theme tests | 2 | Asserted hardcoded `#0b1120` / `#0f172a` | Assert theme tokens `var(--bg-main)` / `var(--bg-card)` and that hex is not pinned | Obsolete after the theming commit d948cf0 |
| Case status FSM | 1 | Asserted the old FSM implementation | Asserts the scheduler offers every lifecycle status and App keeps the cancellation reason | Obsolete after redesign d8e0f86 |
| Cosmetic total charge | 1 | Asserted the `isCosmeticSurgeon` heuristic | Asserts an explicit `applyFixedCosmeticFee` override | Obsolete after redesign 1962989 |
| Medicare / SurgeryScheduler | 1 | — | **Real defect fixed:** CPT gross charge was saved as `expected_reimbursement`. Allowable is now taken from wage-adjusted/contracted rate × units; missing allowables are noted; billed amount is seeded only if empty | Code defect (16fee0e) |
| Glossary matching | 1 (+1 masked) | Longest phrase beat an exact acronym (`CM`) | Uppercase acronyms take precedence; `per cm` no longer matches CM | Code defect |
| Seed-data tests | 7 | Imported production seed arrays that were intentionally emptied | Synthetic fixtures (pseudonymised `Dr. Synthetic Surgeon NN`, extracted from git history) plus a test that the production seed stays `[]` | Seeds emptied on purpose. The historical seed contained probable real names, which were pseudonymised |
| Revenue-leakage scorecard | 1 | Hardcoded surgeon name | Surgeon selected and expected values recomputed from fixture data | Roster rename |
| Preference cards | 2 | Order- and timing-dependent | **Real defect fixed:** `Date.now()` ids collided. Replaced with `nextLocalId` (counter + UUID). Regression test added | Code defect |

## New tests added in Phase 1B
- Unit:
  - `secureExport` (9)
  - `break-even-chart` (5)
  - `fcots-and-field-mapping` (6)
  - `cash-forecast-13-week` (7)
  - reconciliation (+1)
  - preference-card id regression (+1)
- DB:
  - `migration_compat` (5)
  - export authorization (+2)
  - `view_validation` (6)
  - `sis_staging` (8)

Data-quality note: the leakage seed contains both "Dr. Walsh Mark" and "Dr. Mark Walsh". This may be a duplicate identity.
