# Saved photo-set catalog deletion handoff

## Context

- Native task: #335, “Protect catalog items used in saved photo sets.”
- Unified identity: `4d9795f9-e3fe-4efb-a356-9229c71c4132`, sealed revision 1, plan SHA-256 `66e4776050e3683776255cd58cdf76c0c10186b367387be274cad920b2613e23`.
- Governing Failure Gate Unified revision: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Governing Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Scope classification: pure-test-only. The database-backed API tests are the complete implementation; no route, permission, API contract, browser UI, or live data changes were made.
- Preflight: the assigned task was active and its prerequisite was merged. The baseline catalog was valid and empty. The supported native-draft admission created the identity, and `guard-plan.mjs` passed before application edits.
- Separate read-only verification: not selected.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | A saved pin-only or appliedTotals-only photo set refers to a catalog item; DELETE must return 409 and preserve both database rows. | Self-satisfying Regression Guard: separate pin-only and appliedTotals-only API route cases in `artifacts/api-server/src/routes/pipeyard.test.ts`; assert 409 and query both rows. | The registered API route suite reported both subcases passing: “pins preserve the referenced catalog item and photo set” and “appliedTotals preserve the referenced catalog item and photo set.” Each case also asserted that all fixture rows were removed in cleanup. | The declared cases were delivered and passed. The full required workload remains failed because of an unrelated signed-in Clerk UI test described below. |

## Validation

- Assigned tier: `test-standard-plus`, workload `package.json#scripts.validate:count-entry`, 600,000 ms limit.
- Supported command: `TASK_ID=4d9795f9-e3fe-4efb-a356-9229c71c4132 TASK_PLAN_FILE=.local/tasks/4d9795f9-e3fe-4efb-a356-9229c71c4132.md node scripts/failure-gate/run-tier.mjs 4d9795f9-e3fe-4efb-a356-9229c71c4132 --tier test-standard-plus`.
- The first bound run failed with exit code 1 after reaching the UI group (309,886 ms). Its temporary console log was unavailable after the run; the exact failure could not be recovered.
- A second full bound run also failed with exit code 1 (318,621 ms). Its captured output shows the API suite, including R1, passing, followed by a failure in `artifacts/pipeyard-count/tests/hosted-clerk-profile.test.mjs`: the mobile Security navigation element was outside the viewport (`left: -165`, `right: 26`, viewport width `390`) and not reachable. The UI suite reported 112 passes and 1 failure; the workload stopped before its runtime group. Runner cleanup was confirmed.
- No supported isolated-test dispatch is available for this task's bound runner; no unbound or filtered test command was used, and no isolated retry is claimed.
- `[SELF-CLASSIFIED PRE-EXISTING] artifacts/pipeyard-count/tests/hosted-clerk-profile.test.mjs — evidence: the task diff is confined to database-backed API tests in artifacts/api-server/src/routes/pipeyard.test.ts; the signed-in Clerk mobile-navigation assertion is in a separate UI test process and concerns unrelated layout geometry.`

## Revision 1 completion state (historical)

**FAIL at revision 1** — the required `test-standard-plus` workload did not pass. The API regression cases themselves passed, but the task could not be reported complete until the unrelated workload failure was handled through an approved scope amendment or other supported resolution.

## Revision 2 reconciliation (current delivery)

- The user approved expanding scope to address the signed-in mobile Clerk Security navigation failure. The supported amendment sealed revision 2 (`4ffd389c24600c40f0fdb93e3ea518faaafae2625347bb7ff73a354f9b0ee774`) with the existing photo-set data-integrity coverage and the mobile navigation reachability check. The revision-1 failures above remain historical results; they are not replaced or reclassified.
- **R1 — Saved photo-set references:** `artifacts/api-server/src/routes/pipeyard.test.ts`, case “catalog deletion is blocked by saved photo-set pins and applied totals.” The pin-only and appliedTotals-only subcases each observed HTTP 409, verified both catalog and photo-set rows remained readable, verified the saved JSON values, and confirmed cleanup removed the photo set, session, item, membership, and workspace fixtures.
- **R2 — Signed-in mobile Security navigation:** `artifacts/pipeyard-count/tests/hosted-clerk-profile.test.mjs`, helper `assertReachable` now waits for a stable, in-viewport, pointer-reachable element before applying the existing reachability assertions; failed checks include ancestor layout diagnostics. The real signed-in profile and security-controls test passed on desktop and mobile, including the 390×844 viewport. No production UI, Clerk provider, or authentication settings were changed.
- An intermediate revision-2 bound run failed workspace typechecking after a temporary Clerk package upgrade changed workspace resolution (`artifacts/api-server/src/app.ts`: unresolved `@clerk/shared/keys`). The package upgrade was reverted and the lockfile restored; this intermediate failure is preserved in evidence at `.local/failure-gate/evidence/4d9795f9-e3fe-4efb-a356-9229c71c4132/1795815186231-430f1228-b57b-413c-b77f-3e671f0b1f21.json`. No dependency or lockfile change remains.

## Current validation

- **PASS** — the required bound `test-standard-plus` run completed with exit code 0 in 476,257 ms; runner cleanup was confirmed. Evidence: `.local/failure-gate/evidence/4d9795f9-e3fe-4efb-a356-9229c71c4132/1795815897266-24322f6c-4f0a-45e0-8905-06a474f43358.json`.
- The passing run included the registered workspace typecheck and builds, API route tests (including R1), the signed-in Clerk browser test and mobile layout suites (including R2), and the registered runtime checks. No fixtures or live data were retained or edited.
- Separate read-only verification was not selected.

## Completion state

**PASS** — both declared regression guards passed in the complete bound revision-2 `test-standard-plus` workload. Earlier failed attempts and the temporary reverted dependency experiment remain documented above and in their evidence records.
