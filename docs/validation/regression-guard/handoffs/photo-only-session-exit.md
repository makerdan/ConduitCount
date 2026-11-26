# Photo-only session exit protection

## Revision and scope

- Native task: 338.
- Unified identity: `60d1a5ee-45ad-4fe6-9fa4-0433693017bb`, sealed revision 1.
- Plan SHA-256: `086182b0fa1414cfb4f0221a580ac677c4fdc4897f1f4b7def9b49b2ac9a9b2c`.
- Unified contract: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard contract: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Classification: behavior, data-integrity, concurrency-lifecycle.
- Preflight baseline: `docs/validation/failure-baseline.json` was valid and had no entries.
- The sealed plan was not amended.

The session exit guard now includes the existing staged-capture and edited-photo
signals alongside unsaved count lines. The capture component's overlapping exit
listeners were removed so browser unload and app navigation use the shared guard.
Photo upload, saved-set and pin-application behavior were not changed. The existing
capture dirty callback, Yard-change confirmation, and Yard pending-write protection
remain in place. The shared warning now names count, capture, and photo-review edits.

## Requirement-to-delivery map

| Requirement | Delivered guard and observable assertion |
| --- | --- |
| R1 — Photo-only capture work warns on unload and app navigation; canceling preserves the staged file | `artifacts/pipeyard-count/tests/count-entry.test.mjs`, `photo-only session exits warn and keep capture and pin edits without adding photo writes`, stages a real browser file, cancels `beforeunload`, and asserts the file remains with no write. It then cancels the app-exit warning and checks the same file is still staged. |
| R2 — Unapplied pin edits warn and preserve exact values when the user stays; confirmed discard makes no photo write | The same browser case edits a saved pin label and quantity, cancels unload and app-exit warnings, and asserts both exact input values. After confirmed discard it asserts the photo-set write count did not increase. |
| R3 — Clean and completed flows do not add prompts; Yard changes keep their single existing confirmation | The same case exits a clean session without a prompt, confirms a photo-only Yard switch produces exactly one existing native `confirm`, then saves a capture successfully and verifies leaving produces no shared warning, no additional native dialog, and no repeated photo write. |

## Bound validation

```sh
TASK_ID=60d1a5ee-45ad-4fe6-9fa4-0433693017bb \
TASK_PLAN_FILE=.local/tasks/60d1a5ee-45ad-4fe6-9fa4-0433693017bb.md \
node scripts/failure-gate/run-tier.mjs 60d1a5ee-45ad-4fe6-9fa4-0433693017bb --tier test-standard-plus
```

Final revision 1 result: **PASS**, exit 0, cleanup confirmed. Started
`2026-11-26T16:32:53.905Z`, finished `2026-11-26T16:41:32.785Z`
(518651 ms). Gate maintenance: 72 passed; workspace build and typechecks
succeeded; database schema-push checks: 11 passed; API: 107 passed; UI: 115
passed; runtime: 15 passed; Port Authority hardening: 79 passed. No failed,
skipped or cancelled tests.

The first bound attempt was **FAIL**, not a baseline exclusion: the existing
`artifacts/pipeyard-count: web` workflow was stopped, and hosted-auth requests to
the preview failed with `net::ERR_HTTP_RESPONSE_CODE_FAILURE`. The workflow
status was `not_started`. After starting that existing workflow, `/sign-in`
returned HTTP 200 and the complete bound rerun passed, including hosted public
and signed-in Clerk checks. The baseline remained unchanged.

Final run record:
`.local/failure-gate/evidence/60d1a5ee-45ad-4fe6-9fa4-0433693017bb/1795711292631-1991fe3e-47a8-4452-8d63-2f6e4b3d4b41.json`.
Console log:
`/tmp/replit-background-tasks/a1b77219-4f0c-4371-bb26-bcba9531e12a.log`.

## Limits

- Separate read-only verification: not selected.
- The preview screenshot showed the signed-out sign-in screen, not the protected count session. The changed signed-in flow was exercised through the controlled browser fixture; the hosted Clerk checks also passed.
