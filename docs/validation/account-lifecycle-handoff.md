# Application account lifecycle delivery

## Governing scope

- Native assignment: Manage User Access Lifecycle.
- Admitted identity: `2bff5263-5ab1-49ee-96c3-58a2a0dc5a53`, revision 1,
  seal `fffd27d77595b09ff90b5f895b8f25c0db886857dab5dd78f633de297261a904`.
- Canonical Unified revision:
  `93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`.
- Regression Guard revision:
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Normal guard: material security/privacy, behavior, data integrity, concurrency,
  and compatibility changes. Separate independent verification: **not selected**.
- Preflight inspected the native scope, empty valid baseline catalog, installed
  contracts, existing verified-primary-email admin policy, registered tier and
  actual workload. Native-draft admission and read-only plan guard passed before
  application changes. No plan/tier amendments.

## Behavior and limits

The application database owns status, not Clerk metadata or shared Yard roles.
Startup persists a singleton cutoff before accepting requests. Identity creation
time, rather than first application visit, determines legacy access. A verified
global administrator bootstraps directly; a pending administrator who verifies
their primary address later can bootstrap once with an audited transition.
Restrictive decisions are never silently restored by initialization.

The API mounts public health and caller-only status first, then the centralized
current-actor status check before all application routers. Target account
inspection still uses the existing owner/global-admin authorization; a retained
target's restrictive status does not disable inspection by an active global admin.
The boundary does not promise to cancel a request admitted before moderation.

Directory requests scan at most 100 Clerk identities, in ascending creation order,
then apply the status filter. Empty filtered pages can have a continuation; the UI
explains this and preserves navigation. Search and detail provider failures remain
visible. No identity-provider account ban, deletion, or other mutation is issued.
Decision history is durable; the detail view shows the latest 50 with a truncation
notice when necessary.

Protected reads are proxied through current API checks. Existing signed image
upload grants last **900 seconds (15 minutes)**, as defined by
`imageUploadUrlTtlSeconds` in `artifacts/api-server/src/lib/objectStorage.ts`.
Previously issued grants can remain usable until expiry; previously downloaded
data cannot be recalled. Storage read responses currently advertise a
**3,600-second (one-hour)** browser cache lifetime (private for private objects),
so an already cached file need not cause another API request until revalidation.
Clearing the application's query cache does not erase browser file caches.
This work does not claim identity-wide or instantaneous
storage-capability revocation.

Only the guarded development schema-push route was used for the workspace
database. No production schema or deployment was changed. Feature moderation
does not erase Clerk identities, inventory, counts, memberships or shared Yards.
The existing hosted Clerk profile suite still creates and deletes its own
temporary development identity, as before.

Existing inventory/layout fixtures explicitly supply an active account-status
HTTP response from their test-only entry. They still render the real account
boundary, and the separate lifecycle browser fixture exercises restrictive
states and denial propagation. The existing hosted profile suite first checks
real pending self-status and a protected API 403. Its setup then seeds approval
only for its exact generated identity, after the existing database guard
positively identifies the actual runtime database as workspace-local development.
That fixture transaction writes a clearly identified test-setup audit event;
it does not claim live moderation API acceptance or provision an administrator.
The hosted profile/security, authenticated API access and sign-out/sign-in
assertions remain real. That API GET succeeds without an Authorization header
and with an applicable session cookie, but browser instrumentation does not expose
its Cookie header; this is not a claim of wire-verified cookie transport.
The local application account is retained when that
external test identity is cleaned up.

## Requirement-to-delivery map

API cases below are in
`artifacts/api-server/src/routes/__tests__/account-lifecycle.test.ts`, using the
production router, controlled Clerk identities and a disposable PostgreSQL
cluster initialized through the guarded schema route. UI cases are in
`artifacts/pipeyard-count/tests/account-lifecycle.test.mjs`, using actual rendered
boundary/admin components and real generated clients with controlled HTTP
responses, at phone and desktop widths.

