# [Project name]

_Replace the heading above with the project's name, and this line with one sentence describing what this app does for users._

## Run & Operate

- Replit-managed API workflow: `artifacts/api-server: API Server` — injected port 8080, proxy path `/api`.
- Replit-managed web workflow: `artifacts/pipeyard-count: web` — injected port 19299, preview path `/`.
- Start these exact managed workflows; do not create detached servers or replacement workflows.
- `pnpm run runtime:ports` — read-only canonical inventory of 8080 and 19299. Busy/unknown targets stay protected; production-marked contexts deny.
- `pnpm run runtime:health` — bounded 5-second probe of `http://localhost:80/api/healthz`, requiring HTTP 200, JSON media/body `{ "status": "ok" }` and no redirect.
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes only in an
  opted-in development environment. With no `DATABASE_SCHEMA_PUSH_URL`, the
  guard accepts `DATABASE_URL` only for Replit's workspace-local `helium`
  endpoint and `heliumdb` database, with matching managed PostgreSQL settings
  and a development preview domain. Published and production runtimes,
  ambiguous targets, connection overrides, and forced pushes on this managed
  path are refused. Drizzle receives only the selected schema URL.
- Required runtime env: `DATABASE_URL` — Postgres connection string
- `DATABASE_SCHEMA_PUSH_URL` is optional for the managed development database.
  If configured, it must be a separate development-only PostgreSQL connection
  string; an invalid or identical explicit value does not fall back to Helium.

## Unified Light — selected project guidance

ConduitCount / Pipeyard Count adopts [ARCHITECTURE (Unified Light)](docs/ARCHITECTURE%20%28Unified%20Light%29.md),
revision **2026-10-26 — task-plan comparison and simplification of existing systems**,
as subordinate proportionality guidance. The exact selected source is
`attached_assets/ARCHITECTURE_(Unified_Light)_1793154596966.md`; its original
“proposed guidance” status describes the source's publication, not this project's
selection. Root `ARCHITECTURE.md` remains descriptive and unchanged.

- Current owner authorization and applicable canonical `.agents` contracts remain
  binding; Light neither waives obligations nor installs newer contracts it describes.
  Unified Master is explanatory context, not another gate or adoption prerequisite.
  Upstream updates do not silently update this selected project revision.
- During existing preflight, compare **only the task selected for execution** with
  current implementation, applicable contracts and Light: is it still needed,
  accurate, proportionate and authorized? Compatible plans proceed unchanged through
  existing admission. Reconcile stale wording through supported revision/amendment
  routes, preserving seals and bindings; obtain approval for uncovered material
  changes before affected work. Report consequential conflicts and the smallest
  proposed amendment before changing affected obligations.
- Reuse authorization that actually covers the work. Keep blockers local to dependent
  operations and continue independent permitted work. Do not require backlog-wide
  review, recreate completed work, automatically rewrite plans or resume old executors.
- For concrete relevant complexity, give one bounded **retain, simplify, retire or
  defer** recommendation with a specific reason and any missing evidence or
  authorization. Recommendations do not perform cleanup: it needs explicit scoped
  authorization. Preserve necessary protections and historical evidence, not every
  mechanism forever; current obligations remain binding until properly amended.
  **Retain** existing Unified provisioning, amendment and runner mechanisms: current
  instructions and supported command consumers require their identity, seal,
  single-tier and bounded-execution guarantees. This adoption neither expands nor
  removes them.
- Introduce no new framework, prerequisite, enforcement/synchronization mechanism,
  recurring scanner, activation gate, reviewer task or task batch for Light.
  Hand off guidance delivered, checks actually performed, consequential conflicts
  and remaining decisions concisely; do not imply cleanup, runtime activation or
  deployment.

## Task planning and validation

`pnpm run skills:audit` is an optional, read-only diagnostic, never a task
admission, completion, build, or CI gate. Do not make its findings block future
tasks. Missing package manifests are warnings with integrity unverified;
hash mismatches, missing declared files, and other integrity problems remain
reported errors, not passing checks. The command exits successfully even when
it reports findings or cannot complete its scan; read its output rather than
treating exit status as proof of integrity. No manifest is required merely to
install an authorized exact-source skill package. This policy does not waive
other validation or the Failure Gate's own contract-pin checks.

