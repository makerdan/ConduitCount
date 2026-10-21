---
name: PDF.js legacy worker setup
description: Compatibility notes for parsing PDFs in the Pipeyard Vite app and Node tests.
---

Use PDF.js's legacy build and bundle the matching worker through Vite's `?url` import. The generic build failed in the Node test runtime on a typed-array feature and its worker URL did not resolve as an app asset; the legacy build and explicit URL worked in both tests and the app build.

**Why:** The PDF parser must work in browser previews and in the Node-based regression suite without remote worker resolution or silent parsing fallbacks.

**How to apply:** Keep the parser and worker on matching legacy builds. When changing PDF.js versions or bundling, verify both a browser production build and the parser tests.
