# Regression Guard application — delivery handoff

## Context

- Scope: complete the project-local Regression Guard integration with the existing
  Failure Gate provisioner, amendments, validation and cooperative Agent workflow.
  Application business behavior, schemas, authentication, canonical skill sources,
  tier workloads, baseline entries and existing task records are unchanged.
- Authorization: direct owner request to apply Regression Guard. The owner
  confirmed the Remix backup was ready before implementation. This is
  owner-directed gate integration maintenance, not an ordinary admitted workload;
  no Unified task ID, tier assignment or native association was fabricated.
- Governing source: `.agents/skills/regression-guard/SKILL.md`, SHA-256
  `6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.
  Failure Gate source revision:
  `ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b`.
- Preflight: inspected canonical sources, required references, existing adoption
  record, current supported callers, baseline/tier policy and historical limits.
  The merged local-admission repair supplied the cutover and basic declaration
  integration; this delivery completes scope reassessment, exact-section checks,
  read-only validation and operating/handoff instructions on that base.
- Classification: material admission behavior and compatibility changes; **normal
  coverage**, not self-satisfaction merely because gate files and tests change.
- Separate read-only verification: **not selected**, not pending.

## Regression Guard
**Covers:** A changed scope silently reuses inadequate coverage; a mixed or duplicated declaration passes validation; validation reconstructs a missing admitted local plan; unsupported deferral is accepted without genuine host evidence.
**Test location:** `scripts/failure-gate/tests.test.mjs` — strict declarations, scope-changing amendments, explicit restoration, form round trips, existing refusal/integrity cases.
**What it checks:** Invalid candidates throw while the previous sealed bytes remain unchanged; changed scope requires an explicit reassessed declaration; a missing local copy remains absent until the caller explicitly restores the exact durable plan; deferral is refused; valid normal, N/A, self-satisfying and excluded declarations remain usable.

## Requirement-to-delivery map

| Label | Required outcome / planned guard | Actual delivery and detecting evidence | Disposition |
| --- | --- | --- | --- |
| R1 | Scope-based classification, mixed material coverage and valid forms | `regression-guard.mjs` validates classifications, complete risk/category mapping, factual N/A fields and pure-test-only self-satisfaction. Form tests reject mixed excluded/material categories, missing risk coverage, placeholders, unsupported N/A bases and false self-satisfaction. Agent semantic review instructions explicitly cover affected layer and detecting assertions; structure is not proof. | Delivered locally |
| R2 | Shared create/amend/guard checks; no duplicate or mixed section acceptance | `core.mjs` compares the whole guard section with the sealed declaration and requires unique metadata. Strict-section test appends N/A to a normal section, duplicates the section and duplicates metadata; each fails without changing record/plan bytes. Existing CLI/programmatic tests reject missing declarations before reservation. | Delivered locally |
| R3 | Pre-implementation and post-Start reassessment with safe amendments | `replit.md` requires first-action preflight, current authorization/revision, automatic preparation through supported routes, mid-task pause and amendment, and no retrospective authorization. Scope-changing amendment test proves missing explicit reassessment preserves revision 1; a complete normal guard produces revision 2 while retaining the original plan. | Local checks delivered; native hook unavailable |
| R4 | Read-only validation, historical preservation and revision binding | `readSealedTask` no longer reconstructs a missing local plan. Restoration test asserts ENOENT after guard rejection, then explicitly restores identical durable bytes. Existing tests cover unknown/explicit legacy mappings, seal integrity, historical source revisions and old/new amendment metadata. Unchanged declarations retain their recorded guard revision. | Delivered locally; no live historical records changed |
| R5 | Unsupported deferral cannot waive coverage | The validator has no caller-controlled deferral override. A concrete caller-supplied follow-up and approval claim still fail. Genuine committed scope/approval readback remains unavailable. | Safe refusal delivered; deferral capability BLOCKED |
| R6 | Compose with Failure Gate, not another authority or tier | Existing locks, ID reservation, seals, baseline matching, tier bindings, historical plans and host-dispatch refusal remain. Existing maintenance cases exercise wrong-tier denial, stale context/revision, active lock, interrupted reservation and fixture-only state mapping. Policy tests cover all 11 baseline/completion/tier cases. | Delivered locally; native execution BLOCKED |
| R7 | Required handoff, optional separate review, accurate claims | This revision-bound map, `README.md`, `replit.md`, and the updated Failure Gate guide distinguish planned from actual tests, maintenance results from tier PASS, Agent review from machine checks, and optional review from required delivery. | Delivered; separate review not selected |

## Tested implementation

SHA-256 digests of the implementation measured by the final maintenance run:

| File | Digest |
| --- | --- |
| `scripts/failure-gate/core.mjs` | `b8537701af4f07cd0835869c411e3b19452ff96e8d05b1f9c0597bd3a2e3c64d` |
| `scripts/failure-gate/regression-guard.mjs` | `24f41a0914d4f89532e48cff34ade5b76279a86479d382be13887d67b8628651` |
| `scripts/failure-gate/tests.test.mjs` | `51ae252a7e155a30e1f6e3790b06e2b259f5bc37faae333b6316106e0ad0f44e` |

Observed final execution on 2026-10-22:

- `timeout --kill-after=5s 90s pnpm run failure-gate:maintenance-check`:
  exit **0**, **36 passed, 0 failed, 0 skipped**, approximately 3.53 seconds.
- `timeout --kill-after=5s 90s pnpm run failure-gate:test`:
  exit **0**, **11 passed, 0 failed, 0 skipped**, approximately 0.20 seconds.
- `git diff --check`: exit **0**, no whitespace errors.
- Running app preview `/`: landing page renders. No application files or workflow
  settings changed; no workflow restart or authenticated journey test was needed.

Earlier candidate runs failed because a read-only rejection was initially placed
in provisioning rather than validation, then because the restoration test joined
an already absolute fixture path. Both were corrected before the final run;
neither earlier run was reported as passing. No live records were used.

The negative assertions model invalid declarations or missing files in disposable
fixtures and compare preserved bytes. The previous substring-only section check
would accept the appended N/A control; the previous silent amendment carry would
accept the scope-change control; the previous restoration behavior would recreate
the absent local copy. These provide safe recurrence detection without restoring
unsafe behavior on live resources.

## Remaining limits and status

**Local integration delivered; overall native integration remains PARTIAL.**
There is no verified native publication/full-readback/association/authorization
or dispatch interface here. No fake adapter, pasted approval claim, environment
flag or fixture result fills that gap. Consequently native ordinary dispatch and
verified deferrals remain **BLOCKED**. Agent-first preflight is cooperative and
does not intercept arbitrary edits, native Start or platform completion.

Maintenance PASS is not a Failure Gate tier PASS. Existing registered typecheck
and build workloads do not execute the new maintenance tests. Future task guards
need actual assigned-workload coverage or an authorized supported workload/binding
amendment; this application does not silently change those workloads.

No additional reviewer, task, approval registry, skill copy, production change or
archive-wide reconstruction was introduced.
