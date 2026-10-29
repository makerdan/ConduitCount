# Help Orientation Storage Failure Handoff

**Status:** Complete — revision 8's bound `test-standard-plus` workload passed.
**Unified task:** `51aa7e22-dfa4-42a3-95cb-45499ee76993`, revision 8,
SHA-256 `3fafcb14307e93baa9cc54eaa52eb1adce825efb5e420304c721a83723d4e2a5`.
**Regression Guard:** `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`,
normal; data-integrity, concurrency-lifecycle, performance-reliability, behavior, visual.
**Baseline:** Valid, empty catalog, SHA-256
`7060c267c912e3156b87c646e3bc970eac1ac8bdd964cf0a794b83e6f1250614`.
**Tested source ref:** `agent/task-180-updated` at `b0fd607`, based on updated
base `e545682`, plus the revision-8 Port Authority inventory test changes in
the working tree.

## Requirement-to-delivery map

| Requirement | Test and assertion | Delivery | Result |
|---|---|---|---|
| A blocked orientation read leaves the first-visit card and revisit route usable. | Isolated browser identity; block only `getItem` for the exact orientation-key prefix; assert the recorded key, card, touch-accessible Help link, Help topics, and orientation card on Help. | `artifacts/pipeyard-count/tests/mobile-layout.test.mjs`, helper `assertOrientationStorageFailure`, `orientation-read-blocked`. | Passed in the mobile-layout browser suite. |
| A blocked completion write does not create completion, crash, or hide the card after reload. | Isolated identity; block only `setItem` for the orientation-key prefix; assert key stays unset, no page errors, card and Help link remain after reload. | Same helper, `orientation-write-blocked`. | Passed in the mobile-layout browser suite. |
| Other storage and data behavior remain unchanged. | The interceptor throws only for the orientation key prefix; API requests in the fixture must be GETs. | The orientation tests remain isolated to `mobile-layout.test.mjs`; the authorized mobile CSS adjustment only constrains the signed-in Clerk profile container, and the Port Authority change only records existing package scripts in its reviewed test inventory. The existing schema was applied only to the development database; no schema source, production behavior, or active-workspace storage changed. | Scope respected. |

## Branch alignment

The first five bound attempts used the old `main` checkout at `6980f76`.
That ref did not contain the repair commit `6b26880`; those results are retained
as historical evidence, not evidence for the updated source ref. Per owner
direction, work resumed on `main-repl/main` via `agent/task-180-updated` at
`5e2224d`. That ref contained the repair's personal-settings fixture response
but not this task's orientation-failure cases; only those authorized browser
tests were ported, preserving the updated fixture.

The supported amendment created revision 3 after the owner authorized applying
the already-declared schema to the development database. It retained the
`test-standard-plus` tier, `pnpm run validate:count-entry` workload, and
600,000 ms limit, and added the guarded development-only schema setup and its
data-integrity Regression Guard. The revision guard passed.

While validation was in progress, the owner again directed use of the updated
ref. The latest `main-repl/main` (`e545682`) was merged into the task branch as
`2b2b8f9`; this brought in the completed Clerk test-cleanup work without
changing the task scope or bound tier.

The tested branch includes that latest base. At that stage, its application code
had no fix for the signed-in profile navigation clipped at 390 px; the failure
was an application behavior defect, not a fixture-startup or external-provider error.

The owner authorized a mobile-only sizing correction for the real signed-in
Clerk Account profile, so Profile and Security navigation remain visible and
reachable at 390×844. The complete signed-in browser test is in
`artifacts/pipeyard-count/tests/hosted-clerk-profile.test.mjs`. The revision-8
Port Authority inventory correction remains test-only and does not change any
package command.

## Historical validation (revisions 2–3)

The sixth bound attempt on revision 2 failed in the API group before the UI
tests. The owner then authorized a development-only push of the already-declared
schema; `DATABASE_SCHEMA_PUSH_TARGET=development pnpm --filter @workspace/db run
push` reported that changes were applied. No schema source or production
database was changed.

The tenth bound attempt used revision 3 before the latest base merge.
Maintenance, schema-push target checks, build, and API tests passed. The
orientation tests ran as part of
`mobile pages and overlays fit narrow/short viewports`; the 320×480, 360×480,
and 390×480 cases passed. The overall workload **timed out after 600,230 ms**,
with process-group cleanup confirmed. Other UI failures were:

- `catalog-browser.test.mjs`: the 320 px catalog case failed; the 360 px and
  390 px cases passed.
- `count-entry.test.mjs`: the second-tab dirty-count recovery case failed while
  opening `/sessions`.
- `hosted-auth-layout.test.mjs`: the 320×480 sign-up case failed.
- `hosted-clerk-profile.test.mjs`: the signed-in profile/security case failed
  after its test page/context closed.
