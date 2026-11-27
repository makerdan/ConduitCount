# Failure Gate Unified project workflow

The canonical contract is `.agents/skills/failure-gate-unified/SKILL.md`.
Its full-package SHA-256 revision is independently pinned by
`docs/validation/failure-gate/contract-pin.json`; the local gate checks the core,
all three normative references, and their manifest metadata against that project pin.
Editing the supplied manifest cannot authorize a different contract.
Each newly admitted task retains the exact skill revision it was sealed under in
`.local/failure-gate/contracts/`. Historical snapshots remain at their original
`docs/validation/failure-gate/contracts/` paths.

The current contract revision is
`93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`
(package revision `standing-lock-recovery`).
The previous `resumable-validation` package, exact pin and runner mapping are
archived under
`package-history/245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f/`.
All earlier revision mappings remain intact.
The prior full-package revision
`5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`
retains its snapshot and runner compatibility mapping. Its complete original
package, project pin and mapping source are preserved under
`package-history/5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b/`.

**Resumable validation is not adopted or implemented.** The additional normative
reference is pinned, but no checkpoint, per-file reuse, resume or run-reattach
command is provided by this runner. An interrupted run is INCOMPLETE and requires
a complete bound-tier rerun. Use tracked background execution for long runs.
Existing in-flight tasks keep their original seals and governing revisions.
See [installation and run-history assessment](resumable-validation-install.md).

Modular snapshots serialize every normative relative path and its exact UTF-8
content; the revision hashes sorted path + NUL + file SHA-256 + LF, as specified
by the package. New admissions also snapshot the full Regression Guard package
under `.local/failure-gate/regression-guard-contracts/`. Guards are read-only.
The older single-file revision
`97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`
is preserved in `contracts/` and keeps its supported cooperative runner mapping.
The
immediately prior canonical revision remains byte-identical at
`contracts/1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52.md`;
the earlier revision remains at
`contracts/ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b.md`;
the older snapshot also remains at
`contracts/2025d914d570b364dea2e7b8bd9dda35881a9b60ccaca67d9d904060b37f6c22.md`.
There are no project-specific template or preflight compatibility mappings;
the runner's explicit `localExecutionRevisions` compatibility mapping and its
local/cooperative capability boundaries are
documented here. Pin updates must preserve the old snapshot and existing task
records, and do not prove that host instructions or runtime behavior were
updated elsewhere.

## Project-owned commands

See [native drafts and executor checklist](native-drafts.md) for proposal-time
preparation, existing-task admission, interrupted retries and the Catalog ID Notes
handoff. That guide replaces the former pre-publication sealing requirement for
explicitly unadmitted native drafts only.

### Replit Agent mode boundary

Planner shell writes and supported native task-file/publication capabilities are
different boundaries. A Planner may write a reviewable native task draft using the
host's task-file tool and publish it using its supported proposal route, without
running a writing provisioner or claiming admission. Mark it
`UNADMITTED_NATIVE_DRAFT`. No mode switch is needed just to propose work.
Only execution requires local write capability, provisioning, binding and sealing.
If that capability is missing, stop execution and name the prerequisite; do not
redirect writes or retry uncertain admissions.

This is a platform mode restriction, not a reason to weaken the provisioner's
`.local/failure-gate/` boundary. In Build mode, a write-denial error still needs
its filesystem cause resolved; the provisioner does not elevate permissions.

- Provision and seal a plan:
  ```sh
  node scripts/failure-gate/new-plan.mjs \
    --title "Clarify shared type comments" \
    --objective "Explain an existing shared type without changing it." \
    --scope "Comments only; no type, runtime, accessibility or contract change." \
    --done "The type comments describe the existing fields accurately." \
    --tier test-fast \
    --why "The shared-library typecheck confirms this comment-only scope leaves types unchanged." \
    --baseline none-known \
    --regression-guard '{"form":"excluded","classification":["cosmetic-copy-only"],"rationale":"Only type comments change; existing behavior and contracts remain unchanged."}'
  ```
- Check an existing plan:
  `node scripts/failure-gate/guard-plan.mjs <task-id>`
