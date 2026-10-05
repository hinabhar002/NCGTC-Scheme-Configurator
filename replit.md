# NCGTC Scheme Configurator

A public NCGTC scheme directory and administrator-facing configurator for creating, editing, previewing, and publishing guarantee schemes from structured data.

## Run & Operate

- `mvn -f artifacts/api-server/pom.xml spring-boot:run` — run the local Spring Boot API service
- `pnpm --filter @workspace/ncgtc-scheme-configurator run dev` — run the configurator in the Replit preview
- `bash ./run-local.sh` or `run-local.bat` — build and run the combined local-machine app
- `pnpm run typecheck` — typecheck the frontend and TypeScript packages
- `mvn -f artifacts/api-server/pom.xml test` — compile and test the Spring Boot API

## Stack

- Frontend: React, TypeScript, Vite, and pnpm
- API: Java 17+ with Spring Boot 3.5
- Persistence: browser local storage and IndexedDB; no database connection
- Local API sandbox: in-memory synthetic responses

## Where things live

- `artifacts/ncgtc-scheme-configurator/src/pages/public/` — public scheme directory and detail pages
- `artifacts/ncgtc-scheme-configurator/src/pages/admin/` — scheme management workspace, EL generator, source template library, change control, operations modules, and reports
- `artifacts/ncgtc-scheme-configurator/src/pages/admin/api-collection.tsx` and `src/data/api-collection.ts` — Swagger-style scheme API collection with module/endpoint reference, cURL examples, and OpenAPI export.
- `artifacts/api-server/src/main/java/in/ncgtc/localapi/` — Spring Boot API and local sandbox endpoints; UAT remains an explicitly selectable environment in the client.
- `artifacts/ncgtc-scheme-configurator/src/data/scheme-templates.ts` — reviewed official scheme-family profiles, workflows, source formats, and governance controls
- `artifacts/ncgtc-scheme-configurator/src/store/` — scheme schema, hardcoded seed catalogue, and browser persistence
- `LOCAL_SETUP.md`, `run-local.sh`, and `run-local.bat` — local-machine prerequisites and launchers
- `artifacts/ncgtc-scheme-configurator/src/index.css` — NCGTC visual tokens and global styling

## Architecture decisions

- The public detail page and administrator editor render the same structured scheme model.
- Scheme edits and operational records are stored in the user's browser; the API provides only stateless synthetic sandbox responses.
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
