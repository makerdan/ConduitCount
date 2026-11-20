# Catalog edit persistence delivery

Native task 297; Unified plan `178ead77-a312-4010-b908-93f8d9d1e879`,
revision 1, plan digest `7bba5b274ee39daca5510d4f1dda795ba625d41c584d839f9e4c2b9f7636749b`.
Unified contract `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
Regression Guard `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
The admitted guard covers existing behavior and data integrity. Preflight
confirmed the empty baseline, bound `test-standard-plus`, and passed the plan
guard before edits or tests. No amendment or separate review was selected.

## Reproduction and repair

In the disposable browser fixture, searching `emt34` showed both `CON / EMT34`
and `CON / EMT34RED`. The exact EMT34 ID and Yard went out in the PATCH with the
trimmed description and ID note. The API fixture accepted those fields and
returned its own version of the note. With the post-write GET held, the old
editor stayed open and did not show the accepted values. That was the first
failing boundary observed in the browser case; it does not establish a storage
failure. The existing real-route API test separately passed against a fresh
PostgreSQL fixture: PATCH followed by a new scoped GET returned both changes
and left neighboring records intact.

The editor now applies the returned row to the exact item in its account/Yard
cache before announcing success. It cancels older reads first and refreshes
without using the browser HTTP cache. An older row in a subsequent read
cannot replace a newer cached row. A transient refresh failure keeps the
catalog visible and offers a read-only retry; a denied read still hides it.
No API validation, permissions, storage, or admin behavior changed.

The original preview log slice shows a PATCH status of 200, not its body,
response fields, fresh readback, or a verified match to the reported click.
The fixture demonstrated a UI failure mode, not the cause of that particular
preview save. No live Yard data was accessed for a write or replay.

## R1 delivery

| Case | Detecting assertions |
|---|---|
| `count-entry.test.mjs`: “an accepted catalog edit survives delayed, failed, and stale catalog reads” | Checks exact Yard, item ID and normalized PATCH body; verifies the card and reopened editor use both returned values while the GET is pending, after a refresh error and an older GET, and after a full reload with fresh readback. The neighboring card and editor are unchanged; refresh retries do not issue a second write. |
| `count-entry.test.mjs`: existing generic retry and sequential EMT rejection cases | Rejected writes preserve both edited fields and do not confirm success. Explicit correction and retry read back as saved. The sequential fixture now selects by the card’s current combined SKU/vendor label; the pre-change exact SKU-only locator timed out against the existing card markup. |
| `pipeyard.test.ts`: “catalog PATCH reports safe field names and leaves the row unchanged on rejection” | Exercises the actual scoped API and a disposable PostgreSQL database. A validation rejection leaves the row intact; a corrected two-field PATCH agrees with a fresh GET by ID and leaves the neighbors intact. |

## Validation

The validation command is:

```sh
id=178ead77-a312-4010-b908-93f8d9d1e879
TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

The fixtures use local Chromium and a disposable PostgreSQL cluster connected
by private Unix socket. The hosted checks use the existing preview workflow.
The pre-fix run reached the new case and reproduced the expected failure:
the exact PATCH had already returned, but the edit dialog remained visible
while the catalog GET was pending.

Pre-fix evidence: `.local/failure-gate/evidence/178ead77-a312-4010-b908-93f8d9d1e879/1795126407189-c4094380-4f10-4a43-b95d-d9ba740a795f.json`.
The same run exposed the pre-existing exact-text locator mismatch in the
sequential regression. The parent revision already rendered combined
SKU/vendor text while the test waited for the SKU alone; this classification
does not rely on a retry passing.

The first post-fix run passed the catalog regressions but failed the static
create-path assertion that still expected the old callback name. The browser
create-and-return test passed in that run. The static assertion now checks
the renamed callback and retains the same requirement for the ID handoff.

**Before syncing with main: PASS.** Revision 1 ran the entire assigned `test-standard-plus`
tier (exit 0, 411,549 ms, cleanup confirmed). Workspace typecheck and build
passed. The maintenance (72), schema guard (5), API (99), UI (102), runtime
(15), and Port Authority package (79) test groups all passed without skips.

Pre-sync pass: `.local/failure-gate/evidence/178ead77-a312-4010-b908-93f8d9d1e879/1795127119029-3e7de6fe-e127-45af-b099-64b2e896c0ec.json`.

**After syncing with main: PASS.** The same bound tier passed again with
102 API and 103 UI checks, including the updated sequential EMT case
covering untouched notes, rejection and explicit clearing. The new
persistence case and all other required groups passed with no skips.

Post-sync evidence: `.local/failure-gate/evidence/178ead77-a312-4010-b908-93f8d9d1e879/1795127601998-17991cfa-47d2-4e52-9d31-975da267a3d5.json`.

**After syncing with bundle details: PASS.** Main's equivalent SKU/vendor
locator was kept along with both persistence and note-preservation cases.
The full tier passed again with 103 API and 106 UI checks, no skips, and all
remaining groups passing.

Final evidence: `.local/failure-gate/evidence/178ead77-a312-4010-b908-93f8d9d1e879/1795128094538-9e98fc0b-b0c5-4c11-a8ba-ce4efdb3137b.json`.
