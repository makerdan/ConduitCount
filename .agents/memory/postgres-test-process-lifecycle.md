---
name: Disposable PostgreSQL test lifecycle
description: Avoid hanging local database fixtures when a test owns its PostgreSQL process.
---

Run disposable PostgreSQL as a foreground child owned by the test, with bounded readiness checks and explicit shutdown, rather than starting it through daemonized `pg_ctl` from `spawnSync`.

**Why:** The daemon can inherit the parent's captured stdout/stderr pipes. `spawnSync` then waits for pipe closure and times out even though PostgreSQL started, obscuring the actual test result.

**How to apply:** Use this for isolated local PostgreSQL integration fixtures. Keep the target loopback-only, separate it from ambient database credentials, and always clean up the owned process and temporary cluster.
