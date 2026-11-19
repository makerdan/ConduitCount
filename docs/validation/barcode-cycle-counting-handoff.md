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
