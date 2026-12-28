# NCGTC Scheme Configurator

A public NCGTC scheme directory and administrator-facing configurator for creating, editing, previewing, and publishing guarantee schemes from structured data.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server on `PORT` (use `pnpm dev:local` to set up local ports)
- `pnpm --filter @workspace/ncgtc-scheme-configurator run dev` — run the configurator microsite
- `pnpm dev:local` — start both apps locally with the scheme registry and responses in MySQL
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- Local scheme, field, MLI, assignment, and response data: MySQL
- Replit preview: a private MySQL server inside the workspace (dev only, data in ignored `.data/preview-mysql/`, started by the API dev script via `scripts/replit-preview-mysql.mjs`); separate from the local MySQL database. API Collection contract edits are code-seeded/in-memory. The published app does not use MySQL; its current response store is process-memory-backed and is not durable across restarts.
- Form and Excel input metadata is staged in the shared `scheme_response_values` table. Individual typed fields live in per-scheme/module value tables to stay within MySQL's row-size limit; validations read those columns, while pass/fail status and remarks stay in the shared stage row. Passed rows are linked into `scheme_responses` and copied to the module response table. The request/transport format remains JSON; only local and preview MySQL persistence changes.
- Helpdesk attachments: in-memory local storage; uploads reset when the API process restarts
- Validation: Zod (`zod/v4`)
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (ESM bundle)

## Local development

- Install Node.js 24 and pnpm, then run `pnpm install` once.
- Copy `.env.example` to `.env`, create the local `ncgtc_local` database and restricted application user using `scripts/mysql-local-setup.sql`, and fill in the MySQL connection values. The app user needs the listed table, foreign-key, and routine permissions to maintain and run validation procedures.
- Run `pnpm dev:local` and open `http://localhost:21476`. The local API checks the connection and creates the scheme, field, audit, master, MLI-user, module-response, and shared response tables on startup.
- Persisted MySQL system timestamps use India-local time for direct database inspection; API responses continue to use UTC ISO timestamps. Startup runs a one-time, idempotent migration for existing system timestamp columns in local and preview MySQL. Scheme-entered dates/date-times and Replit Auth session timestamps are not shifted.
- Keep database credentials in `.env`; do not commit that file or put a database password in application code. Replit preview uses its own separate MySQL database, not this one.
- Each module has one shared physical response table across schemes, with nullable scheme-prefixed columns derived from its fields. The `scheme_responses` table remains the cross-module index used by dashboards. Legacy-mapped schemes also write to their physical legacy tables in the same MySQL transaction; the ECLGS scheme keeps the provided names and copies use isolated namespaced tables.
- New CG responses receive a unique server-generated, per-scheme/year CGPAN only after validation passes, during the final transaction that writes accepted response records. New CG MLI forms and workbook templates do not ask for this generated value. When a legacy-mapped scheme has a shorter physical CGPAN column, the generator uses a compact scheme-code/year/sequence value padded to fit; it updates only the canonical CGPAN field and never fields that merely contain “CGPAN” in their names.
- New module-level validation rules use a restricted, read-only `SELECT 1 FROM ... WHERE ...` query. A returned row blocks the response. Current values come from the selected scheme/module typed value table using `p_stage_id`; prior accepted values join the shared stage row through `response_id` and the matching typed value table. The API parses each query against tables and columns in the current MySQL database, rejects writes, system schemas, multiple statements, nested queries, and unsafe functions, then compiles the rule into its module procedure's scheme-code branch. Query text is stored as plain text in `scheme_module_validations` and is not encrypted. Rules persist with scheme versions; existing structured rules remain supported for compatibility.
- The NCGTC workspace is open without sign-in in local, preview, and published environments. MLI and helpdesk login flows remain unchanged. MLI API credential viewing, rotation, and revocation, plus scheduled report-email management and delivery, still require an authenticated NCGTC staff account (local/preview role account or approved production Replit account). "Write query with AI" is available to public visitors but limited to ten requests per IP per minute; it sends only the rule and relevant scheme/module field metadata to the server-side Replit OpenAI integration, never submission or MLI records. The scheme submission report exports all committed MLI response fields for one selected scheme; failed or unsubmitted staged rows are excluded. The submissions page and its report download are public under the current open-workspace access model. Drafts include an explanation plus assumptions or missing details, remain editable, and must pass the existing validation and procedure-preview flow before staff save them. Manual SQL authoring remains available when AI is not configured. Local and preview staff accounts use scrypt password hashes and database sessions; local first-account setup is available from the loopback-only API, while preview setup requires the private `NCGTC_STAFF_BOOTSTRAP_TOKEN` secret (at least 32 characters).
- Back up the configured local MySQL database with `pnpm db:backup`. This writes a dated SQL dump under `backups/mysql/`, which Git and deployment ignore. On Windows, install a daily scheduled backup with `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\mysql-backup-schedule.ps1 -At "02:00" -EveryDays 1`; change `-At` to the local 24-hour time you want and `-EveryDays` to an interval from 1 to 30. The setup requires `.env`, `node.exe`, `mysql.exe`, and `mysqldump.exe` on PATH. The task runs under your Windows account, stores no database credentials, starts missed runs when the computer becomes available, and writes run logs under `backups/mysql/logs/`. Check the Task Scheduler result and newest log after a failure. Remove the task with the same command plus `-Mode Uninstall`. Restore with `pnpm db:restore -- backups/mysql/<database>-<timestamp>.sql`; confirm by typing the configured database name. Restore imports the full dump and replaces matching tables, including scheme definitions, fields, MLIs, scheme assignments, and responses. The backup and restore commands use the same `.env` settings as the local API and do not put passwords in command arguments or output. Keep a copy of important backups on a separate drive or protected network location; a backup stored only on the development computer will not protect against that computer's disk failure.
- Keep platform-specific Rollup, Tailwind, and Lightning CSS optional binaries available in pnpm; Windows local development needs them.
- Scheduled report deliveries run in dry-run mode by default from the local launcher. Set `REPORT_EMAIL_DRY_RUN=false` only when real email delivery is configured.

