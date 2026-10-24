# Session count remaining-only filter — delivery handoff

## Context

- Native task: #161, “Show only items that still need a count.”
- Unified task ID: `ba2176dc-5859-4938-aa28-e6deda93bb61`, sealed revision 1, plan SHA-256 `1606ea00b7dac56410e9b7bc1aa401cd6dfa735178649d52550fd593a69a0d12`.
- Regression Guard revision: `sha256:6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Scope/classification: add an all-items/still-to-count display filter using saved-line presence for the active location, preserve the full progress summary and quantities, and keep item selection on the existing count-card path. Classified as normal behavior coverage.
- Baseline: `docs/validation/failure-baseline.json` was valid with no entries at admission.
- Tier: `test-standard-plus`, defined by `package.json#scripts.validate:count-entry`; supported invocation:
  `TASK_ID=ba2176dc-5859-4938-aa28-e6deda93bb61 TASK_PLAN_FILE=.local/tasks/ba2176dc-5859-4938-aa28-e6deda93bb61.md node scripts/failure-gate/run-tier.mjs ba2176dc-5859-4938-aa28-e6deda93bb61 --tier test-standard-plus`.
- Admission timing deviation: application edits and focused tests had already begun before this task was admitted through the local Failure Gate. The implementation was then sealed and guarded before the bound workload; no application files were edited after sealing.
- Delivered files: `artifacts/pipeyard-count/src/App.tsx`, `artifacts/pipeyard-count/src/lib/count-entry.ts`, and `artifacts/pipeyard-count/tests/count-entry.test.mjs`.

## Requirement map

| Label | Expected outcome | Delivered coverage | Result |
|---|---|---|---|
| R1 | Switch between all session items and items without a saved line at the active location; a saved zero is still counted. | `getCountSessionProgress` remains location-scoped; `filterUncountedSessionProgress` filters by saved-line presence. Focused cases compare two locations with different saved lines and include a saved zero. | Delivered |
| R2 | Counted summary and quantities remain accurate in either display mode. | The summary remains derived from unfiltered `sessionProgress`; only the rendered rows use `visibleSessionProgress`. Existing helper assertions preserve location-specific quantities. | Delivered |
| R3 | Selecting a remaining item opens existing controls without changing saved data. | Progress buttons retain `selectCatalogItem(item)`; the existing test checks that handler selects and scrolls to the item card, passes its saved line, and does not save or mutate counts. | Delivered |
| R4 | Focused tests cover filtering, active-location changes, and selection. | `artifacts/pipeyard-count/tests/count-entry.test.mjs` asserts remaining IDs for both locations, the unfiltered list identity, the summary source, filter controls, and selection wiring. | Delivered |

## Validation evidence

- Bound result: **PASS**, exit code 0, for plan revision 1 and the sealed `test-standard-plus` workload. Duration: 48.9 seconds. Evidence: `.local/failure-gate/evidence/ba2176dc-5859-4938-aa28-e6deda93bb61/1792836608888-7d6b3020-d416-47ab-b06a-1aa2d1f6b299.json`.
- The successful workload completed gate maintenance, workspace typechecking/builds, 9 discovered API suites, and 8 discovered Pipeyard UI suites. The UI run reported 57 passing tests and no skipped tests.
- The first bound attempt is retained as **FAIL** at `.local/failure-gate/evidence/ba2176dc-5859-4938-aa28-e6deda93bb61/1792836524913-d2b1bc20-71af-4a3c-bd82-eec1c7383aeb.json`: the managed Pipeyard web workflow was not started, so the public sign-in and sign-up routes returned HTTP errors. The existing `artifacts/pipeyard-count: web` workflow was started and reported ready on its configured port; rerunning the same sealed revision passed. The failure was an unavailable-preview setup issue, not a code failure or a passing retry used to claim pre-existing provenance.
- A production artifact build also passed with its required `PORT` and `BASE_PATH` configuration.

## Remaining gaps

- The authenticated session UI was not manually opened in a signed-in browser. The focused tests cover progress calculation, filter wiring, and the existing selection handler; the bound workload also passed its registered UI suites.
