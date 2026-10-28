# Personal preference isolation regression handoff

- Assignment: #222; Unified identity `2451e8e2-f6dd-43ae-953d-569180fa7509`, revision 1, sealed digest `53ca74a1332412eb90cda2f9c59e6d393352898bfe795019c1b2c619b698fc5a`.
- Governing Unified contract: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard contract: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Authorized scope: route-level tests only; existing runtime behavior is unchanged. Pure-test-only, self-satisfying guard.
- First-action preflight: inspected assigned scope, existing routes, empty baseline catalog, tier workload and local admission state before application edits. Admitted the scope through the native-draft route; plan guard passed. No amendments.
- Validation: bound `test-standard-plus`, using `scripts/failure-gate/run-tier.mjs` with matching task ID and plan context. Its workload executes the database-backed route suite.
- Separate read-only verification: not selected.

| Requirement | Planned and actual guard | Evidence | Gaps |
|---|---|---|---|
| R1: Method saves preserve a custom personal Yard name | `artifacts/api-server/src/routes/pipeyard.test.ts`, “saving the default counting method preserves custom Yard names and other users' preferences”: PUT custom names, seed methods, change user A's method, GET both preference routes and assert exact response status and values. | Real PostgreSQL-backed HTTP case passed in the bound run, 90.163618 ms; parent persistence suite passed, 124.48736 ms. | Delivered. Overall tier FAIL for unrelated UI checks below. |
| R2: Other users' preferences remain unchanged | Same case uses independent randomized identities, different custom Yard names, and different final methods (A: primary_only; B: areas_first); reads both routes for B after A's update and asserts exact values. Existing fixture cleanup deletes only the two test users' preference rows. | Same passing case checks both users through both GET routes. | Delivered. Overall tier FAIL for unrelated UI checks below. |

Execution evidence: initial run output is available at
`/tmp/replit-background-tasks/633a91b3-5e85-4276-ba70-1e3438237474.log`.
No production-code or schema change was needed. No app surface was modified, so no
workflow restart or screenshot was needed for this tests-only change.

## Final validation outcome

`test-standard-plus`: **FAIL**, not a clean validation pass. Gate maintenance,
workspace typecheck/build, schema-push guard tests and all 83 API tests passed.
UI phase reported 59 passes and 18 failures (including parent suite failures):

- `hosted-auth-layout.test.mjs`: public sign-in/sign-up navigation returned
  `net::ERR_HTTP_RESPONSE_CODE_FAILURE`.
- `mobile-layout.test.mjs`: fixtures reject unexpected
  `/api/yard/personal-settings` requests.
- `workspace-switcher.test.mjs`: fixtures reject unexpected
  `GET /api/yard/personal-settings` requests.

These are outside this tests-only delivery: the diff changes no application code,
UI fixtures, dependency/configuration files or public workflow configuration.
The new case only writes randomized user-specific database rows, cleans them up,
and runs in a separate API test process before the UI phase. It cannot add client
requests to those unchanged UI fixtures or change public route availability.
This contextual evidence supports classification as unrelated existing setup/
fixture failures, not ignored catalog baselines (the catalog was empty).
No supported isolated diagnostic retry route preserving tier controls was
identified; no ad hoc retry or second browser pass was run. Runtime/package
checks after the UI phase were not reached. No unrelated repairs or baseline
changes were made.

Durable run record:
`.local/failure-gate/evidence/2451e8e2-f6dd-43ae-953d-569180fa7509/1793157930607-0f5355ed-ae59-44e2-b7c6-8e426df2ba20.json`.
