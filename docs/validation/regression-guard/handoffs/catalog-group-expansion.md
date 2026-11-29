# Catalog group expansion delivery handoff

## Governing scope and target

- Native task: 331, Remember Catalog Group Expansion.
- Local admission: `e7ea8bd0-77c0-44e7-95f6-e25da274f4fa`, current revision 2; original revision 1 is preserved.
- Current plan seal: `29d9a1d5aa0bbc483b7b4ea614c3fcf089d05f8b84d4dc5f62e7957039a2d301`; original seal: `2d7b0628942b591fc82239c0c003d8d80a181815692f5c115d78e1b08f9597ff`.
- Adopted Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Classification: behavior, concurrency/lifecycle, data integrity, and security/privacy. Collapsing catalog groups can hide actions or matches; asynchronous preferences can overwrite a newer choice or cross account/Yard boundaries.
- Scope: per-user, selected-Yard view preferences keyed by existing built-in/custom group IDs. Shared layout, sort/membership rules, item forms, catalog/count records, names, and counting defaults remain unchanged. No schema push targets a shared or live database.
- Separate read-only verification: not selected.

## Delivered boundaries

- Contract: `lib/api-spec/openapi.yaml`, generated API client and validators.
- Additive storage: `lib/db/src/schema/catalog-group-preferences.ts`, with independent private/shared per-account uniqueness.
- API: `artifacts/api-server/src/routes/catalogGroupPreferences.ts`, registered through the existing authenticated Yard scope. Valid IDs come from the existing catalog-layout implementation, not a new grouping system. Writes recheck membership inside the transaction and lock the same layout scope before group validation.
- UI: `artifacts/pipeyard-count/src/App.tsx` and `src/components/catalog-item-groups.tsx`. Accessible independent disclosures default closed; sorting remains outside the toggle. Temporary search choices never invoke the persistence endpoint. Per-group saves serialize, local choices override late reads, requests pin the originating Yard, and failed drafts stay explicitly marked unsaved with retry.
- Existing card/form journeys use an explicitly saved expanded view through `tests/fixtures/catalog-view.mjs`; the new disclosure journey tests absent preferences.

## Requirement-to-delivery map

| Risk | Actual guard and detecting assertions | Target and result | Gaps |
| --- | --- | --- | --- |
| R1: collapse hides matches, cards/actions, or changes ordering | `artifacts/pipeyard-count/tests/catalog-browser.test.mjs`: all built-in groups, including Other items, start collapsed; cards are hidden; Enter opens a group; pointer/touch opens another independently. Existing exact item/group order, narrow widths, description controls, Add/Edit placement, delete recovery, no-results, and overflow assertions remain. Search opens saved-closed matching groups; search-only collapse/query changes write nothing; clearing restores previous choices. | Required bound-tier result recorded below. | Hosted authentication is replaced only at the browser fixture boundary; real Clerk sign-in is not exercised. |
| R1: late responses, rapid toggles, scope changes, or failures restore the wrong view | Same browser file: reload and a second isolated browser context restore choices for the same account; another account in the same Yard starts closed. Controlled write delay proves the final rapid toggle is saved last; a held read cannot undo newer choices; a held shared-Yard write stays in its original scope after switching to the private Yard. A failed load exposes retry; a rejected save leaves persisted state unchanged and displays “not saved” until retry succeeds. | Required bound-tier result recorded below. | No real-time cross-tab synchronization is claimed or required. |
| R2: preferences leak, accept foreign IDs, overwrite other choices/settings or shared data | `artifacts/api-server/test/catalogGroupPreferences.test.mjs`: actual Express routes with authenticated fixture identities and disposable PostgreSQL. Assertions round-trip built-in/custom IDs; closing one preserves another; isolate users, shared Yards, and private Yard; reject foreign group IDs, malformed values, anonymous/nonmember/removed-member access, and target-account queries. A supplied body identity cannot affect another user. Snapshots prove shared layout/revision, catalog rows, personal settings, and saved count rows remain unchanged. | Required bound-tier result recorded below. | Database schema is installed only in a test-owned local PostgreSQL cluster; no shared/live schema activation is claimed. |

