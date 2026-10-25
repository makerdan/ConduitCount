# ConduitCount / Pipeyard Count — Development Architecture

Purpose: explain the current development system, its boundaries, data contracts, and safe operational options for maintainers.

## Top five deployment/infrastructure assumptions

1. **Assumption 1 — Development only:** “Everything on dev side” is the scope. Configured production recipes do not prove a live deployment.
2. **Assumption 2 — One workspace:** the three artifact services share this pnpm workspace; no separate staging/production hosts are evidenced.
3. **Assumption 3 — External persistence:** PostgreSQL and object storage are dependencies, not databases/filesystems embedded in the web server. Database provider and recovery guarantees remain TODO.
4. **Assumption 4 — Managed routing:** artifact configuration supplies development ports and path routing. Always-On status, public TLS configuration, and production availability are not established.
5. **Assumption 5 — Canvas is optional:** Canvas is development-only component tooling, not a core product dependency or independently deployed production service.

This document describes existing behavior, not new policy. Runbook commands are examples for separately authorized operations; none imply that recovery, migration, or deployment has been performed.

## At-a-glance architecture

```text
Browser
  |-- Clerk sign-in/session <--------------------------> Clerk
  |
  +--> Workspace path router
         |-- /          -> React/Vite product UI :19299
         |                   |
         |                   +-- HTTP /api ----------+
         |-- /api       -> Express API :8080 <--------+
         |                   |-- Drizzle/pg --> PostgreSQL
         |                   |-- Clerk SDK --> Clerk
         |                   +-- storage SDK/sidecar --> Object storage
         |
         +-- /__mockup  -> Canvas/Vite :8081 (dev tooling only)

Browser -- signed image PUT -------------------------> Object storage
Browser <-- authorized image stream ------------------ API

Shared source, not services:
OpenAPI -> Orval -> React Query client + Zod schemas
DB schema library ------------------------------------> API
```

The UI uses same-origin `/api` requests through the workspace router; Vite is not the API proxy. Image uploads obtain short-lived signed URLs from the API; downloads pass through storage authorization. Clerk is a separate identity boundary.

## System overview

ConduitCount records pipeyard catalogs, independent area counts, bundles, vendor lifts, damaged pieces, notes, photos, count history, and spreadsheet exports. Shared workspaces support membership and invitations; administrator views include account access and aggregate analytics.

| Component | Responsibility / source |
| --- | --- |
| Product web | React 19, Vite 7, Wouter, React Query; [application](artifacts/pipeyard-count/src/App.tsx). Browser import/export tools include PDF.js and XLSX. |
| API | Express 5; [app](artifacts/api-server/src/app.ts), [yard routes](artifacts/api-server/src/routes/pipeyard.ts), storage and admin routes. |
| Shared libraries | `lib/api-spec` owns OpenAPI; `lib/api-client-react` owns generated hooks/custom fetch; `lib/api-zod` owns generated validators; `lib/db` owns Drizzle schema/pool. These are source packages, not network services. |
| PostgreSQL | Durable catalogs, counts, memberships, invitations, and upload metadata. |
| Clerk | Authentication, account lookup, and invitations. Management/tenant configuration is not inferred from installed SDKs. |
| Object storage | Image bytes; [adapter](artifacts/api-server/src/lib/objectStorage.ts) uses Google Cloud Storage SDK and Replit-local credential/signing sidecar. Bucket/account configuration remains unknown. |
| Canvas | Component preview sandbox; optional development aid. |
| Worker / cron / queue / Redis / search | No executable product services evidenced; not applicable. PDF.js's browser worker is not a background queue service. |

## Runtime & deployment boundaries

All commands run from repository root in the same development workspace. [.replit](.replit) selects Node.js 24 and Python 3.13; TypeScript 5.9 builds the product. Python/PyMuPDF and placeholder `main.py` are tooling, not product request handlers.

