# Shared catalog layout delivery handoff

## Authorization and scope

- Local admission: `4206a12a-2cdc-48a6-a3ca-0998a820d878`, revision 1.
- Guarded plan seal: `bedc3d10c848b2d7ee453906fc6b1513b3b5678dc0e902696c48b4be9514c542`.
- Bound tier: `test-standard-plus` (`pnpm run validate:count-entry`).
- Scope: Yard-scoped group assignments and sort preferences only. Catalog records, count lines, quantities, footage, and reports remain separate and unchanged.

## R1 — Existing display and editing survive layout changes, filtering, and Yard switching

- Browser coverage: `artifacts/pipeyard-count/tests/catalog-browser.test.mjs`.
- Assertions retain the exact untouched type/diameter order; create and move `EMT34RED` to a new group in one request; keep an unsaved description draft open without sending an item edit; move to an existing built-in group and back to automatic grouping; prove cancel sends no write; preserve custom group/item order while switching sort modes; retain filtered-out IDs; disable reordering while search hides records; exercise move controls with the keyboard at 320px; and hold a layout response while selecting another Yard, then confirm the personal Yard remains independent.
- Supporting pure ordering cases: `artifacts/pipeyard-count/src/lib/catalog-layout.test.ts` checks default order, assignments-before-filtering, alphabetical displayed names, custom order, and deterministic fallback.
- Tested target and result: `test-standard-plus` PASS on the admitted revision. The catalog browser suite passed its untouched default-layout cases and interactive cases at 320px, including creating and moving `EMT34RED`, keeping dirty item details unsaved, restoring automatic grouping, preserving custom ordering across mode changes, retaining search-hidden IDs, disabling reorder while filtered, touch item moves, keyboard group moves, and rejecting a delayed response after switching Yards. The pure ordering tests also passed.
- Gaps: no required R1 checks were skipped. The Replit preview browser remains signed out, so its screenshot only verifies the public/sign-in route; the signed-in catalog journey is verified by the Playwright fixture above.

## R2 — Shared writes stay Yard-scoped, atomic, and separate from inventory/count data

- API and isolated PostgreSQL coverage: `artifacts/api-server/src/routes/catalogLayout.test.ts`.
- Assertions cover current-member read/write, outsider and removed-member denial, independent shared and personal Yards, cross-Yard item rejection, blank/built-in/duplicate names, stale revision rejection, rejected create-and-move atomicity, explicit built-in-group assignment and automatic reset, sort-mode order retention, and pruning deleted item references while preserving group settings.
- The same test creates a disposable local PostgreSQL cluster, pushes the current schema, removes only the new layout table to represent a pre-layout database, inserts representative item and saved-count rows, then uses the guarded schema push against that local cluster to add the table. It compares the existing catalog and count rows before and after the upgrade and after layout API writes.
- Tested target and result: `test-standard-plus` PASS on the admitted revision. `artifacts/api-server/src/routes/catalogLayout.test.ts` passed in the discovered API suite (108 API tests passed, 0 failed). It used a disposable local PostgreSQL cluster, upgraded a representative pre-layout schema through the guarded local push, and confirmed catalog rows and saved count records were unchanged.
- Gaps: no required R2 checks were skipped. No schema push targeted shared development, production, or deployment data.

## Execution record

- An initial direct API-test attempt stopped during the daemonized `pg_ctl` fixture startup. The fixture was changed to run PostgreSQL as a foreground child with bounded readiness and cleanup. This attempt is not evidence of a pre-existing project failure; final evidence must come from the bound tier.
- Bound run 1 exposed a real custom-group rank preservation defect; the API merge and custom-mode initialization were corrected before proceeding.
- Bound run 2 exposed older browser fixtures that did not answer the new layout read; those fixtures were updated. The API/database cases passed.
- Bound run 3 found the interactive test expected `EMT34RED` to remain outside EMT after the test itself restored automatic grouping. The test expectation was corrected; this was not classified as a baseline failure.
- Bound run 4 exposed a stale reviewed package-script inventory: the API manifest already listed the invitation and workspace-authorization test files, but the Port Authority inventory omitted them. All audited manifests were compared, then only the inventory expectation was updated; package commands were not changed.
- Bound run 5: `test-standard-plus` PASS, revision 1, seal `bedc3d10c848b2d7ee453906fc6b1513b3b5678dc0e902696c48b4be9514c542`; 474,986 ms, exit 0. The 108-test API suite and 15-test Port Authority runtime suite passed, as did the discovered UI suite, workspace build/typecheck, schema-push guards, and supervised Port Authority hardening suite. No required checks were skipped. Every failed attempt was treated as a potential regression, not an ignored baseline.