## Validation and execution record

- Assigned tier: `test-standard-plus`; definition: `package.json#scripts.validate:count-entry`, `docs/validation/tiers.json`, and `scripts/failure-gate/count-entry-workload.mjs`.
- Supported invocation:
  ```sh
  TASK_ID=e7ea8bd0-77c0-44e7-95f6-e25da274f4fa \
  TASK_PLAN_FILE=.local/tasks/e7ea8bd0-77c0-44e7-95f6-e25da274f4fa.md \
  node scripts/failure-gate/run-tier.mjs e7ea8bd0-77c0-44e7-95f6-e25da274f4fa --tier test-standard-plus
  ```
- Admission guard passed before implementation. A later diagnostic used a mistyped ID and was blocked; the unchanged correct ID passed when checked again. No identity was reallocated.
- Chromium is available (`155.0.8059.79`). The preference API guard successfully created a disposable foreground PostgreSQL child, installed the current schema (including shared catalog layout and new preferences), ran persistence assertions, and cleaned up.
- Preliminary direct diagnostic checks are not substitutes for the bound tier. Their failures were treated as current work, never as ignored baselines: the first API launch used the wrong loader, the next had an incorrect route import, and one assertion wrongly expected unknown body fields to be rejected rather than ignored by generated validators. These fixture issues were corrected. The API guard then passed, as did both package typechecks and the 12-case card suite.
- Preliminary browser failures exposed a misplaced retry setting and two test expectations that sampled write counts after actions or after a new personal-Yard action. They were corrected; closed content now explicitly uses the hidden attribute, and a delayed-read regression was added. No pre-existing failure was self-classified.
- In the bound run, all 112 API tests passed, including the new isolated preference guard. The catalog browser suite passed all four viewport cases (1280, 320, 360, and 390px), the custom-layout/delayed-Yard-switch case, and catalog deletion recovery; the 12 card-rendering cases also passed.
- Both managed services restarted successfully. The preview screenshot at `/catalog` rendered the public signed-out landing page without a crash; signed-in catalog behavior is verified by the browser fixture, not that screenshot. Development-only Clerk warnings remain visible, with no uncaught page error in the capture.
- The run was interrupted to correct one additional load-failure edge case: a successful single-group save must not clear the error/retry path for an unread full preference view. That fix and its browser assertion were added, together with independent Enter/Space assertions for two groups. These final changes have not yet been validated.
- Stopping the background shell terminated the validation runner before it persisted a result or released its task lock. The recorded runner (PID 4260, start time 287549) is gone; a process search found no remaining `run-tier`, `count-entry-workload`, or test-runner process from the attempt. The observed partial passes above do not establish an overall tier PASS.
- Standing recovery was attempted against `.local/failure-gate/locks/e7ea8bd0-77c0-44e7-95f6-e25da274f4fa.lock`. It refused with `Same-boot gate lock: recovery remains owner-directed and is blocked by this command.` This checkout supports only previous-boot recovery. No lock, admission, seal, or ledger record was deleted, modified, or reallocated.
- Current completion state: **BLOCKED**. Owner-directed, task-scoped recovery support is needed before a full `test-standard-plus` rerun. The interrupted attempt remains **INCOMPLETE**, and the final load-error/keyboard assertions remain unverified.

## Recovery and final rerun

- The owner authorized a scoped recovery repair. On resumption, the observed Linux boot ID had changed from `33b43f33-3983-44ef-96c8-ccf44e7a7dcc` to `ac6c7b4d-f2fb-4fd1-b8d9-7365effe1aeb`. The existing previous-boot recovery route therefore supplied process-death proof without modifying any validation controls.
- The supported `run-tier.mjs recover` command quarantined the exact original lock bytes and audit record under `.local/failure-gate/lock-recovery/2026-11-29T16-21-43-710Z-e7ea8bd0-77c0-44e7-95f6-e25da274f4fa.lock/`. It changed no task result, binding, seal, or ledger record. The interrupted run remains incomplete.
- The unchanged admission guard passed for revision 1 and `test-standard-plus`. The full bound tier was restarted against implementation revision `20b89b3`, with the final load-error and independent keyboard assertions included. The target is disposable loopback browser fixtures and a test-owned local PostgreSQL cluster, not shared/live database schema activation.
- The earlier **BLOCKED** state is resolved; the final rerun is pending. Recovery and guard success are not a workload PASS.

