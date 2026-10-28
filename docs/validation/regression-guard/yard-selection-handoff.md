# Cross-tab Yard selection

## Authorized target and revision

- Native scope: keep displayed Yard, outgoing scope, count/catalog drafts and caches consistent across tabs; preserve IDs, authorization, routes and exact names.
- Unified identity: `9c2e4ba9-afe0-4843-b4a9-e8db4d7ee5d5`, revision 1.
- Seal: `3a02b9fbaef2d2423a822451c967da0b665fd86609a2b6790f1cc38d1952d427`.
- Contract: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Preflight: explicit assignment; no cancellation or scope changes; empty valid baseline; existing tier workload inspected; provisioned through native-draft admission and guarded before application edits.
- Validation: bound `test-standard-plus`, `pnpm run validate:count-entry`, 600000 ms. No independent verification selected.

## Tested source snapshot

Working diff based on `8a5ce151945e44791b8838ee42854565d67d0d49`; source SHA-256 at the final validation dispatch:

| File | SHA-256 |
| --- | --- |
| `artifacts/pipeyard-count/src/App.tsx` | `f1511fd73481c9898e815258cb4036a0328a1392d84592931b4ee2766e08cf5e` |
| `lib/api-client-react/src/yard-selection.ts` | `b0e6566c3099e93b8333e155fa4623b2bb38b3b15caf2f6bad492214513250c3` |
| `lib/api-client-react/src/custom-fetch.ts` | `cf9c390d44ca9a79c9620b7a559cc0095ec4f8fd86a6753befe14ec9828990ac` |
| `artifacts/pipeyard-count/tests/fixtures/yard-sync.mjs` | `57748779165e79bff1d38a68091fc1e302f070434397ea7ab4012af77bc78938` |
| `artifacts/pipeyard-count/tests/count-entry.test.mjs` | `2acdaa84607abd425bc3fa73d3ac59a7f44c650745434cccbacea3857caf91a5` |
| `artifacts/pipeyard-count/tests/workspace-switcher.test.mjs` | `380fd15239dbea4d475a22af63e8e21b8c719c869bead26d2a6e1e23c7a3881e` |

## Requirement map

| Requirement | Normal guard / assertion | Target | Observed result / gap |
| --- | --- | --- | --- |
| CLEAN | `tests/workspace-switcher.test.mjs`: two pages share browser storage; A→B updates both exact labels, fetches B session data rather than A cache; B→A and shared→personal preserve IDs | `App.tsx`, `yard-selection.ts`, `custom-fetch.ts` | PASS, attempt 7 UI stage; no scoped gap |
| CATALOG | Same two-page case: open catalog draft remains in A when B changes; Escape keeps A without closing the underlying editor; review prevents outgoing writes; keep saves original payload only with A header, other tab stays B; reload retains kept A | Same, catalog protection and topmost-only modal cancellation | PASS, attempt 7 UI stage; no scoped gap |
| COUNT | `tests/count-entry.test.mjs`: draft 17 survives notification, review blocks save, keep saves 17 under A; edited 29 survives cancelled discard, confirmed discard transitions to B without a write | Same, existing count draft registry | PASS, attempt 7 UI stage; no scoped gap |
| COMPAT | Existing workspace-switcher cases cover create/join/rename/cancel identity; names containing `workspace` remain unchanged | Existing selector and generated API routes | PASS, attempt 7 UI stage; no scoped gap |
| ADMIN | Two-page selector case retains an admin-route document sentinel during a remote selection, then applies the deferred Yard selection on Return to your Yard | Selection boundary excludes account-scoped admin routes, matching the existing fetch-header exception | PASS, attempt 7 UI stage; route-lifecycle coverage, not administrator authorization acceptance |

The fixture uses the real React application and generated request client, with deterministic Clerk and HTTP boundaries. It does not claim hosted authentication or server authorization acceptance. Old behavior would send the review save under B and fail the zero-write/A-header assertions; clean tabs would retain A labels and fail the synchronization assertions.

## Safety choices