| Managed workflow | Development command | Port / route | Runtime / environment |
| --- | --- | --- | --- |
| `artifacts/api-server: API Server` | `pnpm --filter @workspace/api-server run dev` | `8080` / `/api` | Node 24; builds with esbuild, then runs `dist/index.mjs` with source maps. `PORT`, `NODE_ENV`, DB/auth/storage variables below. |
| `artifacts/pipeyard-count: web` | `pnpm --filter @workspace/pipeyard-count run dev` | `19299` / `/` | Node 24 Vite server; React executes in browser. `PORT`, `BASE_PATH=/`, public Clerk variables. |
| `artifacts/mockup-sandbox: Component Preview Server` | `pnpm --filter @workspace/mockup-sandbox run dev` | `8081` / `/__mockup` | Node 24 Vite server; `PORT`, `BASE_PATH=/__mockup`. |

Use those exact managed workflows, not detached replacements. Servers bind `0.0.0.0`. Product Vite uses strict port binding and permits proxied hosts. Runtime intent comes from these artifact definitions:
[API](artifacts/api-server/.replit-artifact/artifact.toml),
[web](artifacts/pipeyard-count/.replit-artifact/artifact.toml),
[Canvas](artifacts/mockup-sandbox/.replit-artifact/artifact.toml).

The monorepo shares types, schema and code generation while keeping UI/API process boundaries distinct. This is an observable arrangement, not evidence of an original design rationale or multi-Repl rollout.

**Configured, not observed deployed:** `.replit` specifies an autoscale/application-router recipe. API production configuration builds its package, runs `node --enable-source-maps artifacts/api-server/dist/index.mjs`, and names `/api/healthz` as startup health. Web configuration builds static `dist/public` with SPA rewrites. Canvas has no production service recipe. **TODO:** Are any staging/production hosts provisioned, and what runtime, routing, Always-On behavior and promotion process do they actually use?

## Data model & persistence

[Schema](lib/db/src/schema/pipeyard.ts) and [pool](lib/db/src/index.ts) are authoritative. PostgreSQL is accessed via `pg.Pool` and Drizzle using `DATABASE_URL`. No explicit pool sizing is configured there. **TODO:** Which database provider/version, region, capacity and retention apply?

- Workspaces, members and invitations define shared-yard access; null workspace IDs preserve private-owner data.
- Catalog items carry vendor/SKU, stock length, lift sizes, descriptions, notes and image references.
- Sessions record status, date, count method and current location. Legacy `yard_count_lines` remain primary counts; new area-first data uses `yard_count_locations` and `yard_count_location_lines`. Reads expose legacy primary values without copying/double-counting them.
- Counts store singles, bundles, overstock lifts, damaged pieces, notes, photos and nullable stock-length snapshots. First saves capture length; subsequent edits preserve it. Historical null snapshots explicitly fall back to current catalog length.
- Upload rows track ownership/scope and object metadata; object storage holds bytes. Private-copy records track shared-yard imports.

[Exact arithmetic](artifacts/api-server/src/routes/pipeyardCountTotals.ts):

```text
pieces = primarySingles + bundleCount * bundleSize + overstockSingles
         + damagedSingles + sum(piecesPerLift * liftCount)
feet   = pieces * (savedLengthSnapshot ?? currentCatalogLength)
```

Damaged pieces are included, not subtracted. Area totals aggregate each persisted line once; catalog/count-item counts deduplicate item IDs. Totals are deterministic arithmetic, never AI estimates.

Count writes/deletes and completion serialize on session-row locks, rechecking status before mutation. Count saves and item deletion coordinate item-row locks and reference checks to protect history. Photo ownership/byte verification occurs before the save transaction; nested validation must not borrow another pool connection while holding one. See [completion](docs/validation/count-write-completion-handoff.md) and [deletion](docs/validation/count-history-deletion-handoff.md) evidence.

Transient state includes React Query caches, form state and localStorage's active workspace selection; it is not a durable unsaved-count guarantee. Object responses distinguish private/public cache control. No shared cache is evidenced.

Schema evolution currently uses [Drizzle push](lib/db/drizzle.config.ts), not an evidenced versioned SQL migration/rollback chain. Development-only command:

```sh
pnpm --filter @workspace/db run push
```

Review proposed schema changes and backup requirements first. `push-force` exists but is **not a recovery default**. **TODO:** Who owns DB/object backups, what retention exists, and have restores been exercised? No available backup is claimed.

## Communication patterns

HTTP/JSON connects web and API; API uses SQL to PostgreSQL and SDK calls to Clerk/storage. No gRPC, broker or product webhook consumer is evidenced.

