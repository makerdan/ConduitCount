# Standing lock recovery: scoped maintenance

## Authority and scope

Owner-authorized definition/runtime maintenance, outside live task admission.
The owner clarified that the other project's active-token store, runner document,
lock-script path and `proveDead` specifics do not apply to this checkout.
Do not add callers or a recovery subsystem. No live recovery is authorized by
this installation request.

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

This checkout has **no existing stopped-lock check or gate recovery command**.
Exclusive creation previously rejected every existing lock. That behavior
remains unchanged; adding automatic reclamation would be a new recovery
subsystem, expressly excluded by the owner.

The new `gateLockOwnerFromPreviousBoot()` is a read-only proof predicate:
valid different boot ID means previous-boot owner death; missing/malformed
or unavailable boot ID and same-boot owners supply no new proof.
It neither mutates state nor bypasses acquisition. It is not presented as an
installed recovery command or an admission requirement.

The current gate README's Recovery section documents standing authorization,
its required exact-item quiescence proof and reason, retained INCOMPLETE outcome,
full-tier rerun requirement, and the absence of a gate recovery route here.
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
| Previous-boot owner is not mistaken for reused PID | Read-only proof returns true for different boot and the current PID | No automatic gate recovery exists or was added |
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

Not done: the skipped other-project lock-script comparison; callers/lock-script
relocation; active-token changes; a new gate recovery subsystem; automatic gate
previous-boot recovery; live lease recovery; host activation/acceptance; workspace
restart; resumable validation; task provisioning, records/status changes; tiers,
budgets or app changes. No independent reviewer was added.
