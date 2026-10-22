# Local admission repair — maintenance handoff

## Scope and authority

Owner-directed gate maintenance for the approved local admission repair. No normal
Unified ID was provisioned for this repair, no tier was assigned, and no existing
ledger records, tombstones, reservations, bindings, seals or results were edited.
Application code, canonical skill sources/pins, tier workloads and baseline
entries are unchanged. Separate read-only verification: **not selected**.

Classification: normal Regression Guard coverage of material admission behavior,
compatibility, data integrity and concurrency/lifecycle changes. Guard delivery
is in `scripts/failure-gate/tests.test.mjs`, not merely a rendered heading.
The maintenance exception governs validation; fixture PASS/FAIL state-mapping
assertions are not Failure Gate tier results.

Canonical source revisions:

- Failure Gate Unified:
  `ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b`
- Regression Guard:
  `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`

## Adoption evidence and historical limits

The installed Regression Guard bytes match the source introduced in commit
`36fd1bd` (2026-10-22). Commit `e6f7339` on that date introduced the incomplete
loader integration, including the unconditional cutover requirement. This repair
completes durable adoption metadata on 2026-10-22; it does not invent an earlier
successful activation or owner receipt.

Read-only inventory found no `docs/validation/failure-gate/records` directory in
the working tree, no record paths in the available history, and no historical
cutover record. Thus `legacyTaskIds` is explicitly empty. This is not proof that
no records exist anywhere else; unknown records remain scoped unresolved
prerequisites. Synthetic historical identities are used only inside disposable
tests. Native numeric references are never converted into Unified identities.

## Requirement-to-delivery map

All cases below are in `scripts/failure-gate/tests.test.mjs`.

| Label | Recurrence and planned normal guard | Delivered assertions / implementation | Disposition |
| --- | --- | --- | --- |
| R1 | Missing adoption prerequisite prevents all preparation | Actual repository contract loads; fixture missing/malformed/mismatched cutover fails explicitly; restore metadata and preparation succeeds. Cutover hash matches canonical source. | Delivered locally |
| R2 | Missing declaration/dependency prevents intended fixture assertions | Fixtures copy both canonical inputs plus imported helpers. CLI and programmatic declaration rejection leave no admitted/reserved record; valid provisioning reserves UUID, seals one tier, guards across processes without native reference. Original maintenance cases reach their intended assertions. | Delivered locally |
| R3 | Hostless callable runner starts work despite CLI denial | CLI and exported routes leave a harmless sentinel absent, report BLOCKED/executed=false, and preserve record bytes. Environment flags and injected fake-host options cannot enable execution. Production imports no spawner. | Delivered refusal; native execution remains blocked |
| R4 | Fixture success is mistaken for native admission | Dedicated harness rejects an existing project root; fixture result/evidence/run entries are labeled. A subsequent production call still denies. Positive sentinel control proves fixture execution occurred. | Delivered, not host proof |
| R5 | Amendment wins between initial inspection and run lock, then stale runner dispatches or overwrites it | Controlled fixture hook completes a revision/tier amendment in that exact gap. Runner rejects old revision, sentinel is absent, newer record and immutable history bytes match exactly, and lock is released. Shared production revision/lock primitives also reject stale writes. | Delivered controlled interleaving |
| R6 | Revision/context becomes invalid just before work, or stale result overwrites history | Final guard rejects changed local plan and changed context before sentinel. Explicit stale persistence case refuses under coordination and preserves newer record. Active-lock and wrong-tier cases remain covered. | Delivered controlled fixtures |
| R7 | Amendment omits newly required guard or corrupts admitted history on rejection | Carry/replacement declaration round trips, recorded old/new guard metadata, announcement and failed candidate byte-preservation assertions. Unknown historical mapping blocks only its record; explicit synthetic legacy mapping preserves old bytes. | Delivered local preparation |

## Caller inventory and actual enforcement

- `new-plan.mjs` → `provisionTask`: required declaration and contract inputs before
  reservation/publication; exact sealed preparation only.
- `amend-plan.mjs` → `amendTask`: shared declaration validation and the existing
  amendment lock, preserved immutable history, new sealed revision.
- `guard-plan.mjs` → `readSealedTask`: validates applicable declaration/cutover,
  seal, baseline and tier workload. Guard PASS means local plan validity only.
- `run-tier.mjs` CLI → exported `runTaskTier`: identical admission, coordination
  rechecks and unconditional host-capability refusal. No supported production
  retry/filtered/diagnostic dispatch caller was found in repository scripts,
  package commands or validation guidance.
- `runner-state.mjs`: non-executable lock/context/revision/evidence primitives.
  It cannot authorize or start validation. Persistence compares the current
  seal/revision and merges the current run history only under the supported lock.
- `testing/fixture-runner.mjs`: isolated process-local temporary-root registry,
  harmless fixture workloads and deterministic test hooks. No production route
  imports it. This is a maintenance harness, not a fake live host adapter.

Negative controls deliberately create only the harmless sentinel in a temporary
directory and compare obsolete/current fixture revisions. The no-sentinel
assertion fails against the modeled hostless bypass; revision-preservation
assertions fail against an obsolete snapshot. These controls demonstrate
detection without running application workloads, restoring unsafe production
code, editing live records or claiming the historical audit race was reproduced
on live data.

## Maintenance execution

Command: `pnpm run failure-gate:maintenance-check`, supervised by a finite
90-second timeout with a 5-second termination grace. Retained raw output:
`docs/validation/regression-guard/maintenance-check.txt`.

Observed maintenance outcome: **PASS**, supervisor exit **0**, **32 passed,
0 failed, 0 skipped**, suite duration approximately **3.9 seconds**. The retained
raw output identifies the actual executed cases. All workload execution was
disposable fixture execution. No required case was deferred and no baseline
entry was added. This is a maintenance PASS, **not a Failure Gate tier PASS**.

The checked implementation comprises the gate changes in `core.mjs`,
`run-tier.mjs`, the new `runner-state.mjs` coordination primitives and separate
`testing/fixture-runner.mjs`, the fixture/declaration changes and recurrence cases
in `tests.test.mjs`, and the project-owned cutover metadata. Documentation-only
outcome recording after the run does not change the tested implementation.

## Remaining host capability blockers

No genuine supported executable host interface exists here for publication,
complete current readback, revision-aware association, lifecycle eligibility
and authorization. Adding a fake adapter would not resolve that absence, so no
fake-host admission test is presented as supported integration. No live host
creation, restart or application workload was invoked. No local variable,
fixture result or earlier Agent inspection supplies missing host evidence.

This repair restores **local preparation and safe fixture testing**, not native
execution. Task #78 and all other native tasks were neither retroactively
admitted nor resumed. Future ordinary native dispatch remains **BLOCKED** until
a genuine supported interface can be inspected and integrated under its own
approved scope.
