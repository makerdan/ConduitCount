# Protected image hardening

## Context

Assigned security fix; preflight completed before application edits. Local
identity `8b7d44aa-ea40-455e-9276-e5fcfa28208d`. Initial sealed revision 1 digest
`2ba2381cef39ac8b2b09085766c0ca621b6f0d8a92616031b6546a361d9b83cb`;
revision 2 digest
`43049791d805be2cf88196abe25d27b2e34bd59b59ac3d2ae24cb48fd8627b50`.
The user explicitly approved applying the existing development schema after the
initial validation blocker. Supported amendment preserved the identity, previous
evidence, tier and image implementation, adding only this setup prerequisite and
its guard. No validation run was active during amendment or setup.
Current revision 3 digest:
`34ed7be824ca32b8d3a56a903f4dd39d4f9c84ccf29c703077ffebcff5fc2828`.
Completion feedback found a surviving private-copy consumer reading raw staging.
The supported amendment adds its regression and preserves the same authorized
immutable-image scope and validation tier; no workload was active at amendment.
Canonical Gate revision `93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`;
Regression Guard revision `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
Normal security/privacy and data-integrity coverage. Empty baseline catalog.
Bound workload: `test-standard-plus`, `docs/validation/tiers.json`, invoked with
TASK_ID and TASK_PLAN_FILE through run-tier.mjs. Separate read-only review not selected.

**Final executor assessment: PASS for revision 3.** Workspace typechecks/builds
and all 437 tests passed, with no failures, cancellations or skips. This includes
the downstream private-copy regression added after completion feedback identified
a gap not covered by revision 2's 435 passing tests. Production was not touched.

## Architecture choice

Reuse existing direct HTTPS signed PUT, Clerk authorization, PostgreSQL grant
scope and GCS persistence. No UI, schema, multipart protocol or new grants.
Count-entry logical paths stay unchanged; approved bytes live under
`count-entry-images`, never signed for client writes. Provider copy binds exact
source generation and create-only destination; final bytes are verified.
Concurrent saves/retries converge on the same snapshot. Legacy count-entry images are
frozen on first save/read; already-overwritten invalid content fails closed.
Previews use the same safe snapshot, so replay never changes a preview after
approval. Other staged previews are bounded and verified on each response.

## Assumptions and constraints

Existing web client, authenticated API, PostgreSQL grants and GCS storage remain
authoritative. The threat is a Yard member replaying their own still-valid PUT.
Only JPEG/PNG/WebP signatures matching declared size/type are served, up to 10 MiB.
No chunking, multipart protocol or worker is needed for this bounded patch.

## Upload/session contract

The existing grant binds the logical path, owner, Yard, session, location, item,
size and MIME type. Issued PUT grants retain their existing 15-minute expiry.
Upload → verified create-only snapshot → attachment uses the same logical ID;
the browser cannot write the snapshot. No new request/response fields or states
are exposed. Concurrent saves and retries converge on the verified destination.

## Validation and error policy

Validate source metadata, copy its exact generation with a create-only
precondition, then validate the destination. For every protected response, enforce
the expected-size bound while reading and verify the actual returned bytes.
Reject encoding, mismatched metadata, signatures, truncated and overlong bodies.
Invalid/missing bytes return 404 on read or 400 on save; provider failures remain
explicit errors.

## Security controls

Existing authentication and Yard membership checks precede storage. Responses
are private/no-store, image-only, nosniff and sandboxed. No broader credentials,
public namespace, new browser grants, CORS changes or authentication bypasses.

## Recovery surface

Existing upload progress and error UI remain unchanged. An uncertain upload can
retry its PUT; an uncertain save/read can retry finalization without replacing an
approved snapshot. A missing/invalid source stays unavailable, not a fallback.
Other staged image previews are revalidated on every response.

## Cleanup and operations

Existing expiration, upload grants, limits and cleanup remain unchanged.
Snapshot orphans from failed count saves have the same retention limitation as
existing count uploads; no new cleanup worker or user flow is introduced.

## Requirement map

| Label | Recurrence / required outcome | Planned and actual guard | Evidence / gaps |
|---|---|---|---|
| R1 | Replayed PUT or source-copy race must not replace approved count bytes | count-entry-image-security.test.ts: real storage finalizer, replay, concurrent saves and generation race assertions | Passed: original bytes retained after replay; concurrent saves converge; replacement generation cannot silently copy |
| R2 | HTML, encoding, forged MIME, excessive/truncated bytes must not execute through protected image responses | count-entry-image-security.test.ts: bounded reader and real authenticated route; safe image headers, denied reads, unchanged authorization | Passed: malformed bodies rejected, bounded source cancelled, PNG/nosniff/no-store/sandbox headers, outsiders and removed members denied |
| R3 | Existing upload paths, count saves and previews remain usable | count-entry-upload.test.ts and route integration for entry and area saves; original logical paths preserved | Passed: both count tables retain logical paths; area preview and report return original approved bytes |
| R4 | Setup must not target production or delete existing data | lib/db/scripts/schema-push.test.mjs: existing managed development target and production refusal cases; non-forced push and read-only target checks | Passed: both connections confirmed missing tables before setup and expected tables after the guarded non-forced push, with no destructive prompts. The API starts, signed-out requests return 401, and both real hosted-auth checks passed in the complete revision 2 tier. |
| R5 | Private Yard copies must retain approved primary/area photos after valid-image and HTML replays | count-entry-image-security.test.ts: private Yard copy preserves approved count and area photos after replay | Passed: real private-save/copy/protected-read integration returned original bytes after both replay types in both count stores; ordinary catalog copying and valid legacy finalization also passed. |

## Observed validation and delivery target

The initial complete bound invocation on revision 1 recorded **FAIL**, not PASS.
Its executor assessment was **BLOCKED** by the pre-existing development API setup.
Workspace typechecks/builds, 87 gate tests, 12 schema-push guard tests and all 118
API tests passed. UI results: 123 passed, 2 failed, no skips. Runtime and canonical
Port Authority suites were not reached after the UI step failed.

The two failures were:

- `real Clerk keeps personal settings behind the signed-out flow`: 502 instead
  of 401 from the unavailable API.
- `real signed-in Clerk profile and security controls work on desktop and mobile`:
  502 instead of 200 in the pre-existing hosted-profile approval fixture.

Both fail before requesting an image. The auth tests, account bootstrap and
database schema files are unchanged in this diff. API startup logs identify
the missing `app_account_rollout` relation; a read-only development query also
confirmed absent `app_accounts`. This is evidence of an environment prerequisite,
not an ignored baseline or a successful full run. The project has no filtered
diagnostic dispatch route; no unguarded retry or tier switch was used.
Earlier runs found a test-only TypeScript response cast and an invalid fixture
bundle-size value; both were corrected before the final run.

Evidence:
`.local/failure-gate/evidence/8b7d44aa-ea40-455e-9276-e5fcfa28208d/1795974130206-3451d670-f2e4-43c9-8509-5b42a5b432f6.json`.
Raw session output:
`/tmp/replit-background-tasks/1af5ba81-933f-4a9d-b683-d35fef760d25.log`
(temporary); the observations above retain its outcome.

Tested source SHA-256:

- objectStorage.ts: `bc43a0dcf633e91ac3f93c855c8ae862be317629e650f88d6d848a38b634dbe8`
- storage.ts: `52622d4e77ead7ddc81b3ccd94ff8fb01c0f72b748436c437a0a7e15f5c28070`
- pipeyard.ts: `8356314d71d397ec6db3938b9dac0c39e8b926842aecf2f90c8cb9cb62cbd3a1`
- count-entry-image-security.test.ts: `b9f71b34c0932ebf8bb738a9b8423fe04ac59c164dc54253026ee3e59a45055e`

After that failed run, the user authorized the existing development setup.
`pnpm --filter @workspace/db run push </dev/null` passed through the existing
managed-development guard without force, custom migration SQL, code/schema edits
or a production target. Read-only checks confirmed `app_account_rollout`,
`app_accounts` and `app_account_actions` and their expected columns on development;
the API's own connection sees all three. The API workflow now starts cleanly,
and the actual preview's signed-out protected request returns 401 rather than 502.

The subsequent complete bound tier on revision 2 **passed**:
87 gate tests, 12 schema-push guard tests, 118 API tests, 125 UI tests,
15 runtime tests and 78 canonical Port Authority tests. Both formerly blocked
hosted-auth tests passed against the running managed API. No tests were skipped.
Evidence:
`.local/failure-gate/evidence/8b7d44aa-ea40-455e-9276-e5fcfa28208d/1795975034250-70f29fa5-ab8e-408a-b58e-80da05ceda82.json`.
Raw session output:
`/tmp/replit-background-tasks/01fde8a5-1058-4507-9b70-2d9765342c81.log`
(temporary); the counts and result above retain its outcome. Those source hashes
apply to revision 2, not the subsequent private-copy repair. Completion feedback
and the new regression supersede its prior no-gap assessment.

## Private-copy repair

The private-copy route now passes server-owned upload scope to distinguish count
attachments from ordinary catalog uploads. Count sources are resolved through a
verified immutable snapshot, safely finalizing valid legacy sources if needed.
The destination is a fresh create-only verified server copy, with no browser PUT
grant; its logical path and existing rollback cleanup remain compatible.
Ordinary catalog copies retain the existing general storage method.

The complete revision 3 `test-standard-plus` invocation finished with exit 0:
87 gate tests, 12 schema-push guard tests, 120 API tests, 125 UI tests,
15 runtime tests and 78 canonical Port Authority tests. No tests were skipped,
cancelled or failed. Runtime health confirmed the actual API was healthy.
The existing web listener served HTTP 200 and hosted browser checks passed;
an automatic managed web start also reported a busy port, so no unrelated
listener was signaled or runtime ownership repair claimed.

Final evidence:
`.local/failure-gate/evidence/8b7d44aa-ea40-455e-9276-e5fcfa28208d/1795975789105-91dffe35-2de3-4434-b3a0-f1987c7f6b2d.json`.
Raw session output:
`/tmp/replit-background-tasks/7cf04b5b-f706-47f9-a2cd-28c7cc5326f0.log`
(temporary); the result above retains its outcome.

Tested revision 3 source SHA-256:

- objectStorage.ts: `a49fb60b8fb871978f06cba991fddc1673c6dfad5291e6ecbba66a52d7f9c4eb`
- storage.ts: `52622d4e77ead7ddc81b3ccd94ff8fb01c0f72b748436c437a0a7e15f5c28070`
- pipeyard.ts: `7ce9a847d183532877cee64a4a3e96d00d222f7fa9a917f23cdf54c04645111a`
- count-entry-image-security.test.ts: `343cdfb87a40a9ded7521a12ec53ad8f54bf553da26bc860c432afe2c5b98621`

Only delivery documentation changed after this run. No remaining scoped
implementation or validation gaps.

## Decision record

The separate physical key avoids changing persisted attachment IDs, generated API
contracts or the user workflow. Constrained signing alone would not freeze bytes
already approved while a PUT grant remains live. Signature validation is not full
image decoding or malware scanning. Previously overwritten legacy originals cannot
be recovered by this patch; invalid bytes fail closed.

The initial development API startup blocker was the missing existing account
schema; user-authorized development setup resolved it without application or
schema-source changes. Production was not touched. The public landing page
rendered successfully; the running signed-in UI was not visually verified by the
screenshot tool. Authenticated image behavior is exercised by the API fixtures.
