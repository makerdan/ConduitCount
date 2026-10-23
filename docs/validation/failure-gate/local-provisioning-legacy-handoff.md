# Local provisioning and legacy lifecycle repair

## Scope and authority

Owner-directed Failure Gate maintenance: confirm new-plan provisioning under a
local-only write boundary and restore supported legacy lifecycle preparation.
No application code, skill pin, tiers, baseline entries or live ledger records
were changed. No real task IDs were minted and no real workload was dispatched.

The current new-plan CLI did not reproduce the reported write-access blocker.
Its existing provisioning/guard/amend/run regression passes with writes outside
`.local/` denied. A host that also denies `.local/` writes remains an actual
environment blocker; these scripts neither override it nor write elsewhere.

Read-only inspection found five legacy records whose `.local/tasks` copies are
absent. Maintenance leaves those real records unchanged. Their authorized task
lifecycle can now prepare storage through the supported migration route.

## Requirement-to-delivery mapping

| Requirement | Delivered behavior | Detecting regression |
| --- | --- | --- |
| Supported new local plan | Existing CLI creates and seals entirely inside `.local/` | `supported CLI provisioning, guard, amendment and runner write only inside .local` |
| Replit mode boundary | Plan mode drafts only; Build mode provisions, with an actionable read-only error and no storage fallback | `a read-only local provisioner failure directs Replit Plan mode to Build without fallback writes` |
| Unblock legacy amend/run | Shared-lock storage preparation precedes normal admission/dispatch checks | `production legacy run and amendment restore missing working copies and write only inside .local` |
| Preserve history and policy | Same ID, revision, plan digest, tier, contracts, baseline and recorded results; exact source archives; original files untouched | `legacy migration preserves source bytes, identity, governing policy and historical evidence` |
| Safe preparation/retry | Exclusive complete-file publication, matching-stage resume, no mismatched-copy overwrite, shared active-lock refusal | `legacy migration resumes matching preparation but refuses active locks and mismatched working copies` |
| No ambiguous authority | Duplicate records require a sealed exact migration pair; source/archive changes block | `a migrated legacy source or immutable origin cannot drift silently` and existing conflicting-ID cases |

All cases above are in `scripts/failure-gate/tests.test.mjs`. Write-boundary
cases use the real CLI/dispatcher in disposable roots with the filesystem
interceptor denying nonlocal writes. They assert successful local evidence and
amendment history, preserved prior evidence references, and unchanged nonlocal
file hashes. These are maintenance checks, not real task tier results or proof
of native host interception.

## Regression Guard

Classification: material compatibility, lifecycle, data-integrity and
environment-boundary repair. The concrete recurrence is legacy storage causing
blocked lifecycle operations, or Plan mode being asked to write sealed state.
The repair must not overwrite history, select a conflicting ledger or write
outside the permitted local boundary. The cases and assertions above cover the
changed boundary; no exception or deferred coverage is used.

## Supported use and boundaries

`node scripts/failure-gate/migrate-legacy.mjs <task-id>` prepares storage without
running a workload. Use it before a read-only guard when a legacy working copy
is missing. Supported amend/run routes also prepare automatically. Storage-only
preparation changes the active record's path/provenance seal, not its plan
revision or governing policy. Unsupported historical execution rules still need
their normal authorized amendment, not silent conversion to current rules.

## Verification

- Before repair: maintenance **51/51**, policy **12/12**.
- After repair: maintenance **56/56**, policy **12/12**; zero skipped.
- `git diff --check`: clean.
- No separate reviewer selected; no app workflow restart needed for on-demand
  gate scripts. Live legacy records remain unchanged until supported lifecycle
  preparation is invoked.
