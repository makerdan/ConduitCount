---
name: Clerk browser test protection
description: Why managed Clerk sign-up automation needs the official testing-token flow.
---

Headless browser sign-up on the managed Clerk development preview can stop at Clerk's "Verifying your request" bot-protection challenge before email verification. A `+clerk_test` address and fixed OTP alone do not bypass this challenge.

**Why:** A real sign-up attempt reached `protect-check` before producing a signed-in session; retrying or changing browser selectors cannot complete that protection.

**How to apply:** For future real-provider sign-up tests, use Clerk's official testing-token setup with a short-lived token kept out of source control and logs. Do not disable or work around provider bot protection.
