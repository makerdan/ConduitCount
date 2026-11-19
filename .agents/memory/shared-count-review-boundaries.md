---
name: Shared count review boundaries
description: Compatibility and integrity rules for shared count refresh and reviewed photo application.
---

Keep the live editor's exact Yard match separate from account/history session
reads. An authorized historical read can still show the session without exposing
the other Yard's map pins; the live editor cannot operate outside its selected Yard.

**Why:** Applying the live scope check to the old read contract broke the
authorized historical reader's ability to receive the session with an empty map
pin list. Automatically rebasing dirty count forms after a photo apply likewise
risks silently changing the counter's intended inputs.

**How to apply:** Preserve the explicit live scope on refresh and sends. For a
reviewed photo apply, bind the saved set, affected destination line versions, and
effective stock lengths. If relevant data changes, require review rather than
updating the basis silently or adding quantities to an unsaved draft.
