# Manual photo pile counting delivery

## Revision and scope

- Native task: 253.
- Unified identity: `6d182f48-c951-45e4-b70d-3b246636412e`, sealed revision 2.
- Plan SHA-256: `6c4ca094723eabc92a24fb698d300d4a39abbe2c36acbb1453629afe05fb3466`.
- Unified contract: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard contract: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Classification: security-privacy, data-integrity, compatibility, concurrency-lifecycle.
- Target: development API/database and controlled browser fixtures for the current implementation. Production was not changed.

Local admission was missing when implementation began. The existing authorized
scope was admitted after discovery, before the final bound runs. Earlier manual
checks are not claimed as sealed-plan evidence. The sealed plan was not edited.

## Requirement-to-delivery map

All requirements use the normal covered guard form, with no deferrals.

| Requirement | Delivered guard and observable assertion |
| --- | --- |
| R1 — Protected photos and photo sets obey Yard, session, location and completion boundaries | `artifacts/api-server/src/routes/pipeyard.test.ts`, “manual photo sets respect session and location boundaries and apply only reviewed singles”, exercises valid and unauthorized requests and completed sessions; rejection statuses and unchanged persisted state detect boundary regressions. `artifacts/api-server/src/routes/count-entry-upload.test.ts` covers invalid file types/sizes and mismatched photo-set upload ownership/scope. |
| R2 — Apply exact integer deltas without erasing other counts | The manual-photo route case above and `count-entry-upload.test.ts`, “photo pin totals use exact integer sums and apply only the prior-photo delta”, assert grouped totals, repeat/revise/reverse application, category-specific singles changes, and preservation of bundle/lift/damaged/overstock/unrelated fields and length snapshots. A replacement write or full-total increment would fail these state assertions. |
| R3 — Multi-file recovery and live count drafts remain usable | `artifacts/pipeyard-count/tests/count-entry.test.mjs`, “photo pile uploads, manual pins, reviewed totals, and saved coordinates survive reopening”, fails the first upload, permits the next, retries the failed file, and checks both finish. It exercises strip/manual composition, mapped pin edits and movement, reviews/applies 42, asserts an open count draft rebases, then reloads and checks coordinates/mapping persist. |
| R4 — Manual-only deterministic interaction remains integrated | `artifacts/pipeyard-count/tests/photo-pile-counter.test.mjs` checks active session/location/read-only wiring, composition modes, manual keyboard/pointer pins, integer validation, protected-upload constraints, explicit review/apply, and absence of AI provider paths in the component. API arithmetic assertions supply the behavioral exact-total guard. |
| R5 — Set transitions and delayed mutations preserve editor identity | `artifacts/pipeyard-count/tests/count-entry.test.mjs`, “photo editors survive populated location switches, deletion, and late saves without losing newer edits”, seeds two populated locations and multiple sets. It asserts switching initializes the destination, a delayed A save cannot replace B, continued edits survive A's save response, and deleting A opens B. The upload case now holds the second signed-URL response while a third selection and retry finish, then releases it and asserts all photos finish independently. |

The mobile layout fixture now supplies an empty photo-set list for its count
session. The reviewed package-script inventory includes the new `test:photo-pile`
alias; all covered manifests were compared, and this was the only discrepancy.
Neither change alters runtime control activation.

## Bound validation

```sh
TASK_ID=6d182f48-c951-45e4-b70d-3b246636412e \
TASK_PLAN_FILE=.local/tasks/6d182f48-c951-45e4-b70d-3b246636412e.md \
node scripts/failure-gate/run-tier.mjs 6d182f48-c951-45e4-b70d-3b246636412e --tier test-standard-plus
```

Revision 2 final observed result: **PASS**, exit 0, cleanup confirmed.
Started `2026-11-19T01:58:39.000Z`, finished
`2026-11-19T02:05:10.079Z` (391067 ms). Gate maintenance: 72 passed;
schema-target checks: 5 passed; API: 90 passed; UI: 93 passed;
runtime: 15 passed; canonical runtime hardening: 79 passed. No failed,
skipped or cancelled tests. Workspace typechecking and builds succeeded.
The full hosted-profile case and both strengthened photo browser cases passed.
Final console log:
`/tmp/replit-background-tasks/67e4f3cd-e5fa-4dc4-a8e0-c783b6f36694.log`.
The revision-bound result is retained in the local evidence directory below.

The first revision 2 run passed the strengthened overlapping-upload case but
the new location-switch fixture rejected the real session `PATCH` route (it
had incorrectly modeled `PUT`). That run was FAIL, not pre-existing or
intermittent. The fixture now handles the actual contract; the same complete
bound tier is rerun, without removing the delayed-response assertions.

The following run passed both photo browser cases, including R5, but failed
`real signed-in Clerk profile and security controls work on desktop and mobile`:
the mobile Security navigation was offscreen. The hosted-profile test, account
styles and account route were unchanged; the only App change in this revision
keys the count-page photo component by session/location. The same hosted case
passed in both preceding runs. These observations suggest an intermittent hosted
UI condition, not proof of pre-existing provenance; no baseline exclusion or
auth change was introduced. There is no supported filtered production dispatch
route, so one unchanged complete-tier retry was selected.

Historical revision 1 result: **PASS**, exit 0, cleanup confirmed. Run started
`2026-11-19T01:36:16.327Z` and finished `2026-11-19T01:42:37.542Z`
(381208 ms). Gate maintenance: 72 passed; schema-target checks: 5 passed;
API: 90 passed; UI: 92 passed; runtime: 15 passed; canonical runtime hardening:
79 passed. No failed, skipped or cancelled tests were reported. Workspace
typechecking and production builds also succeeded.

Environment-local evidence is retained under
`.local/failure-gate/evidence/6d182f48-c951-45e4-b70d-3b246636412e/`,
with the revision/hash/command/cleanup metadata above. The final temporary console
log was `/tmp/replit-background-tasks/5d1e7774-4be4-498e-a835-71c81533c5ef.log`;
this document retains the result even if that temporary log is removed.

Completion feedback then found selection initialization, stale save completion
and overlapping upload callback defects despite that passing snapshot. Those
results do not validate the revised implementation. The correction uses one
selection-initialization effect, location-scoped editor instances, save
origin/revision checks, and independently settling `mutateAsync` upload requests.
The supported amendment retained the same authorized scope and tier, strengthened
the concurrency guard, and passed the revision 2 plan guard. R5 maps the added
detecting cases; the complete bound workload is rerun against this revision.

Earlier bound attempts failed honestly: one mobile fixture did not recognize the
new photo-set read route; the next reached runtime tests and found the new package
alias absent from the reviewed inventory. Both were corrected without dropping
checks or changing tier coverage. Temporary console logs from the earlier
environment were not retained across its restart; local gate records preserve
available run results.

## Limits

- Separate read-only review: not selected.
- The public preview screenshot shows the signed-out landing page, not the protected count screen.
- Controlled browser fixtures verify the signed-in photo-count journey; they do not prove a live object-storage transfer.
- No AI, recognition, inferred quantities, automatic alignment, production deployment or public photo sharing was introduced.