- Amend an authorized plan revision:
  `node scripts/failure-gate/amend-plan.mjs <task-id> --reason "..." --tier test-standard-plus --why "...coverage rationale..."`
- Execute the sealed plan's assigned workload with local context:
  `TASK_ID=<task-id> TASK_PLAN_FILE=.local/tasks/<task-id>.md node scripts/failure-gate/run-tier.mjs <task-id> --tier test-standard`

Use `--baseline ignored:<entry-id>` or `--baseline owned:<entry-id>` for each
applicable catalog entry instead of `none-known`. The provisioner reads and
validates the catalog before it reserves an ID. It creates an immutable UUID
reservation first, then publishes a sealed plan only after the baseline
declarations and plan guards pass. A reservation left by an interrupted
provision remains consumed and is not reusable.

`--regression-guard` is required JSON, even for excluded scope. Classify actual
scope rather than copying the example's exclusion. Material repairs use the
normal form with `classification`, `rationale`, and `risks` entries containing
`categories`, `covers`, `testLocation`, and `whatItChecks`. The installed canonical
Regression Guard and `scripts/failure-gate/regression-guard.mjs` define permitted
forms and their exact inputs. Missing, malformed, placeholder or invalid
declarations are rejected before reservation. Amendments preserve the existing
declaration for unchanged scope unless `--regression-guard '<complete JSON>'`
replaces it; scope-changing amendments require an explicit reassessed declaration.
An unchanged declaration retains its governing revision. Candidates
are checked before any admitted revision changes. An authorized amendment records
the old/new declarations and governing revisions.
Guards are read-only: a missing local plan copy must be explicitly restored from
its exact durable revision, not regenerated during validation.
The full operating and handoff guide is
[`../regression-guard/README.md`](../regression-guard/README.md).

The explicit Regression Guard adoption record is
`docs/validation/regression-guard/cutover.json`. It pins the installed canonical
revision and records evidence for the cutover. Available project history has no
retained Unified records to map, so the legacy list is empty, not guessed from
native task numbers or missing fields. An unknown historical record blocks only
operations depending on that record, not unrelated current preparation. Do not
edit historical IDs, seals, reservations, bindings or results to complete adoption.

The tier catalog is based on existing workspace scripts, not tier names:

| Tier | Workload | Appropriate use |
| --- | --- | --- |
| `test-fast` | `pnpm run typecheck:libs` | Shared-library-only changes |
| `test-standard` | `pnpm run typecheck` | Full workspace typecheck |
| `test-standard-plus` | `pnpm run validate:count-entry` | Gate maintenance checks, workspace typecheck/builds, required API and UI regression suites |
| `test-heavy` | Unavailable | No qualifying workload currently exists |

Choose the lightest tier that adequately covers the task. `amend-plan.mjs`
creates a new sealed revision for authorized scope, baseline, skill-revision, or
tier changes. Before execution, the guard compares the sealed workload with the
currently registered command, timeout, definition, and coverage. A workload
change blocks use until a new revision reassesses it with a fresh `--why`
rationale. A declared baseline whose exact suite, test, or signature changed or
disappeared also requires explicit `--baseline` decisions; old declarations are
not silently rebound to new failures. The tool records old/new workloads, plan
digests, baseline declarations, and reason while preserving the prior sealed
record and evidence. It blocks while validation is running. Before amending, the
executing agent must confirm the task's actual approval policy covers the
amended scope and identifiable revision; the local script cannot verify Replit
task approval or arbitrary edits.

The runner enforces the recorded tier, plan digest, sealed admission metadata,
matching local-plan copy, canonical revision snapshot, current tier workload,
baseline catalog, timeout, task ID/plan context, and single-flight lock in its
project-owned checks. Both the exported `runTaskTier()` and executable CLI check
the sealed plan and caller context, then execute exactly the bound workload under
the current cooperative policy. No custom host integration, receipt, signature,
approval evidence, environment opt-in or association is required. Neither entry
point accepts injected host adapters or fixture hooks. CLI success is zero only
for an observed PASS; failures, interruption and blockers are nonzero.

