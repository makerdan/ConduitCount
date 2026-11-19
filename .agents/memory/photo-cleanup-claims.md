---
name: Photo cleanup claims
description: How to order photo persistence and deletion across PostgreSQL and object storage.
---

Make the claim and upload-grant revocation durable before removing the bytes.
Attachment writers must share the claim's lock from a fresh eligibility check
through commit, even if they verified the bytes earlier.

**Why:** Bytes can disappear after verification but before a save commits.
Deleting bytes inside a database transaction does not fix this: a rollback
can restore the database grant, but cannot restore the bytes. Cascading a
retry claim with its parent set can also lose recovery after a provider failure.

**How to apply:** Check all attachment stores under the grant lock, then commit
revocation and a retry record together. Delete only the inspected object
generation. Do not activate cleanup while older writers are still running.
