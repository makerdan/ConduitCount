# Clerk web conformance

## Scope and admission

- Authorized work: existing branded web auth only, plus the user's explicit
  authorization to let the canonical custom skill accept an active-conversation
  ownership confirmation. This changes that custom guidance, not platform
  permissions. No confirmation text or personal account evidence is stored.
- `checkClerkManagementStatus()` returned `managed`; no provisioning or provider
  changes were made.
- Unified identity: `588db5d5-e4c8-4c77-b43c-06df29031b6e`, revision 1,
  sealed plan hash `dbfc5f12447704abc6cbfa1e25f7ceb08595e78f2f21ac558e5be06e9e47e5b3`.
  Native draft admission and `guard-plan.mjs` passed before application edits.
- Canonical Unified package:
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
  Regression Guard package:
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Classification: normal, material accessibility/behavior repair. The custom
  instruction edit is guidance-only. Separate read-only review was not selected.
- Baseline catalog was valid and empty. No failure was ignored or classified as
  pre-existing. The original tier and scope were retained.

## Delivery map

| Requirement | Planned guard | Actual delivery | Evidence / gaps |
| --- | --- | --- | --- |
| R1: existing Clerk auth text becomes too faint against branded surfaces | Rendered contrast on both real public auth routes, retaining reachability checks | `App.tsx` uses foreground `#27333b` as neutral, with explicit hint, error, success and identity-edit treatments; `index.css` styles input placeholders outside CSS layers. `hosted-auth-layout.test.mjs` uses `clerk-rendered-contrast.mjs` to assert at least 4.5:1 for rendered text and placeholders, including password guidance, on sign-in and sign-up. | All 14 route/viewport cases passed in the corrected bound run: 320/360/390 wide × 320/480 high, plus 1280×900 desktop. Real visible labels, subtitles, providers, actions and links are measured, not mocked. |
| Keep existing controls usable | Preserve original hit-testing, clipping, overflow and route-link assertions | Original provider, input, primary-action and opposite-route-link reachability checks remain; desktop was added. | Passed in all 14 cases. |
| Keep the current managed web integration | Reuse hosted profile/token and API authorization suites | `hosted-clerk-profile.test.mjs` retains real account/security controls on both viewports and adds portal redirect, sign-out/home return and real email/password sign-in. Existing official testing-token flow and exact temporary-identity cleanup are retained. Signed-out settings test also asserts protected sessions API HTTP 401. | Real sign-up, email verification, profile/security controls, portal, sign-out, sign-in and cleanup passed. |

The contrast helper composites text color, background color and ancestor group
opacity. An opaque card hides the ancestor decorative grid, so that grid is not
misclassified as the text's effective background. Unmeasurable exposed background
images, filters and blend modes fail explicitly. The provider-owned development
environment badge outside the card is excluded; product text is not excluded.
The rendered-color threshold detects faint text regardless of whether it came
from a neutral variable, an explicit class, or inherited opacity.

## Environment results

| Check | Development managed preview | Production |
| --- | --- | --- |
| Managed workflows and startup | Passed: exact existing web/API workflows restarted; both served requests without Clerk setup errors | Not verified |
| Signed-out landing | Passed: signed-out settings returns to `/` and exposes the public sign-in entry without account controls | Not verified |
| Sign-in/sign-up routes, text and controls | Passed: real public widgets and opposite-route links on phone and desktop | Not verified |
| Email sign-up/sign-in | Passed: official development testing token, email verification, subsequent password sign-in | Not verified |
| OAuth callback routing | Canonical optional-wildcard routes and full base-aware Clerk paths retained by source inspection; real provider OAuth round trip **not verified** | Not verified |
| Signed-in portal and sign-out | Passed: `/` opens `/sessions`; sign-out returns to `/` with no active Clerk user | Not verified |
| Web API session transport | Authenticated sessions GET returned 200 with no explicit Authorization header; an applicable Clerk session cookie exists in the browser. Cookie header on the actual request **not verified** because browser instrumentation did not expose it; the test emits that limitation explicitly. No bearer handling added. | Not verified |
| Protected API rejection | Passed: real signed-out sessions GET returned 401; existing API ownership/admin/member authorization checks passed | Not verified |
| Terminal denial for an unauthorized signed-in user | Existing API denial tests passed; a real hosted unauthorized-user UI journey **not verified** | Not verified |
| Production Clerk proxy | Not applicable to development; canonical proxy/middleware code unchanged | **Not verified**; preview is not production evidence |

No production identities, settings or data were changed. No app roles were
changed, no SDK was upgraded, and no deployment was performed. Private-review
return-link coverage and preview-start automation remain outside this task.

## Bound validation evidence

Invocation:

```sh
TASK_ID=588db5d5-e4c8-4c77-b43c-06df29031b6e \
TASK_PLAN_FILE=.local/tasks/588db5d5-e4c8-4c77-b43c-06df29031b6e.md \
node scripts/failure-gate/run-tier.mjs \
  588db5d5-e4c8-4c77-b43c-06df29031b6e --tier test-standard-plus
```

The registered workload is `pnpm run validate:count-entry`, limited to 600000ms,
as defined in `docs/validation/tiers.json` and
`scripts/failure-gate/count-entry-workload.mjs`.

- Initial run: **FAIL**. New assertions rejected a fully occluded ancestor
  background image and expected a Cookie header that browser instrumentation
  did not expose. Temporary test identity cleanup succeeded. Neither failure
  was dismissed as pre-existing.
- Corrected run: **PASS**, exit 0, on the same revision and bound tier.
  Production build/typecheck passed. The workload reported 72 gate checks,
  11 schema-push checks, 107 API tests, 114 UI tests (including the 14 real auth
  layouts and hosted profile/session flows), 15 runtime tests and 79 canonical
  package tests passing, with no skipped tests. Evidence:
  `.local/failure-gate/evidence/588db5d5-e4c8-4c77-b43c-06df29031b6e/1795715636762-59c9bbfd-40d9-42d0-8f5a-c0f989fba995.json`.
  No isolated or weaker-tier run substitutes for the bound workload.
- Source/capture observations: public sign-up at 390×844 and sign-in at 1280×900
  rendered the existing branded card, logo, localized headings and readable
  fields. These screenshots are supporting observations, not production proof.

The supported gate record and run evidence remain under
`.local/failure-gate/records/588db5d5-e4c8-4c77-b43c-06df29031b6e.json` and
`.local/failure-gate/evidence/588db5d5-e4c8-4c77-b43c-06df29031b6e/`.
They are environment-local, not committed copies of the ledger.