- `workspace-switcher.test.mjs`: its two-tab synchronization case timed out
  after 180,000 ms; the test file remained pending until the workload timeout.

The run used `RAYON_NUM_THREADS=1`; this did not prevent the UI failures or
timeout.

The eleventh bound attempt used revision 3 after the base merge, with no
filters or concurrency overrides. Maintenance checks passed 72/72,
schema-push target checks passed 5/5, the workspace build passed, and API tests
passed 87/87. The orientation read- and write-failure cases are inside the
390×480 mobile-layout subtest; that subtest passed. The 320×480 and 360×480
mobile-layout subtests failed, so their parent suite failed. The UI group
reported 86 tests: 69 passed and 15 failed. Failures included:

- Catalog browser checks at 1280 px and 360 px.
- Count-entry browser fixtures that failed while loading the local test page,
  including the dirty-count recovery case.
- The 320×480 `/sign-in` layout case.
- The 320×480 and 360×480 mobile-layout cases; the 390×480 case passed.
- The two-tab Yard synchronization case, where its browser page crashed.

The workload **timed out after 600,246 ms** and confirmed process-group
cleanup. These UI failures are outside the orientation-specific assertions,
but they remain in the assigned workload and cannot be treated as harmless or
pre-existing.

Evidence:
- Attempts 1–5, revision 1, old `main` ref:
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793134773042-561a39d9-f974-407c-827e-5fd6928df5c8.json`
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793153521158-fe9b45b1-50f2-4222-8721-b045dfd9a58b.json`
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793154755557-746d2e54-9cf3-4c1a-9dfd-c33eb628811c.json`
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793157150307-d7ec267e-096e-4550-abdb-70ba361b026b.json`
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793219812874-f578be02-13d5-42a4-bb1c-9b7c5781e2e6.json`
- Attempt 6, revision 2, updated ref:
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793220568439-3a1dd5b4-81d2-44e3-b954-9f9974071e2e.json`
- Attempts 7–9, revision 3, updated ref:
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793221012300-e1fc8793-7457-4d71-90a2-667d6a9a6a7d.json`
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793221157497-321f387c-cde5-48f3-9be6-e050fecd1bc8.json`
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793221315685-1a0b49e3-4a7a-4fc4-9941-f9d906f44317.json`
- Attempt 10, revision 3, updated ref:
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793222004507-39cee69c-ea09-47ae-a72a-5e8b8ebbcdf7.json`
- Attempt 11, revision 3, merged updated ref:
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793222814103-3302d6d8-b59b-47ca-93a8-2980b65aae67.json`

**Historical blocker at revision 3 (superseded):** The orientation read/write cases passed within the
390×480 subtest on the merged updated ref, but
`pnpm run validate:count-entry` still fails: 15 UI tests failed, and the
workload timed out at 600,000 ms. The later authorized amendments and revision-8
pass below supersede this historical status.

## Current validation — revision 8

The latest baseline remained valid and empty, SHA-256
`7060c267c912e3156b87c646e3bc970eac1ac8bdd964cf0a794b83e6f1250614`.

Revision 6 passed the orientation, signed-in profile and mobile-layout cases but
failed the Port Authority reviewed inventory because the root package's existing
`test:db-schema-push` alias was missing. Revision 7 added that alias; its full
bound run then exposed the existing Pipeyard `test:hosted-account-controls`
alias, also missing from the reviewed inventory. Revision 8 includes both
existing aliases in `scripts/port-authority/tests/runtime.test.mjs`; neither
package manifest nor command was changed. The inventory test and its
added/changed-alias rejection fixtures pass.

The failed revision-6 and revision-7 evidence is retained:

- Revision 6:
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793240462094-e2891360-ed88-448d-8afd-fa6414dcdfda.json`
- Revision 7:
  `.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793304437990-1b663e1c-4c0b-45c0-b6d1-2f555e752225.json`

The revision-8 bound run used the unfiltered registered tier:

- **Tier:** `test-standard-plus`
- **Command:** `pnpm run validate:count-entry`
- **Timeout:** 600,000 ms
- **Result:** PASS; 369,164 ms; child-process cleanup confirmed
- **Coverage:** maintenance 72/72; schema-push target tests 5/5; API 87/87;
  all 10 discovered UI suites, 85/85; Port Authority runtime 15/15; supervised
  Port Authority hardening 79/79.
- The orientation read/write failure assertions and the 320×480, 360×480, and
  390×480 mobile layout cases passed. The real signed-in Clerk Profile/Security
  browser test passed on desktop and mobile.

Revision-8 evidence:
`.local/failure-gate/evidence/51aa7e22-dfa4-42a3-95cb-45499ee76993/1793304883793-65d0de68-0e76-498a-8997-8954b1aa7656.json`
