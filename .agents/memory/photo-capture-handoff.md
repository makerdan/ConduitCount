---
name: Photo capture handoff
description: What makes a captured set ready for review, including after a lost acknowledgement.
---

Only tell the user a capture is ready after the server verifies and saves the photos, or an authorized read confirms that the original target has the exact saved paths.

**Why:** A successful file transfer does not persist a photo set. The save itself can also succeed even when its acknowledgement never reaches the phone. Retrying against a new set or assuming success can duplicate a handoff or send a teammate to an empty set.

**How to apply:** Keep retries tied to the original Yard, session, location, and set. Reconcile an uncertain save before writing again, and never silently substitute another set if the requested one is gone.
