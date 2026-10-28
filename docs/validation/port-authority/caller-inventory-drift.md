# Package-script caller inventory drift

## Context and admission

Native task 183 authorizes deterministic test-only coverage, not lease activation.
The first-action preflight read the canonical Unified, Regression Guard and Port
Authority contracts before implementation. Native scope and assignment authorize
this work; there was no existing native admission claim. Baseline schema 1 has
zero entries: none known, with every unlisted failure a potential regression.

`native-draft.mjs admit .local/tasks/inventory-drift-candidate.json 183`
provisioned Unified ID `3ab22aa6-1a03-4eda-8ba5-7758729bdd63`, revision 1.
The read-only plan guard passed with plan digest
`53db168fe793ffeb5c29f44e12652b524fdd6ed65648c9203bc7419d29ed240c`.
Two supported amendments preserve the same `test-standard-plus` tier:
revision 2 rebound the plan to the registered post-rebase workload, which added
the schema-push target guard suite; revision 3 expanded the test-only scope,
with the owner's authorization, to update a disposable fake-pnpm fixture that
otherwise rejected that new workload step. No production workload command or
runtime behavior changed. Current plan digest:
`720548c00bb266476d1c029e6207f60c37533224d038e96fedf2a86cc221cf11`.

- Unified revision: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard revision: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Classification: **pure-test-only, self-satisfying**. Production behavior,
  runtime descriptors, aliases and admission machinery remain unchanged.
- Separate review: **not selected**.

## Requirement-to-delivery map

Caller inventory cases are in `scripts/port-authority/tests/runtime.test.mjs`.

| Label | Planned outcome | Delivered case/assertion |
|---|---|---|
| INV-1 | Current audited aliases match reviewed commands and conflicting/independent classifications | `package-script inventory matches reviewed conflicting and read-only independent callers (static, staged only)` compares every script name and exact command in the five audited manifests, then checks staged lease/wrapper classifications and equality with the nine shared descriptors. |
| INV-2 | Unknown conflicting aliases fail drift review | `private manifests with unknown build/typecheck/codegen aliases fail the same inventory assertion` adds each alias to each private manifest (20 controls, including a build under `innocent-name`), asserting the same inventory check throws `ERR_ASSERTION` identifying that manifest. |
| INV-3 | Mutating an audited command fails drift review | `mutating an audited command, including a read-only alias becoming a writer, fails inventory review` changes build, typecheck, codegen and health commands in four isolated controls; each must fail the same assertion. |
| INV-4 | Read-only independent aliases remain unleased | Positive inventory checks map root/scripts health and inventory aliases to `api:health` / `ports:inventory`, asserting null lease and no lock wrapper. Every negative-control fixture first passes the unchanged inventory assertion. |
| INV-5 | Static checks do not claim arbitrary-write detection or activation | Tests never execute manifest commands or staged descriptors. Comments distinguish unclassified lifecycle/other scripts from proven read-only callers; evidence below retains STAGED status. |
| FIXTURE-1 | Rebased workload reaches its intended sentinel checks | `scripts/failure-gate/count-entry-workload.test.mjs` accepts `run test:db-schema-push` only in its disposable fake `pnpm` and asserts the workload dispatched it; it never executes the database test in the fixture. |

Fixtures contain only synthetic package manifests in private temporary directories,
removed in `finally`. The added fake-pnpm response is also private to the
workload test; no live package scripts or production validation commands change.

The audited scope is root, API, Pipeyard web, API-spec and scripts manifests,
matching the caller audit in `activation-followup.md`. Root recursive build
continues to include Canvas as documented there; this task does not expand that
audit to every repository package. API dev maps only its finite build phase,
not its persistent service, to the build conflict. The validation composite maps
its transitive build conflict; this is not a lease around independent checks.

## Bound validation and tested snapshot

Only `test-standard-plus` is bound, with the unchanged 600000 ms limit:

```sh
TASK_ID=3ab22aa6-1a03-4eda-8ba5-7758729bdd63 \
TASK_PLAN_FILE=.local/tasks/3ab22aa6-1a03-4eda-8ba5-7758729bdd63.md \
node scripts/failure-gate/run-tier.mjs \
  3ab22aa6-1a03-4eda-8ba5-7758729bdd63 --tier test-standard-plus
```

