---
name: Count footage snapshots
description: Compatibility rule for footage totals when catalog stock lengths change.
---

New count lines capture the catalog stock length when the line is first saved. Later quantity edits preserve that saved length. Catalog rows pre-created as blank location placeholders remain unsnapshotted until a count is saved.

Rows whose saved length is null use the current catalog length. This keeps preexisting sessions' behavior unchanged because their original lengths cannot be recovered reliably.

Count-line responses must carry the snapshot so edited previews and exports show the same stock length as saved totals. Keep the null fallback explicit in clients as well as server calculations.

**Why:** Catalog edits must not silently alter known historical totals, while existing rows need a non-destructive compatibility behavior.

**How to apply:** When changing count persistence, API contracts, previews, exports, totals, or private-yard copies, preserve non-null snapshots and keep null fallback behavior explicit.
