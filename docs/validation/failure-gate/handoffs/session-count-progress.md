# Session count progress — delivery handoff

## Context

- Task reference: #157.
- Unified task ID: `c34ce4a7-bb14-4349-bc46-1bc1e02bc958`, sealed revision 1, plan SHA-256 `f60e24a4f4720c1b79abc439bdeabedafcc6fe41a59236a6226cbe2c7b168228`.
- Regression Guard revision: `sha256:6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Scope/classification: read-only session progress using current catalog items and saved lines at the active location; select an item to open its existing count card. Classified as excluded, purely additive because count controls, arithmetic, saved data, totals, catalog records, APIs, and persistence are unchanged.
- Baseline: `docs/validation/failure-baseline.json` was valid with no entries at admission.
- Tier: `test-standard-plus`, defined by `package.json#scripts.validate:count-entry`; supported invocation:
  `TASK_ID=c34ce4a7-bb14-4349-bc46-1bc1e02bc958 TASK_PLAN_FILE=.local/tasks/c34ce4a7-bb14-4349-bc46-1bc1e02bc958.md node scripts/failure-gate/run-tier.mjs c34ce4a7-bb14-4349-bc46-1bc1e02bc958 --tier test-standard-plus`.
- Delivery snapshot: `artifacts/pipeyard-count/src/App.tsx`, `artifacts/pipeyard-count/src/lib/count-entry.ts`, and `artifacts/pipeyard-count/tests/count-entry.test.mjs`.
- Separate read-only verification: not selected.

## Requirement map

| Label | Expected outcome | Planned declaration | Delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | Every catalog item is visibly counted or not yet counted from saved lines for the active location. A saved zero-piece line is still a completed count. | Excluded — purely additive; focused UI behavior cases required. | `getCountSessionProgress` filters to the active location and determines counted state by saved-line presence. `count-entry.test.mjs` covers a counted line, a saved zero, an uncounted item, and the same item with a different quantity at another location. The session UI displays the active location, status, and progress total. | Delivered. No count arithmetic or persistence behavior changed. |
| R2 | Each item shows the quantity for the active location. | Same declaration as R1. | The progress view displays the saved `totalPieces` for that location, or `0 pcs` when no line exists. The helper test asserts location-specific quantities. | Delivered. Uncounted rows are labeled “Not yet counted” and their zero is not labeled as saved. |
| R3 | Selecting an item opens its existing count controls without changing saved quantities or session totals. | Same declaration as R1. | Progress buttons call the existing `selectCatalogItem` handler, which selects the item and scrolls to its existing count card. The focused test checks selection wiring, the existing saved-line prop, and absence of save/count mutation calls in the selection handler. | Delivered. The selected card continues to initialize from the saved active-location line. |

## Validation evidence

- Bound result: **PASS**, exit code 0, for plan revision 1 and the sealed `test-standard-plus` workload. Evidence record: `.local/failure-gate/evidence/c34ce4a7-bb14-4349-bc46-1bc1e02bc958/1792789221907-621e4e38-1aa4-4df9-86be-8543be41f3d8.json`.
- The passing run completed the gate maintenance suite (60/60), workspace typecheck and production builds, API suites (46/46), and UI suites (52/52); no tests were skipped.
- The first bound attempt failed because the managed Pipeyard web workflow was not started; its live sign-in/sign-up routes returned HTTP 502. The existing `artifacts/pipeyard-count: web` workflow was started, the dev preview then returned HTTP 200, and the same sealed revision was rerun to PASS. The initial failed attempt is retained at `.local/failure-gate/evidence/c34ce4a7-bb14-4349-bc46-1bc1e02bc958/1792789113505-432eebb0-44c3-487f-a19b-a1d1d1e095e4.json`; it was an unavailable-preview setup failure, not a test retry used to claim pre-existing provenance.
