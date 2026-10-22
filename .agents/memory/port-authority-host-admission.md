---
name: Port Authority host admission
description: Distinguish managed development app health from admission of canonical runtime templates.
---

A healthy development workflow does not establish that the task host is admitted
by Port Authority. In this environment, development workflows have run successfully
while the task shell retained `REPLIT_ENVIRONMENT=production`.

**Why:** The canonical core templates correctly denied that real marker even
though the managed development API and web app were healthy. Treating app health
or `NODE_ENV=development` as overriding evidence would bypass a required guard.

**How to apply:** Check the actual context without stripping markers. Separate
service-health observations, source staging and template activation. Report
unsupported activation as blocked; do not infer a development exception or
enable advanced authority to make it pass.
