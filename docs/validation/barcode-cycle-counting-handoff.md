# Barcode cycle counting delivery

## Scope and admission

The approved scope is reusable shelves, explicitly internal item/shelf labels,
two-scan selection, existing count persistence and regression coverage. No
manufacturer UPC/GTIN mapping, vendor integration, quantity inference or printer
configuration was added.

Local plan `ecebbce6-286e-46d1-a9db-a633b4d193e5`, revision 1, is associated with
native task 257. Its sealed plan hash is
`f30dba49f4369e8f6a5ce9814c073d53f5edd172af5dd16cfb3d758970daceba`.
Pre-implementation admission and the read-only plan guard passed. Governing
Failure Gate contract is `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
Regression Guard is `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
Normal guard classification: data integrity, privacy/security and compatibility.
No baseline failures were declared; no scope or tier amendment was needed.
Separate read-only verification was not selected.

## Storage and access decisions

- Internal CODE128 payloads identify app records, not vendor SKU strings or
  manufacturer identifiers. Item and shelf prefixes are distinct.
- Shelves belong to the existing private-user or workspace scope. A session
  shelf is an ordinary area-kind location with a persistent shelf reference and
  a unique session/shelf pair. The server serializes selection using the existing
  session row lock; concurrent scans reuse the same location.
- Quantity saves use the existing location/item key and stock-length snapshots.
  Legacy primary rows remain virtual; shelf scans do not materialize or duplicate
  them. Area editing preserves shelf locations separately.
- Retirement does not erase history. It denies fresh scans and subsequent
  quantity saves from already-open shelf forms. Shelf retirement and shelf saves
  lock the same shelf row.
- Existing private-to-workspace copying preserves session location names/counts
  as detached locations; it does not reuse private shelf identities in a shared
  Yard.
- Label images are generated SVG downloads; the HTML batch sheet embeds every
  SVG and needs no hosted file storage. It is also available through a print
  window. Long human labels wrap; full-page-width bars retain useful module size.

## Requirement-to-delivery map

| Label | Expected outcome / guard | Actual delivery | Result / remaining limits |
| --- | --- | --- | --- |
| R1 | Stable scoped shelf creation, rename and retirement | `pipeyard.test.ts`: barcode cycle counts test creates private/shared shelves, keeps barcode on rename, rejects out-of-scope changes, checks unauthenticated/member denial | PASS |
| R2 | Distinct, readable internal labels | `pipeyard.test.ts`: internal barcode round-trip/malformed-code case; `count-entry.test.mjs`: downloadable SVG text, CODE128 bars, escaped vendor text, self-contained batch sheet, print membership and wide-glyph text measurement | PASS; physical printer/handheld hardware not exercised |
| R3 | SKU first then shelf; recover with no wrong write | `count-entry.test.mjs`: browser-backed two-scan test rejects shelf-first, repeated SKU, unknown/foreign and stale-catalog codes; reset/cancel; unsupported-camera fallback | PASS; native camera hardware not exercised |
| R4 | Exact item/shelf persistence across reload | Both suites: count 7 then 11 on separate shelves, revise first to 9, reload exact quantities; API also preserves historical primary quantity and footage snapshot | PASS |
| R5 | Cross-Yard and retired scan/save denial | API real PostgreSQL/Express test: foreign/private codes, selected Yard mismatches, another Yard item on a location save, retirement after scan and completed-session denial | PASS |
| R6 | Manual count/area compatibility | API test adds a manual area after shelf counts; existing full API and UI suites remain included unchanged | PASS |

## Validation

Assigned tier is **test-standard-plus**, registered workload
`pnpm run validate:count-entry` (600000 ms).

```sh
TASK_ID=ecebbce6-286e-46d1-a9db-a633b4d193e5 \
TASK_PLAN_FILE=.local/tasks/ecebbce6-286e-46d1-a9db-a633b4d193e5.md \
node scripts/failure-gate/run-tier.mjs ecebbce6-286e-46d1-a9db-a633b4d193e5 \
  --tier test-standard-plus
```

Initial run failed on types in the new API test's JSON response helper. The next
run passed typecheck/build and failed on a new fixture SQL parameter used as both
UUID and text. Both were implementation-test defects, not pre-existing failures;
neither was ignored. Corrected without weakening assertions or tier workload.
Final bound run **PASS**, exit 0, completed 2026-11-19 at 01:59:52 UTC in
405209 ms, with cleanup confirmed. All 347 tests across the six reported groups
passed; zero failures, cancellations or skips. Full workspace typecheck and
production builds also passed. Existing non-fatal build warnings about source
maps, CSS generation and bundle size remain warnings, not ignored test failures.

