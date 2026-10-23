# Custom item from the first-item no-match state

## Context

- Native task: #153 — Help users add a custom item when no supplied result matches.
- Unified identity: `2fea8cf2-97e5-4f8d-98a0-95025a29cf99`, revision 1.
- Sealed plan digest: `ae5c06997ee7248220cab3493b17b8cfdeb6d3bcd55107667d6de7a081c2170a`.
- Failure Gate revision: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard revision: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`; excluded as wholly additive. The change adds an optional path from a no-match state to the established catalog-item form without changing search or save behavior.
- Approved scope: Connect the first-item supplied-catalog no-match state to the existing custom-item form; preserve explicit saving and return to the count session with the saved item selected. Catalog storage, imports, arithmetic and session persistence remain unchanged.
- Baseline: `docs/validation/failure-baseline.json` was valid and had no entries at admission. No failures were ignored.
- Separate read-only verification: not selected.

## Requirement map

| Label | Expected outcome | Planned coverage / exception | Actual delivery and evidence | Disposition |
|---|---|---|---|---|
| R1 | A no-match state offers a direct route to add a custom item. | Regression Guard excluded: purely additive. Focused count-entry test checks the no-match state exposes the action and that it only navigates to the existing catalog page. | `artifacts/pipeyard-count/src/App.tsx` renders “Add a custom item” in the supplied chooser’s no-match state and routes to the existing catalog form with a validated session return marker. `artifacts/pipeyard-count/tests/count-entry.test.mjs` checks the action and absence of creation calls in that state. | Delivered; focused test passed. |
| R2 | Typing or searching does not create an item; the user must save through the existing form. | The focused test checks the search input and no-match action do not invoke item creation; the existing save button remains the only custom-item form submit action. | The existing `CatalogPage` form and `button-save-item` remain the creation path. The focused test confirms its explicit save handler and no automatic create call from search. | Delivered; focused test passed. |
| R3 | After a successful save, the count session resumes with the new item selected. | The focused test checks that the successful create result is carried back and selected from the yard catalog list. | `CatalogPage` invalidates the existing catalog queries, returns with the created item ID, and `SessionPage` selects that item after it is present in the loaded catalog. The focused test checks the save callback, return route and selection behavior. | Delivered; focused test passed. |

## Validation evidence

Assigned tier: `test-standard-plus`, defined by `docs/validation/tiers.json` as
`pnpm run validate:count-entry`, executed through the bound runner with the
admitted plan context:

```sh
TASK_ID=2fea8cf2-97e5-4f8d-98a0-95025a29cf99 \
TASK_PLAN_FILE=.local/tasks/2fea8cf2-97e5-4f8d-98a0-95025a29cf99.md \
node scripts/failure-gate/run-tier.mjs 2fea8cf2-97e5-4f8d-98a0-95025a29cf99 --tier test-standard-plus
```

Final result: **PASS**, exit 0, 52.4 seconds. Failure Gate maintenance checks
passed 60/60; the API workload passed 46/46 tests; the UI workload passed 52/52
tests, including both focused first-item custom-add cases; workspace typecheck
and production builds passed. Runner evidence:
`.local/failure-gate/evidence/2fea8cf2-97e5-4f8d-98a0-95025a29cf99/1792788466588-c7ba7221-035c-4965-8064-54dafe6e69ce.json`.

The first bound run stopped at typecheck because the expanded modal-close
callback was passed directly to a button event handler. The callback use was
wrapped, and the complete bound workload then passed. This was an implementation
failure corrected within the task, not a pre-existing baseline.

The web workflow restarted and the public landing page loaded without app
errors. The preview was not signed in, so the authenticated count-entry flow
was not visually inspected; its new cases are source-level focused assertions.
