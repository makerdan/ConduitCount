# Count-entry validation preparation

## Remove Sessions Pieces Card — delivery

- Approved scope: remove only the Yard-wide overview metric, balance the two
  surviving summary cards and loading placeholders, preserve session statistics.
- Admission: native task 359; local ID
  `21115d69-b23d-4a72-8dc4-8d0b8d5a44a5`, revision 1, sealed plan SHA-256
  `a8cb1e7c7e5748abcc159bdf04456a17c03c3c3c773ef5e7602570e6abb362aa`.
  Pre-implementation plan guard passed. No amendment was needed.
- Applicable contracts: Unified
  `93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`;
  Regression Guard
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
  Classification: normal / behavior; removing the overview card must preserve
  surviving metrics and session-scoped statistics.
- Implementation target: `SessionsPage` in
  `artifacts/pipeyard-count/src/App.tsx`. Removed the overview `Pieces counted`
  metric; both summary branches now use `sm:grid-cols-2` with two children.
  API fields, fetching, retry, saved session lists, creation, counting,
  persistence and the individual session statistics were not changed.
- Bound tier: `test-standard-plus` from `docs/validation/tiers.json`, executing
  `pnpm run validate:count-entry` with a 600000 ms bound. Dispatch:
  `TASK_ID=21115d69-b23d-4a72-8dc4-8d0b8d5a44a5 TASK_PLAN_FILE=.local/tasks/21115d69-b23d-4a72-8dc4-8d0b8d5a44a5.md node scripts/failure-gate/run-tier.mjs 21115d69-b23d-4a72-8dc4-8d0b8d5a44a5 --tier test-standard-plus`.
- Baseline catalog inspected: no entries. No failures ignored.
- Separate independent verification: not selected.
- Proportionality assessment: retain the existing summary request and session
  calculation; this presentation-only removal needs no new data path.

| Label | Expected outcome | Planned guard | Actual delivery and evidence | Disposition |
| --- | --- | --- | --- | --- |
| R1 | No Yard-wide pieces overview card; preserve the session's own Combined pieces through Show stats. | Render nonzero Yard pieces and a distinct session total; assert two loading/loaded cards and session-scoped statistics. | `artifacts/pipeyard-count/tests/count-entry.test.mjs`: `sessions overview keeps two responsive cards while Show stats keeps session-scoped pieces`. Controlled summary response supplies 9876 Yard pieces; saved session supplies 37. Asserts exact surviving labels and values, no Pieces counted, two loading/loaded children, equal widths and stacked/side-by-side geometry at 390/1280 px without horizontal overflow; opens the saved row, verifies stats initially absent, shows Combined pieces = 37 (not 9876), then hides stats. Reintroducing the third card fails exact card/label assertions; deleting, exposing by default or substituting aggregate statistics fails the session assertions. | Delivered and PASS in the full bound tier; no gaps or scope deferrals. |

### Observed validation

The R1 UI case passed in the bound run (5042.850761 ms), including its loading,
mobile/desktop geometry and session-total assertions. The first bound attempt
recorded **FAIL**, exit 1, with 122/124 UI cases passing. Two hosted-auth cases
received HTTP 502 from the stopped API workflow, rather than the expected 401
for anonymous access and 200 for authenticated sessions. Evidence:
`.local/failure-gate/evidence/21115d69-b23d-4a72-8dc4-8d0b8d5a44a5/1795971263932-8bdadf87-cc5a-4f00-86b8-0e93dfacd89b.json`.
No filtered retry route exists. Started the existing managed API workflow;
its health endpoint returned `{"status":"ok"}` and anonymous session access
returned 401. This is observed environment recovery, not a flaky pass used as
proof of pre-existing provenance. No source repair, baseline addition, workload
change or tier switch was made.

