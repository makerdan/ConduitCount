---
name: SheetJS advisory metadata
description: Why OSV can report patched official SheetJS releases as vulnerable.
---

SheetJS's old npm advisories can have unbounded machine-readable affected ranges,
even though their descriptions name fixed releases available from the publisher's
official distribution. Compare the installed upstream version with the advisory
description; do not conceal warnings by renaming the dependency or claiming every
scanner is clean.

**Why:** The Replit dependency scanner still flagged the official patched release
while pnpm's audit was clean. This is a metadata discrepancy, not permission to
suppress findings without examining their actual fixed-version evidence.

**How to apply:** For future spreadsheet dependency updates, retain explicit
publisher provenance and integrity and report residual scanner findings separately
from the determination that the underlying issue is patched.