[OpenAPI](lib/api-spec/openapi.yaml) feeds [Orval](lib/api-spec/orval.config.ts), generating React Query hooks and Zod schemas:

```sh
pnpm --filter @workspace/api-spec run codegen
```

Generated requests target `/api` through [custom fetch](lib/api-client-react/src/custom-fetch.ts). Update the contract and regenerate consumers together; no independent deployed API-version policy is established.

ClerkProvider handles browser authentication; Express Clerk middleware resolves identity. Same-origin browser sessions authenticate API calls; custom fetch also supports a bearer-token getter. Authentication is not workspace authorization: routes validate membership for `x-workspace-id`/`workspaceId` and apply private-owner predicates otherwise. Account-targeting/admin routes enforce server-side checks. Administrator identity uses a verified Clerk identity check, not a client role toggle; no personal identifier is reproduced here. The configured Clerk frontend proxy is production-only, not a development requirement.

## Development and CI/CD workflow

Prerequisites: repository toolchains, pnpm, approved development DB/auth/storage configuration and the managed workflows. With existing dependencies available, bootstrap or reconcile only when authorized:

```sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/api-spec run codegen
pnpm run typecheck
pnpm run build
```

Start API/web through their managed workflow controls; start Canvas only for previews. No general standalone seed command or worker startup is evidenced; supplied catalog import/default behavior lives in application routes.

[GitHub Actions YAML](.github/workflows/validation.yml) configures PR-to-main, push-to-main and manual validation: locked install, generation/drift checks, build/typecheck, API tests, selected web suites, gate/policy/skill checks and Python verifier tests. It contains no deployment step. This is **configuration evidence only**; remote activation, run results and required branch checks are unknown. Some database-dependent tests require configured PostgreSQL; YAML presence does not prove their execution. See [CI notes](docs/validation/github-actions.md).

Local task admission/tiers are described in [replit.md](replit.md) and the [gate guide](docs/validation/failure-gate/README.md). Use an admitted task's bound runner, not an arbitrary tier. Typechecking checks code, not this document's factual accuracy.

[Post-merge hook](scripts/post-merge.sh) runs `pnpm install --no-frozen-lockfile` followed by development schema push; a merge is potentially data-affecting even without a deploy. Recent Git history emphasizes count concurrency/history and runtime controls; commits do not establish release cadence. **TODO:** What staging-to-production promotion, review and smoke-test gates are actually adopted?

## Observability & monitoring

[Pino](artifacts/api-server/src/lib/logger.ts) writes API logs to stdout: pretty in development, structured without that transport in production mode. `LOG_LEVEL` controls verbosity. Request serializers omit query strings; auth/cookie headers are redacted. Do not assume all application payloads are scrubbed.

Use each named managed workflow's console for API, Vite and Canvas output; use browser developer tools for frontend errors. No central log aggregator, Sentry, tracing, alert destination or retention configuration is evidenced. Admin analytics queries aggregate database activity, not an infrastructure monitoring service.

```sh
pnpm run runtime:health
pnpm run runtime:ports
```

Health checks the shared-router `/api/healthz` response within five seconds. The endpoint returns `{"status":"ok"}` without querying PostgreSQL, Clerk or storage: liveness is **not dependency readiness**. Port inventory covers 8080/19299, not Canvas; protected/production-marked contexts can deny runtime actions. **TODO:** Who receives alerts, and which dependency/latency/error metrics are needed?

## Reliability & scaling

Shared API/DB failure affects catalog and count operations; Clerk failure affects identity/admin operations; storage failure affects photo workflows. Browser caches do not replace persistence. JSON bodies are capped at 1 MB with explicit rejection. No general application rate limiter or autoscaling capacity test is evidenced.

Session/item locks intentionally serialize conflicting writes; PostgreSQL connection limits and long transactions constrain concurrency. Avoid external calls inside locked transactions and extra connection acquisition. Horizontal API replication would need shared DB/storage/auth, connection budgeting and verification of all process-local state. Static web hosting could scale independently; it is currently only a configured recipe.

