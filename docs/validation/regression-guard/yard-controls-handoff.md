# Unified Yard controls — delivery handoff

**Final validation status: PASS — ready for completion review.** The final
source target passed its full bound workload after the completed-close focus
handoff repair, including six consecutive settings/rename/cancel cycles.
Earlier failures remain documented below; none were ignored or declared
pre-existing based on a retry.

## Authorized target and admission

- Native assignment: Unify Mobile Yard Controls.
- Unified identity: `43307cb9-ec2e-4220-a893-9c4c9c6ef0b1`, revision 1.
- Plan seal: `4500bc564464cf9152dcad1264e2a7a54a10c5fbd6c319710e5beb9e9e324fb5`.
- Gate contract: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard contract: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
- Admission inspected the active approved native draft, the empty valid baseline
  catalog, tier definitions and recursive workload before application edits.
  The first candidate used an unsupported classification spelling; preparation
  rejected it before allocation. Correcting it to `behavior` allowed supported
  admission. The sealed plan was read and `guard-plan.mjs` passed.
- Bound tier remains `test-standard-plus`, with no workload changes, waivers,
  ignored failures, independent reviewer, or new validation tier.
- Separate read-only verification: **not selected**.
- Tested source target: the 15 changed/new application, generated contract, schema
  and test files under `artifacts/` and `lib/`. Sorted relative-path + NUL +
  file-bytes + NUL SHA-256:
  `6e72b7d22c066d0156cc962458e8a6faf6a141cda94e44cb970da502ed10d959`.

Fixed source manifest (independent of later checkpoint/diff boundaries):

```text
artifacts/api-server/src/routes/pipeyard.ts
artifacts/api-server/src/routes/storage.ts
artifacts/api-server/test/pipeyardWorkspaceNames.test.mjs
artifacts/pipeyard-count/index.html
artifacts/pipeyard-count/src/Admin.tsx
artifacts/pipeyard-count/src/App.tsx
artifacts/pipeyard-count/tests/branding.test.mjs
artifacts/pipeyard-count/tests/catalog-browser.test.mjs
artifacts/pipeyard-count/tests/count-entry.test.mjs
artifacts/pipeyard-count/tests/mobile-layout.test.mjs
artifacts/pipeyard-count/tests/workspace-switcher.test.mjs
lib/api-client-react/src/generated/api.ts
lib/api-spec/openapi.yaml
lib/api-zod/src/generated/api.ts
lib/db/src/schema/pipeyard.ts
```

## Support surfaces and deliberate scope limits

| Capability | Discovery / scope |
| --- | --- |
| Responsive browser UI and routing | Present: existing React/Vite `App.tsx`, Wouter routes, body-portal Modal and Radix menu. Reused, not redesigned. |
| Authentication and authorization | Present: Clerk boundary and existing server checks; only new name endpoints and eligible menu actions changed. |
| Persistent data | Present: PostgreSQL/Drizzle; additive personal preference table, existing shared Yard name column. |
| Help/onboarding | Present: existing help topics, search and orientation. Only Yard terminology and inventory/privacy guidance updated; no new help system or feedback provider. |
| Admin analytics | Present: existing protected aggregate report. Only displayed Yard wording changed; internal metric keys, roles, event capture, privacy and report queries unchanged. |
| Runtime safety/outage control | Not selected: no port cleanup, runtime control, outage buttons, production activation or deployment changes. Test listeners remain ephemeral and owned/closed by each fixture. |
| AI support | Not applicable: no AI, new provider or generated inventory estimates requested. |

Help and Admin Analytics scope is limited to the requested product language;
Runtime Safety mode is deliberately unselected. The bound workload checks
rendered help/analytics labels and existing admin denial paths; no new analytics
or help permissions are claimed.

## Requirement-to-delivery map

All declarations are normal coverage, not N/A or deferrals. Tests execute the
changed application, not a model of its menu or standalone validation helpers.
The final target additionally exercises six consecutive settings → rename →
cancel cycles, checking Rename input focus and restored trigger focus each
time. Its shared-list loading/error/retry case asserts the shared active ID,
shared request headers, an unchecked personal option, and an explicitly shared
unresolved label. These are R1/R3/R4 recurrence guards, not separate features.

