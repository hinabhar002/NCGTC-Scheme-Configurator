---
name: Scheme validation and storage target
description: User-defined architecture for scheme metadata, module validations, shared responses, masters, and MLI records.
---

The target scheme model uses a scheme master linked to field definitions and audit history. Each module has one shared response table across schemes, with response rows mapped by scheme code. Each module also has one validation stored procedure with a separate scheme-code branch, so New CG, claims, NPA, and other modules can have independent rules. Module rules may inspect related application tables and fields, not only fields on the current form. Master data is persisted per master; reuploads add or update rows in that master's existing table, while a newly defined master gets its own table. MLI records and MLI users are persisted separately, with users linked to their MLI.

**Why:** The user described this as the intended data model for the NCGTC configurator and corrected an earlier design that focused narrowly on claim approval.

**How to apply:** Treat this as the target architecture when discussing or changing scheme persistence and validation. Before implementing shared module tables, decide how to represent different field sets or incompatible field types across schemes. Do not execute unchecked user-entered SQL; support broad read-only validation queries through a constrained, validated representation.