`runner-state.mjs` provides only coordination, revision comparison, context
inspection and evidence persistence; it cannot authenticate native task approval.
The runner re-reads the sealed revision after acquiring the shared
task lock and again at the dispatch boundary. A changed revision is rejected,
not silently substituted. Evidence persistence re-reads the current record and
refuses stale writes; the supported lock coordinates amendments and result writes.
This is cooperative filesystem coordination, not distributed or editor interception.

`workload.mjs` supervises Linux process groups with the sealed timeout, TERM/KILL
cleanup and bounded observation. Parent signals and workload signals cannot PASS.
Descendants left after parent exit are cleaned up and reported INCOMPLETE, even
if the parent returned zero. Cleanup is completed before releasing the lock and
persisting a result. This is not containment of hostile descendants that deliberately
escape the process group (for example by setsid), or uninterruptible kernel I/O.

The separate maintenance harness at
`scripts/failure-gate/testing/fixture-runner.mjs` shares the process supervisor,
but is never imported by production dispatch. Its roots must be disposable
temporary directories freshly allocated by that module in the same process;
existing project paths cannot be adopted. Its results, evidence and run entries
carry `fixtureOnly: true`. The harness is not a security sandbox for arbitrary
code and does not provide fake host authorization or a live application-tier PASS.
Fixture hooks model coordination gaps only in that harness. Tests also exercise
both unmodified production routes in disposable projects, without fixture hooks.
Those observations are maintenance evidence, not a live application-tier PASS.
There is no filtered or diagnostic production dispatch route.

### Recovery

The owner gives standing authorization for the owning tool's supported recovery
command to recover the exact stranded item named in a block **only after proving
its owner and owned processes are gone**. Include a reason naming that standing
authorization. Live, remote, unknown or unprovable ownership still blocks.
Never delete by age, signal processes or edit lock/ledger files by hand.
Recovery does not certify the interrupted attempt: it remains INCOMPLETE and
requires a full bound-tier rerun.

New validation, amendment and migration lock owner records contain `bootId` and
process `startTime` when available. A valid recorded boot ID different from the
current host boot proves that owner is gone, even if its PID has been reused.
Missing, malformed or unavailable boot identity supplies no new proof. Historical
records remain unchanged. These fields identify processes, not task authority.

**Previous-boot recovery only:** use the existing gate CLI's explicit command:

```sh
pnpm run failure-gate:recover --lock .local/failure-gate/locks/<task-id>.lock \
  --reason "Failure Gate standing recovery: <observed block>"
# Equivalent:
node scripts/failure-gate/run-tier.mjs recover \
  --lock .local/failure-gate/locks/<task-id>.lock --reason "<standing reason>"
```

This command is covered by the standing authorization. It accepts only a recognized
local task-lock record whose valid boot ID differs from the current Linux boot ID.
Same-boot locks remain owner-directed and are blocked by this command, even if the
PID appears dead. Missing boot ID, corrupt/unknown records, symlinks, non-task paths,
unavailable host boot identity and uncertain transition guards also block.
Normal acquisition never automatically recovers a lock.

Recovery coordinates with validation, amendment and migration writers through the
same exclusive-file transition guard. It moves the exact bytes, never deletes or
edits the lock, into
`.local/failure-gate/lock-recovery/<UTC-timestamp>-<lock-name>/`.
`recovery.json` records the reason, original lock SHA-256 and both boot IDs.
It reports recovery, **not PASS**, and never changes task records or status.
Rerun the bound tier in full after recovery.

Transition guards serialize only brief create/release/recovery operations, not
whole workloads, with a bounded one-second coordination wait inside existing
supervision. A stranded `.transition` file is not a task lock and is not recovered
by this command: it fails closed for owner-directed maintenance. No ages, limits
or guessed owner state permit deleting it.

Audit intent is durably written before the move. A complete quarantine has both
`recovery.json` and the unchanged lock. A partial directory or filesystem failure
is not successful recovery; preserve it and report the error without manual replay.
There is no active-token store or same-boot recovery capability in this checkout.

Port Authority leases use that tool's own route (not gate recovery):

```sh
node .agents/skills/port-authority/scripts/recover-lock.mjs \
  --lock <exact-lock-path-named-in-the-block> \
  --reason "Port Authority standing recovery: <observed block>"
```

