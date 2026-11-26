# Failure Gate definition update and resume assessment

## Scope and selected revisions

Owner-directed gate maintenance: install the supplied `resumable-validation`
package and assess the optional capability without implementing it. This is not
an ordinary admitted application task or an application-tier PASS.

| Identity | SHA-256 |
| --- | --- |
| Project pin before | `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b` |
| Project pin after | `245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f` |
| New core file only, not the project pin | `b79087b6cdf6ea2581b7f00a8cfd8ba5335642c7179c668384ca0ea8d191cbbd` |

The independent project pin remains
`docs/validation/failure-gate/contract-pin.json`. It covers exactly the manifest's
four normative files: `SKILL.md`, `references/gate-maintenance.md`,
`references/planning-and-publication.md`, and `references/resumable-validation.md`.
The existing runner already verifies a full-package identity; no core-only pin
extension was necessary. Its additive compatibility mapping admits the new
revision while retaining every previous mapping.

The seven installed files match the supplied ZIP byte-for-byte. Archive paths,
entry types, bounded sizes, CRCs, all manifest file hashes/sizes, exact file
coverage and the composite normative fingerprint were checked.

## Preservation

The complete before package, exact project pin and runner-mapping source are
preserved under:

`package-history/5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b/`

`BEFORE.json` identifies the archived file hashes and supplied archive hash.
This directory is history, not current instruction authority.

Historical contract snapshots stay unchanged. The new full-contract snapshot is
added under `contracts/245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f.md`.
In-flight tasks retain their sealed identities, plans, revisions, bindings and
results. No live ledger reservation, amendment, migration or status update was
performed. Existing namespaces were read only.

## Instruction reconciliation

- `replit.md`: selected the new fingerprint; updated “both references” to all
  three references; explicitly states that resumable validation is not adopted
  or implemented and interrupted tiers rerun in full.
- This directory's `README.md`: same current pin and reference-count update;
  preserves the older modular revision and mapping, identifies the exact before
  archive, and distinguishes tracked background execution from checkpoint reuse.
- Existing complete-draft publication, first-action admission, dedicated
  follow-up routes, authorization, budgets and tier rules remain unchanged.
  Historical handoffs keep their original statements and tested revisions.
- Runtime-managed `.local` skill definitions were not edited. This installation
  does not establish propagation to already-running isolated workers.

## Gate self-tests

Command:

```sh
node --test scripts/failure-gate/*.test.mjs .agents/scripts/failure-gate-policy.test.mjs
```

Observed initial result: 85 tests, 84 passed, 1 failed, no skips/cancellations,
76.9 seconds. The newly added historical-preservation fixture tried reading
explanatory files that the existing fixture helper does not copy. It was
corrected to restore the actual normative contract and manifest, without
changing the guard, runner, workloads or selection of tests.

Targeted confirmation:

```sh
node --test --test-name-pattern='resumable definition install' scripts/failure-gate/tests.test.mjs
```

Observed: 1 passed, 0 failed, 0 skipped/cancelled, 0.6 seconds.
Final applicable evidence: all 85 self-test cases passed across these two
runs. The unchanged 84-case evidence was retained rather than rerun.
`git diff --check` passed.

Coverage includes all four normative files in new snapshots, reference-only
drift and self-edited manifests failing admission/CLI dispatch, unchanged old
modular seals through prospective adoption, original mappings, wrong-tier
rejection, concurrent dispatch, interruption, timeout, and process cleanup.
These interruption/timeout cases are disposable self-test fixtures and are
excluded from the production run-duration assessment below.

No per-file checkpointing, input fingerprints for result reuse, resume API,
reattach API, launcher handoff or changed supervisor behavior was implemented.

## Read-only run-history assessment

Accessible evidence: 13 non-fixture bound-tier result files referenced by
7 sealed records, across `.local/failure-gate/` and the historical
`docs/validation/failure-gate/` namespace. This does not represent inaccessible
isolated-worker or host history. Three historical task records have ten results, two local task
records have three results, and two historical task records have no results.
Only measured durations are reported; configured timeouts are not observations.

| Tier | Observed runs | Typical duration | Range | Current budget, unchanged |
| --- | ---: | --- | --- | --- |
| `test-fast` | 0 | Unknown; no accessible result records | — | 120 s |
| `test-standard` | 0 | Unknown; no accessible result records | — | 300 s |
| `test-standard-plus` | 13 | Median 35.0 s over all recorded runs; recent local median 371.3 s (6:11) | 9.8–409.1 s | 600 s |
| `test-heavy` | 0 | Unknown; tier unavailable | — | Unavailable |

The ten historical runs on October 23 took 9.8–51.7 seconds. Their median was
32.2 seconds. The three recent local runs on November 19 and November 22 took
309.086, 409.140 and 371.312 seconds (5:09, 6:49 and 6:11).
Nine total outcomes were ordinary FAILED exits, and four were PASSED.
No record reported timeout, interruption, INCOMPLETE, or unconfirmed cleanup;
all 13 confirmed cleanup.

All three recent runs exceeded the shell tool's 300-second synchronous limit,
but tracked background execution observed each through its actual finish.
The longest used 68.2% of its sealed 600-second tier allowance; none reached
80% of that allowance. No evidence establishes another host/session cutoff.
Failed assertions and early product failures are not evidence of host interruption,
and resumption is not a way to skip such failures.

**Recommendation: don't adopt resumable validation now.** Recent runs justify
tracked background execution, which is already supported and completed them,
but the available history does not show regular interruption or timeout requiring
checkpoint/reuse complexity. Reconsider only if naturally authorized runs begin
losing completed work to actual host limits. This recommendation neither changes
budgets nor starts a pilot/adoption task.

## Delivery and limits

Definition installed and independently pinned; local acceptance covered by the
gate self-tests. Optional resumable validation remains unimplemented and disabled.
No application workload, browser acceptance, native task-state change, workspace
restart or isolated-worker synchronization was attempted for this installation.
