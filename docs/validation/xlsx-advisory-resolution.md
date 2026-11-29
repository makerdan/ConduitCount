# SheetJS advisory resolution

## Outcome

The reported dependency, official SheetJS CE **0.20.3**, already contains the
fixes for both requested advisories. No package replacement, version change,
audit exclusion, alias, or scanner suppression is warranted.

Current GitHub advisory API responses, fetched on 2026-11-29, explicitly give
these affected ranges:

| Advisory | Issue | Affected versions | Installed version |
| --- | --- | --- | --- |
| [GHSA-4r6h-8v6p-xvw6](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6) | Prototype pollution, CVE-2023-30533 | `< 0.19.3` | 0.20.3 |
| [GHSA-5pgg-2g8v-p4x9](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9) | Regular-expression denial of service, CVE-2024-22363 | `< 0.20.2` | 0.20.3 |

Sources: `https://api.github.com/advisories/GHSA-4r6h-8v6p-xvw6` and
`https://api.github.com/advisories/GHSA-5pgg-2g8v-p4x9`.
Both descriptions also identify the fixed releases on the publisher's CDN.
Their `first_patched_version` fields are null because npm does not distribute
these fixes; that does not negate their explicit affected-version ranges.

## Dependency provenance

`artifacts/pipeyard-count/package.json` directly uses
`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, not npm's older 0.18.5.
The only resolved SheetJS package in `pnpm-lock.yaml` uses that official URL and
pins:

```text
sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==
```

The task's two scanner findings remain distinct from the underlying fixed
vulnerabilities. This report does not claim a clean Replit rescan. The prior
[dependency remediation report](dependency-security-handoff.md) records the
scanner's residual OSV findings; current GitHub affected ranges do not include
the installed version. Renaming or replacing the package only to hide those
findings would not be a security fix.

## Admission and scope

Verification-only scope was admitted before validation as local plan
`f60db2c3-e8f5-436a-8534-98e37219399b`, revision 1, SHA-256
`2efdbd4a0ab8e7d538087c09ac75fdaca3d82431e44b64496ebc50f34040970d`,
bound to `test-standard-plus`.
Failure Gate revision:
`93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`.
Regression Guard revision:
`1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
The baseline catalog was empty and the sealed plan guard passed.

Classification is self-satisfying verification of unchanged behavior, not a new
runtime security repair. Existing guard coverage is reused rather than duplicated.
Deliverables are documentation only. Product code, dependencies, lockfile,
validation policy, and existing tests remain unchanged. No deployment or database
change is included. Separate read-only verification was not selected.

## Requirement-to-delivery map

| Requirement | Existing check and detecting assertion | Result |
| --- | --- | --- |
| R1: Verify both fixes are present | Current advisory ranges above exclude installed 0.20.3; `src/lib/dependency-security.test.ts` asserts the loaded version equals 0.20.3 and the manifest/lockfile use the official integrity-pinned distribution | PASS in bound tier |
| R2: Prevent a vulnerable dependency returning | The same suite inserts `xlsx@0.18.5` beside the patched resolution and requires the lockfile guard to throw | PASS in bound tier, including the negative control |
| R3: Preserve spreadsheet compatibility | `src/lib/catalog-import.test.ts` parses actual XLSX/ODS workbooks, asserts expected headers/values, and rejects invalid, oversized, and formula-bearing inputs; full workspace build and regression suites run in the assigned tier | PASS in bound tier |

Both test paths above are relative to `artifacts/pipeyard-count/`.

## Validation

```sh
TASK_ID=f60db2c3-e8f5-436a-8534-98e37219399b \
TASK_PLAN_FILE=.local/tasks/f60db2c3-e8f5-436a-8534-98e37219399b.md \
node scripts/failure-gate/run-tier.mjs \
  f60db2c3-e8f5-436a-8534-98e37219399b --tier test-standard-plus
```

Outcome: **PASS**, exit 0. The complete workspace typecheck/build and **442 tests**
passed: 87 gate maintenance, 12 schema-push safeguards, 122 API, 128 UI, 15 runtime,
and 78 canonical runtime-safety tests. No failures, skips, or cancellations were
reported. All three dependency-security cases and the real XLSX/ODS parsing case
passed. This is regression-suite evidence, not a new signed-in production UI
verification or a clean dependency-scanner claim.

Revision-bound runner evidence:
`.local/failure-gate/evidence/f60db2c3-e8f5-436a-8534-98e37219399b/1795977182117-a46f0056-bad1-4d51-9311-af26ea74431a.json`.
The execution log is `/tmp/xlsx-advisory-validation.log` (temporary). Evidence is
environment-local; the observed results and exact dependency target are preserved
in this report.