Use `--dry-run` if the block is unclear. The command must prove quiescence and
quarantines state with a recovery record; it does not delete or signal. Stop on
BLOCKED and report the reason. Leave other leases, waiters and task records alone.
This maintenance did not invoke it against any live state.

## Storage and legacy compatibility

New provisioning writes generated state only under `.local/`:

| Path | Content |
| --- | --- |
| `.local/tasks/<id>.md` | Working plan, checked byte-for-byte against the seal |
| `.local/failure-gate/records/<id>.json` | Exclusive UUID reservation, then current sealed record and run references |
| `.local/failure-gate/plans/<id>.md`, `<id>-r<N>.md` | Immutable sealed plan revisions |
| `.local/failure-gate/records/history/<id>/revision-<N>.json` | Immutable prior record revisions |
| `.local/failure-gate/contracts/<sha256>.md` | Exact governing skill snapshot |
| `.local/failure-gate/evidence/<id>/` | Revision-bound runner results |
| `.local/failure-gate/locks/<id>.lock` | Shared runner/amendment coordination |
| `.local/failure-gate/origins/<id>/` | Exact immutable legacy record, plan and contract used for storage migration |

The canonical sources, pin, tier catalog, baseline catalog and Regression Guard
cutover remain read-only provisioning inputs outside `.local/`. This storage
change does not change the canonical policy, pin, tiers or failure baselines.

**Retention:** all new gate state is environment-local. `.local/` is excluded
from Git and deployment; it is not a cross-workspace ledger or backup. A fork,
fresh environment or cleanup may not retain it. Preserve the complete local
ledger, reservations, revisions, contracts and evidence through an owner-managed
retention process when continuity is needed; never regenerate records from a
native task number or reuse a consumed ID. UUID collision resistance does not
provide cross-workspace synchronization. No remote ledger or synchronization is
provided. The storage-only legacy migration below is not a backup or remote sync.

The resolver probes both `.local/failure-gate/records/` and the original
`docs/validation/failure-gate/records/`. Duplicate IDs block, even if one record
is malformed, reserved or identical, except for a verified supported migration
pair as described below. Unreadable records are errors, not permission to fall
back. New reservations check legacy consumption and use exclusive local
creation. Concurrent new provisioners retain unique reservations.

Legacy guards read the original record, sealed plan and contract snapshot at
their exact original paths and revisions, without rewriting or rebinding them.
Contract snapshots never fall back between ledgers. Recorded plan paths must
match their ledger and revision; working copies remain `.local/tasks/<id>.md`.
Missing working copies require explicit exact restoration, not a guard write.

### Supported legacy preparation

For an authorized legacy task, before its read-only plan guard:

```sh
node scripts/failure-gate/migrate-legacy.mjs <task-id>
node scripts/failure-gate/guard-plan.mjs <task-id>
```

The supported amend and run entry points also prepare a legacy record
automatically before their normal checks and shared lifecycle lock. No workload
is launched by the standalone migration command.

Preparation acquires the task's shared lock and validates the exact legacy
revision. It writes **only inside `.local/`**:

- exact immutable source record, plan and governing contract under `origins/`;
- local copies of the same plan and governing contract;
- a missing `.local/tasks/<id>.md` working copy, restored from the sealed bytes;
- an active local record with the same ID, task revision, plan digest, assigned
  tier/workload, policy/Regression Guard revisions, baseline, history and results.

Only the active record's storage path and migration provenance change; its seal
is recomputed to bind them. This is not a plan amendment or policy upgrade.
Original `docs/` records, seals, plans, snapshots, history and evidence are never
rewritten, relocated or deleted. Old result references remain readable at their
original paths; new results go to the local evidence directory.

The local record is selected over the retained legacy source only when its seal,
source hashes and exact origin archives prove the pairing. Source/archive drift,
conflicting IDs, differing prepared bytes, mismatched working copies and active
locks fail closed without overwriting them. Complete preparation stages publish
exclusively and can be resumed; rerunning a completed migration is read-only.
Guards remain read-only and never create or repair task state.

Storage preparation does **not** bypass authorization, change scope, select a
different tier or make an unsupported historical execution policy current.
Normal guards and runner checks still apply; changes to governing rules require
a supported authorized amendment on the same ID. Gate-maintenance tests use
disposable fixtures and do not bulk-migrate real task ledgers.

