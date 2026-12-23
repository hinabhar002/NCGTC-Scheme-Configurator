---
name: Replit preview MySQL
description: How the preview's private MySQL behaves; read before testing against the preview or changing its setup
---
The Replit dev preview runs MySQL mode against a private server; the published app does not.

- The first browser to open an empty preview database seeds it with that browser's saved schemes, and the database then overrides every browser's local copy.
  **Why:** screenshots or test writes can replace the user's preview drafts with seed or test data.
  **How to apply:** before testing, check whether the registry is empty; never wipe a database holding the user's work. Wipe only data you seeded into an empty one.
- The app user must use `mysql_native_password`: the Node driver refuses `caching_sha2_password` key retrieval without TLS.
