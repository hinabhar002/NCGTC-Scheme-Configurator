---
name: Local runtime requirements
description: Durable runtime constraints for the NCGTC scheme configurator.
---

The NCGTC local application must run on Java 8-compatible server code and a plain HTML, CSS, and JavaScript UI. Keep local operation independent of Node.js, Maven, and a database; editable data remains in the current browser profile.

**Why:** the user chose a Java 8 local replacement while requiring existing screens and browser-local persistence.

**How to apply:** preserve the JDK-only local launcher and avoid adding database or Node/Maven runtime prerequisites to the local setup. Replit's Vite preview/build may remain a development convenience, but local use must not depend on it.
