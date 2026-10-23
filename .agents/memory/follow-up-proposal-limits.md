---
name: Follow-up proposal limits
description: Confirmed host description limit when publishing complete admitted follow-up plans.
---

Budget the entire follow-up description, including the complete sealed plan and retrieval metadata, below 4,000 characters before attempting publication.

**Why:** The dedicated host proposal callback enforces a 4,000-character description limit. Generated gate plans can consume nearly all of it. Appended revision/hash and handoff context pushed otherwise valid plans over the limit.

**How to apply:** Measure the final payload before the one-shot call. Keep preparation wording concise, preferably leaving several hundred characters for metadata. If an existing sealed candidate is too long, use a supported wording amendment and guard it again; do not truncate its required sections or replace the full plan with a pointer.
