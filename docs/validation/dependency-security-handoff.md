# Dependency security remediation

## Scope and admission

Remediate the 26 dependency advisories reported on 2026-11-29 without changing
product features or deploying. Classification: security/privacy and compatibility.
The authorized task was admitted before implementation as local plan
`8009823a-c20c-401c-9838-1c1520ea3f26`, revision 1, bound to
`test-standard-plus`. The empty baseline catalog declared no ignored failures.
Governing contract pins are the current project Failure Gate and Regression Guard
pins recorded in that sealed plan. Separate read-only verification was not selected.

## Dependency outcomes

| Package | Delivered resolution | Advisory coverage |
| --- | --- | --- |
| proxy-addr | 2.0.8 | GHSA-jqcg-44mw-7w3h |
| body-parser | 2.4.0 | GHSA-27r3-jxmh-p828 |
| xlsx | Official SheetJS CE 0.20.3 tarball, SHA-512 pinned in lockfile | GHSA-4r6h-8v6p-xvw6, GHSA-5pgg-2g8v-p4x9 |
| vite | 7.3.8 | GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-rq7h-c2jc-7f22, GHSA-9jrq-w75r-8gcw |
| source-map-js | 1.2.4 | GHSA-68fv-2mgg-jv7q |
| brace-expansion | Removed with obsolete code-generator documentation dependencies | GHSA-6j4f-fj2g-mc7p, GHSA-qhr7-859c-m2p7, GHSA-q2hr-2g5m-vwhr |
| markdown-it | Removed with obsolete code-generator documentation dependencies | GHSA-gfr2-rv44-r23c, GHSA-r7fv-28h4-cvq7, GHSA-vfgh-jcmw-g37q |
| zod | 4.6.7 | GHSA-mrhx-c7xc-m3w5 |
| qs | 6.17.1 | GHSA-6pq8-jhm2-2vcw |
| minimatch | Removed with obsolete code-generator documentation dependencies | GHSA-g3hv-75wg-m249 |
| fast-uri | 3.1.9 | GHSA-hrr3-gc8f-f4qj, GHSA-w74x-v6f9-j3xg, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp, GHSA-xhq7-xmqj-769h |
| postcss-selector-parser | 6.1.5, targeted typography override | GHSA-rj75-hqrm-r3gf |
| fast-xml-parser | 5.12.1, targeted storage override | GHSA-474x-hrwr-fgx4 |

Express and Orval were updated within their existing majors. Updating the latest
storage parent did not remove its reused vulnerable XML parser resolution, so the
existing storage major is retained with a narrowly scoped compatible override.
Typography's latest release still pins selector-parser 6.0.10, requiring the other
targeted override. The one-day release-age safeguard remains enabled.

Orval now explicitly generates Zod 4 and React Query 5 code. The first bound run
failed because the previous Zod 3 configuration emitted
`zod.coerce.string().uuid()`, which patched Zod no longer supports. Regeneration
fixed that incompatibility rather than downgrading the security patch or changing
generated validators by hand.

## Scan interpretation

`pnpm audit --json` after installation reports **zero vulnerabilities** at every
severity. Replit's dependency scanner cleared the 24 non-SheetJS findings, but
still reports the two SheetJS advisories against 0.20.3.

These are residual scanner findings, not an assertion that Replit's scan is clean:
its OSV records describe the npm package as affected from version zero without
a fixed range. The advisory descriptions themselves identify fixes in 0.19.3
and 0.20.2, respectively:

- https://github.com/advisories/GHSA-4r6h-8v6p-xvw6
- https://github.com/advisories/GHSA-5pgg-2g8v-p4x9

The application now uses the publisher's official 0.20.3 distribution, newer than
both fixes, not npm's abandoned 0.18.5. The lockfile pins the actual tarball digest.
No advisory exclusions, audit suppressions, package aliases, or renamed forks were
introduced to conceal these scanner findings.

## Regression Guard delivery map

| Requirement | Delivered coverage | Evidence / outcome |
| --- | --- | --- |
| R1: Prevent reintroduction of vulnerable resolved packages | `artifacts/pipeyard-count/src/lib/dependency-security.test.ts` checks every matching package resolution against patched floors, verifies official SheetJS identity/integrity and loaded version, and injects every old vulnerable version as a negative control | All three cases passed in the bound tier |
| R2: Preserve spreadsheet ingestion | Existing `catalog-import.test.ts` creates and imports real XLSX/ODS workbooks, checks headers and values, and rejects invalid, oversized and formula-bearing inputs | Passed in the bound tier |
| R3: Preserve generated schema contracts after the Zod major upgrade | `artifacts/api-server/test/dependency-schema-compatibility.test.ts` validates generated path/header/response UUID schemas, optional headers, numeric query coercion, defaults and invalid bounds | Both cases passed in the bound tier |
| R4: Preserve application compatibility | Complete workspace typecheck/build and discovered API/UI/runtime regression suites | Full bound-tier PASS |

## Runtime and validation

All three existing managed workflows restarted successfully. The API health route
returned `{"status":"ok"}`. A fresh screenshot showed the public landing page
rendered on Vite 7.3.8 without a JavaScript error. The screenshot did not verify the
signed-in UI; the bound regression suites provide their own fixture-level checks.

Final bound-tier outcome: **PASS**, exit 0:

```sh
TASK_ID=8009823a-c20c-401c-9838-1c1520ea3f26 \
TASK_PLAN_FILE=.local/tasks/8009823a-c20c-401c-9838-1c1520ea3f26.md \
node scripts/failure-gate/run-tier.mjs \
  8009823a-c20c-401c-9838-1c1520ea3f26 --tier test-standard-plus
```

The workload passed the complete workspace typecheck/build and **438 tests**:
87 gate maintenance, 12 schema-push safeguards, 118 API, 128 UI, 15 runtime, and
78 canonical runtime-safety tests. There were zero failures, skips or cancellations.
This does not claim activation of the separately staged runtime lease system.

The supported runner recorded the revision-1 PASS in
`.local/failure-gate/evidence/8009823a-c20c-401c-9838-1c1520ea3f26/1795976006080-f32c4150-5975-4ef0-9057-6cb3bfb02ef2.json`.
Full initial/final logs and before/after pnpm audit JSON were retained under
`.local/dependency-security/`. These are ignored environment-local evidence,
not a cross-workspace archive. The initial Zod-generation failure remains recorded.

`pnpm install --frozen-lockfile --lockfile-only` passed. After removing obsolete
Orval configuration fields, code generation was rerun successfully and every
generated file's SHA-256 remained unchanged from the validated snapshot. The
configuration's editor diagnostics are clear. `git diff --check` passed.
