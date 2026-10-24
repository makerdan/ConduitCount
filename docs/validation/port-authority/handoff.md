# Current activation follow-up

Current evidence and C01–C12 reconciliation are in
[`activation-followup.md`](activation-followup.md) and [`results.json`](results.json).
The follow-up uses a newly provisioned local UUID and the amended existing
`test-standard-plus` workload, not the historical native task identity.
Shared locking remains **STAGED**. Package/owning-boundary PASS and expected
production denials must not be described as successful runtime activation.
The following earlier handoff is preserved as a historical record only.

# Port Authority runtime handoff

## Scope and pre-change observations

This is an implementation of the canonical core profile, not a skill-definition
change, optional reclaim installation, production change, or new validation
authority. Independent review is **not selected**. The current owner instruction
is to require only what the skill explicitly requires.

Read-only discovery before implementation found:

- The Replit-managed API workflow is `artifacts/api-server: API Server`, command
  `pnpm --filter @workspace/api-server run dev`, configured local port **8080**,
  proxy path **/api**. Paths are not stripped. Express mounts its router at `/api`;
  the health router implements `/healthz` returning JSON `{ "status": "ok" }`.
- The managed web workflow is `artifacts/pipeyard-count: web`, command
  `pnpm --filter @workspace/pipeyard-count run dev`, configured port **19299**,
  base/preview path **/**. API requests use the shared proxy, not a Vite proxy.
- Both workflows were `not_started`. There were no LISTEN rows for either port
  in `/proc/net/tcp`. `/proc/net/tcp6` was absent with positive IPv6-disabled
  evidence (`/sys/module/ipv6/parameters/disable=1`, no TCPv6 protocol).
  These are observations, not reservations or authority to stop anything.
- Canvas was also configured but is out of scope. No workflow-capacity problem
  was observed; actual spare capacity and foreign process ownership are unknown.
- `replit.md` incorrectly described the API port as 5000. Both entry points
  accepted fractional/infinite/out-of-range numeric port values. Vite development
  used `strictPort:true`, but preview did not.
- Workspace `build`, `typecheck`, and `typecheck:libs` share the composite-library
  emitted declarations and incremental state. Workspace build also writes API
  `dist/` and web `dist/public/`. API workflow startup runs the API build first,
  deleting/recreating API `dist/`. API-spec codegen writes generated libraries
  and then invokes `typecheck:libs`. These are real shared output paths; pure
  health probes, inventory and private regression fixtures do not share them.
  Direct API, web and scripts typechecks also write incremental state shared
  with root typecheck (`incremental:true` in `tsconfig.base.json`); `--noEmit`
  is not a read-only guarantee.
- The API runtime uses the existing PostgreSQL database and App Storage. No DB
  mutations, schema pushes, codegen, catalog requests, or storage changes are
  needed for this task. No shared mutable database is assumed for pure fixtures.
- Failure Gate Unified is explicitly adopted, pinned at
  `ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b`.
  The parsed failure baseline has zero entries. Existing tiers are 120000 ms
  library typecheck, 300000 ms workspace typecheck, 600000 ms workspace build;
  `test-heavy` is unavailable. None runs Port Authority or health regressions.
  No sealed local plan or UUID binding exists for this historical native task.
  No UUID was fabricated or retroactively assigned.
- The supported gate CLI refuses host dispatch, as documented by the project.
  No change to that authority, tier catalog, plan ledger, or approval system is
  part of this implementation. Its restriction is a validation blocker, not a
  request for a separate reviewer or an additional approval system.
- The current environment has `REPLIT_ENVIRONMENT=production`. The unmodified
  canonical inventory CLI therefore returned `PROHIBITED`, exit 2. This flag
  must not be removed to activate the templates. No development exception is
  selected.

## Frozen C01–C12 acceptance expectations

These expectations were recorded before source changes. A correct expected
denial is evidence only for that denial, not for live activation.

| Control | Expected outcome |
|---|---|
| C01 | Use this assigned scope, canonical package and real configured services; preserve existing validation authority. |
| C02 | Inventory sends no signals; busy and unknown are never reported FREE. |
| C03 | Invalid inputs, production/disabled/recursive contexts and advanced core options deny. Preserve production markers. |
| C04 | Both entry points use their injected exact ports; preview cannot drift; health uses `/api/healthz` through port 80 proxy, not the API listener directly. |
| C05 | Every output-conflicting participant uses the same absolute local lease, with one outer wrapper and unwrapped inner command tree; unrelated work stays independent. |
| C06 | Queue, execution, TERM and KILL verification have separate finite bounds within the existing parent's remaining budget. Missing verified outer supervision blocks activation. |
| C07 | Canonical exact-incarnation/watchdog cleanup is unchanged; no daemonized or remote work. Unknown owned-work state retains exclusion. |
| C08 | Preserve exit, signal, deadline, observation and cleanup separately; missing/late evidence cannot pass. |
| C09 | Never delete uncertain leases, transition directories or pre-existing processes. Recovery remains the canonical separately authorized route. |
| C10 | No new tier, direct test bypass, admission authority or gate maintenance is introduced. |
| C11 | Actual caller wiring and two consecutive authorized acceptance runs, without manual cleanup, are needed for activation. Archive logs are not current runs. |
| C12 | Record staged source, available runtime observations, blocked validation and native task completion separately. |

## Starting source bindings

| Input | SHA-256 before changes |
|---|---|
| `.replit` | `7e06f9e7d759aa1f516013a8f58f5c0642055393919d093d642f7f36827144d7` |
| `replit.md` | `de3117ef9a720667761e21c2c6806152c2e7ffd3db3d29c505bc0de3e64fab47` |
| root `package.json` | `8da51e645926bd13efac041f305c2749f99018e45343e62fd9c47c092ff685fa` |
| `scripts/package.json` | `e321044da26540ad84f56fcbe985013f369c3b18ba06c233f1db99f488df0f8b` |
| API `package.json` | `b740dc04b77f8247e0bef00b05b618e4a18e1e27feca51e6af99408e2095e5c2` |
| API `src/index.ts` | `9c1f296e0008006b40d766ee436697e43ef99cf907f2c7afe9a6cd2d6c118d3c` |
| API `src/routes/health.ts` | `0386ceddb4ff4bff220af72ca38a62191ad95a2f41fd619df3bb9ceffce03db2` |
| web `package.json` | `d01af9e7f73ed1693843b0287c98bd9dbda164b21f021b4c48a6041fa1c3faac` |
| web `vite.config.ts` | `821967a718bbdc14a23997ad26e0b743065f1cfbcdd0299d7b71e2bb2c555661` |
| canonical Port Authority `SKILL.md` | `bc34d35fc1857494af968719a702bc3f257557a4e30d8e604d7d155b42098c7a` |
| canonical core contract | `1a382010faf25d7b10dabf4fa0fb166f46d4957f2d0a3c2f35d32cc850981009` |
| canonical package manifest | `ee02aef4edfdcd3671ea1313274bc42dde52436707233233eef7f240d0088bfc` |
| supplied fixture-headroom ZIP | `6d6e39d2adf4c8aac84f2fd8e6b21b2d4f436c540b37af7221811ce812e16399` |

The archive and canonical manifest both identify `port-authority`, revision
`fixture-headroom-and-retained-state`. Before reconciliation, all 20 present
manifest-declared files matched; exactly 19 validation logs were absent.

## Regression guard and execution boundary

Protected behaviors are exact bind-port handling, routed health status/media/body
and cancellation, production denial, read-only inventory, a common conflict lease,
independent checks, finite parent budgets, raw failure evidence and retained
uncertain state. Application regressions are provided at their owning boundaries
under `scripts/port-authority/tests/`; the canonical core/hardening cases remain
unchanged. Expected denials are asserted, not ignored or retried until green.

No regression workload will be run via a new alias outside the adopted gate.
Unregistered coverage and unavailable host dispatch remain **BLOCKED**. The
existing supported route must supervise those steps within an adequate existing
tier before host activation can be claimed.

## Delivered implementation and actual results

- API and Vite now reject non-decimal, fractional, infinite, missing and
  out-of-range bind ports. The API explicitly binds `0.0.0.0`. Both Vite
  development and preview enforce the configured port without fallback.
- The two read-only aliases at the root and in `@workspace/scripts` point
  directly to the canonical inventory CLI and the bounded routed health probe.
- The finite validation-step adapter, complete caller-to-lease mapping and
  owning-boundary regression sources are delivered but **STAGED**. See
  [activation.md](activation.md) for exact actual versus proposed wiring.
- [package-reconciliation.json](package-reconciliation.json) records the
  full-archive verification, exactly 19 restored paths/bytes/hashes, all 20
  unchanged pre-existing payload hashes, and final verification of all 39
  payloads. The manifest itself and all original package files are unchanged.
  Archived results are historical package evidence, never current host results.
- The restored manifest logs would otherwise be excluded by the host's global
  `*.log` ignore. Exact project-directory exceptions in root `.gitignore` keep
  these small required package files and the task observations in the deliverable.
  No canonical package ignore/source file was edited.

### Raw observations, separate from assessment

| Check | Observed result | Evidence |
|---|---|---|
| Package identity/manifest/path/bytes/hash reconciliation | 39 archive payloads verified, 19 restored, 20 existing unchanged, 39 installed payloads verified | `package-reconciliation.json` |
| Managed API startup | workflow running, bind 8080, startup build completed, listener PID/start-time and artifact cwd observed | `managed-workflows.json`, `listener-observation.json` |
| Managed web startup | workflow running, bind 19299; Vite ready; public `/` screenshot renders ConduitCount | `managed-workflows.json`, preview screenshot observation |
| Routed API health | raw exit 0; HTTP 200; `application/json; charset=utf-8`; parsed `{"status":"ok"}` | `health-observation.log` |
| Actual canonical inventory alias | raw exit 2; `PROHIBITED`: production indicator blocks core templates | `inventory-observation.log` |
| Relevant JavaScript source parsing | each `node --check` raw exit 0; no imports, tests or workload dispatched | `source-parse.log` |
| Owning-boundary regression suite | **NOT RUN / BLOCKED** by existing authority and missing registered regression coverage | `activation.md` |
| Canonical core/hardening regression suite | **NOT RUN / BLOCKED** through actual validation route; archived logs are not a substitute | `activation.md` |
| Host acceptance run 1 | **BLOCKED**, zero validation workloads dispatched | `results.json` |
| Host acceptance run 2 | **BLOCKED**, zero validation workloads dispatched; not a successful retry | `results.json` |

The earlier read-only gate preflight returned raw exit 1 for both
`node scripts/failure-gate/guard-plan.mjs 35` and the context-supplied
`run-tier.mjs 35 --tier test-standard`: `Invalid Unified task ID 35; expected a
provisioned UUID.` Native task references are not Unified IDs. That was not an
authorized tier attempt or a tier selection; no tier was bound, no UUID was
fabricated, no plan/ledger was rewritten, and the same denial was not retried.

Only the API and web managed lifecycle commands were explicitly issued by this
implementation. Later host inventory also reported Canvas running; no explicit
Canvas lifecycle command, source/configuration change, interaction or stop was
performed. No capacity discrepancy or cleanup operation was inferred from that.
The scoped listener snapshot records process incarnations/ancestry and socket
inodes; some foreign fd visibility was unavailable, so that capability remains
**UNKNOWN**, not a blanket ownership/free-port claim.

The source bindings in `source-snapshot.json` identify the delivered behavior,
test source, canonical inputs and unchanged workflow/validation-policy files.
Raw results predate no subsequent runtime behavior change. This handoff does
not treat source checks or native task completion as regression/tier success.

### Per-control assessment and remaining blockers

| Control | Delivery / proof state |
|---|---|
| C01 | Scoped evidence and canonical inputs recorded; no new admission system. Existing host-tier admission remains BLOCKED. |
| C02 | Canonical inventory wired read-only. Live admission denies under the production marker; positive busy/free/unknown fixtures NOT RUN. No signals sent. |
| C03 | Actual production denial observed, raw exit 2. Other canonical negative regressions staged/NOT RUN. |
| C04 | Managed service ports, explicit bind and routed healthy API response observed. New port-validation regressions NOT RUN; no full activation certification. |
| C05 | Shared adapter and lock mapping STAGED. Existing conflicting aliases remain unwrapped: cutover BLOCKED. |
| C06 | Finite inherited-budget descriptor delivered. Real outer supervision and participating dispatch BLOCKED, not certified from configuration. |
| C07 | Canonical cleanup/watchdog source unchanged. Actual caller cleanup/escape containment proof BLOCKED. |
| C08 | Health raw exits retained; supervisor result/exit/signal regressions NOT RUN. No fabricated successful result. |
| C09 | No leases created, cleared, recovered or age-deleted. Retained-state fixture proof NOT RUN; no recovery authority claimed. |
| C10 | Adopted gate, tier definitions, baseline, source pin and existing validation aliases unchanged. No direct test bypass. |
| C11 | Two consecutive authorized host acceptance runs BLOCKED; no `CORE_VERIFIED` claim from package restoration or source presence. |
| C12 | Source delivery is PARTIAL/STAGED; managed runtime health is an observation; validation remains BLOCKED; independent review is not selected. |

The remaining steps are exactly those in `activation.md`: coverage under an
adequate **existing** tier, supported finite supervision, actual canonical
environment admission, coordinated conflict-caller cutover and two authorized
host runs. No separate reviewer, extra tier, generic approval system, signed
receipt, machine-bound task admission, advanced reclaim or development exception
is required or enabled by this task.
