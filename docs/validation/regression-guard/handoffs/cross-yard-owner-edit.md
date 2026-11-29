# Cross-Yard owner edit delivery handoff

## Context

- Native task: 357. Original scope: one database-backed test for unchanged catalog authorization. After the initial full-tier failure, the user explicitly selected **Approve contrast fix**, authorizing the narrow password-guidance appearance repair.
- Unified identity: `fef2b64a-f08b-4ed9-ab10-1c9f1d1bfbb3`. Original revision 1 plan SHA-256: `c51eb4232812c247a9d60f42ce410ffd95fa71278f5716a5cfd471aaef854dfb`. Current revision 2 plan SHA-256: `2f209316dd354c84e8680aabda0e2da12f7b64d6fc776c4f4d9e1cdc648a8b36`.
- Governing Unified revision: `93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`.
- Governing Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Original classification: pure-test-only, self-satisfying. Current amended classification: normal guard, security-privacy regression coverage plus a material visual accessibility repair. No API authorization logic, authentication behavior, provider settings, contracts or live data changed.
- Preflight: active assignment and exact scope checked; baseline catalog valid and empty; native draft admitted and plan guard passed before test edits. Following user approval, the initial run was confirmed finished and cleaned up; supported `amend-plan.mjs` sealed revision 2 and `guard-plan.mjs` passed before the appearance edit. The existing tier/workload and empty baseline were retained. Earlier test delivery remains within scope; validation is rerun in full against revision 2.
- Bound tier: `test-standard-plus`, `docs/validation/tiers.json`, `package.json#scripts.validate:count-entry`; 600000 ms. It recursively discovers the changed API route test.
- Tested source: base commit `4a3b33d79fa36652e57731568aedd5f76846ecc4` plus the test-only patch. Test file SHA-256: `b2dca1b1c5dff3828b4b829a502746014834ad4e93919431293c4579d8523349`. This handoff is evidence documentation, not an executable input.
- Amended target: commit `83d9079` plus the one-line appearance change in `artifacts/pipeyard-count/src/App.tsx`, SHA-256 `1633a11e71c2d3a3a25e537edc682d58d3ab3f1838009f7eaec9d4849e3dc104`. The stable `formFieldInfoText` appearance element now uses the existing dark label color `#34433e`. The existing real hosted contrast test is retained unchanged.
- Separate read-only verification: not selected.

## Requirement map

R1–R4 are in `artifacts/api-server/src/routes/__tests__/workspace-authorization.test.ts`, case `a Yard A owner cannot edit a Yard B item using Yard A scope`. R5 uses the existing real hosted Clerk layout test.

| Label | Expected outcome | Planned and delivered assertion | Observed evidence / disposition |
| --- | --- | --- | --- |
| R1 | Distinct owners without target-Yard membership cannot cross-edit. | Exact membership rows establish one owner per Yard. The edit body passes the real PATCH input schema, includes every editable field, and differs from the original. PATCH targets Yard B's ID as owner A with active Yard A scope; status must be 404. | PASS in revision 2's API suite and full bound tier. |
| R2 | Owner B retains the original visible item. | Before-read requires one item with the target ID and original description; complete owner-B catalog response must deeply equal the after-read. | PASS in revision 2's API suite and full bound tier. |
| R3 | No hidden or collateral catalog mutation. | Ordered `SELECT *` snapshots of both fixture Yards must deeply equal, including all stored fields. Yard A has a control item. | PASS in revision 2's API suite and full bound tier. |
| R4 | All fixture rows are removed. | Nested `finally` deletes item IDs and Yards and closes the HTTP server. Post-cleanup queries require zero item IDs/scoped rows, Yards and memberships by Yard or owner. | PASS in revision 2; temporary cluster stopped and removed. |
| R5 | Sign-up password guidance remains readable after interacting with the password input. | `artifacts/pipeyard-count/tests/hosted-auth-layout.test.mjs`, real public sign-in/sign-up layout case: fill password with `x`, blur, and require visible text to meet 4.5:1 composited contrast on phone/desktop viewports. Existing failing assertion is retained without weakening. | PASS in revision 2's real hosted tests at 320/360/390px widths with 320/480px heights and at 1280×900. |

