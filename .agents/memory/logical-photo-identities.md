---
name: Logical photo identities
description: Why every downstream image consumer must distinguish logical attachment paths from approved storage bytes.
---

Treat attachment paths as logical identities, not direct storage sources. When
reading, copying or exporting count evidence, resolve the approved snapshot using
server-owned upload scope. A shared path prefix is not enough to distinguish
ordinary catalog uploads from count evidence.

**Why:** Existing persisted references and browser contracts intentionally retain
their identities when approved bytes move behind an immutable storage boundary.
A downstream private-Yard copy that reads raw staging can silently substitute a
replayed upload even when the normal protected read is safe.

**How to apply:** Trace every consumer when changing upload finalization or storage
resolution. Preserve approved bytes through private-to-shared copies and exports,
test both primary and area count evidence after image and HTML replays, and keep
ordinary catalog handling distinct. Missing legacy snapshots require validation,
not an unconditional fallback to staged bytes.
