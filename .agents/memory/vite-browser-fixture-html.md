---
name: Vite browser fixture HTML
description: Avoid a runtime syntax error from injected preview scripts in synthetic browser fixtures.
---

Give Vite browser fixtures a complete HTML document with explicit `head` and `body` elements when running the project's normal preview plugins.

**Why:** With a bare markup fragment, the preview banner was injected inside another script's string. The React UI mounted, but the preview runtime overlay reported a syntax error and intercepted pointer events.

**How to apply:** If a loopback fixture renders but taps are blocked by a Vite overlay, inspect the transformed HTML and parse its inline scripts before loosening locators or hiding the overlay.