| Failure | Development mitigation |
| --- | --- |
| Blank preview / port collision | Inspect exact workflow logs and `runtime:ports`; preserve unknown owners, never broadly kill processes. |
| API alive but DB requests fail | Use the DB recovery runbook; liveness alone is insufficient. |
| Login/admin denied | Check public-key/server-key pairing and server authorization without exposing credentials. |
| Upload/signing failure | Check storage configuration/sidecar availability; do not bypass photo validation. |
| Save races/completed-session conflict | Respect 409/read-only state; reload persisted data rather than silently overwriting it. |

**TODO:** What SLA, load targets, incident history and critical/experimental boundaries beyond optional Canvas are agreed?

## Security & secrets

Only publishable Clerk keys belong in frontend bundles; server credentials never do. Source reads environment variables but does not establish secret-manager access controls or rotation history. **TODO:** Where are credentials administered, who can access them, and what rotation schedule is approved?

Express currently uses permissive `cors()`; no app-level CSP/TLS termination configuration is established. Before any production exposure, assess allowed origins, CSP and TLS termination/certificates; this document does not adopt or apply changes. API authorization and upload scope/byte checks remain essential regardless of CORS. Signed upload URLs expire after 900 seconds and must be treated as temporary credentials.

Use least-privilege DB/storage identities when configuring environments; current grants are unknown. **TODO:** Which service-account permissions and compliance/privacy requirements apply?

## Operational runbooks

### DB connection recovery and backup-dependent restore

1. Confirm authorization and that the target is development using trusted configuration metadata, not printed connection strings. Preserve unsaved user work; pause write activity through managed controls if restoration is needed. Capture sanitized errors.
2. Run `pnpm run runtime:health`; distinguish API liveness from DB access. With existing `pg` dependencies and configured development `DATABASE_URL`, run this bounded read-only connection probe:

   ```sh
   pnpm --filter @workspace/db exec node --input-type=module -e '
   import pg from "pg";
   if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
   const pool = new pg.Pool({
     connectionString: process.env.DATABASE_URL,
     connectionTimeoutMillis: 5000, query_timeout: 5000
   });
   try { await pool.query("SELECT 1"); console.log("DB reachable"); }
   catch { console.error("DB probe failed; inspect sanitized logs"); process.exitCode = 1; }
   finally { await pool.end(); }'
   ```

3. Check authorized configuration/connectivity/provider status. A connection outage is not a reason to push schema or overwrite data. After correcting configuration, restart only the exact managed API workflow if necessary, then repeat probes and an authorized catalog read.
4. If data restoration is required, **stop before mutation**. Prerequisites: confirmed backup availability, timestamp/retention, compatible PostgreSQL/schema versions, object-reference consistency, approved target and write freeze. **TODO:** Which provider-supported restore command/process and backup ID are valid? None is established here; no fabricated restore command is supplied.
5. Restore into an isolated development target first under separate authorization. Compare catalogs, sessions, both count-line stores, snapshots, memberships and photo references before considering replacement. Schema push cannot recover deleted data; code rollback cannot restore it.

### Development source rollback (not production deploy rollback)

1. Obtain approval and a known-good source reference; preserve dirty/untracked work and a recoverable data copy before schema-affecting operations. Inspect without modifying:

   ```sh
   git status --short
   git log -5 --oneline
   git diff KNOWN_GOOD_REF -- package.json pnpm-lock.yaml lib/db scripts/post-merge.sh
   ```

2. Replace `KNOWN_GOOD_REF` and `REVIEWED_PATH` below with reviewed values. Restore only approved tracked paths; this overwrites their working-tree changes:

   ```sh
   git restore --source=KNOWN_GOOD_REF -- REVIEWED_PATH
   pnpm install --frozen-lockfile
   ```

3. Check old code against the **current** schema. Do not run historical schema push automatically. The post-merge hook installs dependencies **and pushes schema**; merging a historical rollback can therefore affect data. Do not use force push or `push-force` as a recovery shortcut.
4. Run validation through the authorized task's bound tier, restart affected managed workflows, inspect logs and health, and check an authenticated read. A source rollback is not a DB restore. **TODO:** What production release identifier/rollback mechanism exists? None is established.

### Workers, queues and credential changes

Worker restart/queue clearing: **not applicable**; no product worker or queue is evidenced.

