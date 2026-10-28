# Personal Yard name ordering across API processes

## Context and authorization

- Native assignment: #221. Scope is backend save coordination and route-level
  regressions, not UI or schema changes.
- Admitted Unified identity: `b356f09c-d6ed-4731-8922-243777708709`, revision 1.
  Sealed plan SHA-256:
  `7c8c308929967cfa542420ad58c1bfc6cbe7884093d9370b204134d77f26a195`.
- Unified contract:
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
  Regression Guard contract:
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Classification: normal, data-integrity and concurrency-lifecycle. The repaired
  recurrence is an older write overwriting a newer save in another API process.
- Preflight read current scope, baseline (empty), actual registered workload,
  canonical contracts and relevant product constraints. Draft preparation first
  rejected an unsupported classification before admission; it reserved no identity.
  Corrected admission and the read-only plan guard passed before application edits.
  No scope amendments or baseline waivers were applied.
- Separate independent verification: not selected. Completion review belongs to
  the assigned-task completion mechanism.

## Delivered target

```text
artifacts/api-server/src/routes/pipeyard.ts
artifacts/api-server/test/pipeyardWorkspaceNames.test.mjs
artifacts/api-server/test/fixtures/personalNameServer.mjs
```

Sorted relative-path + NUL + file-bytes + NUL SHA-256:
`9c98ff7269aee61bacbe06468588dec4f14c5f8baf79b1daea06b452950e0dfe`.

The name transaction acquires a PostgreSQL transaction advisory lock using a
namespaced hash of the authenticated user ID before its upsert. Contenders queue
at this shared database admission point, including the first-ever preference,
without requiring an existing row, process-local state, or schema migration.
Lock and write use the same transaction connection. Commit/rollback releases
coordination. The lock provides database admission order, not a global timestamp
order for requests delayed before reaching PostgreSQL.

## Requirement-to-delivery map

| Requirement / recurrence | Planned guard | Actual delivery and evidence | Disposition |
| --- | --- | --- | --- |
| Older delayed save cannot overwrite the newer choice in another API instance | Separate-process route test against PostgreSQL | `personal Yard saves are ordered across independent API processes`: two actual child processes host the real Express router. Hold the older insert after lock acquisition, start the newer save in the other process, observe its real advisory-lock wait in `pg_stat_activity`, release, assert both successful responses and final name via both routes and direct SQL. | Passed for first-ever and existing preferences. |
| Other users remain isolated and are not serialized by the owner's lock | Concurrent other-user route save and persistence assertions | While the owner is locked, the second process successfully saves the other user's name. Both processes subsequently read the correct user-specific names. Existing default-count-method value remains unchanged. | Passed. |
| Failed write releases coordination and does not partially change the name | Database-error injection followed by cross-process save | Fixture executes a real division-by-zero statement inside the transaction; handler fails, previous name remains, then the second process saves successfully and both instances read the recovered name. | Passed. |
| Authentication, shared Yard permissions and inventory tenancy are unchanged | Existing authenticated route regression | All existing workspace-name permission, input, private preference and byte-for-byte inventory/membership snapshot assertions still run. | Passed. |

The fixture uses owned ephemeral listeners, bounded IPC/request waits, child
shutdown with forced termination fallback, and disposable user-scoped rows.
Scheduling and error injection are fixture-only; production has no test hooks.

## Observed validation

Command:

```sh
TASK_ID=b356f09c-d6ed-4731-8922-243777708709 \
TASK_PLAN_FILE=.local/tasks/b356f09c-d6ed-4731-8922-243777708709.md \
node scripts/failure-gate/run-tier.mjs b356f09c-d6ed-4731-8922-243777708709 \
  --tier test-standard-plus
```

Bound workload: `package.json#scripts.validate:count-entry`,
`pnpm run validate:count-entry`, timeout 600000 ms.

Observed on 2026-10-28:

- Gate maintenance: 72 passed.
- Workspace typecheck/build and schema-push guard tests passed.
- API group: 86 passed, zero failed, including every delivered recurrence case.
- UI group: 72 passed, five failed (three mobile viewport children, their parent,
  and the combined Yard menu test).
- Overall recorded state: **FAIL**, exit 1, cleanup confirmed; duration 111076 ms.
  The run stopped at the UI group, so subsequent runtime/package steps were
  **not executed**. No overall PASS is claimed.
- Revision-bound local evidence:
  `.local/failure-gate/evidence/b356f09c-d6ed-4731-8922-243777708709/1793157996687-094feaa4-a13b-462e-affd-0589771f5ad3.json`.
- Full observed output:
  `/tmp/replit-background-tasks/1b756928-4d14-4f0b-92bd-664ab64f1e70.log`.
  Both evidence locations are environment-local, not retained project artifacts.

### Failure classification and remaining validation gap

```text
[SELF-CLASSIFIED PRE-EXISTING] mobile-layout.test.mjs — evidence: unchanged UI/test fixtures intercept all /api/** requests and lack /api/yard/personal-settings; failures are fixture-local unexpected requests.
[SELF-CLASSIFIED PRE-EXISTING] workspace-switcher.test.mjs — evidence: unchanged UI/test fixtures intercept all /api/** requests and reject GET /api/yard/personal-settings without running this task's API code.
```

The browser fixture assertions fail because their own response maps do not handle
the existing personal-settings request. This is stronger evidence than untouched
files alone: those requests are intercepted and cannot execute the modified
production name handler. No failure matches an active ignored baseline, and none
has been silently waived. The supported production runner has no isolated retry
route; no unguarded retry or second browser pass was used. Fixing those unrelated
fixtures is outside this assignment. Full-tier green remains unavailable until
that fixture gap is resolved and the required workload reruns.

Both managed API and web workflows restarted successfully after the code batch.
The API preview health screenshot showed `{"status":"ok"}`. No UI, database
schema, production, artifact registration or deployment changes were made.

## Follow-ups

One dedicated proposal call created #228 (process-death recovery test) and #229
(bounded personal-name lock waits). These are separate proposed work, not deferred
acceptance criteria or delivered guards. Existing count-default follow-ups were
not duplicated.
