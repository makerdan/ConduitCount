# GitHub Actions validation

## Workflow contract

`.github/workflows/validation.yml` defines one check candidate, `validation`, for
pull requests targeting `main`, pushes to `main`, and manual
`workflow_dispatch`. There are no path filters, schedule, merge-queue event,
concurrency cancellation, matrix legs, or `pull_request_target` trigger. The
same check intentionally runs on pull requests and `main` pushes: pull requests
provide pre-merge evidence, while pushes provide post-merge confirmation.

The GitHub-hosted `ubuntu-24.04` job pins Node.js 24, Python 3.13, and pnpm
10.26.1. It installs with `pnpm install --frozen-lockfile`. Its only cache is
the pnpm dependency store, with an exact key containing operating system,
architecture, Node and pnpm versions, and `pnpm-lock.yaml` hash. There is no
restore-prefix fallback, build-output cache, artifact upload, or secret.
Workflow and job permissions are limited to `contents: read`. Every third-party
action is pinned to a full commit SHA; the versions in comments were checked
against their upstream version tags during setup.

The sole job has a 60-minute timeout; install, generation, build, and test steps
also have finite timeouts. Any command failure fails the check. No job uses
`continue-on-error` or a skip condition. With no concurrency cancellation and
no dependent jobs, a required run is not intentionally cancelled or skipped by
workflow logic.

## Local-to-remote coverage

| Local validation command or surface                                 | Workflow command                                | Coverage                                                                                                                                                                                              |
| ------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @workspace/api-spec run codegen`                     | Same command before build and tests             | Direct; generates from `lib/api-spec/openapi.yaml`, then `git diff --exit-code` and an untracked-file check cover `lib/api-client-react/src/generated` and `lib/api-zod/src/generated`.               |
| `pnpm run typecheck`                                                | `pnpm run build`                                | Indirect; root `build` invokes `typecheck` before recursively building packages. It is not run separately to avoid duplicate typechecking.                                                            |
| `pnpm run build`                                                    | Same command with `PORT=5001` and `BASE_PATH=/` | Direct; full workspace package builds and the included typecheck. These non-sensitive build metadata values are required by the Vite configurations; they do not start a service.                     |
| `pnpm --filter @workspace/api-server test`                          | Same command                                    | Direct; API server's configured Node and `tsx` test suites.                                                                                                                                           |
| `pnpm --filter @workspace/pipeyard-count run test:branding`         | Same command                                    | Direct.                                                                                                                                                                                               |
| `pnpm --filter @workspace/pipeyard-count run test:catalog-ui`       | Same command                                    | Direct.                                                                                                                                                                                               |
| `pnpm --filter @workspace/pipeyard-count run test:supplied-catalog` | Same command                                    | Direct.                                                                                                                                                                                               |
| `pnpm run test:db-schema-push`                                       | Same command                                    | Direct; proves unsafe database targets stop before Drizzle starts and confirmed development targets reach the push command.                                                                            |
| `pnpm run failure-gate:maintenance-check`                           | Same command                                    | Direct; disposable Failure Gate maintenance fixtures, not task admission or an application tier PASS.                                                                                                 |
| `pnpm run failure-gate:test`                                        | Same command                                    | Direct; policy tests. CI does not reconstruct or validate task-local plans, native task approval, or local identity state.                                                                            |
| `pnpm run skills:audit`                                             | Same command                                    | Direct execution, informational output. Per `replit.md`, this diagnostic exits successfully even when it reports findings or cannot finish; it is not proof of skill integrity by exit status alone. |
| `pnpm run skills:audit:test`                                        | Same command                                    | Direct; assertions for the canonical-skill audit behavior.                                                                                                                                            |
| `python3 -m unittest discover -s scripts -p 'test_*.py'`            | Same command, under Python 3.13                 | Direct; configured Python package-verifier suite.                                                                                                                                                     |

The following environment commands are not part of this workflow:

- `pnpm --filter @workspace/db run push` is a live development database schema
  mutation documented in `replit.md`; CI intentionally does not connect to a
  database or run the Replit post-merge script.
- Replit-local workflow health and port checks depend on managed Replit
  workflows and ports and do not describe this GitHub-hosted runner.
- Failure Gate admission, native task approval, task-local plans and identity
  records live in ignored `.local/` state and are not recreated in CI.

No browser/E2E, performance, accessibility, coverage, dependency-audit,
deployment, or release suite is configured in this workflow. Their absence is
an intentional scope exclusion, not evidence that those properties pass.

## Evidence boundary

The workflow file and this mapping establish repository intent only. They do
not prove activation, a successful run for any revision/event, or a required
status in GitHub branch protection or rulesets. Those require separate
revision-aware Actions run evidence and read-only branch-policy evidence.
Neither repository settings nor remote workflows are changed by this setup.

## Required-check policy inspection — 2026-11-29

**Result: UNKNOWN.** The available GitHub API view does not establish that
`validation` is required for pull requests into `main`. Do not treat this
inspection as proof that merges are protected, or that protection is absent.

Read-only inspection used the existing authenticated `gh api` access for
`makerdan/ConduitCount`, identified by the configured origin. Repository metadata
returned `https://github.com/makerdan/ConduitCount` and `default_branch: main`.
The local workflow inspected was at revision
`3a6bba5ed17d5ab097f83ccefbf5652841131d20`; that is a workspace revision,
not proof of a GitHub branch revision or an Actions run.

