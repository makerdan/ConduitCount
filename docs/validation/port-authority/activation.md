# Core activation status and caller mapping

## Current activation follow-up

See [the revision-bound activation follow-up](activation-followup.md) and
[`results.json`](results.json) for current admission, workload coverage, caller
audit and raw outcomes. The earlier observations below are preserved as history,
not current admission instructions. The follow-up changes the existing tier's
coverage, but **does not cut over shared callers or claim CORE_VERIFIED**.

## Historical runtime-application observations

**The shared lease integration is STAGED, not active.** Do not edit environment
markers, use a private fixture adapter on the host, or invoke the staged commands
outside the adopted validation route to change this status.

## Delivered read-only entry points

| Caller | Implementation | Lease |
|---|---|---|
| root `pnpm run runtime:ports` | canonical `free-ports.mjs 8080 19299` | none, read-only |
| `pnpm --filter @workspace/scripts run ports:inventory` | same canonical script/ports | none, read-only |
| root `pnpm run runtime:health` | `scripts/port-authority/api-health.mjs` | none, bounded read-only |
| `pnpm --filter @workspace/scripts run health:api` | same probe | none, bounded read-only |

Inventory and health are independent. The inventory CLI propagates its native
FREE/PROTECTED_BUSY/UNKNOWN/INVALID/PROHIBITED/SKIPPED states and exits. It cannot
stop any process. Health requires 200, no redirect, a JSON media type, valid UTF-8
JSON with exactly the existing `{ "status":"ok" }` health response, at most
16384 response bytes and a 5000 ms full-request deadline. Its cancellation applies
to headers and response body. This endpoint does not attest DB/storage readiness
or uniquely distinguish a different service returning the same exact health shape.

## Staged shared-resource mapping

`scripts/port-authority/validation-step.mjs` describes commands for an existing
authorized runner. It is not executable admission, has no CLI and never launches
work. All shared descriptors use the absolute project-root-derived path
`.local/port-authority/validation.lock`, including the exact same waiter path.
No named locks, priority, reentry or advanced adapters are enabled.

| Existing alias/hook or caller | Descriptor | Shared resource |
|---|---|---|
| assigned `test-fast` workload / root `typecheck:libs` | `workspace:libs` | composite-library declarations and incremental state |
| assigned `test-standard` workload / root `typecheck` | `workspace:typecheck` | same library outputs |
| assigned `test-standard-plus` workload / root `build` | `workspace:build` | library outputs, API dist, web dist |
| API, web and scripts direct `typecheck` aliases | `api:typecheck`, `web:typecheck`, `scripts:typecheck` | each leaf's incremental state, also written by root typecheck |
| API `build`, including the build phase in managed API `dev` | `api:build` | API dist (build deletes/recreates it) |
| web `build` | `web:build` | web dist/public |
| API-spec `codegen`, then its library-typecheck hook | `api-spec:codegen` | generated library source and emitted/incremental state |

**Current actual wiring:** these existing aliases and hooks remain unwrapped.
No lease file was created and no alias was cut over. Thus cross-caller exclusion
is **BLOCKED**, not verified. Root command trees currently call these unwrapped
inner aliases. At cutover, the existing runner must wrap only the outer entry,
and each inner command must remain unwrapped; blindly wrapping every package
alias would introduce rejected core reentry. Persistent services must never hold
the finite validation lease for their lifetime; only their build phase participates.
Codegen requires its own existing authorization and is not run by this task.
The base TypeScript configuration enables incremental compilation; `--noEmit`
does not make these leaf typechecks read-only. Root workloads retain all of their
existing transitive packages, including Canvas where already configured; no
direct Canvas alias or lifecycle is changed or admitted by this mapping.

## Bounds and containment

For shared descriptors, the existing parent's **remaining** allowance is required
and never increased (integer 1..600000 ms). Reserve queue 10000 ms, TERM grace
3000 ms, KILL verification 5000 ms, finalization margin 4000 ms. Execution is the
remaining allowance minus those reserves, and insufficient allowance denies.
At the existing tier maxima this gives:

| Parent allowance | Queue | Execution | TERM | KILL verification | Margin |
|---|---:|---:|---:|---:|---:|
| 120000 | 10000 | 98000 | 3000 | 5000 | 4000 |
| 300000 | 10000 | 278000 | 3000 | 5000 | 4000 |
| 600000 | 10000 | 578000 | 3000 | 5000 | 4000 |

Independent step descriptors do not use a shared lease: API health 7000 ms outer
bound (5000 ms real request cancellation), inventory 5000 ms, runtime regressions
30000 ms, canonical package hardening 210000 ms (its private supervisor has its
own finite 180000 ms execution budget and 3000/5000 ms termination). These are
proposed step bounds, not new tiers or permission to extend the parent's budget.

Every descriptor requires the adopted runner's independently verified finite
outer supervision; a configuration field is not evidence that it exists.
The canonical engine itself retains startup registration, independent watchdog,
exact-incarnation discovery, observed descendant cleanup, raw exit/signal
reporting and uncertain-state retention. It is cooperative Linux supervision,
not a hostile-code sandbox or proof against unobservable escapes. Host-wide
coverage of escaped work and kernel/filesystem stalls is not verified here.

## Remaining supported activation work

1. Use the project's actual plan/preflight rules for this historical assigned
   task; do not fabricate a UUID, native association or approval. Preserve the
   existing gate's restrictions and historical records.
2. Through the existing authorized amendment route, extend an adequate existing
   tier to execute the unchanged core/hardening suite and the new owning-boundary
   regressions. Current typecheck/build-only coverage does not run these tests.
   No new tier or separate reviewer is needed.
3. Establish a supported finite outer supervisor. Reuse an audited host
   equivalent if available; no new host API is intrinsically a Port Authority
   prerequisite. Current runner dispatch is unavailable and its internal
   group-only timeout is not proof of transitive quiescence.
4. The canonical templates must admit the actual environment. This host has a
   production indicator; keep its denial. This task does not authorize a
   development exception or removing the flag. If it remains, template-based
   activation is blocked; do not break production builds by wrapping them.
5. Cut over every proven conflict participant together, keeping inner commands
   unwrapped and independent work independent. Do not change active leases or
   running caller configuration. Do not use age-based recovery.
6. Obtain two consecutive authorized host acceptance runs against the final
   snapshot with no manual lease/port/process cleanup between them. Each must
   cover actual participating callers, shared lease behavior and cleanup,
   canonical regressions, owning-boundary regressions, read-only busy/unknown
   inventory behavior and the routed API probe. Expected fixture denials are
   asserted separately; they cannot substitute for missing live capabilities.

Until these conditions are supported, the caller adapter and regression source
are **STAGED**, host regression/lease acceptance is **BLOCKED**, and no global
`CORE_VERIFIED` claim is made. Individual managed-service and health observations
are recorded separately in the handoff.
