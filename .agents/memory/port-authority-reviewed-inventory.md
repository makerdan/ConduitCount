---
name: Port Authority reviewed script inventories
description: Avoid serial retries when exact package-script inventory checks reveal stale entries.
---

When an exact reviewed package-script inventory fails, compare the full `scripts` objects for every manifest covered by the check before editing the reviewed map. A passing correction for the first difference can expose another existing omission on the next full workload.

**Why:** Multiple omissions in different manifests caused separate full-tier retries even though they belonged to the same inventory mismatch.

**How to apply:** Read every covered manifest, identify all existing omitted aliases and unexpected entries, then amend the scope and Regression Guard once for the complete set. Keep package commands unchanged and retain fixtures that reject newly added or changed aliases.
