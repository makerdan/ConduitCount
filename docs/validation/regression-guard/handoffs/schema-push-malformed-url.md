# Malformed Development Credential Handoff

**Status:** Complete — the bound `test-standard-plus` workload passed.
**Native task:** #318.
**Unified task:** `80d108b4-66c9-4c57-8df8-fd85390f28d0`, revision 1,
plan SHA-256 `9d715234b16f5e46af020bcd1687b7dcc398884db001a990f2b748fd7484aee2`.
**Failure Gate revision:** `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
**Regression Guard revision:** `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`,
self-satisfying; pure-test-only.
**Baseline:** Valid, empty catalog, SHA-256
`7060c267c912e3156b87c646e3bc970eac1ac8bdd964cf0a794b83e6f1250614`.
**Tested source ref:** `beb82f6533ae5a8f40a6dae85f64315379afc5a1`.
Test file SHA-256:
`bce26614d67edc65c65a7f2150f5f269f07bb7d0607980b252f15a7aa95ca99d`.

## Requirement-to-delivery map

| Requirement | Planned guard | Actual delivery and evidence | Result |
|---|---|---|---|
| Invalid PostgreSQL URL is rejected before schema changes. | `lib/db/scripts/schema-push.test.mjs` — invalid URL case; require nonzero exit and no fake Drizzle start marker. | `invalid and non-PostgreSQL schema-push URLs are refused without exposing connection details`; invalid URL matches the generic validation error and leaves the start file absent. Bound run evidence: `.local/failure-gate/evidence/80d108b4-66c9-4c57-8df8-fd85390f28d0/1795958726020-9f8b598e-933f-4111-aa67-d6f0889eb83b.json`. | PASS |
| Non-PostgreSQL URL is rejected before schema changes. | Same case; require the PostgreSQL-protocol error and no fake Drizzle start marker. | The MySQL URL is refused; the fake Drizzle start file remains absent. | PASS |
| Guard errors do not expose connection credentials. | Same case; assert sentinel username and password are absent from stderr. | Both URL cases assert no credential markers are present in the error output. | PASS |

## Validation attempts

The first outer shell invocation ended at its five-minute command limit before
the Failure Gate runner could persist evidence. The owner process was confirmed
exited; only that task's stale lock was removed before restarting the same
bound tier. The final invocation completed in 447,202 ms with process cleanup
confirmed. The schema-push suite passed all 12 tests, including the new case.

**Final disposition:** `test-standard-plus` PASS using
`TASK_ID=80d108b4-66c9-4c57-8df8-fd85390f28d0 TASK_PLAN_FILE=.local/tasks/80d108b4-66c9-4c57-8df8-fd85390f28d0.md node scripts/failure-gate/run-tier.mjs 80d108b4-66c9-4c57-8df8-fd85390f28d0 --tier test-standard-plus`.
No runtime guard behavior changed and no database push was performed.
Separate read-only verification was not selected.