Failure Gate Unified is active for project task planning and validation. Follow
`.agents/skills/failure-gate-unified/SKILL.md` as the canonical contract and
`docs/validation/failure-gate/README.md` for this repository's supported
commands. Planner shell write restrictions do not prohibit supported native
task-file/publication tools. Publish complete `UNADMITTED_NATIVE_DRAFT` proposals
without running the writing provisioner or switching modes. Before implementation,
the executor must provision and guard a sealed local plan. If admission cannot be completed in the execution
mode, stop and report the blocker; never label a draft as admitted or write the
plan to another location.

Inspect `docs/validation/failure-baseline.json` and actual workloads in
`docs/validation/tiers.json` before planning. Provision plans only through
`node scripts/failure-gate/new-plan.mjs`; guard with
`node scripts/failure-gate/guard-plan.mjs <task-id>`; run only the bound tier
with `node scripts/failure-gate/run-tier.mjs <task-id> --tier <tier>`.
Use `node scripts/failure-gate/amend-plan.mjs` for an authorized plan, baseline,
skill-revision, or tier change; never edit sealed records directly. Confirm the
applicable approval policy covers the new scope and revision before amending.
The guard also blocks when the registered workload differs from the sealed
command, timeout, definition, or coverage until a rationale-bearing amendment
records the updated workload.
Report the recorded `PASS`, `FAIL`, `BLOCKED`, or `INCOMPLETE` state and its
evidence. Do not manually assign IDs, edit sealed plans, switch tiers, treat a
timeout as passing, or commit `.local/tasks/` archive state. These local checks
do not intercept Replit's native Start control or arbitrary Agent edits.

Task copies never sync with main through Git or SSH (git pull, fetch,
merge, or the subrepl-* remotes). Those remotes are platform-only and
reject agent connections. Use the platform's update-from-main operation
if available; otherwise finish the task and let it be applied from its
card.

New gate reservations, sealed plans, contract snapshots, revision history and
runner evidence live only under `.local/failure-gate/`; working plans remain
`.local/tasks/<id>.md`. The entire `.local/` ledger is environment-local, ignored
by Git/deployment, and not automatically retained across workspaces. Preserve
complete state through owner-managed retention when continuity is required;
never regenerate or reuse consumed identities. Policy catalogs remain read-only
inputs. Existing `docs/validation/failure-gate/` records/plans/contracts stay
unchanged at their original paths and governing revisions. For an authorized
legacy task, prepare writable state with
`node scripts/failure-gate/migrate-legacy.mjs <task-id>` before its read-only
guard; amend/run also perform this preparation automatically. This storage-only
migration preserves ID, revision, plan bytes, tier, policy and recorded results,
archives exact origins, and seals the local copy's new path/provenance. It can
restore a missing working copy but never overwrites a mismatched one. Duplicate
IDs still block unless they prove this exact migration; source/archive drift
blocks rather than falling back. Historical policies still require supported
authorized amendment before adopting current rules. Gate maintenance uses
disposable fixtures, not bulk migration of real ledgers. No remote
synchronization is provided. See the Failure Gate README's storage boundary.