The full rerun of the same sealed revision recorded **PASS**, exit 0,
cleanup confirmed, duration 504924 ms. Evidence:
`.local/failure-gate/evidence/21115d69-b23d-4a72-8dc4-8d0b8d5a44a5/1795971784453-534883da-10b5-4bab-add0-4de57d0ec765.json`.
All required checks passed: 87 maintenance cases, workspace typechecks and builds,
12 schema-push guard cases, 112 API cases, 124 UI/library cases, 15 runtime cases,
and 78 supervised Port Authority hardening cases. No cases were skipped. R1 passed
again in 5537.862443 ms. The first failed attempt remains preserved above.
The managed web workflow restarted cleanly.
An unauthenticated preview capture reached the working public
landing page, not the protected Sessions page; the deterministic existing UI
harness exercises the changed signed-in surface without real customer data.

## Outcome and authorization

**Preparation: PASS. Feature implementation: not started by this task.**

Native Task #133 explicitly authorizes this existing-tier workload change, its
supported plan amendment, and separate plan preparation for native Task #78.
No count-entry application code, native task description/identity, historical
draft, old contract snapshot, seal, binding or result was rewritten. No independent
host lifecycle verification was selected or performed. The assigned downstream
Task #78 already owns the remaining feature work and focused regression cases;
no overlapping follow-up task is proposed.

## Active policy

The canonical Unified file and manifest pin agree on
`1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52`.
The production runner's explicit mapping recognizes that revision, with no host
receipt, adapter, opt-in or native identity assignment requirement. Existing
timeout, task context, plan digest, single-flight and result protections remain.
Provisioning retained a byte-identical snapshot of the current contract through
the supported route; existing contract snapshots remain unchanged.

## Registered workload and preparation seal

- Tier: **`test-standard-plus`**, unchanged **600000 ms** total timeout.
- Definition: `package.json#scripts.validate:count-entry`.
- Command: **`pnpm run validate:count-entry`**.
- Steps: gate maintenance checks → `pnpm run build` (full workspace typecheck
  and package builds) → discovered API regressions → discovered UI regressions.
- Coverage/discovery and required suite anchors:
  `scripts/failure-gate/count-entry-workload.mjs`; catalog:
  `docs/validation/tiers.json`. The unavailable `test-heavy` was not selected.
- Preparation local ID: `a979e974-97a5-41d7-b6c3-85deebf4df31`.
- Supported amendment preserved its original build-only revision and created
  revision **2**, SHA-256
  `851e5b0c4ae0e023f8a0c2f0a4584552e6f3f7a1f0a77c0c28bcecd1624ff059`.
- Plan:
  `plans/a979e974-97a5-41d7-b6c3-85deebf4df31-r2.md`;
  record: `records/a979e974-97a5-41d7-b6c3-85deebf4df31.json`.
- Applicable baseline catalog was read successfully before admission and again
  before downstream provisioning: schema version 1, empty entries; `none-known`.

Observed full invocation:

```sh
TASK_ID=a979e974-97a5-41d7-b6c3-85deebf4df31 \
TASK_PLAN_FILE=.local/tasks/a979e974-97a5-41d7-b6c3-85deebf4df31.md \
node scripts/failure-gate/run-tier.mjs \
  a979e974-97a5-41d7-b6c3-85deebf4df31 --tier test-standard-plus
```

Final observed result: **PASS**, exit 0, cleanup confirmed. Evidence:
`evidence/a979e974-97a5-41d7-b6c3-85deebf4df31/1792718356599-91032c29-27cc-46bf-8cd4-b61c5145e7a9.json`.
The retained terminal capture is `/tmp/count-entry-validation.txt` in this
workspace; the durable runner evidence and this assessment are the handoff.

Observed checks: **47 maintenance cases**, workspace typecheck/builds,
**37 API cases in 7 files**, **14 UI/library cases in 4 files**, all passing,
none skipped. Includes existing count arithmetic/snapshot/area totals, private
copy references/photos, supplied catalog counts, SSR catalog cards and imports.
Existing large Vite chunk and PDF standard-font warnings were non-fatal; they
are not ignored failing tests or claims of browser coverage.

Two earlier non-passing runs remain in the preparation record: the first
detected a fixture assertion problem (nested Node test context suppressed the
sentinel runner); the second passed maintenance but stopped on Vite's missing
build configuration. These were repaired and the full assigned workload passed.
No failure was suppressed, baselined, reclassified as pre-existing or erased.

