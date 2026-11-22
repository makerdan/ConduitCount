# Photo-based pin suggestions — delivery handoff

- Native task: #309, “Suggest Pins From Photos.” Unified ID `ca4bbe60-331f-4712-bd94-82ef1e20947a`; sealed revision 1, plan SHA-256 `99cbde4cbeb62857fb932440d02314c6fbc649548e255c0d873acf3c93441ccd`.
- Failure Gate `sha256:5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`; Regression Guard `sha256:1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`. Normal guard for behavior, privacy, data integrity, and lifecycle. Separate read-only verification not selected.
- The plan guard passed before implementation. The owner subsequently authorized a test-only repair to the stale custom-item assertion. Sealed revision 2, SHA-256 `24f0c2c2f6b402a91c3592a918fca74d97c5dc2c54b9d4ce49cf65009e35c9f7`, passed the plan guard before the test repair. The photo-pin implementation remained within the original scope. The admitted baseline catalog had no entries. Only `test-standard-plus` (`pnpm run validate:count-entry`, 600 seconds) was dispatched.

## Requirement-to-delivery coverage

| Requirement | Implementation and detecting assertions |
| --- | --- |
| R1 — Optional capture GPS, no gallery fallback to device GPS, no stale handoff | `CountPhotoCapture.tsx` tracks cancellable location reads against the exact file; only the camera opt-in invokes one bounded device reading. `photo-pin-location.ts` reads bounded EXIF blocks from original JPEG, PNG, and WebP inputs. In `count-entry.test.mjs`, the synthetic metadata cases assert exact decoded positions and rejection of bad offsets, values, ranges and cancellation. The phone-width browser case checks no prompt by default, no device lookup for gallery photos, handling of a denied read and a late result after removal, and no suggestion until the existing photo save is verified. |
| R2 — Explicit pin confirmation, correct scope, transparent fallback | `session-yard-map.tsx` and `yard-satellite-board.tsx` render a distinct temporary marker and require material selection and confirmation at its original count location. `session-map.test.mjs` inspects marker positions and write requests: opening, adjusting, choosing material, discard, session switch and completion do not write; confirmation sends only the adjusted point and original scope. It also exercises access denial at confirmation. `pipeyardMap.test.ts` checks satellite POST denials for foreign Yard/material/location, malformed coordinates, completed counts, and revoked membership, without changing the server route. The phone-width browser case opens a suggestion with no satellite source, switches to the uploaded site map, and confirms a manual pin there. |
| R3 — No separate unconfirmed coordinate storage or upload | Coordinates and photo identity only live in component state. The browser test checks photo request bodies for the absence of GPS and map-coordinate fields, and the map test checks the exact confirmed write payload. Existing photo bytes are unchanged and may contain original embedded metadata. Google receives viewport information when the satellite view opens. |
| R4 — Preserve explicit custom-item return-to-count check (revision 2) | The repaired `custom item is saved explicitly and returns selected in the count session` assertion checks that the save callback hands the created ID to the success path, verifies that path uses the ID for `selectItem`, and retains the original assertions covering destination selection. No custom-item production code changes. |

## Validation evidence

```sh
id=ca4bbe60-331f-4712-bd94-82ef1e20947a
TASK_ID="$id" TASK_PLAN_FILE=".local/tasks/$id.md" \
  node scripts/failure-gate/run-tier.mjs "$id" --tier test-standard-plus
```

The first dispatch stopped at the web typecheck because the metadata reader had an implicit no-result exit. The reader now explicitly returns `undefined`; the same tier was dispatched again. No fallback to a different tier or baseline exception was used.

Second dispatch: **FAIL**, exit 1. The build, 72 gate checks, 5 schema-target checks, all 105 API tests and 110 of 111 UI tests passed, including all three photo-pin guard cases above. The required runtime suites after the UI step did not run. Recorded evidence: `.local/failure-gate/evidence/ca4bbe60-331f-4712-bd94-82ef1e20947a/1795300742511-6d24d4ca-54c5-4d0e-941b-38f48935da94.json`. Tested target: the task workspace fork and its development browser/API fixtures, based on `cade194` plus this task's application and test diff.

`[SELF-CLASSIFIED PRE-EXISTING] custom item is saved explicitly and returns selected in the count session — evidence: the unchanged assertion in count-entry.test.mjs expects onSuccess to invoke onCreated directly; base App.tsx already delegates to success(created.id) as of 3ef0f01d.`

The runner has no supported filtered diagnostic route. At the time of this run, neither the failing assertion nor the custom-item save implementation was changed by this task. The failure remained recorded; the owner authorized a test-only repair afterward under revision 2.

Revision 2 final dispatch: **PASS**, exit 0. Workspace typecheck and builds passed, along with 72 gate checks, 5 schema-target checks, 105 API tests, 111 UI tests, 15 runtime checks, and 79 supervised runtime hardening checks. No tests were skipped. R1–R4 passed against the task fork; no production deployment or host lease activation is implied. Recorded evidence: `.local/failure-gate/evidence/ca4bbe60-331f-4712-bd94-82ef1e20947a/1795301374836-7ca74c4d-d049-4987-b402-816c728952c4.json`.

Browser coverage uses programmatic file selection, a synthetic geolocation boundary, and controlled map responses. Native picker and permission prompts on a physical phone and the live Google Maps service were not observed.