The current canonical full-package contract pin is
`93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`,
independently selected in `docs/validation/failure-gate/contract-pin.json`.
It covers the core and all three normative references, including the optional
resumable-validation contract. Resumable validation is **not adopted or implemented**:
an interrupted run remains INCOMPLETE and its bound tier reruns in full.
Tracked background execution does not imply resumable checkpoints.
In-flight tasks retain their original governing revisions and mappings.
The supplied package manifest
is content metadata, not the project adoption authority. Preserve
the previous exact snapshot at
`docs/validation/failure-gate/contracts/1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52.md`
and all historical records when updating it. Before implementation or
validation, inspect the current native task lifecycle,
authorization, visible plan revision, and local sealed plan. This Agent-first
preflight is cooperative, not a host hook. Ordinary task approval authorizes the
Agent's work; the Agent must respect cancellation and scope changes. There is no
custom host-admission, publication/readback/association or native-approval evidence
requirement. Both the CLI and exported `runTaskTier()` execute the validated
bound workload under revision-aware local coordination, timeout and process-group
cleanup. They do not authenticate native state or intercept platform actions.
Historical seals retain their original rules until supported authorized amendment.
The separate
`scripts/failure-gate/testing/fixture-runner.mjs` can execute only in its freshly
allocated disposable roots, labels all results `fixtureOnly`, and is not a host
adapter. Regression Guard declarations are required provisioning inputs;
`docs/validation/regression-guard/cutover.json` records the installed adoption.
Its current full-package revision is
`1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
Provisioning snapshots both complete contracts; guards verify preserved snapshots
without rewriting them. Old single-file identities retain their exact snapshots
and compatibility mappings. Do not edit pins or manifests to self-authorize drift.
Unknown history blocks only dependent records, not unrelated current preparation.
Do not treat
local JSON, a plan guard PASS, caller-provided environment variables, proposals, or
maintenance checks as implementation approval or a
Failure Gate tier PASS. Use the dedicated follow-up proposal route only under
its own instructions and limits; it is not ordinary task publication. Never
blindly retry uncertain writes or retrofit historical native tasks.

## Follow-up suggestions: check before display and again after Start

Read the project-editable canonical
`.agents/skills/follow-up-tasks/SKILL.md` before proposing follow-up suggestions.
It adds reviewable native draft declarations and applicable Regression Guard coverage
**before** the dedicated proposal call displays tasks to the user. Preserve the
platform route, parent linkage, categories, duplicate avoidance and one-shot/
standalone limits. Do not publish incomplete tasks and promise to add guards later.
The actual dedicated route and payload limits remain required; custom publication,
full-readback, association or native-approval evidence integration is not required.

The executing Agent must then perform first-action preflight after Start before
implementation, even when proposal-time checks passed. Admit unadmitted drafts via
`native-draft.mjs admit`; reuse existing valid seals or amend covered changes.
Recheck current scope,
authorization, native/local plan agreement, contract revision, baseline, assigned
adequate tier/workload and Regression Guard. This is cooperative instruction,
not native Start interception. A platform refresh can replace default skill text;
retain this project rule, use the canonical editable source and reconcile its
requirements before the next proposal. Library update approval and propagation
are separate from this project's instruction change.

## Regression Guard

Apply the canonical `.agents/skills/regression-guard/SKILL.md` to new work.
Before implementation—including the executing Agent's first action after Start—
inspect the actual scope, current authorization, admitted plan/revision and guard.
Classify by substance, including every material component of mixed work; titles,
filenames and an exclusion elsewhere in a document do not establish eligibility.
The checker verifies declaration structure, not semantic adequacy. The Agent must
review the triggering scenario, affected boundary, detecting assertion, and actual
coverage of the assigned workload. A test path may be planned before it exists;
delivery must identify the actual case and observed assertion.

New local plans require `--regression-guard` JSON. Qualifying plans contain exactly
one `## Regression Guard` section: normal coverage, a factually supported permitted
N/A, or genuinely pure-test-only self-satisfaction. Wholly excluded work records
its classification/rationale without that section. This local declaration format
does not support admitting deferrals from strings alone: a pasted reference or
approval claim cannot waive coverage. Deliver the guard here or use separately
authorized maintenance to implement a supported deferral route. This is not a
native integration prerequisite for ordinary covered plans.

Automatically prepare missing declarations through the supported creation or
amendment route where existing authorization covers the scope. Scope-changing
amendments require an explicit reassessed guard. If a gap appears mid-task, pause
affected work, preserve observations, check no conflicting run is active, and amend
before resuming. Renew approval only for uncovered scope; never claim retroactive
authorization. Keep native descriptions and local sealed revisions consistent.
Validation must not rewrite or restore plan files. Missing local copies require
an explicit exact restoration. Historical records retain their governing revision;
never retrofit archives or infer grandfathering from absent metadata.

Maintain the required revision-bound requirement-to-delivery handoff outside the
sealed plan, linking each recurrence/exception to actual files, cases, assertions,
tested target, results and gaps. Separate read-only verification is **not selected**
unless explicitly requested or already required; do not create a verifier task.
See `docs/validation/regression-guard/README.md` for project routes and delivery
instructions. These are cooperative Agent-first controls, not native Start or
platform-completion interception. Do not change tier workloads to fit a guard.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
- Port Authority source, staging/activation limits, caller map and raw evidence: `docs/validation/port-authority/handoff.md`.
- The registered `test-standard-plus` tier includes Port Authority owning-boundary and canonical package regressions, without increasing its 600000 ms limit. Expected production-denial tests are not host activation; shared callers remain staged until coordinated cutover and outer containment are verified.
