---
name: Pipeyard math-only rule
description: Product constraint that all pipeyard counts and inventory totals use exact deterministic arithmetic.
---

Pipeyard Count must remain strictly math-based. Do not add AI estimates, inferred counts, or nondeterministic inventory totals.

**Why:** The user explicitly requires exact math-based counting.

**How to apply:** Derive totals only from saved piece, bundle, lift, and item-length inputs; show formulas/results without prediction or inference.
