---
name: Filtered-header overlays
description: Why viewport dialogs opened by shell controls must escape the header containing block.
---

Render viewport overlays outside ancestors with backdrop filters or transforms, rather than relying only on fixed positioning and viewport height limits.

**Why:** A workspace dialog opened inside the blurred shell header was positioned relative to that header, not the phone viewport. On a scrolled, short screen its create action was above the visible screen despite the dialog's height limit.

**How to apply:** When adding overlays to header controls, preserve a body-level portal or equivalent viewport-level host. Include a scrolled-page, short-height reachability check; an overflow-width assertion alone will not catch this failure.

For menu-to-dialog transitions, keep focus and pointer ownership explicit and
test repeated touch reentry, not only the first opening.

**Why:** An animated menu's focus and pointer layers can remain mounted after
its open state becomes false. They can reclaim focus after a new dialog's
input has received it; preventing only final return-focus does not end those
layers' lifetimes.

**How to apply:** Open a separate dialog from the menu's completed close
lifecycle, not concurrently from item selection. Prevent the menu's default
return-focus only for that handoff, then return focus to the trigger when the
dialog closes. Test repeated reentry and actual input/return focus. Wait for
observable pending/closed states rather than assuming an intercepted request
proves React has committed its pending render.
