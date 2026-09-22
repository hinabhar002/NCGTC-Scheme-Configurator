---
name: MLI portal regression timing
description: Durable testing guidance for stable module routes and API-backed submission counts.
---

Keep MLI portal regression checks tied to the module-specific URL when a module is selected, and wait for the selected module workspace before asserting the submission count after a reload.

**Why:** The portal now hydrates submissions from PostgreSQL asynchronously, so an element can exist while its count still reflects the initial loading state. Stable module URLs also intentionally remain under `/mli-portal/<scheme>/<module>`.

**How to apply:** In browser checks, assert the selected module heading first, then read the count; accept both the root portal and module-specific portal paths where navigation is intentionally flexible.