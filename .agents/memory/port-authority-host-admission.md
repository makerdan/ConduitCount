---
name: Port Authority host admission
description: Distinguish managed development app health from admission of canonical runtime templates.
---

A healthy development workflow does not establish that the task host is admitted
by Port Authority. Host-admission conclusions depend on the selected package's
actual contract and must not be carried across package updates without checking.

**Why:** Earlier templates denied the platform's `REPLIT_ENVIRONMENT=production`
marker even in a development workspace; later packages corrected that false
positive. The old denial is historical evidence, not a permanent host limitation.

**How to apply:** Check actual context and the selected contract without stripping
markers. Preserve genuine deployment denials. Separate service-health observations,
source staging and template activation; neither a historical denial nor a passing
fixture establishes current host activation.
