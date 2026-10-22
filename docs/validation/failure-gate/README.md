# Failure Gate Unified project workflow

The canonical contract is `.agents/skills/failure-gate-unified/SKILL.md`.
Its SHA-256 revision is pinned by
`.agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json`; the local gate
rejects operations if the canonical file no longer matches that pin.
Each admitted task retains the exact skill revision it was sealed under in
`docs/validation/failure-gate/contracts/`.

The current contract revision is
`ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b`. The
previous canonical revision remains an immutable exact snapshot at
`contracts/2025d914d570b364dea2e7b8bd9dda35881a9b60ccaca67d9d904060b37f6c22.md`.
There are no project-specific template or preflight compatibility mappings;
the current revision and its local/cooperative/blocked capability mapping are
documented here. Pin updates must preserve the old snapshot and existing task
records, and do not prove that host instructions or runtime behavior were
updated elsewhere.

## Project-owned commands

- Provision and seal a plan:
  `node scripts/failure-gate/new-plan.mjs --title "..." --objective "..." --scope "..." --done "..." --tier test-standard --why "..." --baseline none-known`
- Check an existing plan:
  `node scripts/failure-gate/guard-plan.mjs <task-id>`
- Amend an authorized plan revision:
  `node scripts/failure-gate/amend-plan.mjs <task-id> --reason "..." --tier test-standard-plus --why "...coverage rationale..."`
- Check local admission context (host dispatch is currently blocked):
  `TASK_ID=<task-id> TASK_PLAN_FILE=.local/tasks/<task-id>.md node scripts/failure-gate/run-tier.mjs <task-id> --tier test-standard`

Use `--baseline ignored:<entry-id>` or `--baseline owned:<entry-id>` for each
applicable catalog entry instead of `none-known`. The provisioner reads and
validates the catalog before it reserves an ID. It creates an immutable UUID
reservation first, then publishes a sealed plan only after the baseline
declarations and plan guards pass. A reservation left by an interrupted
provision remains consumed and is not reusable.

The tier catalog is based on existing workspace scripts, not tier names:

| Tier | Workload | Appropriate use |
| --- | --- | --- |
| `test-fast` | `pnpm run typecheck:libs` | Shared-library-only changes |
| `test-standard` | `pnpm run typecheck` | Full workspace typecheck |
| `test-standard-plus` | `pnpm run build` | Full workspace typecheck and package builds |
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
project-owned runner logic. The executable CLI first checks the sealed plan and
caller context, then refuses dispatch because this repository has no verified host interface
for fresh task lifecycle, native revision, authorization, or association. It
does not start a workload or claim runtime acceptance. The internal runner
function is exercised only by bounded isolated maintenance fixtures; its test
results are not proof of native task dispatch. A required task run is therefore
`BLOCKED` until a verified host route exists.

If a run reports an existing lock, inspect the task ID and PID in
`.local/failure-gate/locks/<task-id>.lock`. Do not remove it while that process
is active. If its owner process has exited, remove only that task's stale lock
and retry the bound tier; leave other runs untouched.

Sealed plans and task records are durable under
`docs/validation/failure-gate/plans/` and `records/`. `.local/tasks/` is only an
environment-local working copy/archive and must not be bulk-committed.

## Enforcement boundary

This repository has no supported host hook for Replit's native Start button or
arbitrary Agent file edits, and no executable interface for native task
creation, full-record readback, separate revision-aware association, native
amendment, or fresh lifecycle/authorization checks. The project task view and
assignment context are not callable readback or approval APIs. The local
provisioner, seal, plan guard, and tier lock protect only project-owned records.
The Agent-first inspection of scope, lifecycle, authorization, and visible plan
revision is cooperative guidance, not platform enforcement. Since a local CLI
cannot establish fresh trusted host evidence, the supported `run-tier.mjs` CLI
must refuse rather than treat local state or caller-provided values as approval.

Ordinary native publication is blocked until a verified interface supports
complete sealed payload delivery, exact full readback, separate association,
and restart-safe reconciliation of uncertain writes. Do not publish a
placeholder, substitute an ordinary task for a dedicated follow-up, retry an
uncertain create, issue a replacement identity, or claim association from a
local file. The owner action to unblock this path is to provide a supported,
executable host interface for publication, complete readback, separate
association and fresh lifecycle/authorization checks; do not infer or invent
one. The dedicated follow-up proposal callback is a separate route with
its own parent, category, deduplication, one-shot, and batch rules; it does not
provide sealed-plan readback or Unified association. Use that route only when
its actual instructions require a proposal, and report gate admission or
association as blocked when the required evidence cannot be obtained.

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

The registered `test-standard-plus` workload remains `pnpm run build`. A run
performed as owner-directed gate maintenance is a separate workspace
maintenance check, not a Failure Gate tier PASS. Runtime acceptance remains
blocked where host lifecycle, authorization, publication, or dispatch evidence
is unavailable.
