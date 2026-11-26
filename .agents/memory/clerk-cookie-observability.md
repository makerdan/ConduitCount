---
name: Clerk cookie observability
description: Managed preview browser instrumentation may omit the Cookie request header even when an authenticated request succeeds.
---

Do not infer that Clerk web auth needs bearer tokens merely because Playwright's
request-header view omits `Cookie`.

**Why:** In the managed development preview, an authenticated protected API GET
returned HTTP 200 without an Authorization header, and the browser cookie jar
contained a Clerk session cookie applicable to that API URL, yet Playwright's
`allHeaders()` did not expose its Cookie header.

**How to apply:** Keep the canonical cookie-based web flow. Distinguish observed
browser session state and successful API authorization from direct wire-level
cookie evidence. Report the latter as not verified when instrumentation cannot
observe it; do not add token handling or claim a missing header proves no cookie
was sent. Never print cookie values.