### Compatibility with earlier task-history migration records

The resolver also recognizes previously created sealed migration records whose
provenance is in amendment history and whose original record, plan and contract
are preserved in local revision history. It accepts them only when the legacy
source bytes, sealed migration metadata, local archived record and first local
plan/contract snapshots match exactly. This is read-only compatibility for
existing records; new migrations use `migrate-legacy.mjs` and the immutable
`origins/` format above.

## Enforcement boundary

Ordinary native task approval authorizes the Agent's work. The Agent respects
cancellation, scope and approval changes. Local guards validate sealed plans and
supervise the assigned workload; they do not independently verify native task
state, intercept Start, arbitrary edits or platform completion. A plan guard PASS
is not implementation approval or test success. Missing native integration alone
does not block current-contract publication or execution.

Use actual supported publication routes and payload limits, without custom
publication/readback/association requirements. Preserve dedicated follow-up
parent/category, duplicate avoidance, one-shot/batch and uncertainty constraints.
Do not blindly repeat uncertain writes or fabricate platform references.

The owner's policy cutover is deliberate gate maintenance, not an environment
override or fixture bypass. The runner explicitly recognizes the new contract
revision for cooperative local dispatch. Historical seals remain under their
original rules, and an unmapped or prior revision cannot acquire new execution
rights from a pin update alone. Use an authorized supported skill-revision
amendment to adopt the new contract; do not rewrite old records or results.

Native task references are not Unified IDs. Existing native tasks, local task
records, tombstones, bindings, and validation evidence are never retroactively
rewritten or assigned new identities. A provisioned local plan is sealed
preparation, not native task publication or permission to implement.

Do not edit sealed plans or records by hand. Plan changes must use the
revision-preserving amendment command and follow the applicable approval policy.

## Gate maintenance checks

Run `pnpm run failure-gate:maintenance-check` after changing the gate itself.
These are setup/maintenance checks, never an ordinary tier PASS. If the
canonical pin, catalog, tier definition, plan, or runner is missing or invalid,
the command reports the exact prerequisite and the smallest repair.

Use a finite supervisory timeout and retain output, for example:

```sh
timeout --signal=TERM --kill-after=5s 90s \
  pnpm run failure-gate:maintenance-check > /tmp/failure-gate-maintenance.txt 2>&1
# Inspect the exit status and retained output; a timeout is not PASS.
```

### Local-storage maintenance requirement map

This owner-directed storage repair uses the maintenance exception, not a newly
admitted Unified ID or tier. Governing canonical pin remains
`1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52`;
Regression Guard remains the revision pinned by its existing cutover.
Classification: material behavior, data integrity, concurrency/lifecycle and
compatibility. The normal recurrence guard is delivered in
`scripts/failure-gate/tests.test.mjs`:

| Requirement | Delivered assertion / fixture |
| --- | --- |
| Local-only provision, seal, guard, amendment, result | `supported CLI provisioning, guard, amendment and runner write only inside .local`: fresh CLI processes under a fixture-only filesystem mutation monitor; checks revision history, seal, result paths and unchanged nonlocal files |
| Detect unexpected transient writes | The same fixture denies nonlocal filesystem writes, including temporary files; intentional sync-write and async-mkdir negative controls must fail with `WRITE_BOUNDARY` |
| Exact legacy reads, no silent migration | `legacy records resolve exact original revisions without mutation or contract fallback`: disposable original-format revisions 1/2, unchanged bytes/seals, missing legacy snapshot cannot use a local snapshot, lifecycle operations block without writes |
| No ambiguous ledger selection or path rebinding | `conflicting local and legacy IDs fail closed even for malformed or reserved records`: both ledgers remain byte-identical on guard/amend/run/result rejection; a resealed cross-ledger path is also rejected |
| Read-only compatibility for prior revision-bound migrations | `previous task-history migration proof requires exact legacy and local archive bytes`: the sealed lineage, legacy source, local history copy, plan and contract snapshots must all match; source drift restores strict conflict blocking |
| Preserve existing coordination and evidence guarantees | Existing concurrent provisioning, interrupted reservation, lock, stale result, wrong-tier, tamper and process-supervision cases remain in the maintenance suite |

