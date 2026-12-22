---
name: API contract storage
description: Persistence and seed-data constraints for the NCGTC API Collection.
---

The local Windows app uses MySQL for scheme master records, field definitions and validation rules, MLI records and scheme assignments, and MLI responses. The Replit preview remains in memory mode. The API Collection's seed contract data belongs in code; user contract edits may persist in that browser, but must not be moved to MySQL or treated as shared across browsers.

**Why:** The user asked for local MySQL persistence for scheme/MLI workflows while the existing API Collection contract storage remains browser-local.

**How to apply:** Keep API contract defaults source-controlled and browser edits local. Persist scheme, field, MLI, assignment, and response data only in the local Windows MySQL mode; do not connect the Replit preview to that machine's database.
