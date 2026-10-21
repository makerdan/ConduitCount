# Canonical fixture headroom and retained-state correction

## Approved scope

This revision incorporates the diagnosed project-private fixture corrections
into the canonical package. The four runtime modules are byte-identical to the
previous package. No host limit, production setting, resource authority, reclaim
permission, validation tier or active app plan is changed.

## Changed

- The resistant predecessor still has a 5,000 ms execution budget and all exact
  exit, execution-budget, stopped-incarnation and no-overlap assertions remain.
  Only its successor receives an explicit finite 8,000 ms queue budget, leaving
  room for the predecessor's execution, bounded termination and release.
- Fixture teardown preserves an existing or uncertain lease and its state
  directory. The no-follow check also preserves dangling lease symlinks and
  inspection errors instead of treating them as proof of absence.
- A synthetic-file-only test proves retained lease/evidence preservation, dangling
  symlink preservation and directory removal only after the synthetic lease is
  explicitly removed. It does not delete a live runtime lease.
- The main text and runtime contract distinguish fixture budget design from
  permission to raise host/assigned-tier budgets or weaken outcomes.

## Regression declaration

Self-satisfying: implementation scope is package-test/fixture behavior and its
documentation only. `tests/hardening.test.mjs` retains the existing replacement
runtime assertions and adds `fixture cleanup preserves retained lease evidence
until release`. No production runtime change or test-of-a-test chain is required.

## Consumer migration caution

An existing app may rewrite the older package in a private test harness, using
exact source strings. After installing this package, do not blindly apply those
same corrections again: a correct updated source can fail an obsolete
exact-original-string assertion. Inspect the consumer, prepare the smallest
supported authorized adaptation and preserve every required case/assertion/limit.
Definition installation is not permission to edit live harnesses, sealed plans,
bindings or policy pins. Use the governing route and renew affected evidence.

## Verification

Current observed results are recorded in `validation/current-authoring-results.json`
and the accompanying `validation/current-*.log` files:

- Corrected focused run: 2/2 passed, no skipped or cancelled cases.
- Full run 1: 79/79 passed, no failed, skipped or cancelled cases.
- Full run 2, sequentially without manual cleanup: 79/79 passed, no failed,
  skipped or cancelled cases.
- Both full runs returned raw exit 0, stayed within the 210-second external
  authoring bound and 180-second inner fixture bound, and ended with no
  observed owned processes remaining. The run durations were approximately
  133.1 and 134.5 seconds including external observation.

Previous reports/logs remain historical evidence, not current acceptance.

The first focused run caught a synthetic fixture portability issue: removing
its dangling symlink with `rmSync` left that symlink present in this environment.
The case now uses explicit `unlinkSync` for its own inert symlink. The original
failed result is retained; it was not ignored or converted into a pass. The
corrected focused run checks the intended preservation and release behavior.

All current runtime checks are isolated package-authoring tests with private
fixtures and finite supervision. They are not host activation, live reclaim,
independent application acceptance or a Failure Gate Unified tier PASS.
