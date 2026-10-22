# Custom host admission removal — maintenance handoff

## Authority, classification and policy cutover

Owner-directed Failure Gate maintenance on 2026-10-22. The approved scope is
removal of the custom host-admission and mandatory native publication/readback/
association evidence requirement, not implementation of a native integration.
Normal task approval authorizes the executing Agent. The Agent remains
responsible for cancellation, approval and scope changes; local JSON does not
authenticate those platform facts.

This is material behavior, compatibility, concurrency/lifecycle and reliability
work with normal detecting Regression Guard coverage. It uses the canonical
maintenance exception: no live Unified ID, tier binding, application-tier run or
application changes. All allocated test identities and controlled workloads are
in bounded disposable projects. Separate independent verification: **not selected**.

| Contract | SHA-256 | Disposition |
| --- | --- | --- |
| Current cooperative policy | `1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52` | Canonical source/pin, prompt hashes, project guidance and explicit runner compatibility mapping updated together |
| Immediately prior contract | `ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b` | Existing exact snapshot preserved; historical seals do not gain new execution rights from the pin update |
| Earlier contract | `2025d914d570b364dea2e7b8bd9dda35881a9b60ccaca67d9d904060b37f6c22` | Existing exact snapshot preserved |
| Regression Guard | `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1` | Canonical definition and adoption/cutover unchanged |

No template/preflight mappings existed to migrate. The new
`localExecutionRevisions` mapping explicitly recognizes only the cooperative
contract. Historical records remain readable, but the runner reports
`HISTORICAL_POLICY_BLOCKED` rather than silently executing them under new rules.
An ordinarily authorized supported amendment can adopt the new revision while
preserving the old identity, seal, binding history and evidence.

## Delivered boundaries

- `run-tier.mjs` CLI and exported `runTaskTier()` share the production local
  checks and execute exactly the sealed, registered bound workload. There is no
  host adapter, receipt, signature, approval registry, environment opt-in or
  fixture allocation requirement for these production routes.
- Final local revision/context checks, wrong-tier rejection, catalog/workload
  consistency, baseline declarations, Regression Guard declarations and
  single-flight locking remain enforced. Plan validity is not implementation
  approval, semantic coverage proof or a successful workload result.
- `workload.mjs` supervises Linux process groups with finite workload timeout,
  TERM/KILL escalation and finite cleanup observation. Spawn errors are BLOCKED;
  nonzero commands and timeouts FAIL; signals, leftover descendants and
  unobserved supervision are INCOMPLETE. A zero-exit parent leaving descendants
  cannot PASS. Cleanup precedes evidence completion and lock release.
- `runner-state.mjs` retains real workload outcomes without allowing stale
  completion to overwrite a newer or invalid local revision. Stale evidence is
  INCOMPLETE with the observed workload outcome retained separately, not PASS.
- Fixture hooks remain only in the disposable harness. That harness shares the
  process supervisor but its results/evidence/run entries are `fixtureOnly`.
  Production never imports the harness or accepts its hooks.
- Snapshot publication now stages complete bytes and publishes exclusively by
  hard link. Concurrent first provisioners cannot read another writer's partial
  snapshot as an apparent historical collision. Existing snapshots are never
  replaced; UUID reservations retain their permanent uniqueness.
- Current canonical gate/follow-up guidance, application prompt, package
  metadata and project documentation agree on the cooperative policy. Genuine
  dedicated follow-up route, parent/category, payload, deduplication, batch/
  one-shot and uncertain-write constraints remain.
- Deferral from caller-provided strings remains unsupported by this local
  declaration format. Its diagnostic no longer invents a native-integration
  prerequisite. Deliver concrete coverage or separately authorize a supported
  deferral route; a pasted reference cannot waive recurrence coverage.

## Requirement-to-case/assertion/result map

Cases are in `scripts/failure-gate/tests.test.mjs` unless otherwise indicated.
All results below are **maintenance evidence**, not a live task-tier PASS.

