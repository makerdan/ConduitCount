# Catalog browser grouping delivery

## Admission and scope

- Native task: 151; Unified identity: `1b6484a7-0ecf-4290-b669-e4fae51f726e`, revision 1.
- Sealed plan digest: `d331cbaab1fc0b65d408497990f9fe1220e408eae789bddb4babd57603184b29`.
- Unified contract: `97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd`.
- Regression Guard: `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`;
  self-satisfying, pure-test-only. No production behavior, catalog data, dependencies,
  authentication settings, browser installation, certificate settings or tier workload changed.
- First-action preflight inspected the approved native draft, empty valid baseline,
  current workload and absence of an existing local admission. The supported
  `native-draft.mjs admit` route provisioned the identity; `guard-plan.mjs` passed
  before implementation. No amendments or ignored failures.
- Delivered target: `artifacts/pipeyard-count/tests/catalog-browser.test.mjs`
  and this handoff. The real App and CSS are rendered through the existing
  `mobile-entry.tsx` and test-only `mobile-clerk.tsx` boundary.

### Delivery boundary clarification

The first-item supplied-catalog picker search is separately merged work from
native task 148, not part of this task. Its existing commit is `0283b11`
(`Add search to the first-item catalog`), the parent of this task's delivery
commit `96a137f`. `git show --stat 96a137f` contains only the new browser test
and this handoff; it does not modify `src/App.tsx` or `count-entry.test.mjs`.
Those existing production and test changes were preserved, not reverted.
“No production behavior changed” above describes this task's delivered diff,
not an assertion that unrelated merged work never changed production behavior.
The initial completion check attributed those parent-commit changes to this
task; Git history establishes the separate delivery boundary.

## Requirement-to-delivery map

All fixture assertions run inside the case
`signed-in catalog renders and filters product groups without writes or overflow`.

| Label | Expected outcome / planned self-satisfying guard | Actual delivery | Evidence / disposition |
|---|---|---|---|
| R1 | Signed-in `/catalog` renders recognized family headings and fallback | Local fixture identity; accessible named regions and visible level-two headings for EMT, Rigid conduit, IMC, PVC Schedule 40, PVC Schedule 80, PVC conduit, Strut, Other items | Passed at 1280, 320, 360 and 390px |
| R2 | EMT ascends by nominal diameter and same-size variants remain adjacent | Deliberately scrambled API rows; literal expected DOM/card order: EMT12, EMT34, EMT1, EMT1BLUE, EMT114, EMT112, EMT2, EMT212, EMT3, EMT312, EMT4; visible SKU text assertions | Passed at every width; expectations do not use the production comparator |
| R3 | Search retains correct headings/order; no-results and clear work | Case-insensitive, padded expanded-description search retains sorted EMT variants plus Strut; fallback-only search retains Other items; unmatched search removes groups/cards; Clear search empties the input and restores every group/card | Passed at every width |
| R4 | No horizontal overflow or uncaught page errors | Document/body scroll widths compared with viewport in full, filtered, fallback, no-results and cleared states; pageerror listener asserted empty after context closure | Passed at every width |
| R5 | API fixtures cannot write live data | Context routing intercepts all `/api/` requests; non-GET and unknown endpoints fail the suite; only me/items/workspaces reads are allowed; HTTP harness refuses un-intercepted API traffic | Passed at every width; a catalog GET is required, not merely absence of writes |
| R6 | Test is discovered and executed by the registered workload | Existing recursive discovery lists `catalog-browser.test.mjs` among eight UI suites and executes its four viewport cases | New suite passed; full bound-tier outcome recorded below |
| R7 | Live-preview observation is separate and conditional | Opening the running preview at `/catalog` in the available browser displayed the public welcome page with Sign in/Create account, not authenticated catalog groups | Authenticated live rendering **not visually inspected**; no already-authorized signed-in context available, no credentials requested or obtained |

## Validation evidence

Assigned tier: `test-standard-plus`, defined by `docs/validation/tiers.json` as
`pnpm run validate:count-entry`. Supported execution:

```sh
TASK_ID=1b6484a7-0ecf-4290-b669-e4fae51f726e \
TASK_PLAN_FILE=.local/tasks/1b6484a7-0ecf-4290-b669-e4fae51f726e.md \
node scripts/failure-gate/run-tier.mjs 1b6484a7-0ecf-4290-b669-e4fae51f726e --tier test-standard-plus
```

The new catalog browser suite passed all four viewport subtests through this
workload. Full workload result: **PASS**, exit 0; maintenance checks 60/60,
API tests 46/46, UI tests 47/47, and workspace typecheck/builds succeeded.
No failures, skipped tests or retries. Revision-bound runner result:
`.local/failure-gate/evidence/1b6484a7-0ecf-4290-b669-e4fae51f726e/1792787932712-8142cbaf-1764-416f-aaa3-d2c35f1c5450.json`.

Local sealed plan, claim, contract snapshots and runner evidence are under
`.local/failure-gate/`; these are intentionally environment-local, not committed
source or cross-workspace retention. Test cache and browser profile storage are
temporary; contexts, Chromium, Vite and the test-owned ephemeral listener are
closed and cache storage removed. No persistent screenshots are created by the
test. The preview observation does not establish actual Clerk authorization,
live catalog content, or authenticated live visual parity.

Separate read-only verification: **not selected**. Existing downstream tasks
already cover cross-browser signed-in inventory checks (31) and real authenticated
catalog requests (77); no overlapping follow-ups are proposed.
