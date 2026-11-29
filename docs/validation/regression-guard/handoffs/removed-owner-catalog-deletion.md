# Removed-owner catalog deletion delivery handoff

## Context

- Assigned scope: task #358, one database-backed authorization test; no application behavior, permissions, contracts or live data changes.
- Unified identity: `6b3c8d35-fc12-4e70-b700-98cd2bcf5335`, revision 1, sealed plan SHA-256 `e2185f019e272623fd2ee0d7e263020960675dfad26495e843c82bd528c00bf3`.
- Governing Unified package: `93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`.
- Governing Regression Guard package: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Classification: pure-test-only, self-satisfying. The entire implementation is a test of otherwise unchanged authorization.
- Preflight: explicit active assignment, matching scope and current contract pins, valid empty baseline catalog, and actual tier workload inspected before edits. No previous local admission was present; supported native-draft admission provisioned revision 1 and `guard-plan.mjs` passed before implementation. No amendments.
- Target: `artifacts/api-server/src/routes/__tests__/workspace-authorization.test.ts`, case `a removed Yard owner cannot delete their own unreferenced catalog item`, on source base `4a3b33d79fa36652e57731568aedd5f76846ecc4` plus the delivered test diff.
- Tested file SHA-256: `25c72e1ea81bc09f0909e7acdada66e9d58058cc088e3355d9cc2395b57ff31e`. The only code diff is this single added case.
- Validation: `test-standard-plus`, `docs/validation/tiers.json`, `package.json#scripts.validate:count-entry`, 600000 ms. This recursively discovers the route test; lighter tiers only type-check.
- Separate read-only verification: not selected.

## Requirement map

| Label | Expected outcome | Planned guard | Actual assertion | Evidence / gaps |
| --- | --- | --- | --- | --- |
| R1 | Revoke creator A's membership, retaining owner B | New database-backed route case | Two initial owner rows, one deleted membership, only B's owner row remains, persisted item creator stays A | Delivered; final full tier PASS; no gaps |
| R2 | Former owner A cannot delete the unreferenced item with the Yard active | Same case, real Express route and database | DELETE includes A identity and active Yard header; status equals 404 | Delivered; final full tier PASS; no gaps |
| R3 | B still sees the item and every Yard catalog row remains unchanged | Same case | B's GET is 200 with exactly the target ID; ordered `SELECT *` rows before/after are deeply equal | Delivered; final full tier PASS; no gaps |
| R4 | Cleanup leaves no fixture records, even on assertion failure | Same case, nested `finally` cleanup | Zero item rows by ID or Yard, zero Yard rows, zero memberships by Yard or fixture actor; server closes | Delivered; final full tier PASS, including zero-remnant assertions; failure-path cleanup is structurally guaranteed by finally, not separately fault-injected |

## Validation outcome

- Invocation: `TASK_ID=6b3c8d35-fc12-4e70-b700-98cd2bcf5335 TASK_PLAN_FILE=.local/tasks/6b3c8d35-fc12-4e70-b700-98cd2bcf5335.md node scripts/failure-gate/run-tier.mjs 6b3c8d35-fc12-4e70-b700-98cd2bcf5335 --tier test-standard-plus`.
- First full run: **FAIL**, exit 1, 379527 ms. The new case passed, as did all 114 API tests with zero skips. The UI group had 17 failures: hosted public auth navigation, its parent suite, signed-out settings, and signed-in profile all failed with `net::ERR_HTTP_RESPONSE_CODE_FAILURE` when navigating to the managed preview. This is not a passing tier.
- First-run record: `.local/failure-gate/evidence/6b3c8d35-fc12-4e70-b700-98cd2bcf5335/1795972463143-7c36a113-6cf0-42e9-8c2b-7d208ceba7bf.json`; full output `.local/tasks/removed-owner-tier.log`.
- Environment evidence: both managed web and API workflows were observed `not_started`. Starting those existing workflows restored `/sign-in` and `/api/healthz` to HTTP 200; startup logs showed the expected ports and no startup errors. No application source or configuration was changed. The original disposable database was stopped and removed.
- No supported isolated diagnostic selector is exposed by the bound runner; the same complete assigned tier was rerun after restoring the required preview services. No test was filtered or skipped, no tier was changed, and a passing retry alone is not treated as proof of pre-existing provenance.
- Final full rerun: **PASS**, exit 0, 523279 ms, within the sealed 600000 ms limit. Full workspace typechecks and production builds passed; 87 gate maintenance, 12 schema-push guard, 114 API, 123 UI, 15 runtime and 78 supervised Port Authority package tests all passed with zero failures, cancellations or skips. The new case passed in 159.289382 ms.
- Final runner evidence: `.local/failure-gate/evidence/6b3c8d35-fc12-4e70-b700-98cd2bcf5335/1795972994710-9946ee10-d04d-4fc3-b618-306e6102595c.json`, bound to revision 1 and the plan hash above; full output `.local/tasks/removed-owner-tier-retry.log`.
- The test file SHA-256 was unchanged after the final run. Only this delivery record was finalized afterward. Both attempts stopped their private PostgreSQL processes and removed their fixture clusters. No shared or production database schema/data writes were made for the new test. Managed preview services remain running.

## Detection assessment

The test reaches the actual DELETE route with persisted creator identity and a revoked membership, not a mocked authorization decision. An incorrect creator-identity bypass would delete this unreferenced row and return 204, failing the 404 assertion; silent writes also fail the full-row equality and B's visibility assertions. UUID fixture identifiers prevent collisions with unrelated data. No unsafe implementation or live-data negative control was introduced.
