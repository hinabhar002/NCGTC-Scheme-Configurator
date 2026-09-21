---
name: API collection testing
description: Safe testing behavior for the scheme API collection
---

The API Collection should default to the local sandbox when users click Send. UAT or production-like URLs must remain an explicit environment choice and editable request target, not the default.

**Why:** The collection is intended to be usable by anyone, while real gateway credentials and production side effects must not be required for a first test.

**How to apply:** Keep sandbox responses clearly labeled, route them through the API server, and preserve the editable URL/token controls for authorized UAT testing.