Coverage comes from `docs/validation/tiers.json` and
`scripts/failure-gate/count-entry-workload.mjs`: maintenance, workspace
typecheck/build, database schema-push target guard tests, recursively discovered
API/UI/runtime suites including the required runtime anchor, and the canonical
supervised Port Authority package. No direct tests, alternate tier, remote CI
or browser test is used.

Initial task base commit: `8a5ce151945e44791b8838ee42854565d67d0d49`.
The pre-rebase revision-1 run was based on
`748d62f77f879315df8afd570302649f3311c744`. Rebase added the database
schema-push target guard suite to the same registered tier. The unchanged
`test-standard-plus` tier was rebound through the supported amendment as plan
revision 2 (`c13b5bc28be576798419ca29d76af2a7ecf40fd25684ee2a671dc251963e4943`)
and run against commit `d1baa429c0bd3ab2768122044abfca8de9b87018`. The
current revision 3 (`720548c00bb266476d1c029e6207f60c37533224d038e96fedf2a86cc221cf11`)
retains that tier and adds only a disposable workload-test fixture correction.

| File | Tested SHA-256 |
|---|---|
| `scripts/port-authority/tests/runtime.test.mjs` | `1d7997dac6431d6ca582d397b52c88df898ebdd37cdc68181782529e063cc8d7` |
| `package.json` | `c501fe45b57e87b16c50eb635722b7947b2fc3305b5bf35bb6c3c7a1eef0a4dc` |
| `artifacts/api-server/package.json` | `b740dc04b77f8247e0bef00b05b618e4a18e1e27feca51e6af99408e2095e5c2` |
| `artifacts/pipeyard-count/package.json` | `393d664a37a738f1fc33f54c80e14e2b7e64a05b1c88b3e40ddd782826a0a8ee` |
| `lib/api-spec/package.json` | `2c0f6e86a51350d26ad83e057f0ae4a886b1d8fd484965b34a6a762c0495f088` |
| `scripts/package.json` | `8f1bf39b5d5c077199792bf647875f2fbd79f417c2b3506356c265dc51f5c148` |
| `lib/db/src/schema/pipeyard.ts` | `36d2738b3bb82fbad590116fc7ceaf0e4d4f5535ffb1df5d4bb23f14f43bd3df` |
| `lib/db/scripts/schema-push.test.mjs` | `643e12887db525c7b8e13e124507820f7f29829b5ed07f822e52569155d4dc64` |
| `scripts/port-authority/validation-step.mjs` | `ebd5c5f8626c055ba45619765c77e166492c23218b9eaaf734cf039716167b73` |
| `scripts/failure-gate/count-entry-workload.mjs` | `ce0b7b903a522962e696d1f9e0683c46511938575919658ea65550f4c514f467` |
| `scripts/failure-gate/count-entry-workload.test.mjs` | `83f7d73ee81b0069f6679df4b41adeb337bc192c93187a4160ef680173a0d69d` |
| `docs/validation/tiers.json` | `63280c899eb74d92af3514bf563c3a1904e794a2c2ffe07013a9e9747667c81b` |

### Earlier attempts and development-schema repair

Three initial bound-tier runs failed before reaching this task's runtime tests:
the API test database lacked `yard_personal_preferences`, producing PostgreSQL
`42P01`; a related endpoint returned HTML where JSON was expected. These
failures are not in the empty baseline catalog, and repeated failure does not
establish pre-existing provenance.

The owner then explicitly authorized a **separate development-only schema
repair**. Before writing, the Replit development database and the application's
test connection both reported database `heliumdb`, the same PostgreSQL server
start time, and the missing relation. No production database was queried.
`pnpm --filter @workspace/db run push` (the documented non-forced development
schema command) reported `[✓] Changes applied`. Follow-up read-only queries
confirmed `yard_personal_preferences` exists with `user_id text NOT NULL` and
`name text NOT NULL` on both connections. This is database setup, not an
application source change or part of caller-inventory coverage.

