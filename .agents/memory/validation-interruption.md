---
name: Validation interruption
description: Background-shell cancellation may terminate the validation supervisor before it records interruption and releases its lock.
---

Do not assume that stopping a tracked background shell delivers a graceful signal to a nested validation supervisor.

**Why:** Shell cancellation terminated an active runner before its signal finalizer persisted an incomplete result or released the lock, despite the runner implementing signal handling. The project's recovery capability only supported previous-boot locks, leaving this same-boot interruption dependent on owner-directed maintenance.

**How to apply:** Prefer letting bounded validation finish before changing its inputs. If cancellation is necessary, verify the supervisor's result, cleanup, and lock release instead of assuming them. Never delete the lock, reallocate the task identity, or bypass admission to rerun; inspect the current supported recovery route.
