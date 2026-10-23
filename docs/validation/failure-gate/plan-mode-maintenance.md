# Plan-mode admission maintenance handoff

## Scope and outcome

Owner-directed gate maintenance, not ordinary task admission. No live Unified
identity was provisioned for this repair; no application data or code was changed.
Baseline catalog inspected: schemaVersion 1, empty entries. No ignored failures.
Separate read-only verification: not selected.

**Maintenance result: PASS.** Bounded command:

```sh
timeout --signal=TERM --kill-after=10s 180s pnpm run failure-gate:maintenance-check
```

Observed final result: 60 tests, 60 passed, zero failed/skipped/cancelled, about
11 seconds. Environment-local stdout: `/tmp/native-draft-maintenance-final.log`.
The first run found two obsolete expected values (old diagnostic text and old
pin); both were updated to the deliberate new contract. This is not a flaky-test
classification or an ordinary validation-tier PASS.

## Requirement-to-delivery map

| Requirement | Delivered assertion/evidence |
| --- | --- |
| Proposal preparation cannot touch ledger | `tests.test.mjs`: native draft preparation succeeds with ledger writes denied; fixture monitor rejects all `.local` mutations, complete tree snapshot unchanged; same monitor blocks admission |
| Restore execution capabilities | Same case admits the candidate through real shared provisioning after removing fixture-only denial |
| Single identity across retries/concurrency | Native retry test concurrently admits same normalized native reference, verifies one record, same UUID and unchanged sealed record bytes on retry; changed scope rejected for amendment |
| Interrupted admission | Malformed claim remains byte-identical, no replacement record; existing reservation-failure tests retain consumed identities |
| Historical compatibility | Prior cooperative revision provisioned in disposable fixture, current pin restored, original record still readable byte-for-byte and mapped for dispatch; existing legacy migration/history cases pass |
| Invalid/stale/wrong-tier dispatch | Existing production runner cases reject wrong tiers, stale/local-plan context, tampering and revision changes before unsafe dispatch; unchanged count-entry workload tests include failing-suite sentinels |
| Cooperative pre-implementation boundary | `native-drafts.md` executor checklist requires authorization/scope, baseline, adequate tier, guard, provisioning/amendment, seal and guard before application changes; this cannot enforce arbitrary Agent edits |
| Ordinary/follow-up parity | Canonical contract, canonical follow-up instructions and replit.md permit explicit native drafts while preserving complete declarations, dedicated route/category/parent, batch/payload limits and first-action execution admission |

## Actual host capability evidence and limits

Official Plan Mode/Task System documentation was consulted using the platform
documentation tool; it describes reviewable task planning without changing code
or data. The supported task skill specifies task-file writing and title/filePath
publication separately from shell commands. A real task query returned 52
draft/accepted tasks, untruncated, with no Clear Catalog ID Notes task. The
existing repair task was surfaced successfully through the supported read-only
task surface tool. No dummy task was created.

**Plan-mode publication demonstration: BLOCKED in this session.** This is a
Build task environment, not the original Planner session. Surfacing an existing
task proves only that supported surfacing works here; it does not prove new
publication or Plan-mode writes. No denial was bypassed and no fixture result
is claimed as host capability evidence. The original Catalog ID Notes scope
is not present beyond its title in this task; publishing a guessed cleanup scope
would exceed maintenance. Resume the original request with the handoff in
`native-drafts.md`. This remaining host observation is not a separate reviewer
task or a reason to provision ordinary work through the broken old rule.

Historical contract snapshot `1a2662cf...b7b52` was verified by full SHA-256 and
left untouched. Earlier snapshots, ledger records and bindings were not edited.
Changes are project-local; no propagation to other projects or platform permission
change is asserted.