| Label | Recurrence / expected outcome | Actual detecting cases and assertions | Result / gaps |
|---|---|---|---|
| R1 | New or blocked actors cannot bypass access using sessions, Yard roles, target IDs, storage, invitations or analytics; unavailable checks deny | Mounted protected reads/writes are 403 for every restrictive status, with unchanged inventory/membership/count rows; same actor regains reads on approval and loses them on ban; own-status ignores supplied target and exposes only status/version; missing cutoff, unknown provider identity and unavailable status table yield 503; health remains available; later bounded directory pages discover never-visited signups | PASS — final assigned tier |
| R2 | Forged or non-global admins, stale/concurrent decisions, retries and self-lockout cannot overwrite account decisions | Real mounted moderation returns 401/403 for unauthorized actors; concurrent approve/reject with one expected version produces exactly one 200, one 409 and one audit event; repeated old-version action leaves state/history unchanged; a deliberately failing audit trigger rolls back the state update; self/protected-admin disabling rejected | PASS — final assigned tier |
| R3 | Rollout and delete/restore cannot disable late-visiting legacy accounts, erase records or approve restrictive prior states | Guarded additive schema application over pre-existing inventory preserves rows; identities at/before cutoff remain active, including lazy discovery; post-cutoff identity is pending; repeated cutoff initialization preserves instant; concurrent first initialization has one row/version; delete/restore returns banned, pending, rejected or active as appropriate; retained catalog, count rows, memberships and Yard IDs are unchanged; verified-admin bootstrap checked | PASS — final assigned tier |
| R4 | Direct routes and cached UI cannot survive observed denial; cancelled or failed moderation cannot falsely succeed | Rendered photo-review-path protected content stays absent pending/unavailable, disappears after a 403 and clears cache; queued write sends no request; explicit recheck resumes; focus events are bounded; phone/desktop confirmations name target, cancel sends no action, double-click sends one action, error preserves pending status, success refreshes active status/history, inspection targets correct account; direct-route mount is checked in App | PASS — final assigned tier |

## Execution evidence

Bound command (only `test-standard-plus` is admitted):

```sh
TASK_ID=2bff5263-5ab1-49ee-96c3-58a2a0dc5a53 \
TASK_PLAN_FILE=.local/tasks/2bff5263-5ab1-49ee-96c3-58a2a0dc5a53.md \
node scripts/failure-gate/run-tier.mjs 2bff5263-5ab1-49ee-96c3-58a2a0dc5a53 --tier test-standard-plus
```

The registered definition is `package.json#scripts.validate:count-entry`,
supervised for 600000 ms, with actual steps/discovery in
`scripts/failure-gate/count-entry-workload.mjs`. It includes production builds,
schema-push guard tests, recursively discovered API and rendered UI suites,
existing hosted-auth checks and runtime/Port Authority checks. Tier workloads,
baseline catalog and sealed plan were not changed to fit implementation.

The first full tier attempt recorded **FAIL**: eight reported UI failures
(including a parent-suite failure) came from older approved-user fixtures not
supplying the newly required `/api/account/status` response. No failures were
ignored or classified as pre-existing. The active-user test entry and old
administrator-layout expectations were updated for the new API/UI, without
changing production access enforcement or tier contents. That attempt also
observed the new R1–R4 suites and the updated real hosted profile test passing.
Some fixture changes landed while the first attempt continued; it is not claimed
as a clean final-snapshot validation run.

### Final bound-tier result: PASS

- Executed `test-standard-plus` through the admitted runner above, unchanged.
- Started `2026-11-29T17:04:24.175Z`; finished
  `2026-11-29T17:13:36.619Z`; duration **552,064 ms**; exit **0**;
  `cleanupConfirmed: true`; governing plan **revision 1**, same seal above.
- Retained machine evidence:
  `.local/failure-gate/evidence/2bff5263-5ab1-49ee-96c3-58a2a0dc5a53/1795972416389-9b900794-9d68-4530-ae88-39d0b15757b0.json`.
  Local record `latestCompletionState` is `PASS`; plan lifecycle remains `SEALED`.
  These are distinct from native task acceptance/merge.
- Full console log for this run:
  `/tmp/replit-background-tasks/fc521e9c-81e0-496f-9052-91a54ab1659d.log`
  (temporary; retained machine evidence above is the durable reference).
- Workspace typecheck/production builds passed. Every discovered test passed:
  gate maintenance **87**, schema guard **12**, API **113**, Pipeyard **124**,
  runtime **15**, canonical supervised hardening **78**. All six groups report
  zero failed, skipped, cancelled or todo cases. Isolated runtime fixtures do
  not prove advanced host lease activation.
- Tested implementation is the task's modified/new `artifacts/` and `lib/`
  source, generated contracts and fixtures. Its aggregate SHA-256 is
  `b09c79e48c5ebcc0953510f8d5a96fd98c01eecb58ec6b59b0515e3ec13e0ac3`,
  computed by `git ls-files -mo --exclude-standard -- artifacts lib | sort -u |
  xargs -d '\n' sha256sum | sha256sum`. No application/test/config changes landed
  during or after this final run; only this delivery document was updated.
- **Gaps/limits:** No independent verification was selected. Deterministic
  lifecycle coverage uses controlled Clerk identities and real disposable
  PostgreSQL/rendered UI. Live hosted moderation-provider acceptance was not
  claimed. Production application and schema activation were not performed.

The public preview was visually checked and both managed workflows started
successfully. This is not hosted acceptance of new signup approval: new lifecycle
tests deliberately do not mutate live Clerk accounts.
