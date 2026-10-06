# NCGTC Scheme Configurator

A public NCGTC scheme directory and administrator-facing configurator for creating, editing, previewing, and publishing guarantee schemes from structured data.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server on `PORT` (use `pnpm dev:local` to set up local ports)
- `pnpm --filter @workspace/ncgtc-scheme-configurator run dev` — run the configurator microsite
- `pnpm dev:local` — start both apps locally without PostgreSQL or Replit storage
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- API data: code-seeded and in-memory; edits reset when the API process restarts
- Helpdesk attachments: in-memory local storage; uploads reset when the API process restarts
- Validation: Zod (`zod/v4`)
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (ESM bundle)

## Local development

- Install Node.js 24 and pnpm, then run `pnpm install` once.
- Run `pnpm dev:local` and open `http://localhost:21476`.
- The local launcher starts the API on port 8080 and points the frontend at it. No database URL, Replit object-storage sidecar, or email credentials are required for local development.
- Keep platform-specific Rollup, Tailwind, and Lightning CSS optional binaries available in pnpm; Windows local development needs them.
- Scheduled report deliveries run in dry-run mode by default from the local launcher. Set `REPORT_EMAIL_DRY_RUN=false` only when real email delivery is configured.

## Where things live

- `artifacts/ncgtc-scheme-configurator/src/pages/public/` — public scheme directory and detail pages
- `artifacts/ncgtc-scheme-configurator/src/pages/admin/` — scheme management workspace, EL generator, source template library, change control, operations modules, and reports
- `artifacts/ncgtc-scheme-configurator/src/pages/admin/api-collection.tsx` and `src/data/api-collection.ts` — Swagger-style scheme API collection with module/endpoint reference, cURL examples, and OpenAPI export.
- `artifacts/api-server/src/routes/api-sandbox.ts` — safe local request targets used by the API Collection “Try it” console; UAT remains an explicitly selectable environment.
- `artifacts/ncgtc-scheme-configurator/src/data/scheme-templates.ts` — reviewed official scheme-family profiles, workflows, source formats, and governance controls
- `artifacts/ncgtc-scheme-configurator/src/store/` — scheme schema, seed catalogue, and local persistence
- `artifacts/ncgtc-scheme-configurator/src/index.css` — NCGTC visual tokens and global styling

## Architecture decisions

- The public detail page and administrator editor render the same structured scheme model.
- The first build uses browser-local persistence so the complete create/edit/publish flow works without a backend.
- Scheme page sections are typed, ordered content blocks; adding a normal scheme does not require a new React page.

## Product

- Browse and search 20 seeded NCGTC schemes grouped by Product I and Product II.
- Open structured public scheme detail pages.
- Create or edit schemes, compose reusable content sections, preview changes, and save draft or published states.
- Generate a new or cloned EL scheme from the official six-flow Education Loan structure with selectable fields and downloadable XML layouts.
- Browse reviewed templates for 14 NCGTC scheme families and create similar schemes with reusable workflow and document controls.
- Record versioned changes to existing schemes with effective dates, affected workflows, and review status.
- Add custom transaction fields and scheme-specific master-data lists from the scheme editor; field keys, types, requirements, workflows, validation rules, master references, values, sources, and version dates are saved with each scheme.
- Configure form-based entry and bulk Excel upload independently for every scheme, including workflow coverage, strict/warn validation, Excel template name, sheet, header row, and upload row limit.
- Capture disbursement records, mark and standardize NPAs, manage claims, track recovery/refunds, and review operational reports.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
