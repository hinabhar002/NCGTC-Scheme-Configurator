---
name: Frontend build environment
description: Environment requirements for building the scheme configurator artifact.
---

The scheme configurator build expects `PORT` and `BASE_PATH` to be supplied in the build environment.

**Why:** The Vite configuration validates the preview server settings instead of silently choosing defaults, so an otherwise valid production build fails when those variables are absent.

**How to apply:** Set the workflow/build port and base path before running the frontend production build or related verification.