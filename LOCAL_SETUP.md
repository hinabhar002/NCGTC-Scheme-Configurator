# Run NCGTC locally

The local build uses the existing React/Vite interface and the Spring Boot Java API. It does not require PostgreSQL, Replit secrets, or a cloud storage service.

## Prerequisites

- Java 17 or newer
- Maven 3.6.3 or newer
- Node.js 20 or newer and pnpm

## Start

- macOS/Linux: `bash ./run-local.sh`
- Windows: run `run-local.bat`

The launcher installs frontend workspace packages if needed, builds the React app, packages it into the Spring Boot service, and starts the combined app at `http://localhost:8080`. Set `PORT` before running the shell script to choose a different port.

## Local data

Seed and reference data are bundled in the app. Scheme edits, API collection changes, reference-data imports, report schedules, helpdesk tickets, comments, and attachment bytes are saved by the browser in local storage or IndexedDB. Data belongs to that browser profile and local app origin; it is not synced to another browser or machine. Clearing the browser's site data resets local edits to the bundled defaults.

The API Collection opens in the local sandbox by default. UAT is an explicit environment choice. Report schedules can be saved and downloaded as HTML previews; this local setup does not send email or run schedules while the app is closed.
