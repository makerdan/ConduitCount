# Port Authority activation follow-up

## Scope and governing inputs

This is new work following the historical runtime-application delivery, not a
retrofit of its ID, seals or results. The native task authorizes core runtime
activation only when safe; actual host denial and unverified supervision require
staged wiring and an explicit blocker. Separate review is **not selected**.

Canonical authority remains `.agents/skills/port-authority/SKILL.md` and
`reference/runtime-contract.md`. The installed package, including clock-reversal
tests, is unchanged; no attached archive was used as a replacement definition.
Read-only reconciliation of every current `PACKAGE-MANIFEST.json` member found
no missing files, byte-length mismatches or SHA-256 mismatches. The older
`SOURCE-MANIFEST.json` labels itself historical and was not treated as current
authority. Integrity reconciliation is not regression or activation evidence.
Current source fingerprints, local plan revision/digest, and raw run outcomes
are recorded in `results.json`. The complete executable manifest and full logs
are under `.local/port-authority-activation/`; that directory and the Unified
ledger are environment-local, excluded from Git, and not a cross-workspace backup.

## Admission and tier maintenance

### Merge reconciliation and current revision

The completion sync brought in another task's recursive discovery of
`scripts/port-authority/tests/` and its future-runtime-suite negative control.
The merge preserves that discovery plus this task's canonical supervised package
suite and fail-closed package/core anchors. Runtime suites run **once** in the
discovered group, not again as a duplicate explicit invocation. Missing runtime
anchors fail at discovery; missing package/core anchors fail the pre-build check.
No checks, host guard, or timeout were removed or weakened.

The gate-maintenance check on the merged workload passed **68 tests**, raw exit 0,
in `.local/failure-gate/maintenance/port-authority-postmerge.txt`. The supported
amendment then retained the same UUID and tier, creating **revision 2** with plan
SHA-256 `89ff6dd9a4e55910cc007768a80ec2c169e016f66e2406bfd295ac536b7450ce`.
Its read-only guard passed. The changed tier coverage was explicitly reassessed;
neither the original seal nor its two successful results were overwritten.
The revision-1 snapshot and results below are historical pre-merge observations,
not certification of revision 2. Current runs use a separate
`.local/port-authority-activation/r2/` manifest and log directory and are reported
separately in `results.json`.

Final **merged revision-2 validation: PASS twice**. The two consecutive supported
bound-tier runs took **230863 ms** and **204314 ms**, each below the unchanged
600000 ms limit, with raw exit 0 and confirmed process-group cleanup.
Each passed **274 tests**: 68 maintenance, 55 API, 60 UI, 12 owning-boundary,
and 79 canonical package cases, with zero failures, skips or cancellations.
The final checksum observation confirmed **all 66 frozen executable files
unchanged**, including actual API/web bind entry points, and there was no manual
port/process/lease intervention between runs. The host observations in both
revision-2 runs again returned inventory exit 2 / PROHIBITED and lease-admission
exit 2 / BLOCKED, while routed API health returned the exact healthy response.
Current snapshot: `activation-merged-snapshot.json`; current raw evidence and
log references: `results.json` `tierRuns` and `hostAcceptanceRuns`.
The pre-merge arrays and snapshot remain explicitly historical.
Overall runtime activation remains **BLOCKED**, not CORE_VERIFIED.

### Original admission history

The first-action preflight found no local admission claim for the native draft,
a valid empty schema-v1 baseline catalog, and insufficient tier coverage.
The native assignment explicitly authorizes including Port Authority owning-boundary
and package checks in the existing tier, retaining its limits and earlier workload.
That gate-policy work used Unified's owner-directed maintenance exception, not
an invented implementation ID or a bypass of implementation admission.

The supported `native-draft.mjs admit` provisioner then minted
`74d5eb68-c724-4286-8540-3e64988a1de6`, revision 1, bound **only** to
`test-standard-plus`; `guard-plan.mjs` passed. The native task reference was a
retry key, not a Unified ID. Native/local scope and exclusions were compared by
the Agent; this is not a native Start interceptor or an authenticated approval API.
No existing plan or historical ledger record was edited.

The registered command remains `pnpm run validate:count-entry`, with the same
**600000 ms** timeout. Its workload now includes:

1. Gate maintenance tests, including fail-closed suite-discovery negative controls.
2. The entire existing workspace typecheck/build.
3. All previously recursively discovered API and Pipeyard UI suites.
4. The recursively discovered owning-boundary runtime root, including the
   mandatory health and runtime suites (one execution).
5. The complete canonical `hardening.test.mjs --supervised` suite, importing core,
   with no name filter, skip, quarantine, or omitted advanced-package regressions.