| Requirement | Delivered boundary and detecting cases | Observed result / gaps |
| --- | --- | --- |
| R1: menu actions must not switch Yard identity or hide management | `artifacts/pipeyard-count/tests/workspace-switcher.test.mjs`: Company Yard/selected radio semantics; settings/create/cancel leave local active ID unchanged; failure retains the old shared ID; creation selects the returned ID; real switch reloads scoped session data; owner settings expose copy, invitations and members; invitation deep link still opens settings without switching, then accepting activates the authenticated response ID. Production switcher accepts only listed choice IDs; action handlers never pass sentinels to switching. | PASS in bound UI stage. Browser auth/API are deterministic fixtures, not live hosted membership. |
| R2: filtered-header clipping, long names, short/scrolled phone reachability | `artifacts/pipeyard-count/tests/mobile-layout.test.mjs`: one header trigger/no old management button; selected state; 320/360/390px widths, 320px short viewport, scrolled page, long names, overflow checks and hit-tested 44px actions; rename save/cancel and settings creation are reachable. Existing Radix dropdown and existing Modal both portal to body. `branding.test.mjs` parses app-authored JSX/prose and visible API error literals, preserving identifiers; rendered help, settings and admin analytics assertions cover Yard terminology. | PASS in bound UI stage. Chromium viewport resizing approximates available keyboard space, not a real mobile keyboard or iOS Safari. |
| R3: permission/account leakage, lost persistence, tenancy/data mutation | `artifacts/api-server/test/pipeyardWorkspaceNames.test.mjs`: actual Express router, Clerk-compatible authenticated request boundary and PostgreSQL uniquely isolated fixture rows. Owner/admin renames are read by a member; member/nonmember/unauthenticated mutations denied; blank, non-string, invalid ID and over-120 names rejected; 120 accepted; authenticated per-user personal preference ignores caller-provided identity. Snapshots assert membership, catalog, session/history and count-line rows unchanged. User-created names containing `workspace` remain exact. | PASS in bound API stage. Tests do not use real Clerk tokens; authorization is enforced by real handlers after the fixture auth boundary. |
| R4: pending, repeated, failed or cancelled mutations falsely change saved name/selection | `workspace-switcher.test.mjs`: cancel sends no mutation; deferred save disables submit/cancel and rejects close/duplicate Enter; failure retains old label, identity and input; retry succeeds and reload retains confirmed name; switching accounts gets that account's saved preference; shared rename retains active ID, seeded session and query cache; member lacks rename, admin has it. Production ref lock supplements mutation pending state. | PASS in bound UI stage. API failures are controlled fixture responses. |

## Implementation and persistence

- `lib/api-spec/openapi.yaml` owns the new personal-name GET/PUT and shared-name
  PATCH contracts; generated React Query hooks and Zod schemas were regenerated.
- `yard_personal_preferences` stores only authenticated user ID and personal
  display name. Absence means Company Yard. Personal inventory still has a null
  workspace ID; no sharing or data copying occurs on rename.
- Shared mutation locks caller membership through its name-only update, requires
  owner/admin membership, and updates the actual shared Yard name. Existing
  60-second list refresh makes other sessions' names fresh.
- Rename patches only name caches, avoiding an inventory-query reset/reload.
  Actual Yard switching retains the established cache clear/reload behavior.
- Development schema push succeeded. The existing post-merge database schema
  push applies the additive preference table in the destination workspace.
- Product-owned terminology changed; routes, headers, response keys, storage
  keys, analytics metric keys and historical/user-entered names were not renamed.

## Execution evidence

Supported invocation (always the same ID, current sealed plan and bound tier):

```sh
TASK_ID=43307cb9-ec2e-4220-a893-9c4c9c6ef0b1 \
TASK_PLAN_FILE=.local/tasks/43307cb9-ec2e-4220-a893-9c4c9c6ef0b1.md \
node scripts/failure-gate/run-tier.mjs 43307cb9-ec2e-4220-a893-9c4c9c6ef0b1 --tier test-standard-plus
```

1. Initial run **FAIL** at typecheck: new `useGetPersonalYardName` query options
   omitted the generated client's required `queryKey`. Fixed with the generated
   key helper. This is a task regression, not a baseline.
2. Complete rerun **FAIL**: API suite 78/78 passed; UI suite 64/67 passed,
   including all three phone widths and public hosted-auth layouts. The new
   switcher suite did not await the final Escape menu-close transition before
   the next case clicked the trigger. Creation timed out opening the menu; the
   following deep-link case consequently saw the previous active ID. Added an
   explicit close wait and made the menu-opening helper check expanded state.
   These are task-owned fixture failures, not pre-existing/flaky baselines.
   No supported isolated retry runner exists, so no ad hoc tier bypass was used.
3. Scope assessment also found that successful invitation acceptance must use
   the authenticated response ID, not a whitelist captured before invalidating
   the old Yard list. Shared activation now handles successful create/join,
   while the menu-choice handler still restricts actual selections. Added
   acceptance/activation to the deep-link browser case. This preserves approved
   R1 behavior and does not change the seal, scope or workload.
