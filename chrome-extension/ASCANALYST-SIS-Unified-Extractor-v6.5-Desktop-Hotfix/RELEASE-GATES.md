# Release gates — v6.2

| Pending item | Implemented now | Release condition |
|---|---|---|
| Session recovery | Retry failed tracker from first page after user signs in | Actual SIS sign-in and MFA flow; authorized vendor authentication design. No automatic passwords. |
| Pagination | Optional bounded count-checked Next page traversal | Live control labels, filters, row grain, no virtualization/truncation; verify exact counts. |
| Tracker date range | Existing manual tracker filters; ledger historical range retained | Verify filter controls and date semantics, then implement scoped per-source automation. |
| Native reports | Explicit mapped CSV import, digest, encrypted export, 18 proposed schemas | Verify report formats, identifiers, stable dates, counts and amounts; supported generation/download adapter. |
| Claims/835 | Claim/remittance CSV intake schemas only | Actual authorized X12/export source; test claim versions, adjustments and allocations. |
| Cloud | Existing authenticated provisional tracker staging and legacy case upload retained | Deploy and test with current backend; native report intake is local only. |
| F/G | Prior contract retained | Current repository/migrations, real tenant binding, staging promotion, exceptions, dedup, reconciliation and source provenance. |
| Live acceptance | Local assertions and syntax checks | Chrome installation and read-only SIS test facility; reconcile counts and financial totals; security and CFO acceptance. |

## Required live fixtures (sanitized)
For each tracker/report: facility banner, exact route, filter input semantics, page range and Next control, empty state, export headers, row grain, stable IDs, source count/financial total, date timezone and reversal convention. Never use PHI in development fixtures. No canonical promotion from provisional extraction.