## Where things live

- `artifacts/ncgtc-scheme-configurator/src/pages/public/` — public scheme directory and detail pages
- `artifacts/ncgtc-scheme-configurator/src/pages/admin/` — scheme management workspace, EL generator, source template library, change control, operations modules, and reports
- `artifacts/ncgtc-scheme-configurator/src/pages/admin/staff-accounts.tsx` — local/preview staff account and role management for Super Admins
- `artifacts/ncgtc-scheme-configurator/src/pages/admin/api-collection.tsx` and `src/data/api-collection.ts` — Swagger-style scheme API collection with module/endpoint reference, cURL examples, and OpenAPI export.
- `artifacts/api-server/src/routes/api-sandbox.ts` — safe local request targets used by the API Collection “Try it” console; UAT remains an explicitly selectable environment.
- `artifacts/ncgtc-scheme-configurator/src/data/scheme-templates.ts` — reviewed official scheme-family profiles, workflows, source formats, and governance controls
- `artifacts/ncgtc-scheme-configurator/src/store/` — scheme schema, seed catalogue, and local persistence
- `artifacts/ncgtc-scheme-configurator/src/index.css` — NCGTC visual tokens and global styling

## Architecture decisions

- The public detail page and administrator editor render the same structured scheme model.
- The local configurator stores scheme, field, MLI, scheme-access, and response data in MySQL; API Collection contract edits remain browser-local.
- Shared master lists are stored centrally in local MySQL, with a browser-local preview cache; staff can download each workbook, update its rows, and reupload it.
- IFSC branch rows use the MLI bank code as their parent and carry the branch address in the master value; inactive sample IFSC data must not be used for real submissions.
- New CG loan end dates calculate from sanction date plus tenure in months; the balance field follows the requested sanctioned amount minus first disbursement formula.
- The ECLGS OLD template maps application, extension, NPA, claim, and payment tables to response modules; bank/member tables stay internal, and authentication fields are never exposed in MLI forms.
- Imported ECLGS OLD column definitions retain their source table/column mapping. Do not infer required-field rules from a column-only schema; configure reviewed business validations before publishing.
- Local MySQL creates shared module response tables, per-master tables, MLI-user tables, and physical legacy-mapped tables on startup and scheme-registry saves. Submission writes to the shared module table, `scheme_responses`, and any mapped legacy table atomically; original ECLGS legacy tables keep their provided names, while cloned legacy schemes get distinct table names. Existing indexed responses are backfilled into shared module tables at startup.
- Each scheme/module/field/type gets a deterministic nullable column in its per-scheme/module value table, recorded by scheme version in `scheme_response_value_field_registry`. Adding a scheme field provisions its column before activation; removed or type-changed fields keep their older columns for historical data. Row-level validation and commit failures remain in `scheme_submission_batch_rows.validation_messages` and `scheme_response_values.validation_remarks`; batch-level failures remain in `scheme_submission_batches.file_messages`.
- Scheme page sections are typed, ordered content blocks; adding a normal scheme does not require a new React page.

## Product

- Browse and search 20 seeded NCGTC schemes grouped by Product I and Product II.
- Open structured public scheme detail pages.
- Create or edit schemes, compose reusable content sections, preview changes, and save draft or published states.
- Generate a new or cloned EL scheme from the official six-flow Education Loan structure with selectable fields and downloadable XML layouts.
- Browse reviewed templates for 14 NCGTC scheme families and create similar schemes with reusable workflow and document controls.
- Record versioned changes to existing schemes with effective dates, affected workflows, and review status.
- Add custom transaction fields and scheme-specific master-data lists from the scheme editor; field keys, types, requirements, workflows, validation rules, master references, values, sources, and version dates are saved with each scheme.
- Manage shared India-focused master data for state, district, gender, religion, caste, industry, sector, MLI bank codes, and IFSC branches; download and reupload workbooks to update shared lists.
- Map registered MLIs to schemes from either the scheme editor or MLI management; both use the same scheme access records.
- Auto-select the signed-in MLI bank code, filter IFSC options by MLI code, calculate loan end dates from tenure, and calculate the requested sanction-minus-first-disbursement balance.
- Manage the ECLGS OLD legacy model as six separate response modules and copy it from the reusable scheme template library.
- Let MLI users and NCGTC staff review saved responses, with scheme/module counts that open response lists and field-level details.
- Generate a unique CGPAN for every New CG response, using a compact value when a legacy column's length limit requires it.
- Download an Excel report of all committed MLI responses for a selected scheme, including generated CGPANs and saved fields.
- Let scheme editors write, validate, preview, and save restricted read-only SQL checks for each module; each rule is compiled into a scheme-code branch in that module's MySQL procedure.
- Configure form-based entry and bulk Excel upload independently for every scheme, including workflow coverage, strict/warn validation, Excel template name, sheet, header row, and upload row limit.
- Capture disbursement records, mark and standardize NPAs, manage claims, track recovery/refunds, and review operational reports.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
