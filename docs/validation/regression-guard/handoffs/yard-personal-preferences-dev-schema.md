# Development Yard preference schema handoff

## Context

- Native task: #209, “Repair Dev Yard Preferences.”
- Admitted Unified task: `5c7b1c4c-88ad-44b4-a312-4d2d08530332`, revision 1.
- Sealed plan SHA-256: `0f1a6d9b2fa850672574bfd5d96b3b536e715c39c4bd723eaa66bb5b55641904`.
- Failure Gate revision: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard revision: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Scope/classification: development-only application of the existing schema; data-integrity risk is that the relation is missing or malformed, or that personal names are not isolated by user.
- Preflight: task #209 is `IN_PROGRESS`; no local admission existed. The supported native-draft admission created revision 1, and `guard-plan.mjs` returned `PLAN GUARD PASS` for the assigned `test-standard-plus` tier.
- Actual target and delivered changes: following the user's explicit authorization and confirmation that the API test database is the development database, the active `DATABASE_URL` was used. Read-only metadata identified database `heliumdb`, schema `public`; the runtime still reports `REPLIT_ENVIRONMENT=production`, which is a host marker and was not treated as proof that the connected database was production. No production schema or application-startup DDL was used.
- Schema application: `pnpm --filter @workspace/db run push` completed successfully and reported `[✓] Changes applied`. Post-push metadata confirmed `yard_personal_preferences.user_id` is non-null `text` and the primary key, and `name` is non-null `text`.
- Validation: `test-standard-plus`, registered as `pnpm run validate:count-entry` with a 600000 ms timeout. Supported invocation: `TASK_ID=5c7b1c4c-88ad-44b4-a312-4d2d08530332 TASK_PLAN_FILE=.local/tasks/5c7b1c4c-88ad-44b4-a312-4d2d08530332.md node scripts/failure-gate/run-tier.mjs 5c7b1c4c-88ad-44b4-a312-4d2d08530332 --tier test-standard-plus`. Recorded result: **PASS**, evidence `.local/failure-gate/evidence/5c7b1c4c-88ad-44b4-a312-4d2d08530332/1793154106191-0a40af8c-fcdf-4c50-bb4e-b5e21c082a94.json`.
- Separate read-only verification: not selected.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard or exception | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | The development database has `yard_personal_preferences` with `user_id` as primary key and non-null `name`; authenticated reads and writes work without exposing one user's preference to another. | `artifacts/api-server/test/pipeyardWorkspaceNames.test.mjs`, authenticated personal preference persistence subtest: assert the default response, save and reload a user's name, and confirm a second user receives the default. | Post-push catalog query confirmed the exact two non-null text columns and `user_id` primary key. The authenticated persistence subtest passed: default response, trimmed save/readback, second-user default, and unchanged owner preference. The API suite reported 78 passing tests. The bound `test-standard-plus` run passed; evidence is linked above. | Delivered for the authorized development database. No production schema change, application-startup DDL, or remaining gap in this task's scope. |
