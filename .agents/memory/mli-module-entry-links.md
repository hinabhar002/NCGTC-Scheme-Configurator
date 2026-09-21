---
name: MLI module entry links
description: Durable behavior for linking published generated API modules to MLI submission entry.
---

Published generated API modules should expose a stable application route for MLI entry rather than only an API endpoint path. The entry form should use configured scheme fields when available and fall back to the module’s published request contract when a legacy or seeded scheme has no scheme-specific fields.

**Why:** API modules and scheme configuration are maintained as separate representations, and older schemes can have a published contract without a populated scheme field list. Treating either representation as complete causes the MLI link to open an empty form.

**How to apply:** Keep the module ID and scheme code in the route, preserve the existing submission validation/store, and derive fallback fields from a published non-GET module endpoint while excluding path-only scheme identifiers.