| Label | Required recurrence prevention | Actual case/assertion | Observed result / remaining limits |
| --- | --- | --- | --- |
| R1 | Hostless current-contract plans must launch only their bound workload | `production CLI provisions, guards and dispatches across fresh processes without host integration` and `exported production dispatch needs no receipts, flags, adapter or fixture allocation`: real sentinel, executed=true, persisted PASSED, no fixture marker, CLI exit zero; exported project root is not allocated by fixture harness | Passed. CLI provisioning, guards, execution and amendment cross fresh Node processes; no live native-state enforcement claimed |
| R2 | Invalid/wrong-tier/stale/unavailable contexts must not launch | `production routes reject invalid local contexts without launching the workload`: both entry points reject wrong tier, stale task context, changed seal, local-plan bytes, workload and unavailable tier; sentinel absent, records unchanged, CLI nonzero and applicable denial evidence executed=false. Existing baseline, guard, malformed-pin and declaration tests remain | Passed. Mechanical checks do not establish semantic adequacy; executor assessment remains required |
| R3 | Concurrent/stale dispatch must not overwrite amendments or launch duplicates | `concurrent production CLI runs launch exactly one workload and reject active amendments`: actual first run remains active, second run BLOCKED, launch count exactly one, competing amendment refused. Harness cases `amendment between inspection and lock acquisition...` and `final pre-dispatch admission...` force deterministic revision/context interleavings, assert no sentinel and unchanged newer history | Passed. Deterministic pre-dispatch interleaving hooks are harness-only, not injected into production. Filesystem coordination is not distributed/editor interception |
| R4 | Workload failure, missing executable, signal or timeout must never PASS | `both production routes persist failure, spawn-error and signal outcomes with nonzero CLI status`: real exit 7, nonexistent executable, SIGTERM; assert recorded state/outcome/exit/executed flag. `CLI parent interruption...`: SIGINT to runner, child termination, INCOMPLETE evidence and nonzero exit | Passed for both production routes; runner SIGINT also covered. Forced SIGKILL of the supervisor cannot provide a final observed result and is not claimed as supported graceful cleanup |
| R5 | Timeout and parent exit must not leave live descendants | `production timeout and exited-parent cleanup terminate TERM-resistant descendants before returning`: both production routes, TERM-resistant parent/child, timeout and early-parent-exit variants; recorded FAIL or INCOMPLETE, cleanupConfirmed=true, bounded duration, no live parent/descendant, released lock | Passed. Linux process-group boundary; not hostile setsid escape containment, uninterruptible kernel I/O or platform lifecycle enforcement |
| R6 | Cutover must preserve old identities, seals, records, attempts and governing revisions | `policy cutover maps only the new revision and preserves old seals, attempts and snapshots`: create historical sealed fixture, preserve record/plan/attempt/snapshot bytes through cutover, reject dispatch under old policy, then use supported amendment; compare exact historical revision bytes and prior attempt. Existing reservation, history, missing mapping and broken snapshot checks remain | Passed. Production tree historical snapshots, plans, records, evidence, tiers, baseline and Regression Guard cutover have no diff |
| R7 | Current source, pin, metadata and instruction compatibility must agree | `.agents/scripts/failure-gate-policy.test.mjs` — `current policy pin, application prompt and dispatch compatibility agree without changing prior snapshots`: exact SHA/byte checks, current guidance pin, new dispatch mapping, old snapshot hashes excluded from new execution mapping. Canonical follow-up policy tests retain actual API limits without custom readback/association ceremony | Passed. No runtime mirrors edited; no claim of propagation to other projects or platform-refreshed instructions |
| R8 | Concurrent snapshot creation must preserve immutable contract bytes | `concurrent provisioning reserves distinct task IDs`: twelve concurrent provisions, twelve distinct admitted IDs, each snapshot equals complete canonical source | Passed after fixing the observed partial-publication race; existing historical files are never overwritten |
| R9 | A passing workload against changed local context must not create a task PASS | `production CLI preserves an actually observed workload outcome without PASS when local context changes during execution`: externally change local plan after workload readiness; actual workload exits zero, CLI nonzero, evidence INCOMPLETE/STALE_RESULT_BLOCKED with workloadOutcome=PASSED, task record unchanged. `stale result persistence...` also compares newer revision/history | Passed. This detects local drift; it does not authenticate or monitor native approval/cancellation |

## Observed checks and retained failure evidence

