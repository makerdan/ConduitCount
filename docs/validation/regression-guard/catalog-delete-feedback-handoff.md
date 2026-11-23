# Catalog delete feedback — Regression Guard handoff

## Context

- Native task: **#329 — Fix Catalog Delete Feedback**.
- Admitted Unified plan: `d298651a-ee74-432b-a9d2-b59267ca62d3`, revision 1; sealed plan SHA-256 `4f1dc6378e2fe9c9f8a5b7775c0edc4fe640cdd19205ffd38a21738d66c4d553`.
- Governing Failure Gate Unified revision: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Approved scope/classification: normal; behavior. The task changes existing catalog deletion feedback and tests its error and success paths.
- Pre-implementation preflight: the catalog baseline was valid and empty; the candidate was admitted through the supported route, and `guard-plan.mjs` passed before edits. No live data or deployment was changed.
- Validation: `test-standard-plus`, workload `package.json#scripts.validate:count-entry`, invoked through the bound task runner:
  `TASK_ID=d298651a-ee74-432b-a9d2-b59267ca62d3 TASK_PLAN_FILE=.local/tasks/d298651a-ee74-432b-a9d2-b59267ca62d3.md node scripts/failure-gate/run-tier.mjs d298651a-ee74-432b-a9d2-b59267ca62d3 --tier test-standard-plus`
- First bound run: failed at the unrelated real signed-in Clerk profile test; evidence `.local/failure-gate/evidence/d298651a-ee74-432b-a9d2-b59267ca62d3/1795402305986-944945b2-3bdd-48e0-900c-e713d9d104ec.json`.
- Second bound run: passed, exit code 0; evidence `.local/failure-gate/evidence/d298651a-ee74-432b-a9d2-b59267ca62d3/1795402801253-304d3ac2-7173-4435-9cd7-51bf38ed74e7.json`. It completed the build, Gate maintenance tests (72), database-guard tests (11), API tests (107), UI tests (113), and Port Authority suites (15 and 79).
- The isolated retry route required for unlisted failures is not available. The second attempt was another full bound run, not an isolated test retry.
- Separate independent read-only verification was not selected.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | A confirmed deletion returns an in-use 409 or another failure; the open dialog explains the outcome accessibly, keeps the row, shows no success, and clears the error on retry, dismissal, or a different target. | `artifacts/pipeyard-count/tests/catalog-browser.test.mjs` — isolated API responses for 409 and 503. | `catalog deletion keeps failures in the dialog and removes only the confirmed item` asserts an alert in the dialog, coverage of saved counts/photo sets/Yard map pins, retained row, no success banner, retry clearing, and no stale error on another item. | Delivered; this test passed in both full runs. |
| R2 | Cancel sends no DELETE; an accepted DELETE targets only the selected item, closes the dialog, shows success, and refreshes away only that row. | Same browser fixture, with two independent catalog items and intercepted API traffic. | The test asserts cancel sends no request, then confirms only the selected item ID is sent; after 204 and refresh, the dialog closes, success appears, the selected row is gone, and the other row remains. All fixture API requests are intercepted locally; no fixture writes reach the preview API. | Delivered; this test passed in both full runs. |

## Validation failure classification

[SELF-CLASSIFIED PRE-EXISTING] `real signed-in Clerk profile and security controls work on desktop and mobile` — evidence: the first run failed at `artifacts/pipeyard-count/tests/hosted-clerk-profile.test.mjs:184`, where the real Clerk `Security` navigation on `/settings` was clipped to the left at a 390px viewport and pointer input hit the page's `MAIN`. The task diff is confined to catalog-delete handling and its browser fixture; the personal settings component, global layout/CSS, and hosted Clerk test were not changed. The same hosted test passed on the second full bound run. That pass establishes intermittency, not provenance; the scope-based evidence is the basis for classifying this failure as unrelated to this task. No isolated retry was claimed because no supported isolated dispatch route exists.

## Delivery boundary

- Deletion still relies on the existing API's saved-reference and Yard-scope protections; no API contract, permission, or reference behavior changed.
- No live catalog data, deployment, or supplied defaults were modified.
