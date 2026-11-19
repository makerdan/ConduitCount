---
name: Scoped preview data edits
description: How to establish the target for one-time maintenance in the user's linked development preview.
---

Do not infer the development data target or current Yard from a running task workflow, an earlier task's Yard, or a familiar Yard name alone.

**Why:** A task fork can access a development database without proving it is the linked preview's database. Also, a user's selected Yard is held in their browser tab; opening the catalog signed in as an administrator may populate missing defaults.

**How to apply:** Get the exact preview URL and whether the selected Yard is private or shared. Compare the linked host to the running preview and corroborate the app's development connection with a non-secret read-only catalog fingerprint. Verify the specific owner or workspace unambiguously rather than assuming a private default label is unique. Avoid read routes with seed side effects for a read-only preview; if evidence does not distinguish the target, stop before writing.
