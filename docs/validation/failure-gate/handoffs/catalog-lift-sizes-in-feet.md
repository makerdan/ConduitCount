# Show Lift Sizes in Feet — Delivery Handoff

## Context

- Native task: #328, Show Lift Sizes in Feet.
- Local admitted task: `f70a8d84-8b6f-4db1-bb95-7202f549a285`, final sealed revision 2.
- Final plan digest: `95891f0af1b49b0d4d57b91acb2f71a2940655e10620da320de090ddf0f62fb2`.
- Original revision 1 plan digest: `c26c522098d097e7d908972d1d3c80e6f9221dd255e837e8daf87e59791f15bb`.
- Failure Gate revision: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Final classification: behavior and performance/reliability. The card displays derived feet instead of stored pieces per lift; the amended scope also corrects a stale validation inventory that caused the bound workload to fail.
- Final scope: catalog summary, rendered-card checks, and the expected API-server test command in the reviewed Port Authority inventory. The package scripts and runtime behavior remain unchanged.
- Separate read-only verification: not selected.
- The root signed-out landing page rendered in the preview. The capture browser was not signed in, so it did not show the catalog card; R1 was verified through the rendered-card suite instead.

## Requirement map

| Label | Recurrence / expected outcome | Planned guard | Delivered assertion and observed result | Gaps |
|---|---|---|---|---|
| R1 | The card shows raw pieces, uses the wrong stock length, combines or omits presets, or displays a numeric value for an unset list. | `artifacts/pipeyard-count/tests/catalog-card.test.mjs`; assert exact values in the card summary, not the explanatory supplier note. | Rendered-card cases verify 140 pieces as `1,400 ft`, `2,240 ft`, and `2,800 ft` at 10, 16, and 20 feet; 100/140/225 pieces at 20 feet as `2,000 ft, 2,800 ft, 4,500 ft` in order; and `Not set` for an empty list. Assertions read only `data-testid="lift-sizes-summary-…"`. All 114 UI tests passed in the final bound run. | None for R1. |
| R2 | A stale reviewed package-script inventory reports a false failure for a command that matches the current manifest, or the repair stops detecting subsequent drift. | `scripts/port-authority/tests/runtime.test.mjs`; compare complete script objects for all reviewed manifests and retain private-manifest mutation fixtures. | Compared all five manifest script objects: only the API-server `test` expectation differed. Updated that expectation to include the already-present `pipeyardInvitations.test.ts` and `__tests__/workspace-authorization.test.ts` paths. The existing inventory and mutation checks, runtime suite, and later hardening suite passed in the final bound run. | None for R2. |

The existing bundle footage, stock-length, supplier-basis conversion, and ID-note assertions remain in place. The card reads `liftSizes` as pieces per lift and multiplies only for this summary; item forms, saved values, package scripts, and count-entry math were not changed.

## Validation outcome

- Assigned tier: `test-standard-plus`, still bound after amendment to `pnpm run validate:count-entry` with a 600,000 ms limit.
- Invocation: `TASK_ID=f70a8d84-8b6f-4db1-bb95-7202f549a285 TASK_PLAN_FILE=.local/tasks/f70a8d84-8b6f-4db1-bb95-7202f549a285.md node scripts/failure-gate/run-tier.mjs f70a8d84-8b6f-4db1-bb95-7202f549a285 --tier test-standard-plus`.
- Final observed completion: **PASS**, revision 2, 455,781 ms, exit code 0. Evidence: `.local/failure-gate/evidence/f70a8d84-8b6f-4db1-bb95-7202f549a285/1795403576063-b93b5676-af49-45d6-b3b0-4b7b6b4d3344.json`.
- The passing bound workload completed its Gate maintenance checks, workspace typecheck/build, schema-push guard, API and UI groups, Port Authority health/runtime suite, and required supervised hardening suite. The UI group reported 114 tests with zero failures; R1 and R2 were included.
- Revision history: revision 1 recorded **FAIL** after exposing the stale Port Authority inventory expectation. The user then authorized the scope amendment. Revision 2 retained the same tier, added R2 and its regression guard, updated only the reviewed expectation, and passed the full bound workload.
- The first attempted revision-1 run had also surfaced two card-test expectations missing thousands separators before the outer shell timeout; those assertions were corrected and passed in both subsequent full UI runs.

`[SELF-CLASSIFIED PRE-EXISTING] scripts/port-authority/tests/runtime.test.mjs — evidence: for revision 1, the inventory test and API-server manifest were untouched by the catalog diff; the actual manifest contained two test paths absent from the reviewed expectation. This mismatch predated the catalog change and was repaired within the user-authorized revision-2 scope.`

No changes were made to supplier data, imports, editing controls, admin views, APIs, databases, or count-entry behavior.