The maintenance-only check passed 67 tests before admission (raw exit 0).
This is **not** a task-tier PASS. Missing runtime/health/hardening/core anchors
and deliberately failing runtime/health/hardening suites are covered by
`scripts/failure-gate/count-entry-workload.test.mjs` through production dispatch
in disposable projects. They cannot silently produce a passing tier.
Historical plans sealed against the prior coverage need their own supported
`amend-plan.mjs --why ...` reassessment before future dispatch; none were amended here.

## Actual caller map and safety decision

Every descriptor still resolves the same root-derived canonical path:
`.local/port-authority/validation.lock`, with its corresponding `.waiters`.
**No actual conflicting alias has been cut over.** Source descriptors are not
activation. The following actual trees remain unwrapped:

| Actual outer caller / transitive hooks | Staged descriptor | Shared outputs |
|---|---|---|
| `test-fast` → root `typecheck:libs` | `workspace:libs` | library declarations, incremental state |
| `test-standard` → root `typecheck` → libs and leaf typechecks | `workspace:typecheck` | same library and per-package incremental state |
| `test-standard-plus` → maintenance + count workload → root build → typecheck + recursive builds | `workspace:build` | library outputs, incremental state, API/web dist |
| Direct API, web and scripts typecheck aliases (`--noEmit`) | `api:typecheck`, `web:typecheck`, `scripts:typecheck` | incremental state still written with noEmit |
| API build, including managed API dev's finite build phase | `api:build` | API build deletes/recreates dist |
| Web build | `web:build` | web dist |
| API-spec codegen → workspace library typecheck | `api-spec:codegen` | generated sources plus library outputs |
| Root/scripts health and inventory aliases | independent, lease null | read-only; must not be serialized |
| Owning-boundary and canonical package fixtures | independent, lease null | private fixture resources, not shared build outputs |
| Managed API and web persistent services | no finite lease | ports 8080 and 19299 respectively |

Root build retains its existing recursive Canvas build/typecheck. No runtime
controls, lifecycle changes or new lease wiring were applied to Canvas.
GitHub's existing codegen/build steps run on a separate checkout and runner;
this is a **local** lease, not cross-clone or remote exclusion. No CI workflow
or deployment behavior changed, and no remote workflow was triggered.
Codegen was inspected, not executed as a new runtime operation.

The actual Unified runner has a sealed finite timeout and process-group
TERM/KILL observation. Its outer accounting (`scripts/failure-gate/workload.mjs`)
does not follow descendants that escape that group. The canonical lease engine
starts both watchdog and workload gate with `detached: true`. Its own cooperative
watchdog covers its own admitted scope; that is not proof that the *independent
outer* supervisor contains those groups or filesystem/kernel stalls.
The command trees also include compiler/bundler worker behavior; no stronger
host containment capability was established. Consequently C06/C07 activation
cannot be certified by wiring a descriptor into this runner. No unsafe partial
cutover, blanket lease around independent checks, nested wrapper, or new runner
was introduced.

## Effective limits

| Boundary | Effective limit / disposition |
|---|---|
| Assigned tier | 600000 ms, unchanged; inherited process-group supervision |
| Existing outer cleanup | TERM, 200 ms when descendants observed, KILL, up to 20 × 50 ms observation, direct-child reap up to 500 ms |
| Staged shared queue | 10000 ms |
| Staged shared execution | remaining parent allowance − 22000 ms, never reset |
| Staged shared cleanup/reserve | TERM grace 3000 ms; kill verification 5000 ms; settle reserve 4000 ms |
| Independent runtime descriptor | 30000 ms, requires real outer supervision |
| Independent canonical package descriptor | 210000 ms; private package supervisor execution 180000 ms plus cleanup; not a new tier |
| Actual routed API probe | 5000 ms total, including headers and body, 16384-byte cap |
| Read-only host inventory / production-denied probe | each 5000 ms finite owned-child bound, no pre-existing process signals |

The descriptor limits remain **staged**, not effective live shared-caller
configuration. No approved execution/queue/tier budget was enlarged.

## Owning-boundary regression map

| Recurrence | Owning assertion / evidence |
|---|---|
| Conflicting aliases use different leases or nested wrappers | `runtime.test.mjs`: every shared descriptor uses exact LEASE, one outer engine, no advanced/reentry flags |
| Independent checks are unnecessarily serialized | same suite: health/inventory/private regressions have null sharedLease |
| Each inner step resets its parent budget | same suite: execution + queue + grace + verification + reserve equals remaining allowance; insufficient/invalid allowances denied |
| Clock reversal or slow startup is mislabeled | unchanged canonical hardening cases separately assert actual reversal, pre-dispatch exit 4 + retained lease/no dispatch, confirmed execution exit 1 + cleanup/released lease, queue exit 3 + no dispatch/owner unchanged |
| False API readiness or unbounded body/header wait | health suite rejects HTML-200, redirects, malformed/unhealthy/wrong-shape JSON; asserts real full-body cancellation and exact healthy body |
| Fixture success misreported as host activation | new host-observation case runs actual read-only inventory and health; only attempts the lease command after actual canonical admission denies it; preserves raw denial and explicitly reports BLOCKED/coreVerified false |

