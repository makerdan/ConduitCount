# Mobile layout regression coverage

## Scope and execution

The UI suite `artifacts/pipeyard-count/tests/mobile-layout.test.mjs` is
automatically discovered by `scripts/failure-gate/count-entry-workload.mjs`.
No alternate tier or workload change is needed. Run the assigned
`test-standard-plus` tier through the Failure Gate runner with the matching
task ID and working plan, as documented in `failure-gate/README.md`.

The suite uses Playwright Chromium, an ephemeral loopback HTTP server, and the
real Vite-transformed application, components, CSS, routing and API hooks.
It closes the browser, listener and Vite resources in `finally` and uses an
isolated temporary dependency cache. It neither replaces a managed workflow
nor reads/writes a real customer's data.

Install browser support on a new host with
`pnpm --filter @workspace/pipeyard-count exec playwright install chromium`.
The test uses Playwright's installed
Chromium by default, the Replit-provided `/repl/tools/bin/chromium` when
available, or `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` when explicitly configured.
A missing browser is an error, not a skipped or passing test.

## Coverage boundary

The test uses deterministic read-only HTTP fixtures and a test-only Clerk
identity boundary. It tests layout, not authentication, authorization,
persistence, import correctness or count arithmetic. Unexpected requests,
attempted mutations and uncaught browser errors fail the test.

Auth-page tests render the real app-owned sign-in/sign-up containers around a
deliberately tall intrinsic-width widget probe. They do **not** test Clerk's
hosted widget or identity-provider interactions. The real Clerk sign-in page
was additionally visually inspected at 320 × 480 in the managed app preview.
Cross-browser signed-in inventory smoke work already exists separately.

## Requirement-to-delivery map

Local preparation: `b1bdc348-4204-451e-87c4-d3ceeed3ebf3`, sealed plan digest
`3b11f984630ec64d49f003454e98abc2f93e437e477b341360baa4a7f3b8bdda`.
The approved scope and governing Regression Guard revision are preserved in
that record under `failure-gate/records/`. This local identity is not a
replacement for the native task.

| Requirement | Delivered change / browser case | Detecting assertion |
| --- | --- | --- |
| Narrow page width | Public header, signed-in workspace header, catalog card, long session/item/account text, main and admin routes | Both document and body scroll width must stay within the layout viewport at 320, 360 and 390px |
| Reachable primary actions | New count, workspace create, catalog edit/import, count save, calculator keys, export menu, admin catalog/session/line actions | Scroll each action into view; assert its full rectangle is within the viewport and clipping ancestors, with an unoccluded center for enabled controls |
| Short overlays | Workspace and new-count dialogs, 320px-height navigation drawer, catalog form/import review, area editor, admin edit/delete/new-session dialogs | Reach the save/create/import, cancel (where present), close and sign-out controls; no page-width overflow |
| Touch usability | Primary buttons and mobile navigation/actions | Representative action height is at least 44 CSS pixels |
| No data behavior changes | Production changes limited to responsive styles, header/drawer markup, card shrinkability and shared dialog portal | Existing arithmetic, API, import and UI regressions run unchanged in the same bound workload; fixtures reject writes |

The first bound run caught an actual failure: the workspace create action was
above the viewport because the blurred header established the fixed overlay's
containing block. Moving the shared modal to a body-level portal corrected its
position. This observed failure demonstrates that the reachability assertion
detects a regression that a width-only check would miss.

The second run exposed a test-harness issue: disabled buttons intentionally use
`pointer-events: none`. The geometry check still applies to disabled controls;
the unoccluded-center check applies to enabled controls. The workspace form is
also populated before checking its enabled create action.

Separate read-only verification: **not selected**. Final validation results are
recorded by the bound runner; a source-file presence or plan guard is not a PASS.

## Observed final result

**PASS — `test-standard-plus`**, through the supported bound runner:

- Workspace typechecks and production builds passed.
- 47 gate-maintenance, 46 API and 24 UI tests passed; no skips or failures.
- All three viewport subcases passed, including the 320px-height count,
  catalog/import, navigation, menu and admin controls.
- Evidence: `failure-gate/evidence/b1bdc348-4204-451e-87c4-d3ceeed3ebf3/1792721631656-ffea3cd9-b86f-42e4-a9b8-f551da28bad0.json`.

No arithmetic, authentication, access checks, storage, workspace switching or
count-entry semantics were changed. The shared modal's body portal is a
positioning fix; existing callbacks and Escape/backdrop dismissal remain intact.
