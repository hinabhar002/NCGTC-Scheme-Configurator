---
name: NCGTC UI design parity
description: Preserve the original React visual design while maintaining the Java-compatible vanilla UI.
---

When restoring or maintaining the NCGTC Java 8-compatible UI, use the original React screens and CSS as the visual reference. Match each screen's content hierarchy, copy, layout, component treatment, and responsive behavior; shared colors and the logo alone are not enough. Keep the Java server, local launcher, routes, browser-local persistence, and existing workflows unchanged unless explicitly requested.

**Why:** The user explicitly corrected a redesign and asked to keep the previous design; replacing it with a new visual direction did not meet their request.

**How to apply:** Before changing a visual screen, inspect its original React page and CSS, then compare the updated responsive layouts. Do not introduce a new visual direction or change the interaction architecture during a parity task.
