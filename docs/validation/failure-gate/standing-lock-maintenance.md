# Standing lock recovery: scoped maintenance

## Authority and scope

Owner-authorized definition/runtime maintenance, outside live task admission.
The owner clarified that the other project's active-token store, runner document,
lock-script path and `proveDead` specifics do not apply to this checkout.
The original package installation did not authorize a recovery subsystem. A later
explicit owner instruction authorized the narrow previous-boot command described
below. No live recovery is authorized by either implementation request.

## Installed identities

| Package | Before | After |
| --- | --- | --- |
| Failure Gate Unified | `245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f` | `93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525` |
| Port Authority | `eed2f79de206ef073f333ad26d541d1096919d3bd445a8fd7b672723f245bc2e` | `7d1a118513773befa92239e1d88cbcda14c967e2b86aeff110d403e4cc313722` |

FGU is `standing-lock-recovery`; its independently selected project pin covers
all four normative manifest files. Port Authority is
`standing-quiescent-recovery`; its safety-package fingerprint covers all manifest
identity files (normative instructions, runtime modules and tests).
The Port Authority identity is package content identity, not a new admission
registry or proof of host activation.

Exact before packages are preserved under each tool's
`docs/validation/<tool>/package-history/<before-hash>/package/`.
FGU also preserves the exact independent pin and full compatibility-mapping
source. Existing snapshots and mappings remain intact; new mapping and contract
snapshot are additive. In-flight tasks retain their sealed revisions and rules.
The complete installed file sets are the attached packages, not merged versions.

## Actual runner boundary and delivered change

Inspection found three per-task gate lock writers: validation, amendment and
legacy migration. All now obtain owner identity from
`scripts/failure-gate/owner-identity.mjs`, adding `bootId` and process
`startTime` when available alongside the existing PID and task metadata.
No lifecycle, task admission, tier selection or lock exclusion check was removed.

At the original package installation this checkout had **no stopped-lock check or gate recovery command**.
Exclusive creation previously rejected every existing lock. That behavior
remains unchanged for ordinary acquisitions. The later owner instruction permits
explicit previous-boot recovery only; there is no automatic reclamation.

The new `gateLockOwnerFromPreviousBoot()` is a read-only proof predicate:
valid different boot ID means previous-boot owner death; missing/malformed
or unavailable boot ID and same-boot owners supply no new proof.
It neither mutates state nor bypasses acquisition. The predicate is not itself a
recovery command or an admission requirement.

The current gate README's Recovery section documents standing authorization,
its required exact-item quiescence proof and reason, retained INCOMPLETE outcome,
full-tier rerun requirement, and the supported previous-boot-only gate route.
Unsafe manual-delete advice was removed from that section and the amendment
error message. Port Authority leases point to the canonical package's
`scripts/recover-lock.mjs --lock <exact-path> --reason <standing-reason>`.
No live command was invoked, including no live recovery dry-run.

## Regression Guard

**Covers:** New owner identity must not confuse a reused PID from a previous boot
with a live owner, weaken same-boot exclusion, or mutate legacy records.

**Test location:** `scripts/failure-gate/owner-identity.test.mjs`.

**What it checks:** A new lock has the actual PID, boot ID and process start time;
a previous-boot record with the current live PID yields death proof without
reclaiming its lock; a same-boot live record still blocks; a legacy record without
boot ID still blocks and retains its exact bytes.

| Requirement | Delivered assertion / result | Limit |
| --- | --- | --- |
| New local owner records identify their boot | Actual lock record matches host process identity | Host-specific optional fields can be null if unavailable |
| Previous-boot owner is not mistaken for reused PID | Read-only proof returns true for different boot and the current PID | Explicit recovery is now covered by the later addendum below; no automatic reclamation |
| Same-boot live owner blocks | Exclusive acquisition rejects and retains exact lock bytes | Existing exclusion unchanged |
| Legacy record unchanged | No new death proof; acquisition blocks; byte equality | No migration or retrofit |
| Historical revision compatibility | Existing old modular/single-file seal and mapping tests retained | No live task amendments |

Separate independent review was not selected.

## Checks and remaining limits

Gate self-tests:

```sh
node --test scripts/failure-gate/*.test.mjs .agents/scripts/failure-gate-policy.test.mjs
```

Observed **89 passed, 0 failed/skipped/cancelled**, exit 0, 13.6 seconds.
After removing the obsolete manual-delete amendment message, the affected
active-lock amendment case was rerun: **1 passed**, exit 0.
These are maintenance fixtures, not a live application-tier PASS.

Preservation check: **537 protected files unchanged**, including application
files, local plans/state, historical records/results, tiers, baseline catalog,
package scripts and lockfile. Both installed package trees match the attached
archives byte-for-byte, both before snapshots retain their exact hashes, and the
runner differs from its before snapshot only by the additive revision mapping.
`git diff --check` passed.

### Port Authority package results

