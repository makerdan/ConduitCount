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
