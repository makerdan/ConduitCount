# Shared session counting delivery

- Native assignment: 207. Local plan: `4071c8d4-6b90-49b3-ae7a-4a077697bcd4`, revision 1, seal `ca79a90eab3fb6346601f3d5d526d347a5daa693a1d9ac2c1970afc219edbdb2`.
- Failure Gate contract: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`. Regression Guard contract: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- The draft was admitted and guarded before source changes. The task retains its original Regression Guard declarations and bound `test-standard-plus` workload. The inspected baseline catalog contained no entries. Separate verification was not selected.

## Requirement map

| Requirement | Delivered guard |
| --- | --- |
| Independent writes coexist; stale creates, edits and deletes cannot overwrite a shared line | `artifacts/api-server/src/routes/pipeyard.test.ts` — “two Yard members can save independently but cannot overwrite an unreviewed count or photo set” races two members against the same prior revision and a third write against an independent line in both stores. It requires one winner and one conflict on the shared line, while the independent line saves. Barcode regression covers two shelf identities and exact footage. |
| Review is bound to a saved photo version and affected count inputs | The same database-backed race checks stale photo edits and deletes, stale count inputs at apply time, concurrent applies, and exact totals without a duplicate contribution. Existing photo coverage also exercises changing a prior contribution, no-op reapply, reversal and the saved stock-length snapshot. |
| Refresh and reconnect preserve dirty inputs and are scoped to the open Yard | `artifacts/pipeyard-count/tests/count-entry.test.mjs` — “two devices refresh shared counts without replacing exact local inputs or old-Yard results” uses separate Chromium browser contexts with an isolated API fixture to check refreshed quantities, exact numeric and note drafts, a rejected stale review, and ignoring a delayed old-Yard result. |
| Completion and access loss prevent late writes | The shared route regression denies cross-Yard reads by a live editor, private reads by a different user, writes after membership removal, and writes after completion. The existing transaction-ordering guard also proves completion and writes use the same row lock in both orders. The Chromium case asserts that completion disables local count and photo inputs. |
| Historical readers preserve their prior behavior | `artifacts/api-server/src/routes/pipeyardMap.test.ts` — “protected map versions and pin coordinates stay within the selected Yard, session and source” checks that authorized non-editor session reads retain the existing behavior without exposing the selected Yard's protected pins. |

## Bound workload

```sh
id=4071c8d4-6b90-49b3-ae7a-4a077697bcd4
TASK_ID=$id TASK_PLAN_FILE=.local/tasks/$id.md \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

The API cases use the workspace database and real route transactions. Browser cases run in Chromium against the app with fixture authentication and API responses; they do not establish production activation.

**Result:** PASS on the sealed revision after syncing with the PDF report changes; exit 0. The workload passed all 95 API checks and all 97 UI checks, plus build, typecheck, and the remaining maintenance, schema, and runtime checks. The run's evidence is `.local/failure-gate/evidence/4071c8d4-6b90-49b3-ae7a-4a077697bcd4/1795123379145-52143d97-48c4-4556-8aea-d5f5a5a1171d.json`. No production deployment or runtime activation was attempted.