## Regression Guard requirement-to-delivery map

| Requirement | Delivered guard | Assertion and observation |
| --- | --- | --- |
| Discover future count regressions | `count-entry-workload.test.mjs`: recursive discovery | Nested new API/UI sentinel suites discovered and invoked, build and both test commands observed; PASS |
| Never pass with absent suites | Same file: missing anchor, empty root, absent root | Unmodified production runner returns nonzero for each disposable negative control; PASS |
| Never pass with failing API/UI suites | Same file: separate failing future API and UI sentinels | Each intentionally failing sentinel runs, CLI is nonzero, record and durable evidence say FAIL; PASS |
| Preserve gate protections | Existing `tests.test.mjs` maintenance cases | Wrong tier/context, stale revision, active amendment/duplicate run, timeout, cleanup and interruption assertions pass |

The declaration is normal form, behavior/compatibility: this changes validation
execution rather than merely adding test files. Fixture sentinels use disposable
projects and a fake package manager/build, never live app mutation. Their results
are negative-control maintenance evidence only, not a count-feature tier PASS.
The live preparation runner PASS is the separate invocation above.

## Separate local plan for Task #78

- Local provisioned ID: **`da7de3e7-ddd6-470f-97b5-c508e17615a8`**.
- Durable plan: `plans/da7de3e7-ddd6-470f-97b5-c508e17615a8.md`.
- Record: `records/da7de3e7-ddd6-470f-97b5-c508e17615a8.json`.
- Revision **1**, SHA-256
  `8ee942feb21830f20c6be75dd4bb1824add0c3cc5a453f05d7e156c06bd3c4ec`.
- Tier: **`test-standard-plus`**, expanded workload above; `none-known` baseline.
- Full original feature specification, scope, steps and file references are
  preserved inside the new plan, excluding the obsolete draft-only validation
  instructions. `.local/tasks/simplify-item-count-entry.md` is untouched.
- Regression Guard: normal, behavior/compatibility/data-integrity/security-privacy/
  concurrency-lifecycle. Planned cases map picker/defaults/bundles/location
  behavior; damaged-inclusive arithmetic, snapshots, persistence/copies/exports;
  and protected uploads, failure/retry, draft identity and preview cleanup.
- Supported provisioner succeeded; read-only guard **PASS**. This record has
  **no validation runs** and is not assigned to native Task #78.

### Resume under ordinary native Task #78 authorization

First recheck current scope, ordinary authorization, baseline, workload and seal:

```sh
node scripts/failure-gate/guard-plan.mjs da7de3e7-ddd6-470f-97b5-c508e17615a8
```

The local copy is
`.local/tasks/da7de3e7-ddd6-470f-97b5-c508e17615a8.md`. If absent in another
checkout, explicitly restore it byte-for-byte from its exact durable plan; guards
do not regenerate it. Never use native `78` as the local runner ID.

After implementation and delivery of its declared focused regressions, run:

```sh
TASK_ID=da7de3e7-ddd6-470f-97b5-c508e17615a8 \
TASK_PLAN_FILE=.local/tasks/da7de3e7-ddd6-470f-97b5-c508e17615a8.md \
node scripts/failure-gate/run-tier.mjs \
  da7de3e7-ddd6-470f-97b5-c508e17615a8 --tier test-standard-plus
```

**Remaining gaps belong to Task #78:** all requested count-entry features and
their new focused tests. Planned `count-entry.test.mjs`, `count-entry.test.ts`
and `count-entry-upload.test.ts` cases do not exist yet. The workload will
discover them in the declared roots; merely retaining old anchors is not delivery.
The executor must establish semantic coverage, including upload content and
authorization, not just suite discovery. No live sign-in, browser/mobile journey,
cross-browser spinner behavior or new attachment storage flow was validated here.
Assess those required interactions under the supported bounded route and amend
coverage explicitly if needed. A local guard PASS is readiness, not feature
approval, test success or completion of the native task.