A subsequent complete tier reached the new tests but failed because the
negative-control assertion compared the entire `AssertionError.message`; Node
appends a diff to custom messages. The fixture correctly detected drift, but
the assertion itself was too strict. It was corrected to check the error code
and expected message prefix, without changing production behavior or task scope.
The post-rebase application schema also added nullable
`default_count_method`, which was absent from the development database. With
owner authorization, the guarded non-forced command
`DATABASE_SCHEMA_PUSH_TARGET=development pnpm --filter @workspace/db run push`
applied the current Drizzle schema. Read-only checks confirmed the same
development database and server through the Replit and API connections, with
`user_id`, `name`, and nullable `default_count_method`; production was not
queried or changed.

### Pre-rebase revision-1 result (historical)

**PASS** — `test-standard-plus`, raw exit 0, duration **208911 ms**, owned
process-group cleanup confirmed. This used the original revision-1 workload,
before rebase added the schema-push target guard test. The workload reported:

- Failure Gate maintenance: 68 passed, 0 failed.
- API suites: 78 passed, 0 failed.
- UI suites: 68 passed, 0 failed.
- Port Authority health/runtime suites: 15 passed, 0 failed. This includes the
  current-manifest positive case, unknown-alias fixtures, command-mutation
  fixtures, and null-lease checks for independent health/inventory callers.
- Canonical supervised Port Authority package suite: 79 passed, 0 failed.
- Total: **308 passed, 0 failed, 0 skipped**.

Runner evidence:
`.local/failure-gate/evidence/3ab22aa6-1a03-4eda-8ba5-7758729bdd63/1793155994935-216376b2-c402-48e3-a4ef-d7bc1e65e472.json`.
Full local stdout/stderr: `/tmp/caller-inventory-tier-final-2.log`, SHA-256
`151be0e25cd3dffc3316c15afc9bba0f4565f34e5c7f7a9fac4960c1fc984819`.
The tested runtime-test file SHA-256 is
`1d7997dac6431d6ca582d397b52c88df898ebdd37cdc68181782529e063cc8d7`.

### Post-rebase revision-2 result (historical failure)

**FAIL** — `test-standard-plus`, raw exit 1, duration **10934 ms**, cleanup
confirmed. Maintenance reported 68 tests: 61 passed, 7 failed, 0 skipped. The
workload stopped before the workspace build and before this task's Port
Authority runtime tests.

The seven failures are in
`scripts/failure-gate/count-entry-workload.test.mjs`. Its disposable fake
`pnpm` handles `run build` and the API test invocation, but does not handle the
new `run test:db-schema-push` command added by the rebase to
`scripts/failure-gate/count-entry-workload.mjs`. It exits 2 before the
sentinel suites run, so the tests expecting the Port Authority or focused
failure sentinel fail. The empty baseline catalog does not contain these
failures. No direct test, retry, or baseline waiver was used.

Runner evidence:
`.local/failure-gate/evidence/3ab22aa6-1a03-4eda-8ba5-7758729bdd63/1793218712759-078c011b-4e25-4925-90ae-f108dca61cb1.json`.
Full local stdout/stderr: `/tmp/caller-inventory-tier-post-rebase.log`, SHA-256
`7c6b23ad02a0077fc830ce535401df501190f02bfe657b65029166ab25024502`.
The runtime-test file remains
`1d7997dac6431d6ca582d397b52c88df898ebdd37cdc68181782529e063cc8d7`.

### Post-rebase revision-3 result before Task #233 merged (historical)

The first revision-3 run reached the API suite but failed five tests because
`yard_personal_preferences.default_count_method` was missing. That cause was
verified against both development connections, then repaired as recorded above.

The full revision-3 rerun passed maintenance (68/68), schema-push target guards
(5/5), and API suites (82/82), then failed in the UI suites: 77 tests, 72
passed, 5 failed, 0 skipped. Three `mobile-layout.test.mjs` viewport cases and
`workspace-switcher.test.mjs` reported unexpected GET requests to
`/api/yard/personal-settings`. The UI fixtures do not currently allow that
account-settings request. The empty baseline catalog does not contain these
failures. Port Authority runtime/package tests were not reached in this run.
Task #233 was active at the time; no overlapping UI changes were made here.

