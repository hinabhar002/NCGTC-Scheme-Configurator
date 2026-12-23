# NCGTC Database Workflow

This document describes the current local MySQL implementation in the NCGTC
Scheme Configurator: what an administrator creates manually, what the
application creates, the naming rules for generated objects, and how scheme,
master, MLI, validation, and submission data move through the database.

## The short answer

**You do not manually create the application tables or stored procedures.**
Before the first run, create the `ncgtc_local` database and a restricted
application user, configure the connection in `.env`, and start the local app.
The API creates the fixed tables on startup. It creates scheme-specific master,
module-response, legacy-mapped tables, and generated validation procedures when
the saved schemes require them.

An empty database can therefore show the fixed table names with zero rows. That
is expected until a scheme, MLI, master list, or response is saved through the
application.

## 1. One-time manual setup

1. Install MySQL Server and make sure it is running.
2. Run the database statement in `scripts/mysql-local-setup.sql`, or create the
   database in MySQL Workbench:

   ```sql
   CREATE DATABASE IF NOT EXISTS ncgtc_local
     CHARACTER SET utf8mb4
     COLLATE utf8mb4_unicode_ci;
   ```

3. Create the local application account and grant the permissions shown in
   `scripts/mysql-local-setup.sql`. The application needs table and routine
   privileges because it creates and alters its own tables and creates,
   replaces, and executes its generated validation procedures.
4. Copy `.env.example` to `.env` and set `MYSQL_HOST`, `MYSQL_PORT`,
   `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD`. For Git Bash use
   `cp .env.example .env`; for PowerShell use
   `Copy-Item .env.example .env`.
5. Run `pnpm install` once, then start the local application with
   `pnpm dev:local`.

Keep `.env` private and out of Git. Do not use a production database for local
development or integration tests.

### Manual versus automatic objects

| Object | Created by | When |
| --- | --- | --- |
| MySQL database `ncgtc_local` | Administrator | One-time setup |
| MySQL application user and grants | Administrator | One-time setup |
| Fixed application tables listed below | API initializer | Every startup, using `CREATE TABLE IF NOT EXISTS` |
| Additional supported columns on older fixed tables | API initializer | Startup, when a known column is missing |
| Per-master physical tables | API initializer or scheme save | When shared or scheme-specific masters exist |
| Shared module-response tables and scheme field columns | API initializer or scheme save | When saved scheme fields exist for a module |
| Legacy-mapped physical tables | API initializer or scheme save | When a saved scheme defines `dataTables` |
| `sp_validate_*` validation procedures | API initializer or scheme save | Based on the saved schemes and their module rules |

The application does not require a person to create `scheme_master`,
`mli_master`, `newcg_response`, master tables, or validation procedures by hand.

## 2. Startup and schema initialization

`pnpm dev:local` starts the API with `DATA_STORE=mysql` and points it at the
project `.env`. The API connects using the `MYSQL_*` values, then runs
`initializeMysqlStore()`.

On every startup, initialization:

1. Creates the fixed tables in the catalogue below if they do not exist.
2. Applies explicit additive column updates for supported older schemas. The
   initializer does not use a migration-version table and does not drop
   application tables.
3. Reads the saved scheme snapshots and shared master definitions.
4. Creates any required module-response, master, and legacy-mapped tables.
5. Adds missing scheme-specific columns to shared module-response tables.
6. Migrates older MLI user records from the `mli_master.users` JSON value into
   `mli_user` when needed.
7. Backfills module-response rows from `scheme_responses` for saved scheme
   versions when a shared module table is newly created or needs recovery.
8. Rebuilds the generated validation procedures for the current schemes.

If there are no saved schemes or master definitions, startup still creates the
fixed tables, but it has no reason to create scheme-dependent physical tables.

Replit preview does not connect to the user's local MySQL server. It uses the
project's in-memory preview mode. Use `pnpm dev:local` on the machine with the
configured `.env` to inspect or change the local MySQL database.

## 3. Fixed tables created at startup

These tables are created regardless of whether they contain rows yet.

### Scheme and audit data

| Table | What it stores |
| --- | --- |
| `scheme_master` | One current row per scheme. `data` contains the full scheme JSON snapshot; columns also store the scheme code, display name, status, and current version. |
| `scheme_versions` | Versioned JSON snapshots keyed by scheme code and version number. Existing version history is retained when a scheme changes or is removed. |
| `scheme_field_master` | Relational view of each current scheme's fields: key, label, type, requirement, descriptions, field validation, flow/module, master key, rules, and order. Rebuilt from the saved scheme snapshot when the registry is saved. |
| `scheme_audit_history` | Scheme creation, status, field, module-validation, and scheme-detail change events, with actor and timestamp. |

