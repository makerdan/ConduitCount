# Help Validation Database Repair Handoff

## Context

- Native task: #225, “Repair Help Validation Database.”
- Admitted Unified task: `f8aa6c4f-ca39-495f-8e54-24c24341e607`, revision 2.
- Sealed plan SHA-256: `07d59338815c6d70054c24e8af05298970ddee63186dd161ac59c91f6b7b72ab`.
- Failure Gate revision: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Scope/classification: authorized development database schema setup and a user-approved plan amendment for strictly scoped fixture compatibility; data-integrity and compatibility risks. No application behavior or Help implementation changed.
- Preflight: Task #225 was unadmitted with no existing local identity. The owner authorized repair in Task #180’s original execution environment and confirmed its executor would remain idle. Task #180 remained `IN_PROGRESS`, blocked by `WAITING_FOR_INPUT`; its own browser workload was not run here. The task’s fourth-attempt and earlier records were not changed, cancelled, or replaced. Their underlying attempt evidence was not present in this worker’s local Failure Gate ledger.
- Plan admission and amendment: supported native-draft admission for #225 created revision 1. After the first bound run exposed stale strict fixtures, the user approved a narrow amendment; `amend-plan.mjs` created revision 2 with the same `test-standard-plus` binding. The amended plan passed `guard-plan.mjs`, and the native task description was synchronized to revision 2.
- Tested target: `DATABASE_SCHEMA_PUSH_TARGET=development`; the guarded connection identified database `heliumdb`, schema `public`. Connection details were not recorded. This is the authorized development target, not a production schema operation.
- Schema setup: `DATABASE_SCHEMA_PUSH_TARGET=development pnpm --filter @workspace/db run push` completed successfully and Drizzle reported `[✓] Changes applied`. Post-push development metadata confirmed `yard_personal_preferences.user_id` is non-null `text` and the primary key, `name` is non-null `text`, and `default_count_method` is nullable `text`, matching `lib/db/src/schema/pipeyard.ts`.
- First bound validation, revision 1: **FAIL**, duration 115877 ms, cleanup confirmed. The API persistence coverage passed, but strict UI fixtures rejected `GET /api/yard/personal-settings`. Evidence retained at `.local/failure-gate/evidence/f8aa6c4f-ca39-495f-8e54-24c24341e607/1793219008121-351e8b59-3376-4532-8ec3-e5143e2d7d2a.json`.
- Delivered fixture update: `artifacts/pipeyard-count/tests/mobile-layout.test.mjs` and `artifacts/pipeyard-count/tests/workspace-switcher.test.mjs` now return `{ defaultCountMethod: null }` for that recognized GET only. Unknown requests remain failures; no browser assertion was removed or weakened.
- Final bound validation, revision 2: **PASS**, duration 236826 ms, cleanup confirmed. Maintenance: 72 passed; schema-push guard: 5 passed; API: 82 passed; UI: 77 passed; Port Authority runtime tests: 12 passed; supervised Port Authority package: 79 passed. Evidence: `.local/failure-gate/evidence/f8aa6c4f-ca39-495f-8e54-24c24341e607/1793219578710-d873daf4-887d-4891-9bff-fb71bd2c00c8.json`.
- Task #180 remains separate: its own browser workload was not run, and this repair claims no Help PASS or Task #180 completion. Its four reported attempts were not changed, cancelled, or replaced; their underlying evidence was not present in this worker's local Failure Gate ledger.
- Separate read-only verification: not selected.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | The development database used by Help validation has the expected preference schema; authenticated reads and writes remain user-scoped without changing inventory or account snapshots. | `artifacts/api-server/test/pipeyardWorkspaceNames.test.mjs` — `personal preference is authenticated user scoped, not an alias or tenancy change`; the existing assertions check the default, trimmed save/readback, independent second-user preference, and unchanged workspace/catalog/count snapshots. | Development metadata confirmed the three expected columns and `user_id` primary key. Drizzle push succeeded. The authenticated persistence subtest passed in both bound runs; the full API group passed 82 tests, including unchanged workspace/catalog/count snapshots. Final revision-2 tier passed. | Delivered for the confirmed development target. No production schema, inventory, account, or Help behavior changes. |
| R2 | Current browser fixtures must recognize the existing personal-settings GET without accepting arbitrary routes or weakening existing UI assertions. | Strict response handler in `mobile-layout.test.mjs` and GET handler in `workspace-switcher.test.mjs`; existing cases assert no unexpected requests/errors and preserve mobile layout and Yard identity behavior. | The initial revision-1 run recorded the fixture mismatch. The user approved amendment; only the exact GET receives the nullable default-count-method response. The complete revision-2 UI suite passed all 77 tests, and the complete bound workload passed. | Delivered; original failed-run evidence retained. |
| R3 | Task #180’s Help orientation storage-failure browser coverage remains a separate, unfinished task. | Task #180’s own admitted plan and `test-standard-plus` run; this repair does not substitute for either. | No Task #180 workload was run. Its native task remains `IN_PROGRESS` and blocked by `WAITING_FOR_INPUT`. | No Help PASS or Task #180 completion is claimed. The four reported attempt records were left untouched; their underlying evidence was not available in this worker for linkage or inspection. |

