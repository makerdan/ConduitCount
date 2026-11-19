# Yard map staging limits and retention

## Admission and tested target

- Native task 263 was admitted before application edits, with no existing local claim and a valid empty baseline catalog. Unified ID `8906e284-762c-4792-9ef2-60a38df65a8e`, revision 1; guard PASS for plan digest `d6d26860a12fa231a9a52323f5434ad1606f11ca5a6642647aeda8fe107bd6d4`. No amendment.
- Unified package `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`; Regression Guard package `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`. Normal guard: data integrity and performance/reliability.
- Tested against the task workspace with database-backed API fixtures and an in-memory storage transport behind the real storage adapter. Base commit `6f10e6554e22ba305d3135e7f7b27d935eb946b3`; fingerprint for tracked `git diff --binary -- artifacts lib` followed by sorted `sha256sum` lines for untracked files in those same roots: `0e1942078ffa477a0eb92ff2bf3ff69609da8c34489d5092ab332039f6b7ae96`.
- Bound tier: `test-standard-plus` (`pnpm run validate:count-entry`, see `docs/validation/tiers.json` and `scripts/failure-gate/count-entry-workload.mjs`). Invocation:

  ```sh
  id=8906e284-762c-4792-9ef2-60a38df65a8e
  TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
    node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
  ```

## Requirement-to-delivery map

Both guards are in `artifacts/api-server/src/routes/pipeyardMap.test.ts`, in
“protected map versions and pin coordinates stay within the selected Yard, session and source”.

| Requirement | Delivered assertion | Observation and remaining gaps |
| --- | --- | --- |
| R1 — Over-limit transfer cannot stage excess bytes. | No signed storage URL is returned. Excess declared size and incorrect media type or length are rejected. A chunked transfer with extra data receives 413, the provider-facing sink receives at most the granted bytes, and no object commits. A short chunked transfer also leaves no object. Valid transfer and overwrite denial are checked. | API case passed in the bound run. Near-limit browser transfer and production proxy behavior were not tested by this case. |
| R2 — Expired staging and grants are reclaimed, while active and historical maps remain usable. | The real storage adapter lists only the staging prefix, and requests generation-conditioned deletion only for old staging, including an orphan. It excludes fresh, nested, and durable objects in the fixture. The DB cleanup returns the expired grant but not the fresh one, in a rolled-back transaction. The fresh image is configured after cleanup; the completed session keeps its previous image, which remains readable. | API case passed in the bound run. The production timer was not activated here. Autoscale has no process to sweep at zero instances; sweeping resumes when the service wakes. |

Read-only provider probes in the task environment confirmed staging listing
(empty page) and IAM permissions for object create, delete and list. These
observations did not write or delete storage objects, verify the production
bucket, or change any lifecycle policy. Development API health and the public
web preview were confirmed after restarting the managed workflows.

## Workload evidence

The first run passed the build, schema-target checks and all API tests,
including R1 and R2. It ended **FAIL** (exit 1, cleanup confirmed) because the
320px mobile-layout fixture hit a 10-second `page.goto("/")` timeout before any
layout assertion or Yard map interaction. Evidence:
`.local/failure-gate/evidence/8906e284-762c-4792-9ef2-60a38df65a8e/1795120070937-04176d9b-9c3e-4dfc-b4a2-e47718186753.json`.
The gate has no supported filtered retry route. The full retry on the same
sealed tier and unchanged application snapshot passed (exit 0, cleanup
confirmed), including the 320px fixture and both Yard map guards. This
establishes intermittency, not pre-existing failure provenance. Evidence:
`.local/failure-gate/evidence/8906e284-762c-4792-9ef2-60a38df65a8e/1795120567377-37ec8718-0673-4435-b793-ecbce9a3b1fa.json`.

Separate read-only review: not selected.
