# Catalog bundle details — regression delivery

Native task 282; local plan `1d896e38-3cbc-4219-b1aa-93151cb516d1`, revision
2 (`e5196b9462b9774d333b34201fc415854ad778dc3c3fd736c12d231d6d620f0c`).
Failure Gate contract `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
Regression Guard contract `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
Separate read-only verification was not selected.

Revision 1 passed the local plan guard before edits. Revision 2 records the
same-tier amendment for the required private-to-shared copy: the original
user/vendor/SKU index rejected a copy that preserved both owner and SKU. The
replacement index covers private rows only, while shared rows keep their
existing Yard/vendor/SKU index. Existing private import paths identify the
private index by its predicate. Revision 2 passed the plan guard before the
index change and validation.

The delivered diff adds a nullable catalog quantity, never a stored footage or
tape value. Omitted edits preserve the saved size; explicit null clears it.
Footage is calculated using the current stock length. Counts, count-entry
bundle settings, totals, exports and bulk-import fields were not changed.
The tested product and regression diff on base `ab01cb4` has fingerprint
`f72e1e5242e59defe5d00c1f8761545d340bae91ed84fcdfa6b6dbfeae6b2cfd`
(combined binary diff and hashes of new files under `artifacts` and `lib`).

| Risk | Delivered guard | Assertion |
| --- | --- | --- |
| R1: Invalid or lost quantities, broken legacy edits, or failed Yard copies | `artifacts/api-server/src/routes/pipeyard.test.ts` — “catalog bundle size survives legacy edits and private-to-shared copies and can be cleared” | Real HTTP handlers and PostgreSQL: reject zero, negative, fractional, overflow, string and boolean amounts on create and edit; read back a saved size; preserve it when omitted; accept an unset legacy create; copy with a new ID and unchanged size and length; deduplicate supplied imports in each Yard without overwriting the size; clear the private value without changing the copy. |
| R2: Stale or guessed footage | `artifacts/pipeyard-count/tests/count-entry.test.mjs` — “catalog bundle editor previews, saves, reloads and clears the exact footage”; `artifacts/pipeyard-count/tests/catalog-card.test.mjs` — “catalog cards show exact bundle footage independently from vendor lifts” | Real Vite app in Chromium with a controlled API fixture: invalid input makes no write, quantity and length changes recalculate immediately, save and reload show the value, reopen prepopulates it, and clearing sends null and removes footage. A blank create succeeds. Static card assertions cover 50, 80 and 100 ft for five sticks, keep lift values separate, and do not show footage for unset or missing quantities. |
| R2: Incorrect tape label | `artifacts/pipeyard-count/tests/catalog-card.test.mjs` — “EMT tape reference names exactly the recognized sizes without inferring a bundle” | Check the ten exact size/color pairs for supplied-style SKUs and description-only matches, colored SKU variants, fraction formats and decimals. Reject non-EMT, fittings, unrelated SKU prefixes, unknown sizes, contradictory sizes and ranges. No footage is inferred from a color. |

The bound tier is `test-standard-plus`, running `pnpm run validate:count-entry`:

```sh
id=1d896e38-3cbc-4219-b1aa-93151cb516d1
TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

The database target was disposable PostgreSQL 16 on a private Unix socket.
The guarded, non-forced `@workspace/db` push succeeded both on empty schema
setup and on upgrading a fixture with the previous index, no bundle column,
and an existing 16-ft catalog row. Database metadata confirmed that the old
index was removed, its replacement enforces private uniqueness, and the
existing row retained its stock length and received a null bundle size. The
replacement uses a new index name because Drizzle Kit's push comparison
ignores predicate-only edits. No existing development, shared, or production
database was modified for validation. Chromium exercised the catalog form
through controlled responses; SQL persistence was covered by the API case.
The managed preview served sign-in and its API health endpoint.

The first run failed at two TypeScript diagnostics in the new API test; the
second exposed a comparison of raw JSON date strings to parsed `Date` values
in that test. Both were corrected in the test, not treated as baseline failures.
The third run passed the API and the catalog editor cases, but the card test
reported an unrecognized `1-1/4-inch` description. Fixed parsing of singular
`inch` and made ambiguous lists ending with a fraction explicitly ineligible.
That run was interrupted after the failure was observed so the final source and
verified schema upgrade could be exercised together. The bound runner retains
these attempts in the task evidence directory.

The upgraded-schema run passed the three bundle-specific test cases and
the full API group, but the existing mobile layout suite stopped before
reaching the catalog in all three viewports. There is no supported filtered
retry for this tier.

[SELF-CLASSIFIED PRE-EXISTING] `mobile pages and overlays fit narrow/short viewports` —
the exact `Saved Sessions` locator in the unchanged layout test disagreed with
the starting branch's `Count Sessions` heading, introduced by `4286fdd`.
The failure occurred on `/sessions`, before reaching the changed catalog
editor. Updated the locator to the existing level-one heading without
relaxing its exact-match check or changing app behavior. No baseline
exclusion was added. This finding is based on the starting source and the
observed assertion, not on a retry result.

Before syncing with main: **PASS**, exit 0, 398,700 ms, cleanup confirmed. Workspace
typecheck and builds passed, followed by 370 tests passing (72 gate, 5 schema
guard, 98 API, 101 UI, 15 runtime, 79 package), with zero skipped. Both
requirement rows passed on the delivered application diff; all three mobile
viewports reached and checked the catalog. The database was stopped and
removed. The separate administrator-browser and file-import scope coverage
is not part of the focused bundle scenarios above.

Revision-bound result:
`.local/failure-gate/evidence/1d896e38-3cbc-4219-b1aa-93151cb516d1/1795125710992-96863d9f-1b4a-46d3-8ce4-9a76a79d72a4.json`.

## Integration with main

Preserved main's SKU-first identifiers, conduit schedule, and mobile title
together with the bundle changes. The first rebased run passed typecheck,
build, all 100 API tests, the focused bundle cases and all mobile viewports.
The UI group passed 103 of 104 tests. Its sole failure was the existing
sequential EMT edit test still waiting for bare `EMT34RED`; the current card
on main renders `EMT34RED -CON` (base `1c00b7c`). Updated the existing test to
assert both exact identifiers within their own cards, keeping its save,
rejection, retry, reload and neighbor-isolation assertions.
The rebased product and regression diff has fingerprint
`6417cf155086a56d7a553b0eb77280c47c20ca004e115c642a0d7c420fdf4250`.

Rebased bound run: **PASS**, exit 0, cleanup confirmed. Workspace typecheck
and builds passed, as did all 375 tests (72 gate, 5 schema guard, 100 API,
104 UI, 15 runtime, 79 package) with zero skipped. R1 and R2 both passed.
Evidence: `.local/failure-gate/evidence/1d896e38-3cbc-4219-b1aa-93151cb516d1/1795126544617-551c35ef-dc58-4fe3-89cc-932381f82317.json`.

A second sync (base `a156b10`) preserved the new private photo link test
and independent omission/clearing rules for both ID Notes and Bundle Size.
The bound run passed typecheck, builds, and all 379 tests (72 gate, 5 schema
guard, 103 API, 105 UI, 15 runtime, 79 package), with zero skipped.
Both R1 and R2 passed, as did the ID Notes save/retry case.
Evidence: `.local/failure-gate/evidence/1d896e38-3cbc-4219-b1aa-93151cb516d1/1795127013259-b566f13e-bb66-45e7-bc6e-cc86623c6970.json`.
