# Failure Gate Unified project workflow

The canonical contract is `.agents/skills/failure-gate-unified/SKILL.md`.
Its SHA-256 revision is pinned by
`.agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json`; the local gate
rejects operations if the canonical file no longer matches that pin.
Each admitted task retains the exact skill revision it was sealed under in
`docs/validation/failure-gate/contracts/`.

## Project-owned commands

- Provision and seal a plan:
  `node scripts/failure-gate/new-plan.mjs --title "..." --objective "..." --scope "..." --done "..." --tier test-standard --why "..." --baseline none-known`
- Check an existing plan:
  `node scripts/failure-gate/guard-plan.mjs <task-id>`
- Amend an authorized plan revision:
  `node scripts/failure-gate/amend-plan.mjs <task-id> --reason "..." --tier test-standard-plus --why "...coverage rationale..."`
- Execute only its bound tier:
  `node scripts/failure-gate/run-tier.mjs <task-id> --tier test-standard`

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
tier changes. A tier change requires a new coverage rationale; the tool records
the old/new workloads, plan digests, baseline declarations, and reason while
preserving the prior sealed record and evidence. It blocks while validation is
running. Before amending, the executing agent must confirm the task's actual
approval policy covers the amended scope and identifiable revision; the local
script cannot verify Replit task approval or arbitrary edits.

The runner enforces the recorded tier, plan digest, sealed admission metadata,
matching local-plan copy, canonical revision snapshot, baseline catalog,
timeout, and single-flight lock. It stores a task-associated result under
`docs/validation/failure-gate/evidence/` with exactly one completion state:
`PASS`, `FAIL`, `BLOCKED`, or `INCOMPLETE`. A tier run records validation
evidence; it does not replace the agent's scope/repair assessment or platform
task lifecycle.

If a run reports an existing lock, inspect the task ID and PID in
`.local/failure-gate/locks/<task-id>.lock`. Do not remove it while that process
is active. If its owner process has exited, remove only that task's stale lock
and retry the bound tier; leave other runs untouched.

Sealed plans and task records are durable under
`docs/validation/failure-gate/plans/` and `records/`. `.local/tasks/` is only an
environment-local working copy/archive and must not be bulk-committed.

## Enforcement boundary

This repository has no supported host hook for Replit's native Start button or
arbitrary Agent file edits. The scripts enforce admission and execution when
the project workflow uses them; project instructions require an Agent-first
preflight. They do not claim platform-level interception. Native task refs are
not repurposed as Unified IDs, and historical tasks are not retroactively
bound.

Do not edit sealed plans or records by hand. Plan changes must use the
revision-preserving amendment command and follow the applicable approval policy.

## Gate maintenance checks

Run `pnpm run failure-gate:maintenance-check` after changing the gate itself.
These are setup/maintenance checks, never an ordinary tier PASS. If the
canonical pin, catalog, tier definition, plan, or runner is missing or invalid,
the command reports the exact prerequisite and the smallest repair.
