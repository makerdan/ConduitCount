# Abandoned photo-set upload cleanup handoff

- Native task: 289. Local admission: `d23ec349-eebf-4459-8db8-18e0ad5a23c5`,
  revision 1, plan SHA-256
  `30aee749a9811236fe41ee2a004c99556480d71f4a8c990ae2946b84840c9b39`.
  Admission and the read-only plan guard passed before source changes. The
  baseline catalog was empty. No amendments or separate verification.
- Governing contracts: Failure Gate
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b` and
  Regression Guard
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Validation: `test-standard-plus`, `pnpm run validate:count-entry`, as bound
  in `docs/validation/tiers.json` and discovered by
  `scripts/failure-gate/count-entry-workload.mjs`.

```bash
id=d23ec349-eebf-4459-8db8-18e0ad5a23c5
TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

| Requirement | Regression evidence |
| --- | --- |
| Authorization and expiration | `count-entry-upload.test.ts`: unauthenticated, non-admin, malformed, and unconfirmed requests never reach cleanup. Explicit dry-run and apply reach different modes. Recent, invalid, and imprecise generation metadata is deferred. |
| Saved, recent, foreign, and unrelated uploads are untouched | `pipeyard.test.ts`, manual photo-set test’s cleanup subtest: old saved placements, both count-line stores, catalog, Yard-map source and grant, wrong session/set, recent grant, and recent storage generation are kept. Only the intended stale subset is reported; no database or provider mutation occurs in dry-run. |
| The save/cleanup race does not produce a dangling reference | Same subtest: a route save commits during candidate inspection and a fresh reference check skips it. A second route save pauses after reading the grant; cleanup commits revocation, verification returns success, and the save receives 409 without replacing the saved photos. |
| Cleanup is bounded and retryable | Same subtest: checks an expired missing object, a temporary provider failure, a changed generation, then successful repeated cleanup and a no-op retry. A two-page scan never processes more than 10 records in one request. |

The API tests exercise real PostgreSQL locks with test-owned Yard rows and a
connection-local claim table. Storage operations are simulated; no real bucket
or production rows were modified. Preview health returned 200 after an API
restart, and unauthenticated cleanup returned 401 without reaching storage.
See [operator instructions](../../../photo-upload-cleanup.md) for schema,
rollout, and retry prerequisites.

Tested source digest (SHA-256 of the `sha256sum` listing for `objectStorage.ts`,
`photoUploadCleanup.ts`, `storage.ts`, `pipeyard.ts`, `pipeyard.test.ts`,
`count-entry-upload.test.ts`, and the database `pipeyard.ts` schema, in that
order, with repository-relative paths):
`1785a238372117fb40c0f0dde92012d61cc28bba278893de8d7fe12c8a21cd93`.

The initial bound run stopped at the API TypeScript check (test assertion
narrowing) before reaching API regressions. Failure evidence is retained at
`.local/failure-gate/evidence/d23ec349-eebf-4459-8db8-18e0ad5a23c5/1795125851030-6551e7c4-3e27-4721-8acb-8f69c8fcbde1.json`.

**Final result: PASS.** The complete bound run finished with exit 0 in 458,511 ms
with process cleanup confirmed. Workspace builds and all 374 tests passed,
including the 102 API regression cases. Revision-bound run evidence:
`.local/failure-gate/evidence/d23ec349-eebf-4459-8db8-18e0ad5a23c5/1795126343184-4e5ebca5-1ee5-466a-9d98-f2df1e9c0c73.json`.
The runtime suite’s expected host-production denial was an observation, not an
activation or a failure of the bound workload.
