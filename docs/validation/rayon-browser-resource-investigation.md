# Rayon browser resource investigation

## Disposition

**Attribution unresolved. No project code, test scheduling, browser options, or
resource limits were changed.**

The exact failing run named by this investigation could not be recovered from
the checked-out workspace. No original command, suite identification, complete
Rayon error output, or runner snapshot was present in the failure-gate records,
local failure-gate state, local task notes, or available workflow logs. The
task title is the only direct record that the error was reported. The controlled
runs below do not reproduce a Rayon message and cannot establish that the
reported failure was intermittent or pre-existing.

## Supported workload and suite scheduling

The canonical project command is:

```sh
pnpm run validate:count-entry
```

`package.json` runs the Failure Gate maintenance checks before
`scripts/failure-gate/count-entry-workload.mjs`. The workload then runs the
workspace build and schema-push tests, followed by discovered API, UI, and
runtime suite groups. Files within each group are passed together to one
`tsx --test` invocation; the workload awaits each group before starting the next.
At investigation time the UI group contained these ten suites:

```text
artifacts/pipeyard-count/tests/branding.test.mjs
artifacts/pipeyard-count/tests/catalog-browser.test.mjs
artifacts/pipeyard-count/tests/catalog-card.test.mjs
artifacts/pipeyard-count/tests/count-entry.test.mjs
artifacts/pipeyard-count/tests/hosted-auth-layout.test.mjs
artifacts/pipeyard-count/tests/hosted-clerk-profile.test.mjs
artifacts/pipeyard-count/tests/mobile-layout.test.mjs
artifacts/pipeyard-count/tests/supplied-catalog.test.mjs
artifacts/pipeyard-count/tests/workspace-switcher.test.mjs
artifacts/pipeyard-count/src/lib/catalog-import.test.ts
```

The exact UI-group command used by the workload in the controlled run was
`pnpm --filter @workspace/api-server exec tsx --test` followed by the ten
absolute paths under `/home/runner/workspace` corresponding to that list.
The original failing command is unknown.

## Controlled execution evidence

On 2026-10-28, the UI-group command ran once, without an overlapping validation
workload. It completed in about 55 seconds with **80 tests: 65 passed and 15
failed**. None of the failures mentioned Rayon. They were 12 navigation failures
for `/sign-in` and `/sign-up` plus the signed-out settings and signed-in profile
checks in `hosted-auth-layout.test.mjs` and
`hosted-clerk-profile.test.mjs`. Each reported
`page.goto: net::ERR_HTTP_RESPONSE_CODE_FAILURE` against the managed preview
domain. All three project workflows were `NOT_STARTED` in the available
workflow snapshot. This run therefore did not complete the full UI group
successfully; it also does not reproduce the reported Rayon error.

The named browser suites did pass within that group. They were then run serially
through the same `tsx --test` package command, with no concurrent workload:

```text
mobile-layout.test.mjs: 4 passed, 0 failed
workspace-switcher.test.mjs: 8 passed, 0 failed
```

Neither run emitted a Rayon or thread-pool resource error. The serial run peaked
at **247 cgroup tasks**, versus **838** during the combined UI-group run. The
combined group peaked at approximately **7.45 GB** of cgroup memory. During
these observations the shell cgroup reported a PID limit of **1,152** and a
memory limit of **16 GiB**; these sampled peaks were below those limits. This
shows that the project's concurrent UI group can create substantially more
processes/threads than either named suite in isolation. It does not show that
the reported run hit a limit, nor that the count caused Rayon to fail.

The controlled environment reported Node **v24.22.1**, pnpm **10.26.1**, Linux
kernel **6.18.59**, and eight CPUs allowed to the process. The tests use
Playwright Chromium. `/repl/tools/bin/chromium` is a Replit-managed wrapper
pointing to Chromium **152.0.7977.64**; the underlying browser executable was
not available for inspection in the workspace.

Full controlled-run output and resource samples were kept temporarily at
`/tmp/task-241-ui-run.log`, `/tmp/task-241-resource-samples.log`,
`/tmp/task-241-target-suites.log`, and
`/tmp/task-241-target-resource-samples.log`. These temporary files are not
durable project evidence.

## Source and ownership assessment

- Repository source and the searched installed package source contain no
  `Rayon`, `ThreadPoolBuilder`, or matching thread-pool error text.
- The two named suites and `yard-sync.mjs` launch Playwright Chromium and create
  test-owned Vite/HTTP servers, browser contexts, and pages. They contain no
  Rayon integration or explicit thread-pool controls.
- The current UI-group workload has meaningful process/thread load, but the
  controlled resource samples stayed below the limits visible in this runner.
- The managed browser wrapper is external to repository source. Its presence
  does not prove that Chromium emitted the reported message. Another native
  dependency or a tighter limit on the original runner also remains possible.

Accordingly, evidence does **not** establish either a project-owned root cause
or an external emitter. No concurrency, browser, or limit adjustment is
warranted on these observations.

## Evidence needed to finish attribution

Recover the original run's exact command and complete stdout/stderr around the
first Rayon message, including the named suite and whether it occurred during
browser launch or later test execution. Capture the runner's Chromium path and
version, process/task count, `pids.max`/`pids.events`, memory limit/events, and
the relevant test-runner process tree at failure time. Then reproduce through
the canonical workload on that same runner, without overlapping validation
workloads. If no original transcript or runner snapshot can be recovered, the
cause remains unverified; retain the current no-change disposition rather than
infer a fix from the passing serial rerun.