- Pin request and image scope to the Yard accepted by this document, not mutable shared storage.
- Storage notifications request a transition; a full document reload clears query and draft lifecycles together. Count-detail navigation returns to the session list rather than opening an old session ID under another Yard.
- During a pending decision, writes are blocked at the request boundary, including after awaited authentication. Reads retain their old scope.
- Keep is per-tab, including reload, and does not force another tab back. Review preserves inputs while saves stay paused. Discard requires explicit confirmation, does not delete saved data, and cannot interrupt an active inventory mutation.
- Open catalog editors are conservatively protected, including pristine editors and in-progress uploads.
- Account-scoped admin routes are not reloaded by a regular Yard selection event; their writes already bypass Yard scope. Apply any deferred selection only after returning to regular inventory. This preserves unrelated account-editor state and explicit technical account routes.

## Validation attempts

1. Assigned tier failed in `pipeyardWorkspaceNames.test.mjs`: the development database lacked the existing `yard_personal_preferences` table. No baseline exclusion was added. Ran the documented development-only `pnpm --filter @workspace/db run push`; no schema source changes were needed.
2. Assigned tier passed API regressions, then failed the two new fixtures before browser startup because their launcher omitted the repository's `/repl/tools/bin/chromium` path. Corrected the fixtures to use the same browser discovery as existing suites. Existing UI suites completed; this is not a task PASS.
3. Assigned tier reached the new fixtures but Vite's error overlay intercepted interaction on the minimal fixture document. Matched the complete HTML head used by existing fixtures; retained browser-error diagnostics. No application behavior was bypassed.
4. Assigned tier reached actual dirty-count interaction. Corrected the new test's expectation: while reviewing, the existing form keeps its unsaved-status text, not the save-error text; the required assertion is paused status, preserved input and no outgoing write. The second fixture timed out waiting for full page load, so navigation now waits for DOM readiness plus actual UI assertions, with a separate bounded navigation timeout. This run also failed the existing 320px catalog fixture assertion. No failure was added to the baseline or excluded.
5. Assigned tier passed the dirty-count case (review blocking, original-Yard save, cancellation, explicit discard) and existing catalog/mobile cases. The dirty-catalog case exposed the review decision bar behind the catalog editor's backdrop. Raised the decision bar above modal backdrops and moved it to the top so catalog save controls remain unobstructed.
6. Assigned tier **PASS**, including both new two-page cases, existing UI/API/build checks and the canonical Port Authority package stage (79 package cases). Evidence: `.local/failure-gate/evidence/9c2e4ba9-afe0-4843-b4a9-e8db4d7ee5d5/1793135880681-6b1356d5-161b-4444-b985-888872f856bd.json`. Final requirement assessment identified that the global boundary must also preserve account-scoped admin documents, whose requests already exclude Yard scope. Added a matching route-lifecycle exclusion, deferred application on return to inventory, and a document-sentinel assertion. This earlier PASS does not validate that last compatibility change.
7. Final assigned-tier execution including admin-route preservation: **PASS**. The bound command exited 0; both two-page cases, existing compatibility cases, API regressions, all typechecks/builds, runtime suites and all 79 canonical package cases passed. Evidence: `.local/failure-gate/evidence/9c2e4ba9-afe0-4843-b4a9-e8db4d7ee5d5/1793136137848-af133601-4565-4989-bdd1-9d7b8d26d363.json`. Raw executor log: `/tmp/replit-background-tasks/1f834776-4c01-4df9-bf75-f6b0139a2d20.log`.

All attempts remain recorded under `.local/failure-gate/evidence/9c2e4ba9-afe0-4843-b4a9-e8db4d7ee5d5/`. A retry passing would not reclassify these failures as ignored pre-existing failures.

## Final disposition

- **PASS:** `TASK_ID=9c2e4ba9-afe0-4843-b4a9-e8db4d7ee5d5 TASK_PLAN_FILE=.local/tasks/9c2e4ba9-afe0-4843-b4a9-e8db4d7ee5d5.md node scripts/failure-gate/run-tier.mjs 9c2e4ba9-afe0-4843-b4a9-e8db4d7ee5d5 --tier test-standard-plus`.
- No scoped requirements or Regression Guard coverage were deferred. Ordinary navigation-away draft protection and same-Yard save notifications are separate proposed improvements, not substitutes for this task.
- Web/API managed workflows run cleanly; public preview screenshot showed the landing page without a runtime failure. No production publication or production database change occurred.
- Independent verification: not selected. Browser fixtures use deterministic authentication; hosted authentication itself was not changed or claimed as newly verified.
