---
name: Forced disclosure mounting
description: Radix disclosure presence can disagree with aria-expanded when content is forced to remain mounted.
---

Do not infer that forced-mounted Radix Collapsible content is hidden from its closed state or the trigger's `aria-expanded` value.

**Why:** Radix's presence state treats forced-mounted content as present; this can leave descendants visible even though the trigger correctly reports closed. Testing only the trigger misses the user-visible defect.

**How to apply:** If preserving mounted card/form state requires `forceMount`, explicitly control content visibility and verify that closed descendants are actually hidden and unavailable to keyboard navigation. Otherwise allow the normal unmounting behavior.
