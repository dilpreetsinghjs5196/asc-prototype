# Payment Workflow Test Results

Run: 2026-12-14, local, PGlite (real PostgreSQL engine), migrations 000–180, synthetic data only.
File: `tests/db/payment_posting.test.js`. **19/19 pass.**

| # | Scenario | Result |
|---|---|---|
| 1 | Biller posts insurance payment, Completed case | pass |
| 2 | Biller posts patient payment, Completed case | pass |
| 3 | Biller posts payment, Billed case | pass |
| 4 | Partial payment updates outstanding balance | pass |
| 5 | Primary + secondary + patient payments reconcile to PAID | pass |
| 6 | Duplicate submission rejected / idempotent | pass |
| 7 | Concurrent duplicate cannot double count (unique index + row lock) | pass |
| 8 | Viewer cannot post | pass |
| 9 | Anonymous cannot post | pass |
| 10 | Biller cannot post to another facility | pass |
| 11 | Biller cannot modify clinical/financial fields directly; ledger writable only via RPC | pass |
| 12 | Void case rejected; non-prepayment before completion rejected | pass |
| 13 | Refund approval requires authorized approver (not biller, not self) | pass |
| 14 | Reversal keeps original and links reversing entry | pass |
| 15 | Patient prepayment not double counted | pass |
| 16 | Failed / unconfirmed posting never reports success (client contract) | pass |
| 17 | Audit rows carry actual authenticated actor | pass |
| 18 | Engine, ledger view and surgeon view consistent after posting | pass |
| 19 | 180 rollback keeps ledger data and server-only writes; re-apply restores RPCs | pass (after fix below) |

## Defect found and fixed during this run
`180_case_payment_posting_down.sql` failed: policy `pcr_select` depends on `fn_payment_member_role`, so `DROP FUNCTION` errored and crashed the runner. Fix: drop the policy first. A retained correction table then has RLS enabled and no policy, so it is deny-all (fails closed).

## Full suites
| Suite | Result |
|---|---|
| Unit (`node --test "tests/*.test.js"`) | 2,975 / 2,975 pass |
| Database (`node --test "tests/db/*.test.js"`) | 102 / 102 pass (was 78; +19 payment, +4 migration integrity, +1 rounding) |
| Production build (`vite build`) | success (chunk-size warning only) |

Test 16 covers the UI contract at the unit level. **The browser UI itself was not exercised** (see staging blockers).
