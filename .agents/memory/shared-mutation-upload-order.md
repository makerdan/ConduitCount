---
name: Shared mutation callbacks and uploads
description: Why uploads that share one generated mutation hook must not assume per-call callbacks safely complete in parallel.
---

When multiple file uploads use `mutate` with per-call success/error callbacks from the same React Query mutation observer, parallel requests can leave an earlier file pending while a later request finishes. Use independently settling `mutateAsync` promises or a component-wide queue. Serializing each file selection separately is insufficient: another selection or retry can overlap its requests. Test overlapping selections and retries while URL requests are delayed.

**Why:** The photo-set browser flow showed one upload stuck at “uploading” when two signed-URL requests were started together through the same generated hook.

**How to apply:** Check callback ownership and settlement before parallelizing operations through a shared mutation hook; preserve independent file progress, failure, and retry state.