`scheme_master.data` and `scheme_versions.data` preserve the full editable
scheme definition. `scheme_field_master` makes current field metadata easier to
query; it is not a replacement for the snapshots.

### Master data

| Table | What it stores |
| --- | --- |
| `shared_master_data` | JSON definitions for shared master lists, including their keys, labels, sources, version dates, and rows. |
| `master_table_registry` | Maps a shared or scheme-specific master scope to its generated physical table name and display/source metadata. |

The actual lookup rows also live in one generated physical table per master.
See [Generated physical tables and procedures](#4-generated-physical-tables-and-procedures).

### MLI and scheme access

| Table | What it stores |
| --- | --- |
| `mli_master` | MLI/bank ID, bank code, name, sector, status, and a `users` JSON compatibility copy. |
| `mli_user` | Normalized MLI users, each linked to an MLI by `mli_id`; contains name, email, role, status, and timestamps. |
| `scheme_mli_access` | Scheme-to-MLI assignment pairs. |

The UI reads the normalized users from `mli_user` when available and falls back
to the JSON compatibility copy for older data.

### Responses and bulk uploads

| Table | What it stores |
| --- | --- |
| `scheme_responses` | Cross-module response index used by lists, reports, and approvals. Stores scheme/version, module, MLI, CGPAN, channel/source/row information, payload JSON, validation messages, status, approval decision, and timestamps. |
| `scheme_response_sequences` | Last generated CGPAN sequence by scheme code and year. |
| `scheme_submission_batches` | Bulk-upload batch metadata, validation/file messages, status, and timestamps. |
| `scheme_submission_batch_rows` | Staged workbook rows and their validation results, linked to the parent batch with a foreign key. |

### Module storage and validation metadata

| Table | What it stores |
| --- | --- |
| `module_response_table_registry` | Maps each canonical module key, such as `newcg`, to its shared physical response table. |
| `scheme_module_field_columns` | Maps a scheme/module/field/type to the physical column used in the shared module table. |
| `scheme_module_validations` | Current scheme-level module rules, including rule ID, target module, failure message, query text or structured conditions, and order. |
| `scheme_validation_procedure_registry` | Names of generated procedures owned by the configurator. Used to replace those procedures safely. |
| `scheme_module_validation_test_cases` | Reusable, explicitly marked test examples scoped to scheme/module/rule. These are not response records. |

## 4. Generated physical tables and procedures

Generated objects are created only when the saved scheme definitions require
them. They are still managed by the application; do not create them manually.

### Shared module-response tables

The application creates **one physical response table per module key**, shared
across schemes. It does not create one normal response table per scheme.
Examples include:

| Module key | Example table |
| --- | --- |
| `newcg` | `newcg_response` |
| `claim` | `claim_response` |
| `npa` | `npa_response` |
| `npa_standardization` | `npa_standardization_response` |
| `recovery_refund` | `recovery_refund_response` |
| `disbursement` | `disbursement_response` |

The exact module key is derived from the configured field flow. Unknown flows
use a normalized lowercase underscore key.

Each module table contains common response columns (`response_id`,
`scheme_code`, `scheme_version`, `module_id`, `mli_id`, `cgpan`, channel/source,
row number, payload, validation messages, status, approval data, and timestamps)
plus nullable scheme-specific field columns. This is a union of the physical
columns needed by schemes that use that module.

For each scheme field, the mapping registry points to a column shaped like:

```text
f_{scheme-code-slug}_{field-key-slug}_{sha256-8}
```

The hash distinguishes otherwise similar fields and types. Fields are
scheme-prefixed so different schemes can use different keys or MySQL types
without colliding. `scheme_module_field_columns` records the mapping. The
initializer/save path adds missing columns; it does not automatically drop old
columns when a field is removed, so historical data is not lost.

MySQL types are chosen from the scheme field type: numbers/currency use
`DECIMAL(30,8)`, percentages use `DECIMAL(12,6)`, booleans use `TINYINT(1)`,
dates use `DATE`, datetimes use `DATETIME(3)`, and other types use `LONGTEXT`.

### Physical master tables

Each shared master and each scheme-specific master gets its own physical lookup
table. It contains `master_code`, `label`, `is_active`, parent/state/district
codes, address, and `updated_at`.

Names are generated as:

```text
master_{scope-slug}_{sha256-8}
```

For a shared master, the readable scope is its master key. For a scheme-specific
master, it is `{scheme-code}_{master-key}`. The hash is derived from the full
scope, so a shared master and a scheme-specific master with the same key still
get different physical tables. `master_table_registry` maps the scope to the
physical table.

Master rows are inserted or updated by `master_code`. Re-uploading existing
codes updates their labels/status/parent data in the existing table; new codes
are inserted. Rows omitted from a later upload are not automatically deleted.
Deactivate a value when it should remain stored but no longer be selectable.

### Legacy-mapped tables

Some imported schemes define legacy `dataTables`, including source columns and
module/flow mappings. The application creates physical tables from those
definitions and writes mapped module values to them.

- The scheme code `ECLGS` keeps the original logical table name.
- A copied/other scheme gets a namespaced name shaped like:

  ```text
  {logical-table}_{scheme-code-slug}_{sha256-8}
  ```

  The readable scheme-code part is truncated to fit MySQL's 64-character
  identifier limit. The hash includes the scheme code and scheme ID.

This preserves the original ECLGS table names while keeping copied scheme
tables separate. These tables are created during startup for saved schemes and
during scheme saves. The scheme's `dataTables` definition is in its JSON
snapshot; there is no separate legacy-table registry.

### Generated validation procedures

The application compiles saved field and module validations into stored
procedures. A procedure can contain separate branches for multiple scheme
codes, and each branch targets a module. Custom SQL rules are restricted,
validated read-only queries; their result blocks or permits the response
according to the configured rule.
A module rule can inspect related data from other workflows. `scheme_responses`
is the cross-module index; its scheme, module, CGPAN, approval, and JSON payload
columns let a rule check earlier responses for the same scheme/application.

Procedure names follow these rules:

- New CG: `sp_validate_newcg`
- NPA: `sp_validate_npa`
- Other module keys: `sp_validate_{module-key}_{sha1-8}`
- New CG bulk upload: `sp_validate_newcg_batch`

`scheme_validation_procedure_registry` tracks configurator-owned procedures.
On startup or when saved schemes change, the API replaces only its registered
procedures. If a required procedure name already exists in MySQL but is not in
that registry, the API refuses to overwrite it. Check ownership before
manually removing or renaming any older procedures in Workbench.

## 5. End-to-end data flow

```text
Administrator creates DB/user
        |
        v
pnpm dev:local -> API connects -> fixed tables + required generated objects
        |
        +--> Save scheme -> scheme snapshot/version/audit/fields/rules/access
        |                   + master tables + module columns + legacy tables
        |                   + generated validation procedures
        |
        +--> Save MLI/users -> mli_master + mli_user
        |
        +--> Upload/update master values -> shared_master_data + master table rows
        |
        +--> MLI form submission -> validation -> module table + scheme_responses
        |                          + mapped legacy table, in one transaction
        |
        +--> Bulk Excel -> batch tables -> validate -> user commits
                                   -> same response destinations as form entry
```

### A. Create or edit a scheme

1. The editor sends the scheme registry snapshot to the local API.
2. Before the data transaction, the API checks/generates any required physical
   legacy tables, shared module-response tables/columns, and master tables.
3. In a transaction, the API writes:
   - the full current snapshot to `scheme_master`;
   - a new row to `scheme_versions` when the scheme is new or its snapshot
     changed;
   - current field definitions to `scheme_field_master`;
   - module rules to `scheme_module_validations`;
   - assigned MLIs to `scheme_mli_access`;
   - MLI institutions and users to `mli_master` and `mli_user`;
   - audit events to `scheme_audit_history`;
   - shared master definitions to `shared_master_data`.
4. Physical master values are upserted into their generated tables.
5. If saved schemes changed, generated procedures are replaced after the data
   transaction.

The registry save synchronizes the current scheme/field/access/rule/MLI snapshot:
some current-state tables are cleared and repopulated from that snapshot.
Response rows, version history, and audit history are not part of that
replacement.

### B. Create or re-upload master data

The master definition is stored in `shared_master_data` for shared lists and in
the scheme JSON for scheme-specific lists. The API creates the corresponding
physical `master_*` table and records its name in `master_table_registry`.
Lookup rows are upserted by `master_code`, so a new row goes into the existing
table when the scope/key is unchanged.

### C. Add an MLI or MLI user

Saving the registry writes institution details into `mli_master`. Each user is
written as a separate `mli_user` row linked by `mli_id`; the users array is also
kept in `mli_master.users` for compatibility. Scheme access is written as
`(scheme_code, mli_id)` rows in `scheme_mli_access`.

### D. Enter a form response

1. The API loads the current published scheme and checks the submitted scheme
   version/module and MLI access.
2. It applies field and master-data validation. New CG gets a server-generated
   CGPAN using `CGPAN-{SCHEME_CODE}-{YYYY}-{SEQUENCE}`; the sequence is
   allocated in `scheme_response_sequences`.
3. It calls the procedure for the module when a configured branch exists.
4. If the scheme has a legacy mapping for that module, the API inserts mapped
   values into its physical legacy table.
5. It inserts the response into the shared module table and `scheme_responses`.
6. These response writes occur in one MySQL transaction. A failure rolls the
   transaction back rather than leaving only some response copies written.

The shared module row keeps both the JSON `payload` and the generated
scheme-specific columns. `scheme_responses` is the central cross-module index;
the module table is the module-oriented physical store.

When staff approve or reject a claim, the API updates the decision, actor, and
timestamp in both `scheme_responses` and that claim's shared module table in a
single transaction.

### E. Upload a bulk Excel workbook

The database-backed staged batch workflow below currently supports New CG
modules. It should not be assumed to describe a generic batch-staging path for
every module.

1. The API parses and checks the workbook against the scheme's configured bulk
   channel and row limit.
2. It stages batch metadata in `scheme_submission_batches` and row payloads and
   row-level results in `scheme_submission_batch_rows`.
3. It runs normal field checks and New CG batch checks. The generated
   `sp_validate_newcg_batch` calls `sp_validate_newcg` for each row and applies
   its scheme-specific batch rules.
4. A blocked batch does not create response rows. The MLI user can cancel it;
   cancellation clears staged row payloads.
5. At commit, the API locks the batch, confirms the MLI still owns it and the
   scheme is still published at the same version, then rechecks the staged
   rows.
6. Only valid rows are written through the same response path as form entry.
   The batch is marked committed, and staged payload JSON is cleared.

### F. Test a draft module validation

The in-editor test runs the draft rule as a read-only check against the current
local MySQL data. It does not submit a response, allocate a CGPAN, write to a
module/legacy response table, or replace the stored procedure. Reusable named
examples are stored separately in `scheme_module_validation_test_cases`, with
`is_test_data = TRUE`, scoped by scheme/module/rule, and restricted to synthetic
test values.

## 6. Current-state, history, and retention behavior

- `scheme_master` contains the current scheme snapshot. `scheme_versions`
  retains prior snapshots; `scheme_audit_history` retains recorded change
  events.
- Current fields, MLI assignments, validation rules, and MLI/user rows are
  synchronized from the registry snapshot during a save.
- The application adds shared module columns but does not automatically drop
  them when a field is removed. Old rows in `scheme_module_field_columns` are
  also not automatically removed.
- Physical master rows are upserted. Omitted master rows are not automatically
  deleted; use the inactive flag to retire a value.
- Generated master, module, and legacy tables are not automatically dropped
  when a scheme or master is removed.
- Saved validation test cases have no foreign key to scheme/rule rows. Removing
  a rule does not automatically delete its test cases.
- Removing a scheme from the active registry records a removal event and
  removes its current `scheme_master` row; its `scheme_versions` and audit
  history are retained.

These retention behaviors prevent automatic loss of historical response data,
but generated tables and registry mappings can outlive active definitions.
Review them before any manual cleanup.

## 7. Useful database checks

Run these after the API has started:

```sql
-- List all tables in the selected database
SELECT TABLE_NAME
FROM INFORMATION_SCHEMA.TABLES
WHERE TABLE_SCHEMA = DATABASE()
ORDER BY TABLE_NAME;

-- Confirm core registry row counts
SELECT
  (SELECT COUNT(*) FROM scheme_master) AS schemes,
  (SELECT COUNT(*) FROM scheme_field_master) AS fields,
  (SELECT COUNT(*) FROM mli_master) AS mlis,
  (SELECT COUNT(*) FROM mli_user) AS mli_users,
  (SELECT COUNT(*) FROM shared_master_data) AS shared_master_definitions,
  (SELECT COUNT(*) FROM scheme_responses) AS indexed_responses;

-- See which physical tables are registered for modules and masters
SELECT module_key, table_name FROM module_response_table_registry ORDER BY module_key;
SELECT scope_type, scheme_code, master_key, table_name
FROM master_table_registry
ORDER BY scope_type, scheme_code, master_key;

-- See generated validation procedures
SELECT procedure_name FROM scheme_validation_procedure_registry ORDER BY procedure_name;
```

If the fixed tables exist but counts are zero, save a scheme, MLI, or master
through the application before expecting data rows. If a dynamic table is
missing, check whether the saved scheme has fields for that module, master
definitions, or a legacy `dataTables` mapping.

## 8. Backups

Use `pnpm db:backup` to create a dated MySQL dump under `backups/mysql/`, and
`pnpm db:restore -- backups/mysql/<database>-<timestamp>.sql` to restore it.
Restore replaces matching database tables; it is not a merge. Keep important
backups outside the development computer as well. See `replit.md` and
`scripts/mysql-local-setup.sql` for the Windows scheduled-backup instructions.
