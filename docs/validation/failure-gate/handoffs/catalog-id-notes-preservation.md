# Yard catalog ID Notes preservation

Native task 286; Unified plan `e0d234af-94aa-44cb-897c-223c206aca06`, revision 1.
Plan guard passed before implementation with sealed digest
`7a9439979a5dd955e7a4222fbb6707d828b8b09f8a68176f5ead2c9d5a4b18ba`.
Unified contract `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
Regression Guard `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
Classification: data integrity. The admitted baseline catalog was empty. No
amendment or separate review was selected.

| Requirement | Delivered guard and evidence |
| --- | --- |
| R1 — Preserve untouched stored ID Notes; keep explicit clearing. | `artifacts/pipeyard-count/tests/count-entry.test.mjs`, “sequential EMT edits preserve untouched ID Notes, reject invalid details, and allow explicit clearing.” The real editor sends a description-only change to a disposable stateful catalog fixture, omits `idNotes`, and reads back the exact custom multiline notes with cap guidance and edge whitespace after a fresh GET on reload. The old payload would include trimmed notes, failing both the request and stored-row expectations. On a second item the test explicitly clears the notes, checks that a rejected PATCH leaves storage unchanged, then verifies that the corrected PATCH saves `null` and the reopened field is empty. The case passed in the bound workload's UI phase. |

`artifacts/pipeyard-count/src/App.tsx` omits ID Notes only when editing an
existing item without changing that field. Create behavior, edited-note
normalization, and request validation for submitted values are unchanged.
No live catalog, cap-update, import, admin, note-display, or count data was changed.

## Bound validation

```sh
id=e0d234af-94aa-44cb-897c-223c206aca06
TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

**PASS**, exit 0: workspace typecheck/build and all 371 checks passed, with no
skips (72 gate, 5 schema guard, 99 API, 101 UI, 15 runtime, and 79 isolated
Port Authority package checks).

Revision-bound evidence:
`.local/failure-gate/evidence/e0d234af-94aa-44cb-897c-223c206aca06/1795126082633-196c215e-6b81-4164-b292-cff4fee39d43.json`.
