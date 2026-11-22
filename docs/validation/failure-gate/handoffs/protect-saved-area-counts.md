# Protect saved area counts

## Context

- Native task #306; Unified identity `60235836-b3bf-48e6-afb8-6ca43b8e388b`, plan revision 2.
- Plan digest: `e755c9f07a8fb12030a2e7d76a0fa4263d1d74a250e636e15b74a57395917918`.
- After rebasing onto main, revision 3 (`4492320e303ecc541dff569da97573ca537b900beb11c8d5639f239d3ccf3a7e`) refreshed the binding to the updated schema-push guard coverage without changing scope or tier.
- Final revision 4 (`34d2327ad23582f50b9894ddfb06272ea207c6d91aff596a7981226798ee0b13`) includes the owner-approved script inventory repair.
- Failure Gate revision: `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`.
- Regression Guard revision: `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`. Self-satisfying: both changes are test-only. Separate verification was not selected.
- Original scope: authenticated PostgreSQL area-count regression coverage. The owner approved including the stale custom-item UI assertion after it blocked the tier. No production behavior changed and no baseline failures were ignored.

## Requirement map

| Requirement | Delivered case and assertion | Result |
|---|---|---|
| Rename, reorder, and insert areas without moving saved counts. | `artifacts/api-server/src/routes/pipeyard.test.ts`, “authenticated workspace area counts persist, reload, aggregate, and retain export values”: a fresh read checks labels and order, original location IDs, per-line quantities and stock-length snapshots, Primary last, 107 pieces and 1,850 feet, and ordered export rows derived from the returned state. This case does not download a file. | Passed |
| Prevent edits by nonmembers and after completion. | Same API case: the nonmember gets 404 and the member's completed-session edit gets 409. Fresh authorized reads after each rejection show unchanged route and count data. | Passed |
| Require explicit custom-item creation and return with that item selected. | `artifacts/pipeyard-count/tests/count-entry.test.mjs`, “explicit custom-item save returns to the count with the created item selected after a retry”: opens the real session's add flow, observes no POST before Save, checks the form survives a rejected save, and verifies that a successful explicit retry returns to the same session with the new item's count input visible. Replaces a source assertion tied to an internal callback name. | Passed |
| Match the reviewed inventory to existing package scripts without weakening drift detection. | `scripts/port-authority/tests/runtime.test.mjs`: compared all five covered manifests and updated only the stale API `test` entry. The exact-match check and fixture checks for unexpected or changed commands still run with unchanged caller classifications. No command or lease changed. | Passed |

## Validation

The sealed `test-standard-plus` tier (`pnpm run validate:count-entry`) initially passed via
`run-tier.mjs` with the revision-2 task ID and plan context. The workspace build
and typecheck passed, as did all 105 API and 108 UI tests, the schema-push guard,
and the gate and runtime suites. Runner evidence:
`.local/failure-gate/evidence/60235836-b3bf-48e6-afb8-6ca43b8e388b/1795385487184-7107777f-fb94-4edf-9e02-35c5cd3f5fd5.json`.

Earlier attempts remain in the record: an unsupported stock length in the original
test fixture was corrected, the UI source assertion failed under revision 1,
and a revision-2 run was interrupted to finish the browser fixture setup. None
of those attempts counted as a pass.

After rebase, both task-specific cases passed again; the full revision-3 run
passed all 107 API and 112 UI tests but failed at the Port Authority
package-script inventory check. Main's API `test` script added invitation and
workspace-authorization suites without a matching inventory update. Neither
the manifest nor the inventory was changed by this task. Revision-3 runner
evidence:
`.local/failure-gate/evidence/60235836-b3bf-48e6-afb8-6ca43b8e388b/1795386179390-db235907-8a0f-4a32-a0ae-d53140f05f52.json`.

Revision 4 then passed the full assigned tier: workspace typecheck and build,
72 gate maintenance, 8 schema-push, 107 API, 112 UI, 15 runtime, and 79 supervised
Port Authority tests. No failures were ignored. Runner evidence:
`.local/failure-gate/evidence/60235836-b3bf-48e6-afb8-6ca43b8e388b/1795387744864-53c62821-d18f-4cf0-85c9-15d569a35ae3.json`.
