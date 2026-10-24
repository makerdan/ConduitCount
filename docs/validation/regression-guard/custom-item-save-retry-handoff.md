# Custom-item save retry — Regression Guard handoff

## Context

- Native task: **#160 — Keep custom-item details recoverable after a save error**.
- Admitted Unified plan: `c844d037-b3a6-4b82-b3ca-1827a5dcea87`, revision 1; sealed plan SHA-256 `433c6faa6836367775fcaba2f3c703c3b506b53f71ee76ba961e2d28d39ffa3d`.
- Governing Failure Gate Unified revision: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard revision: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Approved scope/classification: test-only; `self-satisfying; pure-test-only`. No production behavior or persistence semantics changed.
- Pre-implementation preflight: baseline catalog was valid and empty; the registered `test-standard-plus` workload was confirmed to discover the Pipeyard UI test. The native draft was admitted through the supported route, and `guard-plan.mjs` passed before edits.
- Delivered snapshot: `artifacts/pipeyard-count/tests/count-entry.test.mjs` (SHA-256 `350d7c755b5f0a96dc54fc0c55d018c9c465656f49458042e5289e9148ec368f`).
- No amendment was required. The task’s requested independent read-only verification was not selected.
- Validation: `test-standard-plus`, definition `package.json#scripts.validate:count-entry`, executed through `node scripts/failure-gate/run-tier.mjs c844d037-b3a6-4b82-b3ca-1827a5dcea87 --tier test-standard-plus`.
- Passing evidence: `.local/failure-gate/evidence/c844d037-b3a6-4b82-b3ca-1827a5dcea87/1792836737065-8f007671-fb74-4742-954b-ece6f605519f.json` — revision 1, exit code 0, completion state PASS.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | A rejected custom-item create must not close the form, discard entered values, or return to the count before a successful retry. | Real Pipeyard browser test with a locally controlled rejected create followed by explicit successful retry; assert all entered field values, visible error, enabled save action, return URL, and selected created item. | `custom-item create failure keeps the form recoverable until a successful retry` in `artifacts/pipeyard-count/tests/count-entry.test.mjs`. First local POST responds 500; the test verifies fields, error and retry remain available, then confirms only the second POST succeeds and returns to the originating session with the created item selected. The bound workload passed as recorded above. | Delivered. No live catalog data or user accounts were created. No production change was needed. |

## Separate read-only verification

Not selected.
