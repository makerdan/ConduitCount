# Cross-Yard catalog deletion — Regression Guard handoff

## Context

- Native task: **#336 — Prevent catalog deletes across Yard boundaries**.
- Local Failure Gate plan: `03698161-7cbe-4c9b-9deb-684b47b3fc8c`, revision 1, sealed plan SHA-256 `3f7cc5684fb962bbbfc4a27dc961a50138c9c165491d9cfa7a7735c14bd67afb`.
- Governing Failure Gate Unified revision: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Governing Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Approved scope: one database-backed API regression test; API authorization, deletion behavior, contracts, and live data remain unchanged.
- Classification: pure-test-only; self-satisfying.
- Baseline: `docs/validation/failure-baseline.json` was valid at schema version 1 with zero entries before admission and at final preflight.
- Tested target: `artifacts/api-server/src/routes/__tests__/workspace-authorization.test.ts`, with the full registered `test-standard-plus` workload against a disposable local PostgreSQL database on a private Unix socket.
- Separate read-only verification: not selected.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps |
| --- | --- | --- | --- | --- |
| R1 | A Yard A member must not delete an otherwise eligible item owned by Yard B, even when Yard A is supplied as the active request scope. The request returns 404, and Yard B's owner still sees the item. No catalog row changes. | `artifacts/api-server/src/routes/__tests__/workspace-authorization.test.ts`: a database-backed case with a member in Yard A and a newly created, unreferenced Yard B item. | The test performs the cross-Yard DELETE with Yard A in the request header, asserts 404, confirms the Yard B owner still lists the item, and compares every catalog row in both fixture Yards before and after the attempt. Its `finally` cleanup includes the new item. | None within scope. |

## Validation evidence

- First bound run: **FAIL** at `catalogIds(owner, workspaceB)` before the DELETE request. The new test fixture used a 12-foot stock length, which the catalog response contract rejects; no API or permission defect was exposed. The fixture was corrected to the supported 10-foot length.
- Final command: `TASK_ID=03698161-7cbe-4c9b-9deb-684b47b3fc8c TASK_PLAN_FILE=.local/tasks/03698161-7cbe-4c9b-9deb-684b47b3fc8c.md node scripts/failure-gate/run-tier.mjs 03698161-7cbe-4c9b-9deb-684b47b3fc8c --tier test-standard-plus`
- Final result: **PASS**, exit 0. The task case passed in the 107-test API suite. The full workload also passed 72 gate-maintenance tests, 11 schema-push guard tests, the 113-test UI suite, 15 runtime tests, and 79 supervised Port Authority package tests; all had zero failures or skips. Workspace typechecks and production builds passed.
- Final runner evidence: `.local/failure-gate/evidence/03698161-7cbe-4c9b-9deb-684b47b3fc8c/1795958865737-ed6e8051-2cf1-475d-9a0c-b32499605c0c.json`.
- Temporary database cleanup: the private local PostgreSQL server was stopped and its temporary directory removed. No shared or production database was used.