The baseline catalog was inspected successfully: schemaVersion 1, entries `[]`.
No failure was ignored or classified as pre-existing. A passing retry is not
used as provenance for either initial failure.

| Command | Supervision | Observed result |
| --- | --- | --- |
| `pnpm run failure-gate:maintenance-check` — initial | `timeout --signal=TERM --kill-after=5s 90s` | Exit 1; 40/42 passed, 2 failed; failures below |
| Same command — after initial repairs | Same 90s bound | Exit 0; 42/42 passed |
| Same command — final, including stale-context completion guard | Same 90s bound | Exit 0; 43/43 passed, no skipped/cancelled tests; about 10.4s |
| `pnpm run failure-gate:test` | `timeout --signal=TERM --kill-after=5s 45s` | Exit 0; 12/12 passed, no skipped/cancelled tests |
| `pnpm run skills:audit:test` | Same 45s bound | Exit 0; 8/8 passed, no skipped/cancelled tests |
| `node --test .agents/skills/follow-up-tasks/tests/policy.test.mjs` | `timeout --signal=TERM --kill-after=5s 30s` | Exit 0; 3/3 passed, no skipped/cancelled tests |
| `git diff --check` and targeted historical/catalog/cutover diff | Read-only | Exit 0; no whitespace errors or changes to protected history/catalogs |
| `pnpm run skills:audit` | Optional read-only diagnostic | Not selected / not run; its exit code would not prove integrity |

Initial failure excerpts, retained here independently of temporary full logs:

```text
concurrent provisioning reserves distinct task IDs
GateError: Historical skill revision collision at
/tmp/failure-gate-fixture-eso1PU/docs/validation/failure-gate/contracts/
1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52.md.
Restore the exact canonical content; do not overwrite the recorded revision.
at persistContractSnapshot (scripts/failure-gate/core.mjs:431:13)
at async provisionTask (scripts/failure-gate/core.mjs:460:3)
at async Promise.all (index 1)

both production routes persist failure, spawn-error and signal outcomes with nonzero CLI status
GateError: Validation tier test-standard is not runnable:
package.json#scripts.typecheck. Register a meaningful workload from actual checks before selecting it.
at getRegisteredTier (scripts/failure-gate/core.mjs:222:11)
at provisionTask (scripts/failure-gate/core.mjs:446:16)
```

The first exposed the snapshot writer's partially visible exclusive-open file.
The repair makes immutable publication atomic; the strengthened concurrent
provision test asserts complete canonical bytes. The second was an invalid
empty command argument in the missing-executable fixture; using `void 0` preserves
catalog validity and reaches the actual spawn-error boundary. Neither failure
was waived, baselined, or explained away by retry.

Workspace full outputs: `/tmp/gate-maintenance-127-1.log`,
`/tmp/gate-maintenance-127-2.log`, `/tmp/gate-maintenance-127-final.log`,
`/tmp/gate-policy-127-1.log`, `/tmp/gate-package-127-1.log` and
`/tmp/gate-followup-127-1.log`. These temporary logs may not survive workspace
replacement; the durable observations and failure excerpts above do.

## Application handoff and non-claims

Task #78, **Simplify Item Count Entry**, remains the counting implementation
owner. Its native description is not a sealed/admitted local plan. No local
identity was retroactively assigned, no active state was updated, and no UI,
data, persistence or upload implementation was resumed here.

Its missing native-host integration blocker is removed **for the new contract**.
Valid supported local-plan preparation and an adequate workload remain
outstanding. `test-standard-plus` still invokes `pnpm run build`, which runs
workspace typechecking/builds, not the promised behavioral, persistence and
upload-security regressions. This maintenance does not change workloads, select
an inadequate tier, add a tier, manufacture a task-tier PASS or mark Task #78
ready, complete or passing.

Ordinary execution/publication no longer waits for custom host integration.
Genuine invalid plans, stale local revisions, inadequate coverage, unavailable
workloads, duplicate runs and failed tests remain blockers/failures. The local
runner does not intercept native Start/completion or arbitrary edits. No app
workflow restart or live application/browser validation was needed for these
gate-only changes. Existing downstream work already owns the application
prerequisites, so no duplicate follow-up batch is proposed.
