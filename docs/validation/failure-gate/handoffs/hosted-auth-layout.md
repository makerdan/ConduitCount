# Hosted Clerk mobile layout handoff

## Scope

Added `artifacts/pipeyard-count/tests/hosted-auth-layout.test.mjs`. It loads the
real public Pipeyard sign-in and sign-up routes from the managed Replit
development preview at 320, 360, and 390 pixels wide, each at 320- and
480-pixel heights. It checks horizontal overflow and scroll/pointer reachability
of provider choices, currently rendered fields, primary actions, and the
sign-in/sign-up route link. It does not submit forms, click providers, create
accounts, or access customer data. The existing deterministic mobile layout
suite was not changed.

## Observed results

- Both public routes returned HTTP 200 and rendered the real Clerk widgets.
- The configured Google provider choice appeared on both routes.
- The focused browser test completed 13 tests (12 route/viewport cases plus
  the parent suite): 13 passed, 0 failed, 0 skipped.
- The focused run exposed an opacity-zero, next-step password field in the
  sign-in widget. The test now excludes fields hidden by a zero-opacity
  ancestor; it checks fields rendered in the currently displayed step.
- The first bound-tier attempt correctly blocked before dispatch because the
  task record was in the read-only legacy store. After the user authorized a
  scoped Failure Gate repair, an explicit migration command created local
  revision 4. The original plan SHA-256
  (`63292460259e10be4548028eba51bd26d0ef125d21b69c16a68b3b47b00f9f30`), tier,
  and scope are unchanged; the legacy record, plan, and contract remain intact.
- During rebase, retained main's origin-archive migration flow and added a
  read-only compatibility check for this already-created revision-4 history
  record; no second migration writer remains.
- Gate maintenance suite after merge: 55 passed, 0 failed, 0 skipped.
- Required `test-standard-plus`: **PASS**. Typechecks and production builds
  completed; the registered workload found 9 API suites (46 passed) and 7 UI
  suites (42 passed), including all 12 hosted-auth viewport cases. No tests
  were skipped. The task's local record has completion state `PASS`.
- The API output included a non-failing PDF.js `standardFontDataUrl` warning.

## Provider and network limits

The suite requires `REPLIT_DEV_DOMAIN`, `VITE_CLERK_PUBLISHABLE_KEY`, working
Playwright Chromium, network access to the managed preview, and a configured
provider visible in the real Clerk widget. Missing setup, an unavailable route,
or absent provider controls fail the test; nothing is reported as a passing
skip. The key's value is not read or logged by the test. The observed setup
provided the managed preview and Google provider; no provider login, account
creation, or customer data access was attempted. This is public-widget
layout-only coverage, not provider authentication or signed-in application
behavior. No separate independent verification was selected.

## Completion status

**COMPLETE** — the hosted widget tests and bound `test-standard-plus` workload
passed. The authorized local migration preserved the original legacy revision
and bound plan while enabling the required task lifecycle.
