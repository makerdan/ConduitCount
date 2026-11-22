# Unsaved count session exit

- Native task 206; locally admitted as `bd4a5324-7e6e-4a3a-aab0-7f415ada6fc6`,
  revision 1, seal `947589096dd405ee1a8a248a777cffa9dd72a86585f0d50f1e6fb3117e33f193`.
  The plan guard passed before edits. The baseline catalog was empty.
- Governing revisions: Failure Gate
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`
  and Regression Guard
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
  The native draft was unadmitted and named historical revisions; new
  admission used the current pins with unchanged scope and tier. Separate
  read-only verification was not selected.
- The guard runs before routing can dispose the current session. It reuses
  the existing dirty-line definition scoped to that session, without changing
  draft keys, persistence, Yard selection, authorization or arithmetic.

## Requirements and browser regression

The case **dirty-session navigation stays in both areas or discards without
writing counts** in `artifacts/pipeyard-count/tests/count-entry.test.mjs`
uses Chromium, Vite, fixture authentication and intercepted Yard API requests.

| Requirement | Case and detecting assertion |
| --- | --- |
| R1 — Leaving a dirty session requires a decision | All sessions and a same-document Back attempt both open the dialog without changing the session URL. |
| R2 — Staying retains exact input and context | Stay and Escape retain the selected South area, its input `29`, the active Yard and the session URL without writes. Reopening the North area inside the session shows the independent input `17`. |
| R3 — Discarding preserves saved counts and history | Confirm Back without writes. Forward must return to the original entry, where the saved values `9` and `4` are still present in their original areas. Only deliberate area-selection requests are allowed. |
| R4 — Clean sessions navigate normally | After reopening the clean session, All sessions goes straight to the list without opening the dialog. |

The regression targets same-document traversal that emits a cancelable
Navigation API event. Browsers without that support still use the in-app link
and programmatic navigation guard. Cross-document exit, reload and closing the
tab are outside scope. The Chromium fixture does not establish signed-in
behavior in a hosted environment or support across other browser versions.

## Bound run

```sh
id=bd4a5324-7e6e-4a3a-aab0-7f415ada6fc6
TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

The first attempt reached Chromium. The new case timed out before navigation
because the fixture had not selected a catalog item; the case now selects the
item both on initial entry and after history traversal. The first attempt's
evidence is
`.local/failure-gate/evidence/bd4a5324-7e6e-4a3a-aab0-7f415ada6fc6/1795300921586-941a60ca-fda5-4c2f-9e2b-25836c9d75d8.json`.
A filtered diagnostic dispatch is not supported; the retry uses the same
sealed revision and full assigned tier.

`[SELF-CLASSIFIED PRE-EXISTING] custom item is saved explicitly and returns selected in the count session — evidence: the unchanged assertion and custom-item save code at the starting HEAD already disagree. The assertion requires onCreated(created.id) inline in onSuccess, while the starting source calls success(created.id), whose helper invokes onCreated after tracing. The navigation diff changes neither the expected pattern nor that save block.`

That failure is not in the declared baseline catalog and does not turn a
nonzero workload exit into a PASS. Custom-item save processing is excluded
from this task.

**Final bound result: FAIL (exit 1).** The corrected two-area Chromium
regression passed, as did the existing cross-tab Yard draft guard. The
workspace typechecks and builds, all 72 gate maintenance tests, 5 schema
guard tests, and 105 API tests passed. The UI group passed 109 of 110, with
only the pre-existing custom-item assertion failing; the workload stopped
before the Port Authority group. Revision-bound evidence:
`.local/failure-gate/evidence/bd4a5324-7e6e-4a3a-aab0-7f415ada6fc6/1795301254812-b0fbe38d-5149-4527-be40-fd2776df658a.json`.

All four requirements were exercised in the corrected fixture. The tested
source digest is
`7bcb7ad109a792e042132edd84a402a5a135129a693f86a14442f980dc6f3ed8`
(SHA-256 of the `sha256sum` entries for `artifacts/pipeyard-count/src/App.tsx`,
`artifacts/pipeyard-count/src/components/SessionExitGuard.tsx`, and
`artifacts/pipeyard-count/tests/count-entry.test.mjs`, in that order).
