---
name: Development schema drift
description: What to check when a merged development schema change is still missing from the API test database.
---

After a merged Drizzle change, the API test connection can still lack the expected relation even when prior handoff notes say development schema setup succeeded. Repeated tier runs do not repair missing schema.

**Why:** Three bound validation runs observed the same missing preference table. Comparing the Replit development DB and the application test connection showed the same database/server and absent table; the documented, non-forced development `push` applied it.

**How to apply:** Before retrying a missing-relation failure, read-only check the table on the Replit development DB and the app's actual test connection. Only with explicit authorization, use the documented dev schema path, then verify the expected columns on both connections before rerunning the bound workload. Never use a production target or force push for this repair.

For an application task that does not authorize shared schema changes, use a disposable local PostgreSQL cluster for bound validation when the suite supports it. Seed only the current repository schema with the guarded push, restrict PostgreSQL to a private Unix socket, and stop and remove the cluster after the run.

**Why:** A clean local cluster exercises real PostgreSQL behavior and prevents stale shared schema from blocking unrelated work without changing anyone's development data.

**How to apply:** Set the validation process's database target to the private socket, verify the connection, run the same bound tier, and record the isolated target and results. Do not treat the result as proof that a shared database is up to date.

The owner chose to keep the existing Replit-managed development database rather than move to an external PostgreSQL service just to obtain a separate schema-push credential.

**Why:** The managed development database provides one connection credential. Requiring a second one blocked even non-schema merges at setup. In the verified development editor, `REPLIT_ENVIRONMENT` was `production`; it describes the platform and is not the deployment marker.

**How to apply:** Keep schema pushes non-forced on the managed path. Verify the workspace-local managed endpoint and development context together; do not trust a development flag alone or ask the user to duplicate the managed credential.
