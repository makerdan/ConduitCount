---
name: Area-first count compatibility
description: Storage compatibility rule for primary-only sessions and location-scoped area-first counts.
---

Keep existing count lines as the source for legacy primary-only sessions. New sessions store each location's item quantities independently, and API reads expose legacy lines as the primary location.

**Why:** This preserves historical sessions without a destructive data migration or copying counts into multiple locations, while allowing exact, independent area totals.

**How to apply:** When changing session reads, writes, or summaries, continue to include legacy lines as primary counts and aggregate new location rows exactly once per location.