## Initial validation — revision 1

The bound workload used a disposable PostgreSQL database with TCP disabled and a private Unix socket. Its schema was initialized through the existing guarded development schema-push route. No shared/live database was used.

Command:

```sh
TASK_ID=fef2b64a-f08b-4ed9-ab10-1c9f1d1bfbb3 \
TASK_PLAN_FILE=.local/tasks/fef2b64a-f08b-4ed9-ab10-1c9f1d1bfbb3.md \
node scripts/failure-gate/run-tier.mjs fef2b64a-f08b-4ed9-ab10-1c9f1d1bfbb3 --tier test-standard-plus
```

- Observed result: **FAIL**, exit 1, 418032 ms. Evidence: `.local/failure-gate/evidence/fef2b64a-f08b-4ed9-ab10-1c9f1d1bfbb3/1795972502475-0d287048-6bdb-4e6d-8e62-d39e765980ac.json`. Full output: `.local/tasks/yard-owner-validation.log`.
- The API suite passed 114 tests, zero failures/skips, including the new case and all its cleanup assertions. Gate maintenance, workspace typechecks, builds and schema-push guard tests also passed.
- The UI suite reported 121 passes, two failures (the failing subtest and its parent), zero skips. Failure: `artifacts/pipeyard-count/tests/hosted-auth-layout.test.mjs:106:19`, `/sign-up at 320×480`, password guidance `"Your password must contain 15 or more characters."` measured contrast `3.3946313046393986`, below required `4.5:1`.
- This is an unlisted failure, not an ignored baseline. The only executable diff is the database-backed API test; the failed test reads the existing public managed preview, whose styles and authentication configuration this task did not change. This context suggests a separate issue but does not establish pre-existing provenance. It remains unresolved, not waived or counted as a PASS.
- The supported runner only dispatches the full sealed workload; no isolated diagnostic/retry operation is exposed. No unguarded filtered retry was run. No production repair or tier change was attempted. Runtime and canonical Port Authority package suites were not reached after the UI step failed.
- The runner confirmed cleanup. The outer fixture owner stopped PostgreSQL and removed its temporary cluster. No remaining fixture rows were found by the test.
- At the end of revision 1: implementation delivered, required validation failed, task not complete. The user subsequently approved the scope amendment above; this failed observation is retained as history, not retroactively passed.

## Amended validation — revision 2

- The same full bound command above completed with current sealed revision 2 context against a fresh disposable PostgreSQL cluster. Output: `.local/tasks/yard-owner-validation-r2.log`.
- Final result: **PASS**, exit 0, 507415 ms within the unchanged 600000 ms bound. Evidence: `.local/failure-gate/evidence/fef2b64a-f08b-4ed9-ab10-1c9f1d1bfbb3/1795973951930-71e60dcf-2819-4036-af5a-18731b9631db.json`, matching revision 2 and its sealed plan hash above.
- All registered steps passed: 87 gate-maintenance tests, full workspace typechecks/builds, 12 schema-push guard tests, 114 API tests, 123 UI tests, 15 runtime tests, and 78 canonical Port Authority package tests. Zero failures and zero skips in all test groups.
- The new API case passed again, including complete catalog-row preservation and fixture-remnant checks. The real hosted contrast assertion passed without changing the test or threshold; this fixes the observed failure rather than treating a passing retry as baseline provenance.
- Runner cleanup was confirmed; the temporary PostgreSQL process was stopped and its cluster removed. No live data changed. No executable inputs changed after this run.
- The managed web workflow was restarted after the appearance change and came up cleanly. A 320×480 sign-up screenshot showed the public page still rendered; the interactive guidance assertion remains the full-tier test's responsibility, not a screenshot claim.
- Final local gate assessment: **PASS**. Implementation and required validation delivered; separate read-only verification was not selected.
