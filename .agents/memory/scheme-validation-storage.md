---
name: Scheme validation and storage target
description: User-defined architecture for scheme metadata, module validations, shared responses, masters, and MLI records.
---

The target scheme model uses a scheme master linked to field definitions and audit history. Each module has one shared response table across schemes, with response rows mapped by scheme code and scheme-specific fields represented as physical columns. Each module also has one validation stored procedure with a separate scheme-code branch, so New CG, claims, NPA, and other modules can have independent rules. Module rules may inspect related application tables and fields, not only fields on the current form. The validation authoring choice is a restricted, read-only SQL editor that can inspect application-owned tables. Master data is persisted per master; reuploads add or update rows in that master's existing table, while a newly defined master gets its own table. MLI records and MLI users are persisted separately, with users linked to their MLI.

**Why:** The user described this as the intended data model for the NCGTC configurator and corrected an earlier design that focused narrowly on claim approval.

**How to apply:** Treat this as the target architecture when discussing or changing scheme persistence and validation. Namespace scheme-specific module columns to handle different field sets and incompatible types. Do not execute unchecked user-entered SQL; parse and validate read-only queries against application-owned tables before compiling them into module procedures.

## MySQL DDL compatibility

Avoid literal `DEFAULT` values on `TEXT`, `LONGTEXT`, or `JSON` columns. MySQL 8.0.39 rejects them during table creation; nullable columns with explicit values on insert work for the current scheme-field validation data.

**Why:** Local initialization stopped at the scheme field table, leaving only the first four core tables created.

**How to apply:** Keep validation text columns nullable without defaults, and mirror schema changes in the local initializer and backup/restore integration fixtures.

MySQL 8 treats `ROW_NUMBER` as reserved. Quote the `row_number` column in schema definitions and every SQL query that references it.

**Why:** Local API startup failed while creating the shared response index table.

**How to apply:** Keep the existing column name for compatibility, but escape it with backticks in MySQL DDL, selects, and inserts.

## Routine identifier collations

Generated MySQL procedure parameters and cursor variables for scheme, module, stage, batch, and row identifiers use `VARBINARY`, and MLI identifiers use byte-exact equality when joined across tables.

**Why:** Existing tables and stored routines can retain different `utf8mb4` collations, which makes otherwise valid Excel validation comparisons fail with an illegal-mix error.

**How to apply:** Keep generated identifier parameters binary-safe. When SQL compares text columns across tables, make the intended comparison semantics explicit instead of relying on inherited database defaults.

## Generated workflow module IDs

Validation procedure branches must accept both `scheme-workflow-<slug>` and `workflow-<slug>` module IDs for configured scheme workflows.

**Why:** The MLI portal can publish workflow-generated API modules with the shorter `workflow-` prefix; without that alias, each batch row fails with “No scheme validation branch is configured for this module.”

**How to apply:** When adding or changing a published workflow ID format, update `moduleIdPatterns` and its regression coverage so single-record and Excel submissions reach the same validation branch.
