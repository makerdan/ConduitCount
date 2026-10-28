# Full-contract integration reconciliation

## Context

- Owner authorized reconciling existing enforcement with the supplied skill packages
  in the active conversation on 2026-10-27.
- This is owner-directed gate maintenance, outside ordinary task admission. No live
  task identity is minted and no ordinary task-tier PASS is claimed.
- Scope: project contract pins, package loading/snapshots, local runner revision
  compatibility, maintenance fixtures and project instructions. Application code,
  workload definitions, baseline contents and existing ledger records are unchanged.
- Failure Gate selected revision:
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard selected revision:
  `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
- Classification: compatibility, data integrity and lifecycle. These changes alter
  admission, so their own regression tests are normal coverage, not self-satisfaction.
- Separate verification: not selected.

## Requirement map

| Label | Recurrence / expected outcome | Guard and detecting assertion | Delivery |
| --- | --- | --- | --- |
| R1 | Supplied modular manifests must load without weakening adoption checks | `scripts/failure-gate/tests.test.mjs`: “modular admission preserves exact core and references for both contracts”; assert both independently pinned revisions and every exact source byte in immutable snapshots | Shared package reader in `contracts.mjs`; provisioner and amendment snapshot both contracts |
| R2 | Reference-only edits or a self-updated manifest must not authorize changed rules | “reference-only drift and self-updated package manifests cannot replace project adoption”; exercise all four references, reject preparation, amendment, exported dispatch and CLI, preserve record/core bytes and leave workload sentinel absent | Independent project pin plus exact path-set, size, role, file hash and composite hash checks |
| R3 | Missing references or corrupt preserved contracts must not dispatch workloads | “missing normative reference and corrupt task snapshots block before execution without mutation”; remove a reference/corrupt each snapshot and assert rejection, unchanged record and absent sentinel | Read-only checks before local dispatch; no fallback to current text |
| R4 | Prospective adoption must not silently rewrite historical bindings or evidence | “prospective modular cutover leaves historical guard and gate seals unchanged”; construct old single-file fixture, restore modular pins, preserve old record bytes, run supported old workload, explicitly amend and assert exact pre-amendment history | Old snapshots, cutover and compatibility mappings preserved; no live task migrations |
| R5 | Storage migration must still verify exact origins after full-package identity differs from serialized-byte hash | Existing legacy migration, prior task-history proof, source drift and production local-only tests | Byte hashes remain archive provenance; full-contract hash validates modular identity separately |

## Validation and activation

Observed maintenance acceptance in the main workspace:

- `node --test scripts/failure-gate/*.test.mjs .agents/scripts/failure-gate-policy.test.mjs .agents/skills/follow-up-tasks/tests/policy.test.mjs`
  completed in 68.3 seconds: 95 of 96 passed. All 84 gate/workload/follow-up
  cases passed; one project policy text assertion still expected an older
  approval sentence. This was a failed check, not an ignored baseline.
- Updated that assertion to the supplied contract's actual “Ordinary applicable
  task approval authorizes” text; no contract or enforcement was weakened.
  `node --test .agents/scripts/failure-gate-policy.test.mjs` then passed all
  12 checks in 0.3 seconds. No gate/runtime implementation changed after the
  successful 84-case portion, so that evidence remains applicable.
- Effective final evidence: 84 gate/workload/follow-up cases and 12 project
  policy cases passed, zero skipped/cancelled. `git diff --check` passed.
- Earlier maintenance failures were repaired, not classified as pre-existing:
  case-sensitive manifest ordering, distinguishing serialized provenance hashes
  from contract identity, the fixture package-manager schema-check command,
  and capturing the post-run record before comparing amendment history.
- Fixture workload PASS is not an ordinary application task PASS. This acceptance
  enables the current local CLI/exported routes; it is not host restart or
  isolated-worker propagation evidence. No native task status was changed.

Local CLI and exported runner enforce package integrity, seal/context agreement,
registered tier, revision compatibility, locking and bounded dispatch. Scope and
semantic recurrence adequacy remain the accountable Agent's responsibility.
First-action preflight and pre-display complete follow-up declarations are
cooperative instructions, not native Start or editor interception.

## Non-publishing follow-up walkthrough

- Selected `.agents/skills/follow-up-tasks/SKILL.md` and its installation reference,
  as explicitly required by `replit.md`; runtime-managed `.local` copies are untouched.
- Unified and Regression Guard are independently adopted by the project pins above.
- A complete `UNADMITTED_NATIVE_DRAFT` has scope, inspected baseline, one intended
  adequate tier and applicable guard before display. It has no claimed local ID,
  binding or seal. The writable executor admits it before implementation.
- Preserve dedicated route, parent/category, duplicate avoidance and actual limits.
  Never repeat uncertain one-shot publication; reconcile per item. Standalone
  publication requires an actual offer.
- No publication/creation/retraction callback was invoked as a test. Callback
  behavior and future Agent compliance are not established by this walkthrough.

## Boundaries

Fresh-process CLI admission/guard/dispatch is exercised in disposable fixture roots.
No live host restart, restore, isolated-worker synchronization or native task-state
change is performed or claimed. A main-workspace repair does not update an already
running worker automatically. Historical unknowns remain record-scoped blockers.
No arbitrary task approval or custom native-host admission mechanism is introduced.
