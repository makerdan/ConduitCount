# Unsaved count reload warning

- Native task: #320. Local admission `1c7aead3-7c8e-4515-a1fb-8830af4a9d0d`,
  revision 1, seal `f7eca6395f5b664960d3a76c680364080abfc20962188c19ea594cf6ae2454c9`.
  The plan guard passed before code edits. No amendment or baseline exception.
- Failure Gate contract `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`;
  Regression Guard `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
  Classification: behavior, data integrity, and lifecycle. Document replacement
  destroys unsaved line drafts; the existing Yard change already confirms discard.
- Tested snapshot: base `5be6bad5d96a93afb46fc18027c5dbc9f87f1169`, SHA-256
  of `git diff --binary -- artifacts`:
  `40b24b7641ffc587f54c5f85cf80acec2af9368efefd85f7677d175632048224`.
  Target: Chromium through the existing Yard fixture, serving the real count and
  exit-guard UI with fixture API responses. No live Yard data was written.

## Requirement map

All rows point to `artifacts/pipeyard-count/tests/count-entry.test.mjs`:
“dirty count reload warns without adding a second prompt to a Yard switch.”

| Requirement | Delivered assertion | Observed |
|---|---|---|
| R1 — Warn before losing unsaved count edits | Dismiss a real `beforeunload` dialog on reload. Assert quantity `17`, the session URL, and selected Yard A are unchanged. | Chromium passed. |
| R2 — Accepting reload does not save the draft | Accept a second real `beforeunload` dialog and reopen the item. Assert saved quantity `4`, same Yard A, and no extra writes. | Chromium passed. |
| R3 — Do not warn on a clean count or double-prompt on a Yard switch | Reload while clean and assert no new dialog. Edit again, select Yard B through the menu, accept the existing `confirm`, and assert the next document shows Yard B without a `beforeunload` dialog or count write. | Chromium passed. |

## Bound validation

`test-standard-plus` (`pnpm run validate:count-entry`) passed on 2026-11-23
through `scripts/failure-gate/run-tier.mjs` with the task ID and plan above.
The workload exited 0 after builds/typechecking and all required checks,
including all 107 API and 114 UI tests. The new Chromium case and the existing
in-app and cross-tab Yard navigation cases passed in that run. The local
evidence is at `.local/failure-gate/evidence/1c7aead3-7c8e-4515-a1fb-8830af4a9d0d/1795403721772-30c844ce-e386-42c7-a80a-2d7f3cc3ab7f.json`.

Only browsers that honor native `beforeunload` confirmation can show the warning.
Tab close uses the same browser event; acceptance exercised actual reload.
The change does not persist drafts or alter count saves, totals, or Yard selection.
Separate read-only verification: not selected.