| Read-only request (`gh api <path>`) | Observed response |
| --- | --- |
| `repos/makerdan/ConduitCount` | Repository metadata accessible; default branch reported as `main`. |
| `repos/makerdan/ConduitCount/branches/main` | HTTP 404, `Branch not found`. |
| `repos/makerdan/ConduitCount/branches?per_page=100` | Empty list. |
| `repos/makerdan/ConduitCount/branches/main/protection` | HTTP 404, `Branch not found`; no required-status-check policy returned. |
| `repos/makerdan/ConduitCount/rules/branches/main` | HTTP 200, empty list. |
| `repos/makerdan/ConduitCount/rulesets?includes_parents=true` | HTTP 200, empty list, including the requested parent rulesets. |
| `repos/makerdan/ConduitCount/actions/workflows/validation.yml/runs?per_page=1` | HTTP 404, `Not Found`; no revision-aware run evidence returned. |

Observed at approximately 18:25 UTC on 2026-11-29. These are the responses from
the configured API access, not a claim that the public repository has no branches.
In particular, a protection 404 naming a missing branch is **not** evidence of
an existing unprotected branch. The empty rules lists do not resolve that
branch-visibility discrepancy. Workflow activation, emitted check source, current
pass/fail status, bypass rights, and effective merge enforcement remain unverified.
No settings were changed and no workflow was dispatched, retried, or cancelled.

### Manual owner setting, if enforcement is desired

Use the existing policy for `main` where possible; do not create competing rules
or remove other required checks. The following are instructions only, not
authorization for an Agent to save repository settings.

**Ruleset route:** Open the repository's **Settings → Rules → Rulesets**.
Edit the applicable branch ruleset (or choose **New ruleset → New branch
ruleset** if none exists). Target `main` explicitly, set **Enforcement status**
to **Active** (not Evaluate or Disabled), and enable:

1. **Require a pull request before merging**.
2. **Require status checks to pass → Add checks**: select the exact check
   **`validation`**, produced by **GitHub Actions**. The workflow is named
   `Validation`, but the job/check to require is lowercase `validation`.

Review the bypass list: actors allowed to bypass can still merge without the
check. Remove only bypasses the owner intends to disallow. Save only after
reviewing the complete policy and its effects on collaborators.

**Classic branch-protection alternative:** **Settings → Branches → Branch
protection rules → Edit** the rule matching `main` (or **Add rule** with branch
name pattern `main`). Enable **Require a pull request before merging** and
**Require status checks to pass before merging**, then search for and select
**`validation`** with **GitHub Actions** as its expected source when available.
To cover administrators and bypass-capable roles too, select **Do not allow
bypassing the above settings** and review any explicit bypass allowances.
Preserve existing unrelated protections.

If `validation` is not selectable, first confirm that the intended GitHub
repository actually has `main`, that the workflow exists there, and that a recent
run emitted the exact check (GitHub's selector generally needs a check observed
within the last seven days). Do not substitute a similarly named check or claim
success from the local YAML. Creating a branch, pushing changes, or triggering
a run is outside this read-only inspection and needs separate authorization.

Requiring branches to be up to date is an additional owner policy choice, not
proof of this check requirement. Do not enable a merge queue as part of these
instructions: the current workflow has no `merge_group` trigger.

### Evidence needed to resolve UNKNOWN

After the owner confirms the intended repository/branch and any desired setting,
read back classic protection and effective rules for `main`. For classic
protection, confirm `required_status_checks` includes context `validation` and
review its app/source and administrator/bypass settings. For rulesets, confirm
an **active**, applicable `required_status_checks` rule lists context
`validation`, its expected integration, and relevant bypass allowances.
Both mechanisms may coexist; inspect both, including inherited rules.

A recent PR check run should identify its head/merge revision, event, check name
and GitHub Actions source. This establishes execution evidence, not merge
blocking by itself. A separate owner-authorized disposable PR exercise can test
blocking without merging: observe merge eligibility while the required check
is pending/failing and then passing, using an actor without bypass. Neither that
exercise nor policy changes were performed in this task.