The write monitor applies to gate processes, not arbitrary child workloads.
The positive runner fixture permits only a fixed no-write subprocess sentinel;
it does not establish containment of arbitrary tier commands. Fixtures use
disposable roots only and do not alter real historical records. Separate
read-only verification is not selected. A local admission/guard success is
neither native task publication nor implementation authorization.

Observed storage-repair maintenance outcome: **PASS**, 51 tests, zero failures,
skips or cancellations, exit 0 in about 10 seconds using the documented 90-second
supervisory timeout. Retained output:
`.local/failure-gate/maintenance/local-storage-check-final.txt` (environment-local,
not committed). This is **not a validation-tier PASS**. The initial boundary
fixture failed because Node permission mode disables `fsync`; the fixture-only
monitor replaced that incompatible test mechanism without removing synchronization.
The prior failure and intermediate successful run remain alongside the final log.
No pre-existing failure was ignored or classified from a retry.

Only this README changed under the historical Failure Gate documentation tree;
records, plans, snapshots, bindings, historical results, canonical policy/pin,
baseline and tier catalogs remain unchanged. No normal Unified ID was provisioned
in this project: all lifecycle exercises used disposable fixtures. Application
code and native task publication/authorization APIs were not changed or exercised.

The earlier local admission repair's historical requirement map, adoption evidence,
negative controls and then-observed maintenance outcome are in
`docs/validation/regression-guard/local-admission-handoff.md`.
That report describes the prior contract, not current dispatch instructions.
The current policy delta, production-route evidence and limitations are in
[`host-admission-removal-handoff.md`](host-admission-removal-handoff.md).

The registered `test-standard-plus` workload is now
`pnpm run validate:count-entry`, still bounded by the sealed 600000 ms timeout.
The Port Authority activation follow-up additionally includes the owning-boundary
`scripts/port-authority/tests/health.test.mjs` and `runtime.test.mjs`, then the
unfiltered canonical `.agents/skills/port-authority/tests/hardening.test.mjs
--supervised` suite (which imports core and stage-specific clock-reversal cases).
Missing any of these anchors or the imported core suite fails closed before
building. All previous checks and the timeout are preserved. Existing sealed
plans must reassess the changed coverage via `amend-plan.mjs --why ...` before
dispatch; no historical plan or binding was rewritten by this amendment.

These suites are independent private fixtures, not shared-output lease callers.
The owning-boundary suite also emits `port-authority-host-observation` records
for actual inventory, routed API health, and production-denied lease admission.
A passing expected-denial assertion is **not successful host acceptance**.
The record explicitly retains `activation: BLOCKED` and `coreVerified: false`;
unmarked admission alone does not prove coordinated caller cutover or containment.
No validation alias or managed service is silently switched to the staged lease.

It runs maintenance checks, the complete workspace build, and recursively
discovered `.test.mjs`, `.test.ts`, and `.test.tsx` files under API `test/` and
`src/routes/`, and Pipeyard UI `tests/` and `src/lib/`. Missing roots, empty roots,
missing required count anchor suites, and nonzero test exits fail the command.
There is no `--if-present` test fallback. Add future focused cases in those roots;
tests elsewhere need an explicitly reassessed workload, not an assumed PASS.
The existing API `tsx` dependency executes both API and UI suites. Build/SSR
children receive `PORT=5001` and `BASE_PATH=/` only when those variables are absent;
these are configuration inputs, not a listener or managed-service change.

This is an explicit owner-authorized tier-definition change. Existing seals
retain their original workload; the supported amendment route must reassess
affected plans before dispatch. Do not edit old seals to match the catalog.
Maintenance fixture results remain maintenance evidence, not application PASS.
The ordinary bound runner's observed successful execution is recorded separately.

The counting task has a distinct newly provisioned **local preparation plan**,
not a new native task or a retroactive identity assignment. Its declaration
plans focused behavioral, persistence and upload-security tests; those cases
are not delivered by registering a command or passing today's existing suites.
See [count-entry-validation-handoff.md](count-entry-validation-handoff.md) for
the exact revisions, observed results, remaining gaps and resume instructions.