## Completed rerun and narrow fixture amendment

- The recovered revision-1 run completed with **FAIL**, not PASS: `.local/failure-gate/evidence/e7ea8bd0-77c0-44e7-95f6-e25da274f4fa/1795969686882-f91fb6a7-d1ed-48f8-8d5c-8329d6ba0471.json` records exit 1 with cleanup confirmed. Gate maintenance, workspace typecheck/builds, schema-push guards, all 112 API tests, and all 121 UI tests passed. This includes the final load-error retry and independent Enter/Space assertions.
- The required runtime case `package-script inventory matches reviewed conflicting and read-only independent callers (static, staged only)` failed because its exact root-package snapshot omitted the existing `failure-gate:recover` alias. No baseline exemption or pre-existing-failure classification was used. All five audited manifests were compared before repair: the root alias was the only difference.
- Supported amendment created plan revision 2, seal `29d9a1d5aa0bbc483b7b4ea614c3fcf089d05f8b84d4dc5f62e7957039a2d301`, retaining the original identity, contract revisions, empty baseline, history, and `test-standard-plus` binding. Its guard passed before the fixture edit. The added scope is only the exact reviewed test snapshot and a negative changed-recovery-command fixture; package commands, validation workload, staged runtime controls, and activation remain unchanged.
- R3 (validation fixture integrity): `scripts/port-authority/tests/runtime.test.mjs` now recognizes the existing recovery alias with `null` staged-descriptor classification, not a read-only claim. The existing full-manifest comparison and unknown-alias cases remain; the mutation case now also changes the recovery command and requires the same inventory assertion to reject it without execution.
- A complete revision-2 bound-tier rerun is pending. Its implementation target is `20b89b3` plus the two-line runtime-test fixture change. No partial result is substituted for the required full-tier outcome.

## Final outcome

**PASS — complete revision-2 `test-standard-plus` run.** The supported command above ran from `2026-11-29T16:29:00.180Z` to `2026-11-29T16:37:16.932Z`, exited 0, and confirmed owned-process cleanup. Evidence: `.local/failure-gate/evidence/e7ea8bd0-77c0-44e7-95f6-e25da274f4fa/1795970236684-4bb4aa4f-7278-4c6c-95e6-03b9975b16b3.json`. The earlier incomplete attempt and revision-1 failure remain history, not passing results.

| Required check | Observed final result |
| --- | --- |
| Gate maintenance | 87 passed, 0 failed, 0 skipped |
| Workspace typechecks and production builds | Passed |
| Schema-push safety guards | 11 passed, 0 failed, 0 skipped |
| API guards, including isolated PostgreSQL catalog preferences | 112 passed, 0 failed, 0 skipped |
| UI/browser guards, including disclosure, search, persistence, scope, failure/retry, ordering, overflow and card actions | 121 passed, 0 failed, 0 skipped |
| Runtime guards, including exact inventory and negative changed-command cases | 15 passed, 0 failed, 0 skipped |
| Canonical runtime hardening package | 78 passed, 0 failed, 0 skipped |

R1, R2 and R3 above are delivered and covered by this final complete run against `20b89b3` plus the two-line runtime-test fixture diff. Subsequent edits to this handoff are evidence documentation only. The managed frontend restarted cleanly after the final UI change; the API workflow also started cleanly after workspace resumption. No shared/live database schema write, deployment, real-time tab synchronization, runtime caller activation, or separate review is claimed. Schema activation outside disposable test databases remains explicitly out of scope, not a skipped required validation check.