For a new secret/key rotation, first identify the authorized secret store/owner, dependent services and compatible key overlap. Use that store's approved workflow, never shell echo or Git. Rebuild web for changed public build-time variables; restart only affected managed services for server variables, verify auth/storage, then revoke superseded keys when safe. **TODO:** Which provider-specific rotation procedure applies? No keys are changed by this document.

## Costs & billing notes

Potential cost drivers are development compute/builds, PostgreSQL capacity, Clerk usage, object storage/egress and any future deployment. No actual spend, Always-On charges, plan or pricing is established. Avoid unnecessary Canvas sessions, large duplicate images and repeated full builds where lighter checks suffice. **TODO:** Who owns billing, budgets and usage limits?

## Migration & refactor guidance

Optional future work, not an adopted plan: keep shared contracts/schema versioned together when splitting hosting. Extract API plus its library dependencies; map `PORT`, `DATABASE_URL`, server Clerk keys and storage adapter configuration. Build web with its base path and public Clerk configuration; explicitly adapt current same-origin `/api` assumptions, CORS and auth routing for a separate host.

Moving storage off Replit requires replacing sidecar-based credentials/signing and preserving object authorization/references; copying bucket bytes alone is insufficient. Consolidating UI/API serving would require explicit static/SPA routing without swallowing `/api`. Preserve legacy-primary interpretation, length snapshots and lock ordering through either change. No data migration or host move is performed here.

## Appendix

### Environment variables

`Required` means current development behavior needs it; feature-specific requirements are conditional. Staging/production requirements are **TODO/unverified**, not a deploy checklist.

| Name | Classification / consumer | Development | Staging / production |
| --- | --- | --- | --- |
| `PORT` | Non-secret service listener | API 8080; web 19299; Canvas 8081 | TODO; API recipe 8080 |
| `BASE_PATH` | Public Vite base | Web `/`; Canvas `/__mockup` | TODO; web recipe `/` |
| `NODE_ENV` | Non-secret runtime/build mode | API dev script sets `development` | TODO; API recipe `production` |
| `DATABASE_URL` | **Server secret**, PostgreSQL connection | Required API/schema tooling | TODO |
| `CLERK_SECRET_KEY` | **Server secret**, Clerk backend SDK | Required for full account/admin/invitation behavior | TODO |
| `CLERK_PUBLISHABLE_KEY` | Public identifier, server middleware input | Auth configuration/fallback | TODO |
| `VITE_CLERK_PUBLISHABLE_KEY` | **Public**, bundled browser auth key | Required fallback input | TODO |
| `VITE_CLERK_PROXY_URL` | Public browser proxy URL | Optional; server proxy disabled in dev | TODO |
| `PRIVATE_OBJECT_DIR` | Server storage location metadata; not a browser secret | Required private image features | TODO |
| `PUBLIC_OBJECT_SEARCH_PATHS` | Server storage search metadata | Conditional public-object search | TODO |
| `DEFAULT_OBJECT_STORAGE_BUCKET_ID` | Storage provisioning metadata | Listed by environment; no direct runtime read found | TODO |
| `SESSION_SECRET` | Secret | Listed by environment; no direct product runtime read found | TODO; not Clerk session configuration |
| `LOG_LEVEL` | Non-secret API logging | Optional, defaults `info` | TODO |
| `REPL_ID` | Platform metadata | Optional Vite development plugins | TODO |
| `TASK_ID`, `TASK_PLAN_FILE` | Local validation context, not product secrets | Required bound-tier invocation | Not product runtime |

### Commands, links and ownership

- Commands above cover bootstrap, generation, schema push, checks and health; package-specific tests are in [API package](artifacts/api-server/package.json) and [web package](artifacts/pipeyard-count/package.json). No evidenced staging deploy or restore command exists.
- [Workspace manifest](package.json), [workspace catalog](pnpm-workspace.yaml), [validation tiers](docs/validation/tiers.json), [baseline](docs/validation/failure-baseline.json), and [Port Authority handoff](docs/validation/port-authority/handoff.md) provide operational context.
- No root README/DESIGN, Dockerfile/Procfile, infrastructure-as-code or environment-example input was found in the inspected repository inputs; absence does not establish an external hosting choice.
- **Ownership: TODO.** Git authorship is not service ownership. Who owns web, API, database, auth, storage, incident response and billing? No contact details or ownership assignments are inferred.
