# Native drafts and execution admission

This owner-directed policy change separates a reviewable native proposal from an
admitted execution plan. It does not relax execution or change historical seals.

## Planner path (no ledger writes)

1. Read scope, baseline catalog and actual tier workloads. Record complete scope,
   exclusions, steps, observable outcomes, baseline findings, one intended adequate
   tier with rationale, concrete Regression Guard declaration and relevant files.
2. Label the task `UNADMITTED_NATIVE_DRAFT`. No UUID, seal or binding is asserted.
   Use the host's supported task-file writer for `.local/tasks/<draft-name>.md`;
   do not use shell mkdir, redirection or the writing provisioner in Plan mode.
3. Publish through the documented ordinary proposal tool using title/filePath.
   Follow-ups instead use only the dedicated description/category route, parent
   linkage, maximum three items, one-shot limit and actual payload size limit.
   The complete draft must fit; no pointer-only replacement or truncated guard.
4. Include the executor checklist below. A proposal is not approval or admission.

Optional read-only checking: `node scripts/failure-gate/native-draft.mjs prepare
<candidate.json>`. Candidate JSON uses the existing provisioner fields: title,
objective, scope, done, tier, why, baselineDeclarations, regressionGuard. The
helper prints validated declarations to stdout and never writes files. It is
not required when the Planner can inspect and prepare those declarations through
supported tools. Structural checks do not prove semantic coverage.

## Executor first-action checklist

- Read actual native scope and ordinary authorization; respect cancellation.
- Inspect any explicit existing Unified identity and revision first. Never use a
  native number as a UUID, nor re-provision work with a valid existing admission.
- For unadmitted new or current native drafts, prepare the complete candidate JSON
  through a supported writer in the execution environment, review baseline
  applicability, coverage adequacy and Regression Guard semantics, then run
  `node scripts/failure-gate/native-draft.mjs admit <candidate.json> <native-ref>`.
  This uses the same validation/provisioning path as new-plan, with an exclusive
  native retry claim. Claims are local coordination, not authenticated approval.
- Read the returned sealed plan and run `guard-plan.mjs <uuid>`. Compare all
  authorized work against the seal. A changed scope, baseline ownership, tier or
  workload requires `amend-plan.mjs` with reason and reassessed declarations;
  obtain renewed approval only for genuinely uncovered work.
- Only now may application edits, data mutations or validation start. Use
  TASK_ID/TASK_PLAN_FILE and the assigned run-tier command for workloads. Recheck
  revision after coordination gaps and on resume. The runner rejects invalid,
  wrong-tier and stale plans before its dispatch, but cannot intercept native Start
  or arbitrary editor actions. This checklist is a cooperative boundary.

## Compatibility and interruption

Valid historical admissions keep their exact identity, revision, tier, contract
and history. The immediately previous cooperative execution revision remains
mapped; earlier revisions retain their restrictions and supported amendment path.
No current task is bulk-retrofitted. Unknown historical records block only their
dependent task. Do not regenerate missing history or infer earlier approval.

Same-reference retries return the existing valid first revision without writes.
Concurrent admission cannot allocate a second identity. A partially written claim,
missing reservation ID or reserved-but-unsealed identity blocks retry with a
specific diagnostic. Preserve all bytes and consumed IDs; use owner-directed
task-scoped repair after inspecting the records, not deletion/reallocation. A
fully sealed identity recorded before interruption is reusable. After amendment,
resume the current sealed revision rather than the old candidate. A native task
already provisioned outside this helper must use its known identity, not this
fresh-draft route. No automatic archive scan or cross-environment identity
reconstruction is attempted.

Write-denial stops execution. Resolve storage capability in the execution
environment, inspect any claim/reservation and resume explicitly. It does not
prevent proposing a draft through a supported Planner tool. Never attempt alternate
tools to evade a denied ledger write.

## Host evidence and Catalog ID Notes handoff

Official Replit Plan Mode and Task System documentation confirms that planning
creates reviewable tasks without changing application code/data. The supported
task tool schema exposes markdown task-file publication separately from shell
execution. This Build task cannot reproduce Plan-mode permission enforcement.
Fixtures prove local no-write behavior, not host publication capability.

The current task list was inspected without mutation: no Clear Catalog ID Notes
proposal was present. No dummy tasks, automatic approvals or catalog changes are
needed to exercise local maintenance. Resume that request in the original Planner:
recover its precise authorized scope, inspect affected catalog fields, write the
complete marked draft using the task-file writer, and publish using the ordinary
proposal route. Do not run new-plan just to propose it. On acceptance, execute the
checklist above before any data change. Missing original scope is not permission
to guess which catalog records or environments to clear.

Real Plan-mode publication remains unobserved in this Build-only session; report
that limitation separately from maintenance test results, not as a host PASS.
