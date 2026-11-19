---
name: Internal barcode boundaries
description: Product scope and identity rules for reusable shelf and catalog labels.
---

Internal SKU and shelf labels identify app-owned records, never manufacturer
UPC/EAN/GTIN mappings. Scanning selects where a user enters a deterministic count;
it does not detect or estimate quantities, and it never grants access to a Yard.

**Why:** The requested barcode workflow explicitly excludes manufacturer mappings,
automatic quantity detection and changes to private/workspace access.

**How to apply:** Resolve codes in the active authorized Yard and retain distinct
item/shelf types. Do not infer vendor mappings from SKU text.

Copying count history to another Yard preserves shelf-named locations and exact
quantities, but does not reuse the source Yard's reusable shelf/barcode identity.
Any future explicit shelf-copy feature must create target-local identities.

**Why:** Reusing a private shelf identity in a shared Yard would make one printed
label ambiguously refer to multiple access scopes. Historical count copying is
not authorization to share the original reusable location.

**How to apply:** Keep historical location snapshots independent of reusable
shelf identity when crossing Yard boundaries; change this only with explicit
product requirements that preserve unambiguous scope.
