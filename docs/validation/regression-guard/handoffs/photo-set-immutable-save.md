# Immutable photo-set save handoff

- Native task: 298. Local admission: `5701b7d7-db31-49db-986a-56f6b5210e35`,
  revision 1, sealed plan SHA-256
  `a8a9c53e7d8a983fd9a2cc92ef3dff9cae366b4154c5e6acc57bdaf055dde99d`.
  Admission and the plan guard passed before edits. Empty baseline catalog;
  no amendments. Separate read-only verification was not selected.
- Governing contract revisions: Failure Gate
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b` and
  Regression Guard
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
  Normal declaration: data integrity and privacy of already-verified photos.
- Bound workload: `test-standard-plus`, `pnpm run validate:count-entry`,
  via `scripts/failure-gate/count-entry-workload.mjs`.

```sh
id=5701b7d7-db31-49db-986a-56f6b5210e35
TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

| Requirement | Delivered guard and detecting assertion |
| --- | --- |
| R1 — A replay cannot alter saved bytes | `artifacts/api-server/src/routes/pipeyard.test.ts`, manual photo-set route case: after issuing the grant, save and read an uploaded PNG; replay the still-valid PUT with different bytes of the same size and type; assert the protected read returns the exact original bytes and confirms the original object path. If the saved snapshot is missing, the protected read returns 404 rather than the replayed bytes. |
| R2 — First upload, retry, and private access still work | The same route case rejects a save before bytes exist, drops the response after the first PUT commits, confirms the staged preview, retries with the same bytes, then saves and checks the existing response and private read. An outsider is denied. |
| R3 — Provider conditions and cleanup preserve the storage boundary | `artifacts/api-server/src/routes/count-entry-upload.test.ts`, photo-set storage case: reject invalid bytes, accept valid retry, use the already-verified snapshot after replay, then use the cleanup interface to delete both inspected generations in an abandoned-upload fixture. A regular upload still normalizes to its original namespace. |

The storage fixture models Google Cloud Storage copy preconditions with exact
generation strings and a local PUT endpoint. The route test uses test Yard rows
in the development database. No bucket, IAM, production data or schema was changed.
Only staging has a signed PUT grant; the snapshot is created once by the API
and its stored size, MIME type and signature are checked before save. Legacy
paths continue to work; links issued by the previous code are not retroactively
revoked and keep their original lifetime of up to 15 minutes. Existing abandoned
upload cleanup covers both staging and snapshot objects for new paths.

The first bound attempt stopped on TS6059 (the fixture was outside the API's
configured `rootDir`), and the second reached the API suites but caught the
legacy-only path check. Both defects were fixed without changing the plan, tier,
or baseline. The API preview health endpoint and web sign-in route returned
HTTP 200 after the development workflows came up.

**Final result: PASS.** The bound workload exited 0 in 444,377 ms. Workspace
type checks and builds succeeded, and all 380 tests passed, including 104 API
regressions; no tests were skipped. Revision-bound evidence:
`.local/failure-gate/evidence/5701b7d7-db31-49db-986a-56f6b5210e35/1795133775227-4543e4a1-5a7d-45ab-a889-bd81434bdc5c.json`.
The same local evidence directory retains the three attempt logs.

Tested source digest: `d1ef18f11f5c53ab36cd86e825502eda7815196116a3ebacba835064b3ae9ec4`.
This is the SHA-256 of the `sha256sum` listing (repository-relative paths)
for API source `lib/countPhotoSets.ts`, `lib/objectStorage.ts`,
`lib/photoSetPaths.ts`, `lib/photoUploadCleanup.ts`, `routes/count-entry-upload.test.ts`,
`routes/pipeyard.test.ts`, `routes/pipeyard.ts`, `routes/storage.ts`, and
`routes/test-support/photoSetStorage.ts`, in that order.
