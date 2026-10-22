# Follow-up suggestion checkpoints — delivery handoff

## Scope and authorization

Direct owner instruction: use first-action preflight after Start and modify the
follow-up skill so Failure Gate and Regression Guard requirements are satisfied
before tasks are shown. This is owner-directed gate instruction maintenance:
no task identities, seals, baseline records, tier workloads or application files
were changed. Separate read-only verification: **not selected**.

The platform-managed `follow-up-tasks` source was inspected but not edited.
The editable canonical version is `.agents/skills/follow-up-tasks/SKILL.md`.
Project instructions explicitly select it; a library update is offered separately.
A proposal is not proof of library approval or propagation to other projects.

Governing Failure Gate revision:
`ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b`.
Governing Regression Guard revision:
`6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1`.

## Regression Guard
**Covers:** Follow-up instructions display tasks before admission, omit required guard review, weaken the dedicated proposal restrictions or omit rechecking after Start.
**Test location:** `.agents/skills/follow-up-tasks/tests/policy.test.mjs` — publication ordering, dedicated lifecycle restrictions, scope review and Start preflight.
**What it checks:** The skill artifact contains the pre-display admission checkpoint before callback guidance, all required gate stages, batch refusal, the original API/parent/category/one-shot/standalone limits, permitted guard forms and post-Start/handoff instructions.

## Requirement-to-delivery map

| Label | Required outcome | Actual delivery / evidence | Limits |
| --- | --- | --- | --- |
| R1 | Failure Gate before tasks appear | Canonical skill requires baseline inspection, genuine provisioning, one adequate tier, complete sealing and read-only guards before the display-producing API; test checks checkpoint ordering and all admission stages. | Instruction enforcement, not a native hook |
| R2 | Regression Guard before tasks appear | Requires actual scope classification, concrete recurrence/file/assertion, permitted exceptions/exclusions, semantic boundary review, and verified deferral. Tests check these obligations remain present. | Text checks cannot prove an Agent's semantic judgment |
| R3 | Preserve native follow-up semantics | Dedicated API only; up to three, parent/category/duplicates, downstream skip, one-shot and standalone restrictions retained. Complete batch capability checks and exact payload requirements precede the call; uncertain outcomes require readback, not another create. Test checks lifecycle and recovery clauses. | Full publication/readback/association capability is still unavailable; ordinary publication stays blocked |
| R4 | First-action preflight after Start | Canonical skill and `replit.md` require a fresh scope/revision/authorization/baseline/tier/guard check before implementation, with supported amendments and mid-task pause. Test checks the first-action requirement. | Cooperative Agent instruction, not Start interception |
| R5 | Durable scope, honest delivery and no new reviewer | `replit.md` selects the canonical source and retains reconciliation across platform refreshes. Skill requires revision-bound handoff and makes separate review optional. This record supplies the actual delivery map. | Library save is a separate approval; no cross-project propagation claim |

## Validation and tested target

Observed command:
`timeout --kill-after=5s 30s node --test .agents/skills/follow-up-tasks/tests/policy.test.mjs`

Final result: **3 passed, 0 failed, 0 skipped**, exit **0**; approximately
65 milliseconds on 2026-10-22. `git diff --check` also passed.
An initial text-check candidate failed on wrapped whitespace; the assertion was
corrected to allow whitespace and the complete three-case suite then passed.

Tested skill SHA-256:
`38090271008f53b1c4037f547f2cb0da25b77a2b6573992c0301e3783a475202`.
Test file SHA-256:
`1413ba4a8c802bca31e8d63a06a0c1e362e09e1b0bca95d3b58508a751821cf9`.

These are instruction-artifact regression checks, not executable host integration
or evidence that native proposals were submitted. The original platform skill
has no admission checkpoint, so the ordering/stage assertion detects that missing
policy; no unsafe live proposal was made as a negative control.
No current follow-up was submitted and no native task state was changed.
This maintenance result is not a Failure Gate tier PASS.
