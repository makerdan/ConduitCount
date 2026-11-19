---
name: Catalog uniqueness follows Yards
description: Why catalog deduplication must follow each Yard rather than the creator across Yards.
---

The same vendor/SKU may exist in one person's private Yard and another Yard
they own. Treat private and shared catalogs as different uniqueness scopes.

**Why:** A private-to-shared copy intentionally preserves vendor/SKU and keeps
the private source. Deduplicating globally by the creating user prevents the
copy and can make independent catalogs reject legitimate items.

**How to apply:** Preserve private deduplication by account and shared
deduplication by Yard. For SQL conflict inference, include the private-index
predicate rather than removing the private scope or swallowing all conflicts.

Give a replacement index a distinct name when changing a PostgreSQL index
predicate through Drizzle Kit's schema push.

**Why:** The push comparison omits existing index predicates, so changing only
the predicate can work on an empty database while silently leaving the old
index in place on an installed database.

**How to apply:** Verify the non-forced push against a disposable database
containing the old index and representative rows, not just a fresh schema.
