---
name: API contract storage
description: Persistence and seed-data constraints for the NCGTC API Collection.
---

The API Collection's seed contract data belongs in code. User edits may persist in browser storage for that browser, but they must not be moved to a database or treated as shared across browsers.

**Why:** The user explicitly requires hardcoded data and no database, and chose this browser as the scope for interactive edits.

**How to apply:** Keep contract defaults source-controlled, make browser-only persistence clear in the UI, and preserve the no-database constraint when expanding this feature.
