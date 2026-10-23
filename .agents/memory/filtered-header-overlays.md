---
name: Filtered-header overlays
description: Why viewport dialogs opened by shell controls must escape the header containing block.
---

Render viewport overlays outside ancestors with backdrop filters or transforms, rather than relying only on fixed positioning and viewport height limits.

**Why:** A workspace dialog opened inside the blurred shell header was positioned relative to that header, not the phone viewport. On a scrolled, short screen its create action was above the visible screen despite the dialog's height limit.

**How to apply:** When adding overlays to header controls, preserve a body-level portal or equivalent viewport-level host. Include a scrolled-page, short-height reachability check; an overflow-width assertion alone will not catch this failure.
