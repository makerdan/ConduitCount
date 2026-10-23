---
name: Area-first count compatibility
description: Storage compatibility rule for primary-only sessions and location-scoped area-first counts.
---

Keep existing count lines as the source for legacy primary-only sessions. New sessions store each location's item quantities independently, and API reads expose legacy lines as the primary location. If secondary locations are added to a legacy session that has no physical primary row, keep its primary virtual and continue accepting primary writes through the legacy count-line store.

**Why:** This preserves historical sessions without a destructive data migration or copying counts into multiple locations, while allowing exact, independent area totals. Materializing the legacy primary row would hide or duplicate its existing values.

**How to apply:** When changing session reads, writes, or summaries, continue to include legacy lines as primary counts and aggregate new location rows exactly once per location. Permit legacy primary saves only when the session has no physical primary location; otherwise require location-scoped saves.
