# Session-specific Yard maps — delivery handoff

- Native task: #254, “Add Session-Specific Yard Map Sources.” Unified ID `4c1c237b-a0f0-4ad1-afd3-cabc3ca4de22`; sealed revision 2, plan SHA-256 `fa0694afa85873a6253474e52247955ecea16408fec2ff078bd471319a263e2a`.
- Governing Failure Gate `sha256:5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`; Regression Guard `sha256:1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Revision 2 adds the requested one-shot device-location centering for Google satellite; it does not add tracking or automatic pins. Scope classification: behavior, security/privacy, data integrity and compatibility.
- Baseline catalog was valid and empty at admission. Bound workload `test-standard-plus` (`pnpm run validate:count-entry`), dispatched through `scripts/failure-gate/run-tier.mjs` with the local task ID and plan context.

## Requirement-to-delivery coverage

| Requirement | Implementation and detecting evidence |
| --- | --- |
| Protected source configuration and read access | `pipeyardMap.ts`, `objectStorage.ts`, `yard-map-settings.tsx`, and generated API contracts. `pipeyardMap.test.ts` exercises the real Express API and development PostgreSQL, with the object store boundary controlled. It rejects an outsider, another Yard, a shared Yard member changing settings, an owner consuming a manager’s grant, missing staging bytes, a replayed grant, and revoked membership; authorized image reads return exact bytes with a private no-store header. |
| Source/session isolation and historical retention | `yard-map.ts` and `pipeyardMap.ts`. The API test creates distinct image and satellite pins for two sessions, verifies exact coordinate and ID readback in each view, rejects foreign material/location/session/source/Yard and invalid coordinate forms, verifies movement/deletion, denies all writes to a completed session, and retains the earlier image after replacement. |
| Phone and desktop interaction | `session-yard-map.tsx`, `yard-satellite-board.tsx`, and `session-map.test.mjs`. The controlled browser test adds, moves, and removes pins at phone and desktop widths and switches both sessions and sources. It inspects rendered marker labels and exact persisted coordinates and exercises completed-session UI. |
| One-time device location | `google-yard-map.ts` and the browser test. The provider boundary records pan calls; the test checks no location request before a click, panning without a pin write on success, permission denial, and ignored late results after source switch. |
| Provider attribution and isolation | The Google Maps JavaScript API renders attribution, navigation, and imagery directly; the app never captures or caches that imagery. `docs/yard-maps.md` covers configuration, billing and origin restrictions; public terms and privacy routes render in the development preview. |

## Validation evidence

- Guarded before app edits; prepared and guarded the revised GPS scope before implementation.
- Early bound runs found new type errors, two stray no-op expressions already present in the base `App.tsx`, and a numbered-area API contract fixture that lacked the new `mapPins` field. The type errors, no-op expressions and fixture were corrected; no failures were waived.
- The next run passed all API tests but exposed a malformed synthetic browser document and an unhandled mock map request in the existing Yard settings test. Both fixtures were corrected; no product checks were skipped.
- Final bound run: **PASS**, exit 0, cleanup confirmed. Evidence: `.local/failure-gate/evidence/4c1c237b-a0f0-4ad1-afd3-cabc3ca4de22/1795112310661-0dff5760-2b19-48e1-a77e-d3ddf3450743.json`. Workspace typecheck and builds, 72 gate checks, 5 schema-guard tests, 93 API tests, 95 browser/UI tests, 15 runtime tests, and 79 supervised hardening tests passed. No tests were skipped. This does not establish live host lease activation.
- The additive map schema was applied through the guarded development schema command after matching the app and tool development targets. The development preview returned HTTP 200 for Maps terms and HTTP 401 for an anonymous map configuration read.

## Remaining operational limits

No live Google Maps browser key was available, so provider credentials, attribution and real phone GPS were not checked against Google's service. Uploaded-image storage was exercised at a controlled storage boundary; it does not establish live object-bucket configuration. The app enforces a 10 MB approved-image limit; the existing object-storage signer cannot bound ingress bytes before approval. Short-lived, owner/manager-scoped grants and rate limits reduce exposure; the staged-object lifecycle remains an operational follow-on. No production change or independent review was requested.
