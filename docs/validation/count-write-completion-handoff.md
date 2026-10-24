# Count-write/completion coordination handoff

## Scope and admission

Primary and location-scoped count-line saves/deletes now acquire the session
row's `FOR UPDATE` lock and recheck its status inside the same transaction as
the line mutation. Session completion already acquires that lock. Authorization,
early validation responses, photo verification, location selection and arithmetic
are unchanged. Photo verification remains outside the lock. Catalog deletion,
session deletion, migrations and production changes are outside this delivery.

- Unified ID: `db764863-9dc6-4057-a672-f3bcbe2bbd92`, sealed revision 1.
- Plan SHA-256: `ff0cff50b67eefd86399a1ae2dc917a64af44d300651457299f8efc5266f8fbc`.
- Unified contract: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- First-action admission used the native-draft provisioner and passed the plan
  guard before application edits or workloads. No amendment was required.
- The baseline catalog was valid and empty; no failures were ignored.
- Separate read-only verification: not selected.

The sealed plan and run records are environment-local under `.local/tasks/` and
`.local/failure-gate/`, as required by this project's storage policy.

## Requirement-to-delivery map

All cases are in `artifacts/api-server/src/routes/pipeyard.test.ts`, under
`count saves and deletes serialize with completion on the real session row`.

| Label | Recurrence and planned guard | Delivered assertion | Result / gaps |
| --- | --- | --- | --- |
| R1 | Completion-first primary/location saves must not change completed data. | Both PUT cases pause completion after its actual PG row lock is granted, observe the save waiting via `pg_blocking_pids`, then assert 409, completed session status and byte-equivalent selected line fields. | Both cases passed; no scoped gap. |
| R2 | Completion-first primary/location deletes must not remove completed data. | Both DELETE cases use the same controlled overlap and assert 409, completed status and the complete original line row. | Both cases passed; no scoped gap. |
| R3 | Mutation-first primary/location saves must commit before completion. | Both PUT cases hold the mutation's actual session lock, prove completion waits, then assert successful responses, completed status, updated quantities/note and preserved 16-foot snapshot despite the live item's 20-foot length. Saved totals remain 9 pieces / 144 feet. | Both cases passed; no scoped gap. |
| R4 | Mutation-first primary/location deletes must commit before completion. | Both DELETE cases prove completion waits for the mutation transaction, then assert 204, completed status and no persisted line. | Both cases passed; no scoped gap. |

The harness pauses the result of the real PostgreSQL lock query, not a simulated
mutex. It bounds waits/requests, restores query instrumentation, releases gates on
failure and deletes only its isolated workspace fixtures. Removing the covered
mutation lock would make the second-lock/wait-graph assertions fail; omitting the
fresh status check would fail the completion-first response and unchanged-row
assertions. No unsafe negative control was applied to application resources.

## Tested implementation

- `artifacts/api-server/src/routes/pipeyard.ts` SHA-256:
  `4b9e8da83b10159a92673428fdfe280b403c865bd2f1a1068de3fa35782d6f49`.
- `artifacts/api-server/src/routes/pipeyard.test.ts` SHA-256:
  `e6ddd254eeb62c4e94eb27009f10286a3a1a47722569863ed7e3630636c4e469`.

Assigned tier: `test-standard-plus`, defined by
`docs/validation/tiers.json` / `package.json#scripts.validate:count-entry`.
Supported invocation:

```sh
TASK_ID=db764863-9dc6-4057-a672-f3bcbe2bbd92 \
TASK_PLAN_FILE=.local/tasks/db764863-9dc6-4057-a672-f3bcbe2bbd92.md \
node scripts/failure-gate/run-tier.mjs db764863-9dc6-4057-a672-f3bcbe2bbd92 \
  --tier test-standard-plus
```

The first run failed typechecking on the new harness's direct `pg` type import.
The harness now derives the client type from the existing database export; no
dependency or tier change was made. All eight concurrency cases passed in the
subsequent bound-tier run; final workload evidence is recorded below.

**Final state: PASS.** The complete assigned `test-standard-plus` workload
exited 0: gate maintenance, workspace typechecks/builds, API regressions
(including all eight controlled races), UI regressions, runtime tests and the
canonical Port Authority supervised suite. No required checks were skipped.
Revision-1 run evidence:
`.local/failure-gate/evidence/db764863-9dc6-4057-a672-f3bcbe2bbd92/1792863924514-f42e5ef8-ddd0-4ac5-852d-9d89b44bbec7.json`.
The failed first attempt remains recorded separately; it was not reclassified as
pre-existing. The final handoff update changes documentation only, not the tested
implementation hashes above.

Runtime smoke: the exact managed API workflow restarted cleanly, shared-proxy
`/api/healthz` returned HTTP 200 with `{"status":"ok"}`, and the public app preview
rendered normally. No signed-in browser journey is claimed.
