---
name: ZIP stream integrity
description: Verifier requirements for detecting truncated compressed members.
---

For compressed ZIP members, reading the declared uncompressed size and checking the digest or CRC may not prove the compressed stream reached its end. Check that all compressed bytes were consumed and the decompressor reached EOF, in addition to validating the payload.

**Why:** ZIP readers can expose decoded bytes before confirming that a compressed stream is complete; accepting a prefix risks treating damaged package content as verified.

**How to apply:** When changing archive verification, test payload-byte corruption and compressed-stream truncation separately, including cases where archive metadata remains readable.
