# Add several supplied products to a count — delivery handoff

## Context

- Native task: #158, “Add several supplied products to a count in one step.”
- Admitted Unified task ID: `e4dfd4fa-9b8f-4750-b059-4dd006921a49`, revision 1, sealed plan digest `7f515ee9201daa9f8191eb3671f1214cd737d4354c03b7bfbdb39f55578bf939`.
- Canonical Failure Gate revision: `sha256:97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Adopted Regression Guard revision: `sha256:6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Scope/classification: optional, additive supplied-item multi-selection and batch addition; excluded as `purely-additive`. Existing one-item selection remains available; catalog import, count arithmetic and session persistence are unchanged.
- Preflight: current assignment matched the sealed scope. `docs/validation/failure-baseline.json` was valid with zero entries; `none-known` was sealed.
- Delivered snapshot: `artifacts/pipeyard-count/src/App.tsx`, `artifacts/pipeyard-count/src/lib/supplied-catalog.ts`, and `artifacts/pipeyard-count/tests/count-entry.test.mjs`.
- Rebase reconciliation: preserved the incoming main-branch custom-item chooser changes and both related tests alongside this task; the supplied-item batch-add scope did not change.
- Separate read-only verification: not selected.

## Requirement map

| Local label | Expected outcome | Planned guard or exception | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 — Explicit selection | Users can select multiple available supplied products; typing or highlighting does not add them. | Regression Guard excluded as purely additive; focused behavior tests remain required. | The chooser uses independent checkboxes and immutable selection toggles. Only the separate “Add selected items” button invokes batch creation. The focused `supplied chooser selections are explicit and batch addition continues after item failures` test checks selection toggling and verifies the checkbox has no add/mutation handler. | Delivered. |
| R2 — Duplicate prevention | Existing vendor/SKU rows, including duplicate supplied-catalog rows, are unavailable for addition. | Same excluded declaration; test both existing-yard filtering and duplicate source rows. | `filterAvailableSuppliedItems` filters vendor/SKU keys against current yard items and deduplicates supplied entries. The focused test asserts both cases. | Delivered. |
| R3 — Batch and failure outcomes | One explicit action attempts each selected item, continues after individual failures, and reports complete or partial outcomes. | Same excluded declaration; exercise a mutation rejection between successful attempts and assert result grouping and user feedback. | `addSuppliedCatalogBatch` records each result independently and continues sequentially. The focused test verifies successful and failed entries, and the UI reports full success, full failure, and partial success with failed vendor/SKU names; partial failures remain selected for retry. | Delivered. |
| R4 — First successful item selected | After any successful batch, the first item that was successfully created is selected for counting. | Same excluded declaration; assert selection uses the first success, even if an earlier request fails. | The batch handler selects `batch.added[0].result.id`, clears stale item search and closes the catalog picker. The focused test places a failure before a success and verifies the first returned success is the selected candidate. | Delivered. |
| R5 — Scope boundaries | Do not change catalog import, count arithmetic, or session persistence. | Explicit plan scope exclusion; retain existing suites. | Changes are limited to the session chooser, supplied-catalog helper functions, and count-entry tests. The bound workload's API/UI suites, workspace typecheck and production builds all passed. | Delivered; no API, import, arithmetic, or persistence code changed. |

## Validation evidence

- Final result: **PASS — `test-standard-plus`**, supported invocation `TASK_ID=e4dfd4fa-9b8f-4750-b059-4dd006921a49 TASK_PLAN_FILE=.local/tasks/e4dfd4fa-9b8f-4750-b059-4dd006921a49.md node scripts/failure-gate/run-tier.mjs e4dfd4fa-9b8f-4750-b059-4dd006921a49 --tier test-standard-plus`.
- Workload definition: `package.json#scripts.validate:count-entry`; build/typecheck, 60 Failure Gate maintenance tests, 46 API tests and 54 Pipeyard UI tests passed.
- Durable final run evidence: `.local/failure-gate/evidence/e4dfd4fa-9b8f-4750-b059-4dd006921a49/1792789690934-ad97755d-68f6-4bab-be80-8a1e8ce52ada.json`.
- An initial run failed because a test assertion also matched the checkbox's pending-state property, and hosted auth-layout tests could not reach the then-stopped Pipeyard preview. After narrowing the assertion and starting the existing workflow, three bound runs passed. The rebase briefly exposed a missing test closure, which was fixed; the bound run against the rebased code passed. No failure was added to the baseline or treated as pre-existing.
- The browser preview has no signed-in session, so the protected session chooser was not visually inspected there. The bound focused tests and full workload passed; separate read-only verification was not selected.
