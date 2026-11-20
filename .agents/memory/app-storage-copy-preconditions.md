---
name: App Storage copy preconditions
description: Preserve the provider's exact source generation and destination precondition when copying uploaded objects.
---

Keep provider generation identifiers as decimal strings when they must match exactly. In the installed GCS SDK, a `File` constructor parses a string generation as a JavaScript number, and `File.copy` can resume a rewrite with only the rewrite token and without explicitly passing the original destination precondition.

**Why:** Rounding a generation can select the wrong version or reject a valid one. A precondition omitted from a later request is not a reliable create-only boundary.

**How to apply:** For small objects copied within the same bucket, pass the exact source generation and create-only destination precondition together on a single provider copy operation. Verify the final destination before treating it as saved.