Runner evidence:
`.local/failure-gate/evidence/3ab22aa6-1a03-4eda-8ba5-7758729bdd63/1793219598598-6f386275-1f61-4b54-80e0-b42606e6a9bc.json`.
Full local stdout/stderr:
`/tmp/caller-inventory-tier-final-revision-3-retry.log`, SHA-256
`c10815c610793bed6b6aaf9843bb8ac679ce9e59186973d3755f53b503d8663a`.
The runtime-test SHA-256 remains
`1d7997dac6431d6ca582d397b52c88df898ebdd37cdc68181782529e063cc8d7`; the
workload-fixture SHA-256 is
`83f7d73ee81b0069f6679df4b41adeb337bc192c93187a4160ef680173a0d69d`.

### Revision-3 rerun after Task #233 merged (latest; FAIL)

The plan guard passed for revision 3, then the same bound `test-standard-plus`
tier was rerun after Task #233 was marked merged. The run passed maintenance
(68/68), schema-push target guards (5/5), and API suites (82/82), but again
failed in the UI suite (72/77 passed, 5 failed, 0 skipped). Three mobile
viewport cases and the combined Yard-menu test still report unexpected GET
requests to `/api/yard/personal-settings` (two per viewport case; sixteen in
the Yard-menu case). The separate merge did not clear these fixture failures.
The empty baseline catalog has no matching entries. Port Authority
runtime/package tests were not reached; therefore this run does not establish
a current-tier PASS for the caller-inventory tests.

Runner evidence:
`.local/failure-gate/evidence/3ab22aa6-1a03-4eda-8ba5-7758729bdd63/1793220816545-cf582c08-f4b2-4a13-a1a5-d2a4bda93fb4.json`
(revision 3, `test-standard-plus`, FAIL, 95,998 ms; cleanup confirmed).
Full local stdout/stderr:
`/tmp/shell-exec-output/CB591HXGBZDXODKQO61KS.txt`, SHA-256
`5df85745ef6510bfd05bf2fab5094996e6190858873aa25183ac206d83f03f78`.
Tested source snapshot: `77f014fb954e44553772a8dc619827ebf83de0ef`.

| File | SHA-256 |
|---|---|
| `scripts/port-authority/tests/runtime.test.mjs` | `1d7997dac6431d6ca582d397b52c88df898ebdd37cdc68181782529e063cc8d7` |
| `scripts/failure-gate/count-entry-workload.test.mjs` | `83f7d73ee81b0069f6679df4b41adeb337bc192c93187a4160ef680173a0d69d` |
| `artifacts/pipeyard-count/tests/mobile-layout.test.mjs` | `a36990eb2bbd49990f4176ec5d29894edaea6e40843fe38021f7c5445bb97dfd` |
| `artifacts/pipeyard-count/tests/workspace-switcher.test.mjs` | `380fd15239dbea4d475a22af63e8e21b8c719c869bead26d2a6e1e23c7a3881e` |

Task #242, “Investigate Yard Switcher Settings Request,” is active for the
remaining request behavior. No files from that separate investigation were
changed here.

Task disposition remains **FAIL / not complete** until the authorized bound
tier passes on the current tree. After Task #242 resolves the outstanding
request-fixture failures, rerun revision 3's bound tier; do not substitute a
filtered/direct test or reuse the historical PASS. The plan guard and
`git diff --check` passed after this handoff update. The `.replit` module
addition from the rebase was not edited by this task.

## Boundary and remaining scope

This is cooperative static-inventory coverage. It detects additions/removals and
command-string drift in the audited manifests, not changes inside invoked files,
arbitrary output writes, new packages, shell semantics or bypasses of the test.
Reviewers must classify changed scripts deliberately rather than blindly update
the expected inventory. Null entries outside the finite caller audit are not
assertions of read-only behavior. No runtime or gate controls are activated.

Shared descriptors remain **STAGED**, and existing host activation blockers in
`activation-followup.md` remain outside this task. No service, port, process or
lease state is changed, and no additional acceptance/review authority is created.
