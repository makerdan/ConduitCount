---
name: App Storage listing projections
description: A GCS SDK listing option changes the runtime result type without changing its apparent TypeScript type.
---

With the installed GCS SDK, passing `fields` to a bucket's file listing returns raw metadata rather than `File` handles, despite the listing type.

**Why:** Projecting only name, timestamp, and generation looks like a safe optimization but silently removes the methods a staging cleanup needs.

**How to apply:** Omit the projection when using `file.metadata` or `file.delete()`. If a projection is needed, explicitly consume raw metadata and construct a separate file handle with the appropriate generation precondition.
