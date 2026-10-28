---
name: Development schema drift
description: What to check when a merged development schema change is still missing from the API test database.
---

After a merged Drizzle change, the API test connection can still lack the expected relation even when prior handoff notes say development schema setup succeeded. Repeated tier runs do not repair missing schema.

**Why:** Three bound validation runs observed the same missing preference table. Comparing the Replit development DB and the application test connection showed the same database/server and absent table; the documented, non-forced development `push` applied it.

**How to apply:** Before retrying a missing-relation failure, read-only check the table on the Replit development DB and the app's actual test connection. Only with explicit authorization, use the documented dev schema path, then verify the expected columns on both connections before rerunning the bound workload. Never use a production target or force push for this repair.
