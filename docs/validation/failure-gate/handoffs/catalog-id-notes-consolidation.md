# Catalog ID Notes omission and stale-editor coverage

## Context

- Native task 307; admitted Unified plan
  `a336c398-6a1f-4c76-af72-06ac51aea3eb`, revision 2, sealed plan hash
  `753e210d5e1c1b52e173192ee53152953e8bd59aa7deaf2621191366063fe81e`.
  Revision 1 hash:
  `0a832a7fb4b2c4cb5c8ebbe9a83a073d953764aef975bcf0dcbb9be4778a744d`.
- Unified contract pin
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
  Regression Guard pin
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Original scope was test-only API omission/null and two-context stale-editor
  coverage. After the revision-1 workload exposed an unchanged stale callback
  assertion, the user approved a narrow test-only amendment to correct that
  assertion. The amendment retained `test-standard-plus`.
- Test changes are limited to `artifacts/api-server/src/routes/pipeyard.test.ts`
  and `artifacts/pipeyard-count/tests/count-entry.test.mjs`. The corrected
  assertion expects the existing `success(created.id)` callback. No application
  code, catalog data, or runtime behavior changed. The baseline catalog was empty.
- Separate read-only verification was not selected.

## Requirement map

| Local label | Expected outcome | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|
| R1 — API omission and explicit clearing | An unrelated description PATCH that omits `idNotes` preserves padded multiline notes exactly in the response and fresh GET; a later explicit `null` clears the field. | Extended authenticated API coverage in `artifacts/api-server/src/routes/pipeyard.test.ts`. The API suite passed 105/105 checks in the final bound run; the added case passed. | Delivered and covered by revision-2 run evidence below. |
| R2 — Stale shared-Yard editor | After one editor saves new notes, a second editor opened before that save sends a lift-only update without `idNotes`; a fresh view shows both changes. | Added “a stale shared-Yard catalog editor preserves a teammate's newer ID Notes when saving lift sizes” to `artifacts/pipeyard-count/tests/count-entry.test.mjs`. It passed in the final bound run. | Delivered and covered by revision-2 run evidence below. |
| R3 — Existing custom-item assertion | Keep the required full workload green without changing product behavior. | Revision 1 exposed that “custom item is saved explicitly and returns selected in the count session” expected `onCreated(created.id)` while unchanged `App.tsx` calls `success(created.id)`. After the user's approval and revision-2 amendment, the assertion now matches the existing callback and passed. | Delivered as an approved test-only scope amendment. |

Pre-amendment classification log:

```text
[SELF-CLASSIFIED PRE-EXISTING] artifacts/pipeyard-count/tests/count-entry.test.mjs — "custom item is saved explicitly and returns selected in the count session" — evidence: at failure time, the assertion was unchanged from the parent commit; the task commit only added API and stale-editor ID Notes tests, and unchanged App.tsx called success(created.id) while the unchanged assertion expected onCreated(created.id).
```

This was a contextual inference, not a passing retry. The project has no
filtered or diagnostic production dispatch route
(`docs/validation/failure-gate/README.md`, line 166), so no isolated retry was
run. The user then approved amending the task to correct the test assertion.

## Bound validation

Assigned tier: `test-standard-plus`, workload
`package.json#scripts.validate:count-entry`, invoked through the Failure Gate
runner:

```sh
TASK_ID=a336c398-6a1f-4c76-af72-06ac51aea3eb \
TASK_PLAN_FILE=.local/tasks/a336c398-6a1f-4c76-af72-06ac51aea3eb.md \
node scripts/failure-gate/run-tier.mjs \
a336c398-6a1f-4c76-af72-06ac51aea3eb --tier test-standard-plus
```

- The first revision-1 run failed because the new API test initially sent an
  incomplete PATCH body; the fixture was corrected to send all required
  non-notes fields before the next run.
- The next revision-1 run completed in 323576 ms but exited 1 on the stale
  custom-item assertion. Evidence:
  `.local/failure-gate/evidence/a336c398-6a1f-4c76-af72-06ac51aea3eb/1795300980187-fa5f52c2-8ba3-4fa3-8738-875c79ab4dcf.json`.
- Revision 2 was sealed after the user's approval and passed plan guard before
  the test-only correction and validation dispatch.
- The final revision-2 run completed in 433978 ms and exited 0; Failure Gate
  state **PASS**:
  `.local/failure-gate/evidence/a336c398-6a1f-4c76-af72-06ac51aea3eb/1795403476716-2b781e81-7cd1-414d-917a-f698ca1c53b1.json`.
- The API omission/null case, stale-editor case, and corrected custom-item
  assertion passed in that run. Cleanup was confirmed by the runner.
- No tier switch, filtered run, unguarded retry, or catalog write was used.

## Current disposition

**PASS** — all amended requirements and the assigned `test-standard-plus`
workload passed. The delivered changes remain test-only; the original
pre-amendment failure and its evidence are retained above.
