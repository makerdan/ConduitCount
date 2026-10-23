---
name: Nested Node test context
description: An observed Node subprocess testing pitfall that can invalidate negative-control evidence.
---

When a Node test launches another standalone Node test runner, do not assume
the subprocess executes normally merely because its command includes `--test`.
Inherited `NODE_TEST_CONTEXT=child-v8` can suppress normal sentinel execution.

**Why:** In this environment, intentionally throwing subprocess test cases
returned zero until the inherited test context was removed at the disposable
fixture boundary. Positive command/discovery assertions alone missed this.

**How to apply:** For nested test-runner fixtures, isolate the standalone child
environment and require an intentionally failing sentinel to return nonzero.
Keep this fixture isolation separate from production admission or workload flags.
