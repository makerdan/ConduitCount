# Item Catalog description-first delivery

## Scope and admission

- Native task 276; Unified task `788bda62-fcfa-4cc8-946e-9b8fc8cb0fdb`, revision 1.
  The plan guard passed before edits with seal
  `87aa609c25effbaa33eb5b3ecef4dcb2f788bd5f76ada0899b0dbd08fbfef14f`.
- Unified contract `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
  Regression Guard `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
  The normal guard covers visible layout and keyboard disclosure. There were no
  applicable baselines, scope amendments, or separate read-only verification.
- The change is limited to `catalog-item-card.tsx` and its catalog component and
  browser cases under `artifacts/pipeyard-count/`. The tested target is the
  regular `/catalog` route with read-only local fixtures, not a live yard.
  Grouping, search, sorting, catalog data, and other catalog surfaces are unchanged.

## Requirement-to-delivery map

| Requirement | Delivered coverage |
| --- | --- |
| R1 — The larger title must not hide identifiers or actions, overflow a narrow card, break keyboard disclosure, or make a plain title interactive. | `tests/catalog-card.test.mjs`: `expanded description is not rendered when the item has no details` checks one plain heading first, then vendor/SKU and no disclosure. `description disclosure starts collapsed and keeps its details associated` checks one button heading, vendor/SKU before the hidden list, and a matching `aria-controls` and list `id`. `tests/catalog-browser.test.mjs`: all four viewport cases exercise `assertDescriptionFirst`, checking the exact stored example text and identifiers, bold 1.5× computed font size and inherited title typography, multiline bounds for long plain and expandable titles, no card/page overflow, and Edit/Delete availability. Enter opens and Space closes details, with focus and `aria-expanded` checked alongside visibility. Existing grouping and search checks remain in the same cases. |

## Bound validation

```sh
TASK_ID=788bda62-fcfa-4cc8-946e-9b8fc8cb0fdb \
TASK_PLAN_FILE=.local/tasks/788bda62-fcfa-4cc8-946e-9b8fc8cb0fdb.md \
node scripts/failure-gate/run-tier.mjs 788bda62-fcfa-4cc8-946e-9b8fc8cb0fdb --tier test-standard-plus
```

The first run exited **FAIL**: all four Chromium catalog viewport cases passed,
but the component assertion assumed that the controlled list's `id` came first
among the HTML attributes. The assertion now finds the list after the identifier
row and reads its `id` regardless of attribute order. No failure was ignored or
classified as pre-existing. First run evidence:
`.local/failure-gate/evidence/788bda62-fcfa-4cc8-946e-9b8fc8cb0fdb/1795123213682-17471981-a6db-45f8-aef5-48a6226b7fbb.json`.

The corrected full run exited **PASS** (code 0). All seven catalog component
cases and all four Chromium viewport cases (320, 360, 390, and 1280 px)
passed, satisfying R1. Workspace typecheck/builds passed, along with 72 gate
maintenance, 5 schema-push guard, 95 API, 96 UI, 15 runtime, and 79 supervised
runtime package checks. No browser cases were skipped. The expected denial of
the real host lease was tested as a safety behavior; the run does not claim
that a shared lease was activated. Final evidence:
`.local/failure-gate/evidence/788bda62-fcfa-4cc8-946e-9b8fc8cb0fdb/1795123773663-9fc84613-1f3e-43d7-b09b-f5f9326e94ce.json`.

The corrected task diff for the card and both test files, against
`2d3524d2db2d3ecdf44a82e8ccd194c7d7656f2e`, has SHA-256
`ccbd0e9be4bef00029ee9392d3f676341baa2bcf2fa9a7dc08c7e68ce15b1469`.
The task ledger and runner records remain local to the execution workspace.
