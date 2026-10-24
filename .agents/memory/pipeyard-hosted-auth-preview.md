---
name: Hosted auth preview prerequisite
description: The Pipeyard UI validation includes real sign-in/sign-up checks against the Replit preview domain.
---

Before running `test-standard-plus`, confirm the `artifacts/pipeyard-count: web` workflow is running when hosted-auth layout tests are included. If it is stopped, those tests receive `ERR_HTTP_RESPONSE_CODE_FAILURE` from the preview domain even though the test fixture and application source are unchanged.

**Why:** On 2026-10-24 the workflow was `not_started`, and the hosted-auth browser suite failed on preview requests. Starting the existing workflow made `/sign-in` return HTTP 200 and the complete bound tier passed.

**How to apply:** Check the managed Pipeyard web workflow before diagnosing hosted-auth test failures as application regressions; restart that existing workflow and verify the preview endpoint before rerunning the bound tier.
