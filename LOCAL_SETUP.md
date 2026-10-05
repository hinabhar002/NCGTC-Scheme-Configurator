# Run the NCGTC application locally

The local launcher runs a Java 8-compatible HTTP server and serves the plain HTML, CSS and JavaScript application from the same origin. Scheme records, portal activity and configuration stay in the current browser profile; the local app does not require a database, Node.js, pnpm or Maven.

## Requirements

- Java 8 JDK or newer, with both `java` and `javac` available on `PATH`
- A modern browser

The server source and bytecode target Java 8 (`-source 1.8 -target 1.8`) and use only the JDK HTTP server and Java standard library.

## Start

- macOS/Linux: run `./run-local.sh`
- Windows: run `run-local.bat` from File Explorer or Command Prompt

Open <http://localhost:8080>. Set `PORT=9000` before launching to use a different port.

## Data and API

The app saves editable records in browser local storage for the current browser profile and origin. Use the available CSV exports to keep backups. The local sandbox API is served at `/api/sandbox`; `/api/healthz` reports server status. UAT requests are sent only when an operator selects UAT and saves an endpoint URL in the API collection. Local report schedules do not send email.

Bulk imports accept CSV and XLSX files. The Java 8 server reads the first XLSX worksheet; convert older `.xls` files to XLSX or CSV first. Attachments and records are local to the browser and are not shared between devices.