Host observation is not an unmarked-host cutover route. On a host without a
production denial, it does not dispatch the lease sentinel or infer activation
from health. Positive service health and successful expected-denial assertions
remain separate from successful acceptance.

## Current host evidence and control reconciliation

The existing managed API and web workflows were running, reporting configured
and open ports 8080 and 19299. Read-only `/proc` inspection found API listener
PID 460/startTime 99726/cwd `artifacts/api-server`, parent 459; web listener
PID 340/startTime 99526/cwd `artifacts/pipeyard-count`, parent 336. These are
observations, not permission to signal them. `/proc/net/tcp6` was absent;
no complete positive inventory claim is inferred from that read-only discovery.
The canonical host admission result and routed health outcomes are in `results.json`.
The actual canonical classifier selected its `REPLIT_ENVIRONMENT=production`
core-denial branch. Inventory returned raw exit 2 / PROHIBITED and the attempted
lease command returned raw exit 2 / BLOCKED before user-command dispatch. The
API simultaneously returned HTTP 200, `application/json; charset=utf-8`, and
exactly `{"status":"ok"}`. Healthy managed development services therefore do not
override task-host production admission.
The public landing-page screenshot rendered normally. No server source changed,
so no lifecycle restart was needed or issued.

| Control | Source / fixture delivery versus actual activation |
|---|---|
| C01 | Current canonical sources, empty baseline, ordinary native authorization, new supported UUID/seal/guard and exact tier established; actual host limitations retained. |
| C02 | Inventory remains canonical/read-only/fail-closed; live production-denied discovery is not FREE. Fixture outcomes reported separately. |
| C03 | Production/invalid/disabled/recursive guards unchanged; actual production rejection cannot be overridden by a development domain or healthy app. |
| C04 | Managed workflow port/open-port and listener evidence observed; health/screenshot are readiness observations, not DB/storage readiness. No lifecycle change. |
| C05 | STAGED shared descriptors map one lease; actual aliases are unwrapped. Live cross-caller exclusion BLOCKED, not verified. |
| C06 | Finite existing tier supervision works within its process group; independent outer containment of detached canonical work NOT VERIFIED. Cutover BLOCKED. |
| C07 | Canonical exact-incarnation, startup, watchdog and descendant fixture assertions included unchanged. Actual participating-caller cleanup/containment BLOCKED. |
| C08 | Tier raw exits and cleanup outcomes, host denial, health, and fixture outcomes recorded separately. No expected-denial result becomes activation success. |
| C09 | Canonical retained/corrupt/legacy/recovery regressions included. No real uncertain lease inspected as recoverable, deleted, reclaimed or overwritten. |
| C10 | Existing authority, baseline and historical plans preserved; one adequate tier newly bound. Only explicitly authorized workload coverage changed; no new tier or approval system. |
| C11 | Two consecutive bound-tier runs PASS on the same executable snapshot; actual host attempts both BLOCKED. Successful fixture/tier checks cannot satisfy blocked host activation. Raw outcomes are in results.json. |
| C12 | Definition unchanged; test integration delivered; actual caller integration STAGED; task validation, host acceptance, readiness and native closure are separate fields. Review not selected. |

## Remaining action

Historical **pre-merge revision-1** validation: **PASS twice** using the admitted
`run-tier.mjs 74d5eb68-c724-4286-8540-3e64988a1de6 --tier test-standard-plus`
route with matching TASK_ID/TASK_PLAN_FILE. Durations were **222131 ms** and
**201851 ms**, each below 600000 ms; both reported raw exit 0 and confirmed
process-group cleanup. Each run passed 67 maintenance, 53 API, 60 UI, 12
owning-boundary, and 79 canonical package cases, with no failures, cancellations
or skipped cases. All three exact stage-specific clock-reversal cases passed
in each package run. The post-run manifest check confirmed all 62 frozen files
unchanged. There was no manual process, port or lease intervention between runs.
These observations do not certify changed merged source.
Overall activation disposition remains **BLOCKED**, not PASS or
CORE_VERIFIED. Host probes ran through the owning-boundary step of each assigned
tier invocation, not a direct diagnostic route. The expected-denial assertions
passed while actual positive host acceptance remained blocked.

Use an actually admitted host under the unchanged canonical production guards,
and establish finite independent outer supervision for the canonical detached
groups before any coordinated conflicting-caller cutover. Resume only through
this task's supported plan/coverage route. Then obtain two consecutive successful
authorized host acceptance runs of the final wiring without manual intervention.
Do not strip markers, add an attested development exception, delete an uncertain
lease, reclaim a pre-existing process, or broaden authority to force activation.
These are remaining obligations of this activation work, not separate
verification/reviewer prerequisites or newly proposed duplicate tasks.