4. Complete rerun after these repairs **FAIL**: API 78/78; UI 64/67.
   Create and invitation acceptance passed, but repeat menu opening failed after
   closing dialogs in two other cases. This disproved the earlier assumption
   that waiting only for Escape closure was sufficient. Retained all failed
   evidence and treated the interaction as task-owned, not an ignored flake.
5. Replaced the overlapping modal-menu pointer/focus ownership with a nonmodal
   Radix menu and explicit focus handoff when opening the existing dialog.
   The touch fixture now taps the trigger, and logs DOM expanded/menu/focus/
   pointer state on any future failure rather than silently retrying clicks.
   Rerun **FAIL** at a different assertion: the fixture read `.isDisabled()`
   immediately when its HTTP interception started, before React committed its
   pending render. Later failures were dependent cases encountering that still
   open pending dialog, not evidence of additional menu defects. Added an
   observable disabled-state wait before asserting, without fixed sleeps,
   repeated clicks, weakening assertions or changing mutation behavior.
6. Final complete bound run **PASS**: API **78/78**, UI **67/67**, runtime
   health/caller tests **12/12**, gate maintenance **68/68**, canonical Port
   Authority package **79/79**; builds/typechecks passed. No tests skipped.

### Pre-review passing result (superseded target)

- Identity/revision, seal and governing contracts: as recorded above. Source
  digest for this earlier pass:
  `8bf5b872334730df2ca8492a722cfd6464276f7ec0b389a2907dc048d2c4d0a4`.
- Started `2026-10-25T22:53:00.832Z`, finished `2026-10-25T22:56:30.606Z`.
- Duration `209764 ms`; command `pnpm run validate:count-entry`; exit `0`;
  outcome `PASSED`; completion state `PASS`; cleanup confirmed `true`.
- Evidence:
  `.local/failure-gate/evidence/43307cb9-ec2e-4220-a893-9c4c9c6ef0b1/1792968990598-941fefde-7b29-4521-ba02-ca8c9a46d836.json`.
- Console:
  `/tmp/replit-background-tasks/19280ece-33f4-4c7c-960a-8530501f2335.log`.
  Prior failed evidence remains in the same identity's evidence directory; no
  failure was erased, grandfathered or made a baseline.
- Runtime host observation: API health was healthy; production markers
  deliberately blocked core inventory/lease activation. Package success is
  isolated-fixture evidence, **not** permission for live host activation.
- Remaining coverage limits are those explicitly mapped above: fixture auth
  for signed-in interactions and Chromium, not live hosted-auth membership,
  real phone keyboards or iOS Safari. No current-scope requirements deferred.

### Completion-review correction and earlier failed target

- Completion review rejected the earlier target: while an active shared ID
  remained in request headers, a loading/failed Yard list fell back to the
  personal Company Yard name. It also found a rendered `eyebrow` prop omitted
  from terminology coverage.
- Fixed under the existing authorized R1–R4 scope: an unresolved shared
  selection is explicitly “Shared Yard · loading name…” or “Shared Yard · name
  unavailable”, with a checked, disabled shared entry and an unchecked personal
  entry. Failed lookup preserves the ID, exposes retry and cannot rename.
  Retry restores the actual shared name without changing scope.
- Added the reload/deferred lookup/failure/retry fixture case, checking request
  scope and selected semantics. Replaced the rendered heading with “Yard counts”
  and added `eyebrow` to the authored-copy scan and a rendered assertion.
  Removed the debugging narrative from memory, retaining the focus principle.
- The corrected target's first bound run **FAIL**: API 78/78 and all six focused
  menu cases passed, including the new lookup failure case. The overall UI
  result was 64/68: two failing cases plus their parent tests. The first desktop
  catalog case had no API fixture request before its final assertion (which
  masks the original cause); the first 320px mobile case timed out loading its
  initial page. Later widths passed. No baseline exemption or provenance claim
  was made, no unrelated test or timeout was changed, and the failures remain
  recorded.
- The single unchanged-target full retry also **FAIL**: gate maintenance 68/68,
  API 78/78, UI 66/68 (one failing child case and its parent). The previous
  desktop-catalog and 320px initial-navigation cases passed this time; that is
  evidence of intermittency, not pre-existing provenance. The owner shared-Yard
  rename case timed out locating `button-rename-yard` after closing settings.
  The five other focused menu cases, including the new shared-name
  loading/error/retry case, passed. Runtime package stages were not reached on
  this target. No failure was waived or turned into a baseline.
- Latest result: `FAIL`, exit 1, cleanup confirmed, duration 80209 ms, started
  `2026-10-25T23:01:19.044Z`, finished `2026-10-25T23:02:39.263Z`.
  Evidence:
  `.local/failure-gate/evidence/43307cb9-ec2e-4220-a893-9c4c9c6ef0b1/1792969359254-793c57c9-7c8f-444f-884e-11b1c5b9ea75.json`.
  Console:
  `/tmp/replit-background-tasks/6c32a364-4673-43b3-9363-c5e3c5d2d697.log`.
