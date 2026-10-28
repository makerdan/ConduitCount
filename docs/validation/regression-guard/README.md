# Regression Guard — project integration

Native draft proposals follow `../failure-gate/native-drafts.md`: concrete
classification and planned recurrence coverage remain required before display,
but local identity/binding/sealing wait for executor admission. This distinction
does not waive declarations or allow placeholder coverage.

Authority: `.agents/skills/regression-guard/SKILL.md`, with adoption recorded in
`cutover.json`. Use only the canonical source as instructions; no copied skill
definition is introduced here. Sealed declarations carry its SHA-256 revision,
classification and rationale. Preserve historical records and source history.

The current revision is the full normative-package fingerprint
`1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`,
independently selected in `cutover.json`, not a core-only hash or a manifest's
self-assertion. Both normative references are pinned and snapshotted with the core.
New admissions preserve exact package snapshots under
`.local/failure-gate/regression-guard-contracts/`; guards verify them read-only.
The previous single-file revision is explicitly mapped to its unchanged snapshot
in `contracts/`. Its old adoption record is preserved in `history/`.
Unknown historical mappings block only affected work; do not bulk-rewrite seals.
See [package reconciliation](package-reconciliation-handoff.md) for maintenance
scope, recurrence guards, observed acceptance and host limitations.

## Before implementation

The Agent automatically checks actual scope, current plan revision, authorization
and the declaration before editing, including first action after native Start.
There is no verified native pre-dispatch hook. Read-only inspection and plan
preparation may continue, but missing admission/authorization blocks affected
implementation and ordinary workloads. An active native description alone is not
a sealed local amendment.

Review semantic adequacy, not just the checker result:

- Identify each material behavior, security/privacy, data integrity,
  concurrency/lifecycle, performance/reliability or compatibility consequence.
- Mixed work still needs coverage of all material components. Purely additive,
  cosmetic/copy-only, non-material-internal and genuinely deletion-marked scope
  may be excluded; a deletion title is not permission to remove behavior untested.
- A normal guard names a triggering failure, an appropriate test/check **file**
  and case, and an observable assertion. Bare directories, circular descriptions
  such as “tests the fix,” mismatched layers and non-detecting assertions are not
  adequate even if the JSON is structurally valid. Do not require a redundant new
  test when a specific existing case detects the recurrence.
- N/A requires an allowed factual basis, inspected harness/boundary alternatives,
  evidence, residual risk and manual evidence where feasible. Cost, a missing
  buildable fixture and “test later” are not N/A.
- Self-satisfaction is only for entirely test/check work on unchanged behavior.
  A guard implementation that alters admission needs normal coverage.

## Creation and amendment

Use existing `new-plan.mjs` and `amend-plan.mjs` commands with a complete
`--regression-guard '<JSON>'` argument. This material-change example supplies only
that argument; retain the other required task, tier and baseline arguments:

```json
{
  "form": "normal",
  "classification": ["data-integrity"],
  "rationale": "Changes save ordering for existing counts.",
  "risks": [{
    "categories": ["data-integrity"],
    "covers": "An older save response overwrites the latest confirmed count.",
    "testLocation": "src/store/count-save.test.ts — ignores an older response",
    "whatItChecks": "Resolve save B before A; after A finishes, the stored value and saved state remain B."
  }]
}
```

This illustrates declaration syntax, not an assertion that the example test
exists in this repository. Every listed material category must map to a risk.
The normal section is rendered after Validation. Exact content, single section,
metadata, seal and task/tier context are checked by the shared validator.

Other input forms:

| Form | Required fields beyond `form`, `classification`, `rationale` |
| --- | --- |
| `not-applicable` | `naBasis`, `whyNA`, `evidence`, `alternatives`, `residualRisk` |
| `self-satisfying` | `testLocation`, `case`, `assertion`; classification is only `pure-test-only` |
| `excluded` | No additional fields; only wholly excluded classifications |
| `deferred` | Concrete `risks` and `followUp` details; **unsupported by this local declaration format**, which cannot establish committed ownership/approved deferral from strings alone. Deliver coverage or separately authorize a supported route; no native integration requirement for ordinary covered plans. |

N/A bases are `genuine-real-timing-concurrency`, `unmockable-external-service`,
`pure-visual-no-automation`, and `entirely-removed-feature`. Surviving removal
side effects and contracts still need normal coverage.

Provisioning and amendment emit the searchable classification announcement
before publishing. Invalid candidates do not replace an admitted revision.
Changed title/objective/scope/done content requires an explicit guard reassessment.
Unchanged-scope amendments retain the declaration's governing revision unless
explicitly replaced. Unknown historical revision mappings block only their
dependent record. Never add a native numeric reference as a fabricated Unified ID.

## Enforcement and limits

| Route | Actual control |
| --- | --- |
| `new-plan.mjs` / `provisionTask` | Shared input validation before reservation and publication, sealed declaration/revision |
| `amend-plan.mjs` / `amendTask` | Shared candidate validation, explicit scope reassessment, locked revision and old/new history |
| `guard-plan.mjs` / `readSealedTask` | Applicable declaration, exact section/metadata, seal, plan and tier checks; no plan rewriting |
| `run-tier.mjs` / `runTaskTier` | Same local admission checks, then bounded assigned-workload dispatch under the current cooperative policy; no custom host evidence required |
| Executing Agent | Semantic scope/coverage review, first-action and mid-task preflight, delivery handoff |

Editors, arbitrary scripts and Replit platform completion are not intercepted.
Mechanical structure does not prove coverage. The existing maintenance fixture
harness is not native authorization. No follow-up reference supplied in JSON can
enable deferral or dispatch.

Failure Gate keeps the sole task ID, baseline policy, assigned adequate tier and
supported amendment route. No tier/workload is added or weakened by this adoption.
The currently registered typecheck/build tiers do not execute these Node
maintenance tests. A typecheck is not proof of recurrence-test execution; if a
future task's assigned workload cannot cover its guard, report that limitation
and use the approved workload/binding amendment route, not an ad hoc second tier.

## Delivery handoff

At planning, start a requirement map in the task's supported delivery notes or a
project-owned handoff document, **not inside the sealed plan**. Bind it to the
task/plan revision, guard revision, approved scope and delivered target/diff.
Maintain stable local requirement labels; these are not another task ledger.

For each row record recurrence/exception, planned form and case, actual
file/case/assertion or exception evidence, tested target and observed result,
retrievable evidence, and remaining gaps. Include first-action preflight,
authorized amendments and disposition of already-made changes if applicable.
Update the map after repair; do not rewrite requirements to fit an outcome.
N/A is not an automated PASS; deferral is not delivered coverage.

Use the canonical skill's `reference/delivery-handoff.md` for the complete contract.
Separate read-only review is **not selected** unless the owner explicitly selects
it or an identifiable already-approved requirement calls for it. A handoff is not
independent verification and does not require another approval service.

For authorized owner-directed gate maintenance only, the existing
`pnpm run failure-gate:maintenance-check` exercises disposable fixtures; this is
not an ordinary Failure Gate tier PASS or permission to run app workloads.
