# Catalog deletion / count history handoff

## Admitted scope and revision

The scope is item deletion versus primary and location-scoped count saves only.
Session completion, session deletion, catalog edits, schema migrations and
production changes are excluded.

- Unified ID: `35f6b5e0-162b-4ef6-a39a-e15eb20a8c05`, revision 3.
- Sealed plan SHA-256: `a56659fd30f21331590261146bd83a94cba9f51c0848bdf95c8550a88e1c1f13`.
- Working plan: `.local/tasks/35f6b5e0-162b-4ef6-a39a-e15eb20a8c05.md`.
- Sealed plan: `.local/failure-gate/plans/35f6b5e0-162b-4ef6-a39a-e15eb20a8c05-r3.md`.
- Unified revision: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard revision: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Classification: behavior, data-integrity, concurrency-lifecycle,
  performance-reliability; normal guard.
- Baseline: valid empty `docs/validation/failure-baseline.json`; no ignored failures.

Local plans and execution evidence are environment-local, not committed backups.
Separate independent verification was not selected.

## Requirement-to-delivery map

| Requirement | Planned guard | Delivered implementation and assertions |
| --- | --- | --- |
| HISTORY-SAVE-FIRST | Overlapping deletion cannot remove a saved primary/location line. | `artifacts/api-server/src/routes/pipeyard.ts`: both saves acquire a scoped item `FOR UPDATE` lock inside the insertion/upsert transaction; deletion holds the same item lock through both reference checks and deletion. Success is sent after save commit. `pipeyard.test.ts`, “item deletion and primary/location saves preserve history in both lock orderings”: save-first expects 200/409, the exact existing conflict message, item retention, seven pieces and note retention in the correct history table, zero rows in the other table, and seven pieces after API reload. |
| HISTORY-DELETE-FIRST | Save fails cleanly without dangling/partial history when deletion wins. | Both saves recheck scoped item existence after acquiring their lock; deletion rechecks the item before checking references. The same API test expects 204/404 and the existing route-specific not-found message, zero catalog rows, zero rows in both count tables, and no saved entry on API reload. |
| HISTORY-SCOPE | Preserve private-owner and workspace paths. | Existing authorization helpers and scope predicates are unchanged. The controlled regression cases exercise both private-owner requests and authenticated workspace-member requests for both save paths and both orderings (eight cases). This is not new exhaustive authorization-denial coverage. |
| PHOTO-POOL | Do not hold the session/item save transaction while validating count-entry photos. | Both routes validate photo ownership and object bytes before their coordinated transaction, then lock and recheck the item before inserting. `pipeyard.test.ts`, “concurrent nonempty-photo rejections complete before opening save transactions”, dispatches a bounded concurrent batch through both save paths and instruments PostgreSQL client queries to reject any premature transaction `BEGIN`. All requests return the existing unowned-photo 403, no save transaction begins, and both history tables remain empty. This avoids pool starvation and preserves session-completion progress during external verification. |

## Controlled interleaving and recurrence detection

The test holds an external PostgreSQL item row lock, dispatches the first API
request, observes its real database lock wait, then dispatches the second and
observes its wait before releasing the blocker. It uses `pg_blocking_pids` rather
than elapsed-time guesses to establish ordering. Requests and wait observation
are bounded; pending requests are settled, locks released and fixtures deleted
in cleanup.

Detection reasoning for the previous implementation: its save reaches the
foreign-key insert wait without protecting the existence check; its deletion
can check references before that save commits. In save-first ordering, the
previous deletion can cascade away the newly inserted history, violating the
409/catalog/history assertions. In delete-first ordering, a previous save can
read the item before deletion and then fail at its foreign key rather than
returning the asserted clean 404. No unsafe old behavior was reintroduced into
the application to demonstrate a negative control.

Completion review identified that photo ownership validation must not query a
second connection while the save holds its transaction. The newly merged
session-completion change also intentionally performs photo ownership and object
verification before acquiring the session lock. Revision 3 preserves both:
photo checks complete before transaction acquisition, while a fresh session lock
and scoped item `FOR UPDATE` recheck protect the eventual write.
The photo concurrency test uses nonempty unowned-photo arrays, does not depend
on external object storage, and fails immediately if an old implementation
starts a transaction before photo validation completes. Successful
object-storage verification is not claimed by this test.

## Tested source snapshot

- `artifacts/api-server/src/routes/pipeyard.ts`:
  `698773f66218a8e3eab8ad966a3bdd4944140722401e3719618a74ae598ab14a`.
- `artifacts/api-server/src/routes/pipeyard.test.ts`:
  `8fdb1aeb3120d9ddc9ad05156ee16c9a4758878cb428bdc1de31cb4573fc2cf7`.

## Validation evidence

Bound tier: `test-standard-plus`, registered as `pnpm run validate:count-entry`.

```sh
TASK_ID=35f6b5e0-162b-4ef6-a39a-e15eb20a8c05 \
TASK_PLAN_FILE=.local/tasks/35f6b5e0-162b-4ef6-a39a-e15eb20a8c05.md \
node scripts/failure-gate/run-tier.mjs \
  35f6b5e0-162b-4ef6-a39a-e15eb20a8c05 --tier test-standard-plus
```

Plan guard passed. An initial invocation without `TASK_ID` was blocked before any
workload started; it was corrected without changing the plan or tier.
The two earlier passing results and intermediate incomplete/failed fixture runs
are recorded in the local task history; they do not certify this rebased
revision 3 snapshot. Revision 3 preserved session-completion locking from the
merged main branch, along with this task's item locks and the pre-transaction
photo validation path. The required revision 3 bound tier passed with cleanup
confirmed, exit 0, duration 214794 ms, finished `2026-10-24T18:07:55.469Z`.
Coverage: workspace typechecks/builds, 68 gate checks, 74 API tests (including
the existing session-completion races, eight deletion/save races, and the new
concurrent photo rejection test), 60 UI checks, 12 runtime checks and 79
supervised runtime fixture cases; zero failures or skips.
The photo regression completed in 128 ms.
Revision-bound result:
`.local/failure-gate/evidence/35f6b5e0-162b-4ef6-a39a-e15eb20a8c05/1792865275463-0da6bacb-0179-4e60-bf92-a3a742f3d3d3.json`.
Full session output:
`/tmp/replit-background-tasks/7716ff70-afea-49c6-9e44-30776b39c340.log`.

Runtime fixture success is not host lease activation: the unchanged runtime
policy correctly reported a production-marker denial on this host, while its
API health check was healthy. That observation is not a product-test failure
and was not overridden.

The API workflow was restarted and its logs confirmed a listening server. The
web workflow was already serving the preview on port 19299 when its managed
restart returned “Port 19299 is already in use.” A direct HTTP probe returned
200, so the existing process was left untouched; no port-reclaim attempt was
made. A preview screenshot showed the normal landing page without an app crash.

The requirement above is fully covered in the delivered API tests. Additional
test-only suggestions cover rejected-photo lock release and independent-item
nonblocking; neither is deferred coverage of the required two orderings.