- Next step: focused touch/focus/menu-state diagnosis of the repeated
  settings-to-rename transition, not another undiagnosed full retry. The
  existing admission, seal, tier and all failure evidence are preserved.

### Owner-approved focused diagnosis and lifecycle repair

- Continued after explicit approval for focused diagnosis, preserving the same
  identity, revision, seal and tier. No isolated/ad hoc workload or alternate
  tier was introduced. Added bounded event/render tracing to the browser
  fixture and repeated the settings/rename/cancel transition six times.
- The diagnostic bound run failed and captured a concrete focus ownership
  defect: at relative browser time 1955, `input-rename-yard` received focus;
  at 1966 the menu was closed but still mounted; at 1967 the input lost focus
  and `menu-yards` regained it while Rename Yard remained open. This is direct
  evidence that merely preventing final trigger-focus restoration did not end
  the menu's focus layer before the new dialog mounted.
- Diagnostic evidence:
  `.local/failure-gate/evidence/43307cb9-ec2e-4220-a893-9c4c9c6ef0b1/1793133861918-c8acee80-0885-4706-aab5-72dde9c0c09b.json`.
  Trace console:
  `/tmp/replit-background-tasks/0a29d204-9420-4e32-b5ad-19d202b5a58d.log`.
- Repair: queue a requested Yard dialog and open it only from the menu's
  completed close/focus-scope teardown event. While handing off, the trigger
  and choices/actions are disabled; no timer guesses or synthetic clicks.
  Yard dialogs take focus only when their own input has not already done so,
  and close returns focus to the Yard trigger without scrolling. Existing
  unrelated Modal uses retain their prior focus behavior.
- Regression strengthening: keep six repeated transitions, assert actual
  Rename input focus and return-trigger focus, and retain bounded diagnostic
  traces on failure. Pending saves and failed requests remain independently
  covered. The full bound run for the source digest above passed all 68 UI
  tests, all 78 API tests, all 68 gate-maintenance tests, all 12 runtime checks
  and all 79 canonical runtime-safety package tests. No skipped cases.

### Final revision-bound result after lifecycle repair

- Identity/revision `43307cb9-ec2e-4220-a893-9c4c9c6ef0b1` / `1`; plan and
  governing contract hashes remain as recorded at the top. No tier, workload
  definition or scope amendment was made.
- Tested source target:
  `6e72b7d22c066d0156cc962458e8a6faf6a141cda94e44cb970da502ed10d959`,
  using the fixed 15-file manifest above. No app/test edits after this pass.
- Command `pnpm run validate:count-entry`; started
  `2026-10-27T20:48:10.178Z`, finished `2026-10-27T20:52:11.908Z`;
  duration `241581 ms`; exit `0`; outcome `PASSED`; completion state `PASS`;
  cleanup confirmed `true`.
- Evidence:
  `.local/failure-gate/evidence/43307cb9-ec2e-4220-a893-9c4c9c6ef0b1/1793134331760-db118e72-776e-4960-9b05-2844aa1a0fd1.json`.
  Console:
  `/tmp/replit-background-tasks/5a7caae9-e2e5-48a6-afe8-c90b0c1c0db3.log`.
- R1–R4 have observed passing boundary coverage on this final target, including
  loading/error identity, persistent/account-scoped naming, authorization,
  data preservation, actual dialog/input/return focus, repeated reentry,
  failure/cancel/pending behavior, and phone reachability.
- Managed workflows remained healthy after restart; the fresh 390×700 public
  screenshot loaded without overflow. It is public-route health evidence only,
  not a claim of signed-in verification. Signed-in tests use the documented
  fixture boundary; live hosted membership, real phone keyboards and iOS
  Safari remain outside these coverage claims. Earlier startup intermittency
  is recorded without claiming pre-existing provenance. No current-scope
  requirement is deferred, no baseline repairs were made, and no deployment or
  host-activation permission is claimed.

Managed web/API workflows restarted and served cleanly. A 390px public landing
page screenshot loaded with the new product copy and no horizontal overflow.
It does not claim to verify the signed-in menu; the browser-backed tests do that.

Follow-up duplication check: existing signed-in Firefox/Safari/Edge smoke work
and shared-Yard member-access regressions were not proposed again. Two distinct
reviewable unadmitted drafts were proposed once: cross-tab Yard/request-scope
consistency, and transactional shared-name history. Both require their own
future approval and first-action admission. Neither defers any R1–R4 requirement.
