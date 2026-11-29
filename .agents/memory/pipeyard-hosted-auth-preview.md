---
name: Hosted auth preview prerequisite
description: The Pipeyard UI validation includes real sign-in/sign-up checks against the Replit preview domain.
---

Before running `test-standard-plus`, confirm both managed Pipeyard web and API workflows are running when hosted-auth tests are included. The tests use real preview routes, not just isolated fixtures. A stopped web workflow causes preview navigation failures; a stopped API produces 502 where signed-out checks expect 401 and authenticated session checks expect 200.

**Why:** On 2026-10-24 the web workflow was stopped, causing hosted-auth preview failures. On 2026-11-29 public pages loaded but the API workflow was stopped, so both real anonymous and signed-in API checks received 502. Isolated fixture tests can pass in either situation.

**How to apply:** Check both managed workflows before diagnosing hosted-auth failures as application regressions. Start the stopped existing workflow and verify the relevant preview endpoint before rerunning the bound tier; a healthy public sign-in page alone does not establish API readiness.

The hosted signed-in Clerk profile check can also fail with the mobile **Security** navigation partially off-screen, even when public sign-in and sign-up load.

**Why:** This failure was independently observed during changes confined to count photos and Item Catalog cards; the account route, styles, and hosted fixture were untouched.

**How to apply:** Compare the exact reachability assertion with the previous observation in the manual photo pile counting handoff. Keep the full tier's observed result distinct from the affected feature's test results; do not treat a passing retry as proof of provenance or silently drop the hosted case.
