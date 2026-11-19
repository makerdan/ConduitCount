# Catalog edit rejection delivery

Native task 281; Unified plan `7fa14108-b56c-42ab-af63-9ea34814cf04`,
revision 1, plan digest `4c8fa1f014f3a6459ae29d15137900de7e537871d42afd63e23fe249cf027c14`.
Unified contract `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
Regression Guard `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`
(normal; behavior and data integrity). Preflight reconciled the authorized
native draft and empty baseline, admitted it to `test-standard-plus`, and
passed the plan guard before editing. No amendment or separate review was selected.

## Diagnosis and scope

The browser fixture IDs end in `001` (CON / EMT12), `002` (CON / EMT34) and
`003` (CON / EMT34RED). The browser seeded EMT34 from the supplied 3/4-inch
conduit baseline (10 feet, 500 pieces per lift, stock-length ID note, no
photos), then deliberately padded its existing expanded description to 2,001
characters. This is a controlled legacy-value scenario, not a finding about
the reported Yard record. For the supplied unmodified values, see the API case,
which seeds all three rows through the real create route.

The editor submits by record ID and includes unchanged values. It trims the
edited short description and sends a cleared note as `null`. A carried-forward
invalid field can therefore reject a different edit during request-body
validation, before persistence or refresh. The actual failed request, starting
values and response from the reported incident were unavailable. The first
failing boundary in that incident remains unknown; no live Yard write or
speculative persistence fix was made.

Only the catalog PATCH validation response and member-facing edit feedback
changed. The response supplies deduplicated validated field names; the UI maps
only known fields and known photo/missing-item responses to fixed messages.
Unexpected errors keep the generic retry. The edit request, validation rules,
record scope, persistence, and cache invalidation are unchanged.

## R1 delivery

| Guard | Case and detecting assertions |
|---|---|
| Exact target, correction, draft, and readback | `artifacts/pipeyard-count/tests/count-entry.test.mjs`, “sequential EMT edits reject an invalid carried-forward field and save the exact corrected item.” EMT12 succeeds; `emt34` matches both rows; the exact EMT34 card opens. Two requested field changes and the complete normalized PATCH are checked against its ID. A controlled 400 names the invalid field, does not show raw detail or false success, preserves the draft and leaves fixture storage unchanged. Correction and explicit retry are read back after reload; EMT12 keeps its prior edit and EMT34RED is unchanged. The existing generic 500 and explicit retry case remains. |
| Real validation and storage boundary | `artifacts/api-server/src/routes/pipeyard.test.ts`, “catalog PATCH reports safe field names and leaves the row unchanged on rejection.” The real route rejects an oversized expanded description and two invalid lift sizes before any update, reports each affected field only once, and leaves the row intact. A corrected PATCH followed by a fresh GET preserves both requested changes and the two neighboring rows. |

## Validation

The bound invocation is `TASK_ID=<plan-id> TASK_PLAN_FILE=.local/tasks/<plan-id>.md node scripts/failure-gate/run-tier.mjs <plan-id> --tier test-standard-plus`.
The API regression target was a disposable PostgreSQL cluster accepting only
private Unix-socket connections. The browser catalog regression uses a local
stateful HTTP fixture, not the user's catalog. The first run stopped before
the test suites at a TypeScript error in the new API test; the test now parses
API responses with the existing schemas before making assertions.

The second run passed the workspace typecheck/build, maintenance (72/72),
schema guard (5/5), API (97/97), UI (98/98), and runtime (15/15) checks.
Both R1 cases and the existing generic retry case passed with no skips.
The whole tier recorded **FAIL**, exit 1: the final Port Authority package
suite passed 78 of 79 checks and timed out waiting for its fixture child to
write a sentinel. The project has no supported isolated dispatch for this
check; no unguarded retry or tier switch was attempted.

[SELF-CLASSIFIED PRE-EXISTING] `parent exit cleans surviving descendants and cannot become a successful run` — evidence: the unchanged Port Authority harness, runtime scripts, and workload run a private process fixture; the timed-out child does not load any of the changed catalog code or API/client schemas. This is an attribution based on the execution boundary, not proof of prior occurrence or a baseline waiver.

Revision-bound evidence:
`.local/failure-gate/evidence/7fa14108-b56c-42ab-af63-9ea34814cf04/1795124355387-9301e864-daa7-4ec3-9d45-019944894693.json`.