Revision-bound runner record:
`.local/failure-gate/evidence/ecebbce6-286e-46d1-a9db-a633b4d193e5/`
(the JSON record with `startedAt: 2026-11-19T01:53:07.035Z`).
Full retained output is `barcode-final.log` in that directory. These records are
environment-local and not committed. The tested implementation is the completed
working tree's barcode source, generated API contracts, schema and tests; only
this handoff was finalized after the passing run.

The subsequent run passed all new API and browser tests but found a pre-existing
source-structure assertion that expects the supplied-item button directly inside
its in-progress condition. The new action grouping was adjusted to retain that
existing structure without weakening the check. Label wrapping was tightened for
maximum-width SKU glyphs, with a browser canvas measurement assertion, and label
tools cannot open before the active catalog loads successfully.

The development database was identified using the managed development SQL
connection and the API's actual pool: both reported the same database/server and
existing locations table. The guarded, non-forced development schema push applied
the additive shelf table/reference/index. No production database was changed.
Both managed workflows started cleanly; the public preview renders normally.

## On-device camera fallback (task 258)

The scanner prefers the browser's native CODE128 reader. If native support
is missing, it lazy-loads the ZXing-C++ reader (`zxing-wasm`) and its Vite-served
WASM asset. Video pixels stay in local video, canvas and WASM memory; the
existing Yard resolver receives only decoded text. No auth or API contracts
changed. A committed Yard switch invalidates the scanner before navigation,
without treating a proposed or declined switch as an accepted one.

Local admission: `0c92da94-9bbe-4364-93ed-59a9f9ea846c`, revision 1, same
governing contract revisions listed above. The plan guard passed before edits.
Normal Regression Guard classification: data integrity, security/privacy and
concurrency/lifecycle. No ignored baseline was declared, no tier amendment was
needed, and separate verification was not selected.

| Requirement | Delivered guard in `artifacts/pipeyard-count/tests/count-entry.test.mjs` |
| --- | --- |
| Fallback works without native CODE128 and preserves ordered selection | The real browser reader scans deterministic CODE128 pixels for the app's exact label payloads from a canvas-backed video stream. It resolves the exact SKU without `BarcodeDetector`, resolves the exact shelf when native reports only QR support, and selects the correct shelf without a quantity save. |
| Preserve native scanning and local-only camera frames | A native CODE128 fixture verifies native selection; the fallback test observes a same-origin WASM GET and exact code-only, Yard-scoped lookup bodies. |
| Ignore late results and release capture | Cancel, dialog unmount and a Yard switch each interrupt an in-flight shelf decode. Tracks end, the preview detaches, and the old frame causes no lookup, shelf selection or quantity write. The Yard assertion observes cleanup synchronously before navigation. |
| Recover from denied permission | A rejected camera request displays the denial message; Enter-based entry resolves the SKU without opening a stream. |

Bound validation is `test-standard-plus` (`pnpm run validate:count-entry`,
600000 ms), dispatched through `run-tier.mjs` with the admitted task ID and plan.
The initial run stopped at three TypeScript diagnostics for two no-op expressions
already present in the starting revision's `App.tsx`. The names were already
imported, so only those expressions were removed; no check was suppressed.
The next run built successfully but stopped in the existing photo-set and
item-deletion API tests. A read-only check of the default test database
confirmed `yard_count_photo_sets` was absent while `yard_count_locations` was
present. Both tests then passed on a disposable, private-socket PostgreSQL
instance initialized with the current schema. No shared schema was changed.
Two early isolated runs were stopped after a camera-fixture failure: the first
timed out waiting for a decode from a scaled SVG frame, and the second timed out
with a held navigation. The final fixture supplies exact integer-width CODE128
bars and records immediate cleanup without delaying page navigation.

Final bound run: **PASS**, exit 0, cleanup confirmed, `514834 ms`. Workspace
typecheck and production builds passed, followed by 357 passing tests across
the six test groups (zero failed or skipped). The disposable PostgreSQL
instance was stopped and removed after the run. The tested application and
fixture source are the delivered working tree; only this handoff was finalized
after validation. Revision-bound evidence:
`.local/failure-gate/evidence/0c92da94-9bbe-4364-93ed-59a9f9ea846c/1795112119246-b7f5594b-fe0c-40c7-9e6e-a4b0f0e42ef9.json`.

Controlled browser frames do not measure real-phone camera quality or printed
label performance.
