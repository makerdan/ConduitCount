---
name: Node filesystem monitoring
description: Why strict Node permission mode cannot test fsync-dependent storage unchanged.
---

Node 24's filesystem permission mode disables `fsync`, even for files within an
allowed write directory. Do not remove real synchronization from storage code
just to make a permission-constrained fixture pass.

**Why:** A local-write-boundary fixture reached its allowed contract snapshot
write but failed at synchronization rather than at a path violation.

**How to apply:** When testing fsync-dependent storage, use a fixture-only
mutation monitor with explicit failing nonlocal-write controls, retaining real
sync calls. Disclose that this is not a sandbox for arbitrary child workloads.