No production schema, inventory rows, account records, Help code, or test assertions were changed. To complete #225, the UI fixture failures need an explicitly authorized, supported scope amendment and repair before rerunning the same bound tier. Task #180 must independently resume and run its own admitted workload.

## Yard-switcher request follow-up

The initial revision-1 failure was recorded as a `test-standard-plus` failure
whose UI phase rejected `GET /api/yard/personal-settings`. Its referenced
evidence file,
`.local/failure-gate/evidence/f8aa6c4f-ca39-495f-8e54-24c24341e607/1793219008121-351e8b59-3376-4532-8ec3-e5143e2d7d2a.json`,
and the original runner log are not present in this workspace. Therefore the
historical raw failure output and exact executed-source snapshot cannot be
recovered here; the retained handoff summarizes the failure but does not retain
the complete output.

The registered tier is `pnpm run validate:count-entry`; its supported bound
runner form is
`TASK_ID=<task-id> TASK_PLAN_FILE=.local/tasks/<task-id>.md node scripts/failure-gate/run-tier.mjs <task-id> --tier test-standard-plus`.
The handoff identifies the failed workload as this tier, but the unavailable
record prevents independently recovering the original command's exact
environment and arguments.

The source history confirms the reported cause. The failed run timestamp is
2026-10-28 20:23:28 UTC; commit `6b26880` was recorded at 20:35:15 UTC and added
the exact `{ defaultCountMethod: null }` response to both
`workspace-switcher.test.mjs` and `mobile-layout.test.mjs`. Its parent revision
has no personal-settings GET branch in either fixture. In the switcher fixture,
the unhandled request takes the strict `Unexpected GET ${pathname}` path, is
added to the fixture error list, and is ultimately rejected by the test's
no-errors assertion. The affected test is
`combined Yard menu preserves identity through create, rename, errors and reload`;
its `yardSyncFixture` companion test already had a controlled response and is
not the source of this rejection. This establishes a pre-fix fixture run, not
a remaining application-route defect.

The current strict fixtures were checked with their narrow supported Node test
invocations:

```text
pnpm --filter @workspace/pipeyard-count exec node --test tests/workspace-switcher.test.mjs
tests 8; pass 8; fail 0; duration 40711.900981 ms

pnpm --filter @workspace/pipeyard-count exec node --test tests/mobile-layout.test.mjs
tests 4; pass 4; fail 0; duration 39513.727856 ms
```

Both fixture handlers now return only the controlled settings object for the
recognized GET and continue to reject unknown requests. No code change is
warranted. The historical failure is confirmed by its retained summary and
source chronology, but its missing raw evidence prevents byte-for-byte
confirmation of the loaded test file or reproduction of the full original
failure output.
