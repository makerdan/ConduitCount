---
name: Transaction pool starvation
description: Why validation inside a transaction must not acquire another pooled connection.
---

Validation invoked while a transaction is open must reuse that transaction's
database connection instead of querying through the global pool.

**Why:** If concurrent requests each hold one transaction connection and then
request a second connection for validation, they can fill the pool and wait
indefinitely for one another. Empty-photo save tests do not exercise this risk.

**How to apply:** When moving count-save or other validation work into a
transaction, trace its nested database helpers too. Cover nonempty validation
inputs at full pool occupancy; make an unexpected extra checkout fail promptly
in the test rather than leaving a genuinely deadlocked test process.