| Check | Command | Observed result |
| --- | --- | --- |
| Core | `node --test .agents/skills/port-authority/tests/core.test.mjs` | 12 passed, exit 0, 10.0 s |
| Hardening, first supervised pass | `node .agents/skills/port-authority/tests/hardening.test.mjs --supervised` | 78 passed, exit 0, 118.7 s |
| Hardening, second consecutive supervised pass | Same command, unchanged package, no manual cleanup | 78 passed, exit 0, 119.4 s |
| Recovery fixtures | `node --test .agents/skills/port-authority/tests/recovery.test.mjs` | 14 passed, exit 0, 2.4 s |

All runs had zero failures, skips or cancellations. Each hardening pass includes
the 12 core cases; do not add these counts as distinct tests. Each was independently
bounded by `timeout 240s`, retaining the package's unchanged 180-second fixture
execution bound. Both supervisors confirmed workload stopped and raw exit 0.
Recovery cases use private synthetic leases, not live project state.

Hardening intentionally retained uncertain private fixture evidence, including
`/tmp/port-authority-regression-DEg5S1` and
`/tmp/port-authority-regression-dY4Dzb`. It was not deleted or recovered by this
maintenance. This is package fixture evidence, not unresolved live application
state or proof of host control activation.

Final protected-file comparison again confirmed all 537 files unchanged, and
`git diff --check` passed. Package installation and isolated maintenance checks
are accepted for this scoped delivery; live runtime activation was not attempted
or established. Native task records and status remain unchanged.

Not done in the original package installation: the skipped other-project lock-script comparison; callers/lock-script
relocation; active-token changes; gate lock recovery (subsequently implemented below);
live lease recovery; host activation/acceptance; workspace
restart; resumable validation; task provisioning, records/status changes; tiers,
budgets or app changes. No independent reviewer was added.

## Later owner-authorized previous-boot recovery

The gate execution CLI now supports:

```sh
pnpm run failure-gate:recover --lock .local/failure-gate/locks/<task-id>.lock \
  --reason "Failure Gate standing recovery: <observed block>"
```

Equivalent CLI: `node scripts/failure-gate/run-tier.mjs recover --lock <exact-task-lock> --reason <text>`.
This is covered by the standing authorization; it is not authority for same-boot
recovery, process termination, task status changes or a validation PASS.
Package identities, pins, historical revision mappings and in-flight seals remain
unchanged by this implementation.

The command validates the exact local task lock and recognized owner shape,
requires a valid recorded boot ID differing from the currently observed Linux
boot, and blocks missing/corrupt/unknown/same-boot records. It shares the existing
exclusive-file locking mechanism with all three writers through a brief transition
guard over lock creation, release and recovery. A stranded guard fails closed;
the command does not recover guards or invent a second recovery authority.
The one-second transition wait is coordination inside existing supervision,
not a changed validation-tier workload or timeout.

It moves the unchanged lock into
`.local/failure-gate/lock-recovery/<UTC-timestamp>-<lock-name>/` with a durable
`recovery.json` containing reason, lock SHA-256, recorded boot ID and current
boot ID. It never edits/deletes the recovered lock or changes task records/status.
An interrupted attempt stays INCOMPLETE; its bound tier must rerun in full.
Audit intent precedes the move; partial directories do not establish success.

### Regression Guard for explicit recovery

**Covers:** Previous-boot locks must be recoverable without deleting evidence,
mutating task records, recovering current/legacy/corrupt ownership, or moving a
new owner's lock during concurrent acquisition/recovery.

**Test location:** `scripts/failure-gate/recover-lock.test.mjs`, with the retained
`owner-identity.test.mjs` and existing concurrent runner/amendment/migration cases.

**What it checks:** The real CLI quarantines identical bytes, reports the expected
SHA/reason/boot IDs without PASS, and permits the next acquire. Negative cases
preserve source and task-record bytes. Racing recoverers produce exactly one
quarantine and preserve any new owner. Unsafe paths, missing/duplicate arguments
and uncertain transition guards deny without dispatch or source mutation.

Only private fixture locks may be recovered for these tests. No live project
recovery, same-boot recovery, task-state change, new service/infrastructure,
app change, tier/budget change or independent review is part of this delivery.

### Observed explicit-recovery maintenance result

```sh
node --test scripts/failure-gate/*.test.mjs .agents/scripts/failure-gate-policy.test.mjs
```

**99 tests passed**, zero failures/skips/cancellations, exit 0, 74.3 seconds.
This includes the real recover CLI and exported function on private fixtures,
the 10 new recovery checks including subcases, and the existing identity,
admission, amendment, migration, supervision and concurrency guards.
It is maintenance evidence, not an application validation-tier PASS.

Final preservation comparison found all **537 protected files unchanged**:
application/library files, local plans and gate state, historical records/results,
tiers, failure baselines, dependency lockfile and the canonical gate revision pin.
The only package-script edit adds `failure-gate:recover`; no caller or registered
workload was replaced. `git diff --check` passed.

Delivery: previous-boot recovery command implemented and fixture-verified.
Not performed: recovery of any live project lock or lease, same-boot recovery,
task/status edits, production or runtime activation checks, service restarts, or
revalidation of an actual interrupted application's bound tier. Those actions
are not implied by this maintenance result.
