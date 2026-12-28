import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import net from "node:net";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  buildMysqlModuleResponseInsert,
  collectMysqlModuleResponseFields,
  createMysqlModuleResponseTableSql,
  moduleFieldColumnName,
  moduleResponseTableName,
} from "../artifacts/api-server/src/lib/mysql-module-response-tables.ts";
import {
  collectMysqlPhysicalMasters,
  createMysqlPhysicalMasterSql,
} from "../artifacts/api-server/src/lib/mysql-master-tables.ts";
import {
  buildMysqlResponseValueFieldsUpsert,
  buildMysqlResponseValueInsert,
  collectMysqlResponseValueFields,
  mysqlResponseValuesTableSql,
  mysqlResponseValuesFieldTableSql,
  responseValueTableName,
} from "../artifacts/api-server/src/lib/mysql-response-values.ts";
import {
  fromMysqlIndiaDateTime,
  toMysqlIndiaDateTime,
} from "../artifacts/api-server/src/lib/mysql-system-timestamps.ts";
import {
  persistMysqlSubmissionBatchFailure,
} from "../artifacts/api-server/src/lib/mysql-submission-batch-errors.ts";
import { formatGeneratedCgpan, isCanonicalCgpanField } from "../artifacts/api-server/src/lib/mysql-cgpan.ts";
import { physicalMysqlTableName } from "../artifacts/api-server/src/lib/mysql-scheme-data-tables.ts";
import { buildMliSchemeSubmissionWorkbook } from "../artifacts/ncgtc-scheme-configurator/src/data/scheme-submission-report.ts";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiServerDir = path.join(rootDir, "artifacts", "api-server");
const configuratorDir = path.join(rootDir, "artifacts", "ncgtc-scheme-configurator");
const require = createRequire(import.meta.url);
const mysql = require(require.resolve("mysql2/promise", { paths: [apiServerDir] }));
const XLSX = require(require.resolve("xlsx", { paths: [configuratorDir] }));

const schemes = [
  {
    code: "ECLGS",
    fields: [
      { key: "cgpan", type: "Text", flow: "New CG Application" },
      { key: "sanctionAmount", type: "Currency", flow: "New CG Application" },
      { key: "sanctionedAt", type: "DateTime", flow: "New CG Application" },
      { key: "cgpan", type: "Text", flow: "Claim" },
    ],
  },
  {
    code: "ECLGS5.0",
    fields: [
      { key: "cgpan", type: "Text", flow: "New CG Application" },
      { key: "sanctionAmount", type: "Long Text", flow: "New CG Application" },
    ],
  },
];

const fields = collectMysqlModuleResponseFields(schemes);
const compactCgpan = formatGeneratedCgpan("CGFEL", 2026, 1, 15);
assert.equal(compactCgpan, "CGFEL2026000001", "a generated CGPAN must compact to the legacy 15-character limit");
assert.equal(compactCgpan.length, 15);
assert.equal(isCanonicalCgpanField({ key: "cgpan", sourceColumn: "CGPAN" }), true);
assert.equal(
  isCanonicalCgpanField({
    key: "mudra_restructured_cgpan",
    label: "MUDRA RESTRUCTURED CGPAN",
    sourceColumn: "MUDRA_RESTRUCTURED_CGPAN",
  }),
  false,
  "the MUDRA CGPAN-like field must not be treated as the generated canonical CGPAN",
);

const reportMudraValue = "MUDRA-12345678901234";
const reportCgpan = "CGFEL2026000001";
const reportScheme = {
  code: "CGFEL",
  name: "CGFEL Regression",
  fields: [
    { key: "applicant_name", label: "Applicant Name", flow: "New CG Application" },
    { key: "cgpan", label: "CGPAN", flow: "New CG Application" },
    { key: "mudra_restructured_cgpan", label: "MUDRA RESTRUCTURED CGPAN", flow: "New CG Application" },
  ],
};
const reportWorkbook = buildMliSchemeSubmissionWorkbook(
  reportScheme,
  [{ id: "mli-report-test", bankName: "Regression MLI" }],
  [{
    id: "report-cgpan-regression",
    cgpan: reportCgpan,
    schemeCode: "CGFEL",
    moduleId: "el-new-cg",
    mliId: "mli-report-test",
    channelType: "bulkExcel",
    sourceName: "cgpan-test.xlsx",
    rowNumber: 2,
    values: {
      applicant_name: "SYNTHETIC APPLICANT",
      cgpan: reportCgpan,
      mudra_restructured_cgpan: reportMudraValue,
    },
    validationMessages: [],
    status: "submitted",
    submittedAt: "2026-12-22T10:00:00.000Z",
  }],
  new Date("2026-12-22T10:00:00.000Z"),
  { key: "newcg", label: "New CG Application" },
);
const reportRows = XLSX.utils.sheet_to_json(reportWorkbook.Sheets.Submissions, { header: 1, defval: "" });
const reportHeaders = reportRows[0];
const reportValues = reportRows[1];
assert.equal(reportValues[reportHeaders.indexOf("Generated CGPAN")], reportCgpan);
assert.equal(reportValues[reportHeaders.indexOf("New CG Application — CGPAN")], reportCgpan);
assert.equal(
  reportValues[reportHeaders.indexOf("New CG Application — MUDRA RESTRUCTURED CGPAN")],
  reportMudraValue,
  "the Excel report must preserve MUDRA RESTRUCTURED CGPAN separately from generated CGPAN",
);
assert.equal(
  reportValues[reportHeaders.indexOf("New CG Application — Applicant Name")],
  "SYNTHETIC APPLICANT",
  "the report must include the other saved response fields",
);

assert.equal(moduleResponseTableName("New CG Application"), "newcg_response");
assert.equal(moduleResponseTableName("scheme-workflow-new-cg-application"), "newcg_response");
assert.equal(moduleResponseTableName("NPA Standardization"), "npa_standardization_response");
assert.notEqual(
  moduleFieldColumnName("ECLGS", "cgpan", "Text"),
  moduleFieldColumnName("ECLGS5.0", "cgpan", "Text"),
  "same-named fields from separate schemes must use separate physical columns",
);
assert.notEqual(
  moduleFieldColumnName("ECLGS5.0", "sanctionAmount", "Currency"),
  moduleFieldColumnName("ECLGS5.0", "sanctionAmount", "Long Text"),
  "type changes must preserve the old field column and add a new one",
);
const newCgFields = fields.filter((field) => field.moduleKey === "newcg");
const moduleTableSql = createMysqlModuleResponseTableSql("newcg_response", newCgFields);
assert.match(moduleTableSql, /`scheme_code` VARCHAR\(100\) NOT NULL/);
assert.match(moduleTableSql, /`cgpan` VARCHAR\(191\) NULL/);
assert.match(moduleTableSql, /PRIMARY KEY \(`response_id`\)/);
assert.ok(newCgFields.some((field) => moduleTableSql.includes(`\`${field.columnName}\``)));
assert.equal(
  toMysqlIndiaDateTime(new Date("2026-12-24T11:29:22.626Z")),
  "2026-12-24 16:59:22.626",
);
assert.equal(
  fromMysqlIndiaDateTime(new Date("2026-12-24T16:59:22.626Z")).toISOString(),
  "2026-12-24T11:29:22.626Z",
);

const persistedFailureQueries = [];
let fakeBatchState = "validated";
const fakeFailureConnection = {
  async beginTransaction() {},
  async commit() {},
  async rollback() {},
  async execute(sql, parameters = []) {
    if (sql.includes("SELECT status, file_messages")) {
      return [[{ status: fakeBatchState, file_messages: [] }], []];
    }
    if (sql.includes("SELECT validation_messages, validation_status")) {
      return [[{ validation_messages: [], validation_status: "valid" }], []];
    }
    persistedFailureQueries.push({ sql, parameters });
    if (sql.includes("SET status = 'blocked'")) fakeBatchState = "blocked";
    return [{ affectedRows: 1 }, []];
  },
};
await persistMysqlSubmissionBatchFailure(
  fakeFailureConnection,
  "batch-regression",
  "mli-regression",
  "Row 2 failed validation during commit.",
  {
    rowId: "row-regression",
    rowNumber: 2,
    messages: ["CGPAN must be at most 15 characters.", "MUDRA RESTRUCTURED CGPAN must be at most 20 characters."],
  },
);
assert.equal(fakeBatchState, "blocked", "a failed commit must block the staged batch");
assert.ok(persistedFailureQueries.some(({ sql }) => sql.includes("SET validation_messages = ?, validation_status = 'invalid'")));
assert.ok(persistedFailureQueries.some(({ sql }) => sql.includes("SET status = 'failed', validation_remarks = ?")));
assert.ok(persistedFailureQueries.some(({ parameters }) =>
  parameters.some((value) => String(value).includes("CGPAN must be at most 15 characters.")) &&
  parameters.some((value) => String(value).includes("MUDRA RESTRUCTURED CGPAN must be at most 20 characters.")),
));

const insert = buildMysqlModuleResponseInsert({
  id: "response-1",
  schemeCode: "ECLGS",
  schemeVersion: 3,
  moduleId: "scheme-workflow-new-cg-application",
  mliId: "mli-1",
  cgpan: "CGPAN-ECLGS-2026-000001",
  channelType: "form",
  values: {
    cgpan: "CGPAN-ECLGS-2026-000001",
    sanctionAmount: 250000,
    sanctionedAt: "2026-04-10T10:30:00.000Z",
  },
  validationMessages: [],
  status: "submitted",
  submittedAt: "2026-12-22T10:00:00.000Z",
  createdAt: new Date("2026-12-22T10:00:00.000Z"),
}, fields);
assert.equal(insert.tableName, "newcg_response");
assert.ok(insert.sql.startsWith("INSERT INTO `newcg_response`"));
assert.ok(insert.parameters.includes("CGPAN-ECLGS-2026-000001"));
assert.ok(insert.parameters.includes(250000));
assert.ok(insert.parameters.includes("2026-04-10 10:30:00.000"));
assert.ok(insert.parameters.includes("2026-12-22 15:30:00.000"));

const responseValueFields = collectMysqlResponseValueFields(schemes);
const responseValuesSql = mysqlResponseValuesTableSql();
assert.match(responseValuesSql, /CREATE TABLE IF NOT EXISTS scheme_response_values/);
assert.match(responseValuesSql, /idx_response_values_created \(created_at\)/);
assert.doesNotMatch(responseValuesSql, /\bpayload\b/i, "staged response values must not use a JSON payload column");
assert.doesNotMatch(responseValuesSql, /f_eclgs/i, "the shared staging table should contain metadata, not every scheme field");
const newCgValueTable = responseValueTableName("ECLGS", "newcg");
const newCgValueFields = responseValueFields.filter((field) => field.tableName === newCgValueTable);
const newCgValueTableSql = mysqlResponseValuesFieldTableSql(newCgValueTable, newCgValueFields);
assert.match(newCgValueTableSql, /FOREIGN KEY \(id\) REFERENCES scheme_response_values \(id\)/);
assert.ok(newCgValueFields.every((field) => newCgValueTableSql.includes(`\`${field.columnName}\``)));
assert.notEqual(
  responseValueFields.find((field) => field.schemeCode === "ECLGS" && field.fieldKey === "cgpan")?.columnName,
  responseValueFields.find((field) => field.schemeCode === "ECLGS5.0" && field.fieldKey === "cgpan")?.columnName,
  "response-value columns must be namespaced by scheme",
);
const valueInsert = buildMysqlResponseValueInsert({
  id: "stage-1",
  responseId: null,
  schemeCode: "ECLGS",
  schemeVersion: 3,
  moduleId: "scheme-workflow-new-cg-application",
  mliId: "mli-1",
  channelType: "form",
  status: "staged",
  values: {
    cgpan: "CGPAN-ECLGS-2026-000001",
    sanctionAmount: 250000,
    sanctionedAt: "2026-04-10T10:30:00.000Z",
  },
  fields: collectMysqlResponseValueFields([{ ...schemes[0], versionNumber: 3 }]),
});
assert.match(valueInsert.sql, /INSERT INTO `scheme_response_values`/);
assert.equal(valueInsert.parameters.includes("CGPAN-ECLGS-2026-000001"), false);
const stagedFields = buildMysqlResponseValueFieldsUpsert({
  id: "stage-1",
  schemeCode: "ECLGS",
  schemeVersion: 3,
  moduleId: "scheme-workflow-new-cg-application",
  values: {
    cgpan: "CGPAN-ECLGS-2026-000001",
    sanctionAmount: 250000,
    sanctionedAt: "2026-04-10T10:30:00.000Z",
  },
  fields: collectMysqlResponseValueFields([{ ...schemes[0], versionNumber: 3 }]),
});
assert.equal(stagedFields.tableName, newCgValueTable);
assert.ok(stagedFields.parameters.includes("CGPAN-ECLGS-2026-000001"));
assert.ok(stagedFields.parameters.includes(250000));
assert.ok(stagedFields.parameters.includes("2026-04-10 10:30:00.000"));

const masters = collectMysqlPhysicalMasters(
  [{
    code: "ECLGS",
    masters: [{
      key: "sector",
      label: "Industry sector",
      source: "uploaded workbook",
      versionDate: "2026-12-22",
      values: [{ code: "A", label: "Agriculture", active: true }],
    }],
  }],
  [{
    key: "state",
    label: "States",
    values: [{ code: "MH", label: "Maharashtra", active: true }],
  }],
);
assert.equal(masters.length, 2);
assert.notEqual(masters[0].tableName, masters[1].tableName);
assert.ok(masters.every((master) => master.tableName.startsWith("master_")));
const masterSql = createMysqlPhysicalMasterSql(masters[0].tableName);
assert.match(masterSql, /PRIMARY KEY \(`master_code`\)/);
assert.match(masterSql, /`state_code` VARCHAR\(191\) NULL/);
console.info("Storage regressions passed: staged-value mappings, compact CGPAN formatting, CGPAN/MUDRA separation, and Excel report fields.");

function quoteIdentifier(value) {
  if (!/^[A-Za-z0-9_]+$/.test(value)) {
    throw new Error("Refusing to use an unexpected disposable database name.");
  }
  return `\`${value}\``;
}

function testConfig() {
  if (process.env["MYSQL_MODULE_STORAGE_TEST_ALLOW_CREATE_DROP"] !== "1") {
    console.info(
      "MySQL startup/backfill integration test skipped. Set MYSQL_MODULE_STORAGE_TEST_ALLOW_CREATE_DROP=1 and dedicated MYSQL_TEST_* credentials to run the disposable-database cases.",
    );
    return null;
  }
  const required = ["MYSQL_TEST_HOST", "MYSQL_TEST_USER", "MYSQL_TEST_PASSWORD"];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Set dedicated test-server values: ${missing.join(", ")}.`);
  const port = Number(process.env["MYSQL_TEST_PORT"] || "3306");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("MYSQL_TEST_PORT must be a valid TCP port.");
  }
  return {
    host: process.env["MYSQL_TEST_HOST"],
    port,
    user: process.env["MYSQL_TEST_USER"],
    password: process.env["MYSQL_TEST_PASSWORD"],
  };
}

async function configuredApplicationDatabase() {
  const envPath = process.env["DOTENV_CONFIG_PATH"]
    ? path.resolve(process.env["DOTENV_CONFIG_PATH"])
    : path.join(rootDir, ".env");
  let fileValues = {};
  try {
    const dotenv = require(require.resolve("dotenv", { paths: [apiServerDir] }));
    fileValues = dotenv.parse(await readFile(envPath));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  return process.env["MYSQL_DATABASE"] || fileValues["MYSQL_DATABASE"] || "";
}

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not select a local API port.");
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function startApi(database, envFile) {
  const port = await reservePort();
  const output = [];
  const server = spawn(process.execPath, ["dev.mjs"], {
    cwd: apiServerDir,
    detached: process.platform !== "win32",
    env: {
      ...process.env,
      NODE_ENV: "development",
      DATA_STORE: "mysql",
      DOTENV_CONFIG_PATH: envFile,
      MYSQL_HOST: process.env["MYSQL_TEST_HOST"],
      MYSQL_PORT: process.env["MYSQL_TEST_PORT"] || "3306",
      MYSQL_DATABASE: database,
      MYSQL_USER: process.env["MYSQL_TEST_USER"],
      MYSQL_PASSWORD: process.env["MYSQL_TEST_PASSWORD"],
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  server.stdout.on("data", (chunk) => output.push(chunk));
  server.stderr.on("data", (chunk) => output.push(chunk));
  const closed = new Promise((resolve) => server.once("close", resolve));
  const api = { server, closed, baseUrl: `http://127.0.0.1:${port}/api`, output };
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`The local API exited during startup:\n${Buffer.concat(output).toString("utf8")}`);
    }
    try {
      const response = await fetch(`${api.baseUrl}/scheme-registry`, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return api;
    } catch {
      // The local API may still be building or initializing its database.
    }
    await wait(250);
  }
  await stopApi(api);
  throw new Error(`The local API did not become ready:\n${Buffer.concat(output).toString("utf8")}`);
}

async function stopApi(api) {
  if (!api || api.server.exitCode !== null) return;
  try {
    if (process.platform === "win32") api.server.kill("SIGTERM");
    else process.kill(-api.server.pid, "SIGTERM");
  } catch (error) {
    if (error?.code !== "ESRCH") throw error;
  }
  const exited = await Promise.race([api.closed.then(() => true), wait(2_000).then(() => false)]);
  if (!exited) {
    try {
      if (process.platform === "win32") api.server.kill("SIGKILL");
      else process.kill(-api.server.pid, "SIGKILL");
    } catch (error) {
      if (error?.code !== "ESRCH") throw error;
    }
    await api.closed;
  }
}

async function putRegistry(api, scheme, mlis = []) {
  const response = await fetch(`${api.baseUrl}/scheme-registry`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schemes: [scheme],
      mlis,
      actor: "mysql-module-storage-regression",
    }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, `saving the scheme fixture failed: ${JSON.stringify(body)}`);
}

async function postSubmission(api, record) {
  const response = await fetch(`${api.baseUrl}/submissions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(record),
  });
  return { status: response.status, body: await response.json() };
}

async function validateSubmissionBatch(api, records) {
  const response = await fetch(`${api.baseUrl}/submissions/batches/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ records }),
  });
  return { status: response.status, body: await response.json() };
}

async function commitSubmissionBatch(api, batchId, mliId) {
  const response = await fetch(`${api.baseUrl}/submissions/batches/${encodeURIComponent(batchId)}/commit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mliId }),
  });
  return { status: response.status, body: await response.json() };
}

async function submit(api, id, values) {
  const response = await fetch(`${api.baseUrl}/submissions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      id,
      schemeCode: "STORAGE-REGRESSION",
      moduleId: "scheme-workflow-claim",
      mliId: null,
      channelType: "form",
      sourceName: null,
      rowNumber: null,
      values,
      validationMessages: [],
      status: "submitted",
      submittedAt: new Date("2026-12-22T10:00:00.000Z").toISOString(),
    }),
  });
  const body = await response.json();
  assert.equal(response.status, 201, `saving the response fixture failed: ${JSON.stringify(body)}`);
  return body;
}

async function runMysqlStartupBackfillIntegration() {
  const config = testConfig();
  if (!config) return;

  const database = `ncgtc_module_storage_it_${process.pid}_${randomBytes(5).toString("hex")}`;
  const quotedDatabase = quoteIdentifier(database);
  const applicationDatabase = await configuredApplicationDatabase();
  assert.notEqual(
    database.toLowerCase(),
    applicationDatabase.toLowerCase(),
    "refusing to use the configured application database",
  );
  const admin = await mysql.createConnection({ ...config, multipleStatements: true });
  let databaseCreated = false;
  let testDb;
  let api;
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "mysql-module-storage-"));
  const emptyEnvFile = path.join(tempDir, "empty.env");
  await writeFile(emptyEnvFile, "", { mode: 0o600 });

  const originalScheme = {
    id: "storage-regression-scheme",
    code: "STORAGE-REGRESSION",
    name: "Storage Regression",
    status: "published",
    fields: [
      { id: "amount", key: "amount", label: "Amount", type: "Currency", flow: "Claim" },
      { id: "category", key: "category", label: "Category", type: "Text", flow: "Claim" },
    ],
    masters: [{
      key: "storage_categories",
      label: "Storage categories",
      source: "integration fixture",
      versionDate: "2026-12-22",
      values: [{ code: "LEGACY", label: "Legacy category", active: true }],
    }],
    moduleValidations: [
      {
        id: "stored-assumptions",
        moduleId: "scheme-workflow-claim",
        name: "Block a flagged category",
        failureMessage: "This category is blocked.",
        conditions: [{
          id: "flagged-category",
          kind: "currentField",
          fieldKey: "category",
          operator: "equals",
          value: "BLOCKED",
        }],
        assumptions: ["The category field contains the exact value to check."],
      },
      {
        id: "legacy-rule-without-assumptions",
        moduleId: "scheme-workflow-claim",
        name: "Block a legacy sentinel",
        failureMessage: "This legacy value is blocked.",
        conditions: [{
          id: "legacy-sentinel",
          kind: "currentField",
          fieldKey: "category",
          operator: "equals",
          value: "ALSO-BLOCKED",
        }],
      },
    ],
  };
  const changedScheme = {
    ...originalScheme,
    fields: [
      { ...originalScheme.fields[0], type: "Long Text" },
      originalScheme.fields[1],
      { id: "effective-date", key: "effectiveDate", label: "Effective date", type: "Date", flow: "Claim" },
    ],
  };
  const moduleTable = moduleResponseTableName("scheme-workflow-claim");
  const masterTable = collectMysqlPhysicalMasters([originalScheme], [])[0].tableName;
  const legacyAmountColumn = moduleFieldColumnName("STORAGE-REGRESSION", "amount", "Currency");
  const currentAmountColumn = moduleFieldColumnName("STORAGE-REGRESSION", "amount", "Long Text");
  const effectiveDateColumn = moduleFieldColumnName("STORAGE-REGRESSION", "effectiveDate", "Date");
  const responseValueTable = responseValueTableName("STORAGE-REGRESSION", "claim");
  const responseValueFields = collectMysqlResponseValueFields([
    { ...originalScheme, versionNumber: 1 },
    { ...changedScheme, versionNumber: 2 },
  ]);
  const oldTypedValueColumn = responseValueFields.find((field) =>
    field.schemeVersion === 1 && field.fieldKey === "amount",
  )?.columnName;
  const newTypedValueColumn = responseValueFields.find((field) =>
    field.schemeVersion === 2 && field.fieldKey === "amount",
  )?.columnName;
  const addedValueColumn = responseValueFields.find((field) =>
    field.schemeVersion === 2 && field.fieldKey === "effectiveDate",
  )?.columnName;
  assert.ok(oldTypedValueColumn && newTypedValueColumn && addedValueColumn);
  const oldResponseId = "storage-regression-before-edit";
  const newResponseId = "storage-regression-after-edit";

  try {
    const [existing] = await admin.execute(
      "SELECT schema_name FROM information_schema.schemata WHERE schema_name = ?",
      [database],
    );
    assert.equal(existing.length, 0, "refusing to use an existing database");
    await admin.query(`CREATE DATABASE ${quotedDatabase} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    databaseCreated = true;
    testDb = await mysql.createConnection({ ...config, database, multipleStatements: true });
    await testDb.query("SET SESSION time_zone = '+00:00'");
    await testDb.query(`
      CREATE TABLE scheme_audit_history (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        scheme_code VARCHAR(100) NOT NULL,
        scheme_name VARCHAR(255) NOT NULL,
        action VARCHAR(64) NOT NULL,
        actor VARCHAR(120) NOT NULL,
        details TEXT NOT NULL,
        created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        KEY idx_scheme_audit_history_created (created_at),
        KEY idx_scheme_audit_history_code (scheme_code, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await testDb.execute(
      `INSERT INTO scheme_audit_history
         (scheme_code, scheme_name, action, actor, details, created_at)
       VALUES ('MIGRATION', 'Migration fixture', 'timestamp_fixture', 'test', 'UTC timestamp fixture', ?)`,
      ["2026-12-24 11:29:22.626"],
    );
    await testDb.query(`
      CREATE TABLE scheme_submission_batches (
        batch_id VARCHAR(64) PRIMARY KEY,
        scheme_code VARCHAR(100) NOT NULL,
        scheme_version INT NOT NULL,
        module_id VARCHAR(191) NOT NULL,
        mli_id VARCHAR(191) NOT NULL,
        source_name VARCHAR(255) NOT NULL,
        status VARCHAR(32) NOT NULL,
        file_messages JSON NOT NULL,
        warning_messages JSON NOT NULL,
        reference_totals JSON NOT NULL,
        created_at DATETIME(3) NOT NULL,
        validated_at DATETIME(3) NULL,
        committed_at DATETIME(3) NULL,
        cancelled_at DATETIME(3) NULL,
        KEY idx_submission_batch_owner (mli_id, created_at),
        KEY idx_submission_batch_scheme (scheme_code, module_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await testDb.execute(
      `INSERT INTO scheme_submission_batches
         (batch_id, scheme_code, scheme_version, module_id, mli_id, source_name, status,
          file_messages, warning_messages, reference_totals, created_at, validated_at)
       VALUES ('migration-batch', 'MIGRATION', 1, 'claim', 'mli', 'migration.xlsx', 'validated',
               JSON_ARRAY(), JSON_ARRAY(), JSON_OBJECT(), ?, ?)`,
      ["2026-12-24 11:29:22.626", "2026-12-24 11:30:00.000"],
    );

    api = await startApi(database, emptyEnvFile);
    const [migratedAuditRows] = await testDb.execute(
      `SELECT DATA_TYPE AS data_type FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_audit_history'
          AND COLUMN_NAME = 'created_at'`,
    );
    assert.equal(migratedAuditRows[0]?.data_type, "datetime", "old TIMESTAMP columns must become India-local DATETIME columns");
    const [migratedAuditValues] = await testDb.execute(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at
         FROM scheme_audit_history WHERE action = 'timestamp_fixture'`,
    );
    assert.equal(
      String(migratedAuditValues[0]?.created_at).slice(0, 23),
      "2026-12-24 16:59:22.626",
      "legacy TIMESTAMP data must migrate to India time",
    );
    const [migratedBatchValues] = await testDb.execute(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at,
              DATE_FORMAT(validated_at, '%Y-%m-%d %H:%i:%s.%f') AS validated_at
         FROM scheme_submission_batches WHERE batch_id = 'migration-batch'`,
    );
    assert.equal(
      String(migratedBatchValues[0]?.created_at).slice(0, 23),
      "2026-12-24 16:59:22.626",
      "legacy DATETIME data must migrate to India time",
    );
    assert.equal(
      String(migratedBatchValues[0]?.validated_at).slice(0, 23),
      "2026-12-24 17:00:00.000",
      "nullable legacy DATETIME timestamps must migrate to India time",
    );
    await stopApi(api);
    api = await startApi(database, emptyEnvFile);
    const [repeatMigrationAuditRows] = await testDb.execute(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at
         FROM scheme_audit_history WHERE action = 'timestamp_fixture'`,
    );
    assert.equal(
      String(repeatMigrationAuditRows[0]?.created_at).slice(0, 23),
      "2026-12-24 16:59:22.626",
      "restarting the API must not shift already migrated values twice",
    );
    const auditWriteStart = toMysqlIndiaDateTime(new Date());
    await putRegistry(api, originalScheme);
    const auditWriteEnd = toMysqlIndiaDateTime(new Date());
    const [newAuditRows] = await testDb.execute(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at
         FROM scheme_audit_history
        WHERE scheme_code = 'STORAGE-REGRESSION' AND action = 'scheme_created'
        ORDER BY id DESC LIMIT 1`,
    );
    const newAuditTime = String(newAuditRows[0]?.created_at).slice(0, 23);
    assert.ok(
      newAuditTime >= auditWriteStart && newAuditTime <= auditWriteEnd,
      "new system timestamps must be written as India-local values",
    );
    const initialRegistryResponse = await fetch(`${api.baseUrl}/scheme-registry`);
    assert.equal(initialRegistryResponse.status, 200);
    const initialRegistry = await initialRegistryResponse.json();
    const savedRules = initialRegistry.schemes[0].moduleValidations;
    assert.deepEqual(
      savedRules.find((rule) => rule.id === "stored-assumptions").assumptions,
      ["The category field contains the exact value to check."],
      "saved module-rule assumptions must be returned by the registry API",
    );
    assert.equal(
      Object.hasOwn(savedRules.find((rule) => rule.id === "legacy-rule-without-assumptions"), "assumptions"),
      false,
      "legacy rules without assumptions must remain readable without fabricated metadata",
    );
    const [storedAssumptionRows] = await testDb.execute(
      "SELECT rule_id, assumptions FROM scheme_module_validations WHERE scheme_code = ? ORDER BY rule_id",
      ["STORAGE-REGRESSION"],
    );
    const storedAssumptions = new Map(storedAssumptionRows.map((row) => [
      String(row.rule_id),
      typeof row.assumptions === "string" ? JSON.parse(row.assumptions) : row.assumptions,
    ]));
    assert.deepEqual(
      storedAssumptions.get("stored-assumptions"),
      ["The category field contains the exact value to check."],
      "assumptions must also be written to the relational rule table",
    );
    assert.equal(
      storedAssumptions.get("legacy-rule-without-assumptions"),
      null,
      "existing rules with no assumptions should store a nullable metadata value",
    );
    await submit(api, oldResponseId, { amount: 250000, category: "LEGACY" });

    const [initialTypedRows] = await testDb.execute(
      `SELECT \`${legacyAmountColumn}\` AS amount FROM \`${moduleTable}\` WHERE response_id = ?`,
      [oldResponseId],
    );
    assert.equal(initialTypedRows.length, 1, "the first response must be written to the currency column");
    assert.equal(Number(initialTypedRows[0].amount), 250000);
    const [initialValueRows] = await testDb.execute(
      `SELECT \`${oldTypedValueColumn}\` AS amount FROM \`${responseValueTable}\` WHERE id = ?`,
      [oldResponseId],
    );
    assert.equal(initialValueRows.length, 1, "the first response must also be written to its versioned value column");
    assert.equal(Number(initialValueRows[0].amount), 250000);
    const [initialMasterRows] = await testDb.execute(
      `SELECT master_code, label FROM \`${masterTable}\` WHERE master_code = ?`,
      ["LEGACY"],
    );
    assert.deepEqual(initialMasterRows.map((row) => [row.master_code, row.label]), [["LEGACY", "Legacy category"]]);
    const [initialResponseCounts] = await testDb.execute(
      "SELECT COUNT(*) AS total FROM scheme_responses WHERE id = ?",
      [oldResponseId],
    );
    assert.equal(Number(initialResponseCounts[0].total), 1);

    await putRegistry(api, changedScheme);
    await stopApi(api);
    api = undefined;

    // A fresh API process reruns initialization and backfills from each response's saved scheme version.
    api = await startApi(database, emptyEnvFile);
    const restartedRegistryResponse = await fetch(`${api.baseUrl}/scheme-registry`);
    assert.equal(restartedRegistryResponse.status, 200);
    const restartedRegistry = await restartedRegistryResponse.json();
    assert.deepEqual(
      restartedRegistry.schemes[0].moduleValidations.find((rule) => rule.id === "stored-assumptions").assumptions,
      ["The category field contains the exact value to check."],
      "assumptions must survive a scheme edit and API restart",
    );
    const [oldTypedAfterRestart] = await testDb.execute(
      `SELECT \`${legacyAmountColumn}\` AS amount, \`${currentAmountColumn}\` AS updated_amount
       FROM \`${moduleTable}\` WHERE response_id = ?`,
      [oldResponseId],
    );
    assert.equal(oldTypedAfterRestart.length, 1);
    assert.equal(Number(oldTypedAfterRestart[0].amount), 250000, "the original numeric value must remain in its original typed column");
    assert.equal(oldTypedAfterRestart[0].updated_amount, null, "the old response must not be remapped to the new text column");
    const [oldValueAfterRestart] = await testDb.execute(
      `SELECT \`${oldTypedValueColumn}\` AS old_amount, \`${newTypedValueColumn}\` AS updated_amount
       FROM \`${responseValueTable}\` WHERE id = ?`,
      [oldResponseId],
    );
    assert.equal(Number(oldValueAfterRestart[0]?.old_amount), 250000);
    assert.equal(oldValueAfterRestart[0]?.updated_amount, null);
    const oldResponses = await fetch(`${api.baseUrl}/submissions?schemeCode=STORAGE-REGRESSION`);
    assert.equal(oldResponses.status, 200);
    const oldResponseList = await oldResponses.json();
    assert.equal(oldResponseList.length, 1);
    assert.equal(oldResponseList[0].id, oldResponseId);
    assert.equal(oldResponseList[0].values.amount, 250000, "the old response payload must remain readable after the restart");

    await submit(api, newResponseId, {
      amount: "250000 revised",
      category: "LEGACY",
      effectiveDate: "2026-12-22",
    });
    const [idRows] = await testDb.execute(
      `SELECT response_id, \`${legacyAmountColumn}\` AS original_amount,
              \`${currentAmountColumn}\` AS updated_amount,
              DATE_FORMAT(\`${effectiveDateColumn}\`, '%Y-%m-%d') AS effective_date
       FROM \`${moduleTable}\` WHERE response_id IN (?, ?)`,
      [oldResponseId, newResponseId],
    );
    const responseRows = new Map(idRows.map((row) => [String(row.response_id), row]));
    assert.equal(responseRows.size, 2, "both response versions must remain in the shared module table");
    assert.equal(Number(responseRows.get(oldResponseId).original_amount), 250000);
    assert.equal(responseRows.get(oldResponseId).updated_amount, null);
    assert.equal(responseRows.get(newResponseId).original_amount, null);
    assert.equal(responseRows.get(newResponseId).updated_amount, "250000 revised");
    assert.equal(responseRows.get(newResponseId).effective_date, "2026-12-22");
    const [versionedValueRows] = await testDb.execute(
      `SELECT id, \`${oldTypedValueColumn}\` AS old_amount,
              \`${newTypedValueColumn}\` AS updated_amount,
              DATE_FORMAT(\`${addedValueColumn}\`, '%Y-%m-%d') AS effective_date
       FROM \`${responseValueTable}\` WHERE id IN (?, ?)`,
      [oldResponseId, newResponseId],
    );
    const versionedValues = new Map(versionedValueRows.map((row) => [String(row.id), row]));
    assert.equal(Number(versionedValues.get(oldResponseId)?.old_amount), 250000);
    assert.equal(versionedValues.get(oldResponseId)?.updated_amount, null);
    assert.equal(versionedValues.get(newResponseId)?.old_amount, null);
    assert.equal(versionedValues.get(newResponseId)?.updated_amount, "250000 revised");
    assert.equal(versionedValues.get(newResponseId)?.effective_date, "2026-12-22");
    const [stagedMetadataRows] = await testDb.execute(
      "SELECT id, response_id, scheme_version FROM scheme_response_values WHERE response_id IN (?, ?)",
      [oldResponseId, newResponseId],
    );
    assert.equal(stagedMetadataRows.length, 2, "response metadata rows from both scheme versions must remain");

    const [responseCounts] = await testDb.execute(
      "SELECT COUNT(*) AS total FROM scheme_responses WHERE id IN (?, ?)",
      [oldResponseId, newResponseId],
    );
    assert.equal(Number(responseCounts[0].total), 2, "the old source response row must not be deleted");
    const [masterRowsAfterRestart] = await testDb.execute(
      `SELECT master_code, label FROM \`${masterTable}\` WHERE master_code = ?`,
      ["LEGACY"],
    );
    assert.deepEqual(
      masterRowsAfterRestart.map((row) => [row.master_code, row.label]),
      [["LEGACY", "Legacy category"]],
      "scheme edits and startup must not delete existing physical master rows",
    );
    const [oldSchemeVersionRows] = await testDb.execute(
      "SELECT version_number FROM scheme_versions WHERE scheme_code = ? ORDER BY version_number",
      ["STORAGE-REGRESSION"],
    );
    assert.deepEqual(oldSchemeVersionRows.map((row) => Number(row.version_number)), [1, 2]);

    const summaryDate = "2025-01-15 10:00:00";
    const batchFixtures = [
      { batchId: "summary-validated-batch", batchStatus: "validated", rowId: "summary-validated", rowStatus: "passed", validationStatus: "valid", responseId: null },
      { batchId: "summary-failed-batch", batchStatus: "blocked", rowId: "summary-failed", rowStatus: "failed", validationStatus: "invalid", responseId: null },
      { batchId: "summary-cancelled-batch", batchStatus: "cancelled", rowId: "summary-cancelled", rowStatus: "cancelled", validationStatus: "valid", responseId: null },
      { batchId: "summary-committed-batch", batchStatus: "committed", rowId: "summary-committed", rowStatus: "passed", validationStatus: "committed", responseId: "summary-committed" },
      { batchId: "summary-processing-batch", batchStatus: "validating", rowId: "summary-processing", rowStatus: "validating", validationStatus: "validating", responseId: null },
    ];
    for (const [index, fixture] of batchFixtures.entries()) {
      await testDb.execute(
        `INSERT INTO scheme_submission_batches
          (batch_id, scheme_code, scheme_version, module_id, mli_id, source_name, status,
           file_messages, warning_messages, reference_totals, created_at)
         VALUES (?, 'STORAGE-REGRESSION', 2, 'scheme-workflow-claim', 'summary-mli',
                 'summary-fixture.xlsx', ?, JSON_ARRAY(), JSON_ARRAY(), JSON_OBJECT(), ?)`,
        [fixture.batchId, fixture.batchStatus, summaryDate],
      );
      await testDb.execute(
        `INSERT INTO scheme_response_values
          (id, response_id, batch_id, test_case_id, scheme_code, scheme_version, module_id,
           mli_id, channel_type, source_name, \`row_number\`, status, validation_remarks, created_at, updated_at)
         VALUES (?, ?, ?, NULL, 'STORAGE-REGRESSION', 2, 'scheme-workflow-claim',
                 'summary-mli', 'bulkExcel', 'summary-fixture.xlsx', ?, ?, NULL, ?, ?)`,
        [
          fixture.rowId,
          fixture.responseId,
          fixture.batchId,
          index + 1,
          fixture.rowStatus,
          summaryDate,
          summaryDate,
        ],
      );
      await testDb.execute(
        `INSERT INTO scheme_submission_batch_rows
          (batch_id, row_id, source_row_number, validation_messages, validation_status, response_id)
         VALUES (?, ?, ?, JSON_ARRAY(), ?, ?)`,
        [fixture.batchId, fixture.rowId, index + 1, fixture.validationStatus, fixture.responseId],
      );
    }

    await testDb.execute(
      `INSERT INTO scheme_submission_batches
        (batch_id, scheme_code, scheme_version, module_id, mli_id, source_name, status,
         file_messages, warning_messages, reference_totals, created_at)
       VALUES ('batch-error-regression', 'BATCH-ERROR-REGRESSION', 1,
               'scheme-workflow-new-cg-application', 'error-mli',
               'validation-error.xlsx', 'validated',
               JSON_ARRAY(), JSON_ARRAY(), JSON_OBJECT(), ?)`,
      [summaryDate],
    );
    await testDb.execute(
      `INSERT INTO scheme_response_values
        (id, response_id, batch_id, test_case_id, scheme_code, scheme_version, module_id,
         mli_id, channel_type, source_name, \`row_number\`, status, validation_remarks, created_at, updated_at)
       VALUES ('batch-error-row', NULL, 'batch-error-regression', NULL,
               'BATCH-ERROR-REGRESSION', 1, 'scheme-workflow-new-cg-application',
               'error-mli', 'bulkExcel', 'validation-error.xlsx', 2,
               'validating', NULL, ?, ?)`,
      [summaryDate, summaryDate],
    );
    await testDb.execute(
      `INSERT INTO scheme_submission_batch_rows
        (batch_id, row_id, source_row_number, validation_messages, validation_status)
       VALUES ('batch-error-regression', 'batch-error-row', 2, JSON_ARRAY(), 'valid')`,
    );
    const errorConnection = await testDb.getConnection();
    try {
      await persistMysqlSubmissionBatchFailure(
        errorConnection,
        "batch-error-regression",
        "error-mli",
        "Row 2 failed validation during commit.",
        {
          rowId: "batch-error-row",
          rowNumber: 2,
          messages: [
            "CGPAN must be at most 15 characters.",
            "MUDRA RESTRUCTURED CGPAN must be at most 20 characters.",
          ],
        },
      );
    } finally {
      errorConnection.release();
    }
    const [persistedBatchFailures] = await testDb.execute(
      `SELECT b.status AS batch_status, b.file_messages,
              r.validation_status, r.validation_messages,
              v.status AS stage_status, v.validation_remarks
         FROM scheme_submission_batches b
         INNER JOIN scheme_submission_batch_rows r ON r.batch_id = b.batch_id
         INNER JOIN scheme_response_values v ON v.id = r.row_id AND v.batch_id = r.batch_id
        WHERE b.batch_id = 'batch-error-regression' AND r.row_id = 'batch-error-row'`,
    );
    assert.equal(persistedBatchFailures.length, 1);
    const persistedFailure = persistedBatchFailures[0];
    const parseJsonValue = (value) => typeof value === "string" ? JSON.parse(value) : value;
    assert.equal(persistedFailure.batch_status, "blocked", "a failed commit must block its batch");
    assert.deepEqual(
      parseJsonValue(persistedFailure.file_messages),
      ["Row 2 failed validation during commit."],
      "the batch must retain the commit failure summary",
    );
    assert.equal(persistedFailure.validation_status, "invalid", "the failing staged row must be marked invalid");
    assert.deepEqual(
      parseJsonValue(persistedFailure.validation_messages),
      [
        "CGPAN must be at most 15 characters.",
        "MUDRA RESTRUCTURED CGPAN must be at most 20 characters.",
      ],
      "every row validation error must remain on the batch row",
    );
    assert.equal(persistedFailure.stage_status, "failed");
    assert.equal(
      persistedFailure.validation_remarks,
      "CGPAN must be at most 15 characters.\nMUDRA RESTRUCTURED CGPAN must be at most 20 characters.",
      "the shared staging row must retain the same error remarks",
    );

    async function assertSubmissionTotalsPersist() {
      const response = await fetch(
        `${api.baseUrl}/submissions/summary?schemeCode=STORAGE-REGRESSION&moduleId=scheme-workflow-claim&startDate=2025-01-15&endDate=2025-01-15&channelType=bulkExcel`,
      );
      assert.equal(response.status, 200, "the summary endpoint must read persistent staged rows");
      const bulkRows = await response.json();
      assert.equal(bulkRows.length, 1, "the filters must produce one scheme/module/date/channel group");
      const [bulkTotals] = bulkRows;
      assert.equal(bulkTotals.schemeCode, "STORAGE-REGRESSION");
      assert.equal(bulkTotals.moduleId, "scheme-workflow-claim");
      assert.equal(bulkTotals.date, "2025-01-15");
      assert.equal(bulkTotals.channelType, "bulkExcel");
      assert.equal(bulkTotals.totalCount, 5, "the batch total must include every staged row");
      assert.equal(bulkTotals.validatedCount, 1, "a valid uncommitted batch row must count as validated");
      assert.equal(bulkTotals.failedCount, 1, "an invalid batch row must count as failed");
      assert.equal(bulkTotals.cancelledCount, 1, "a cancelled batch row must count as cancelled");
      assert.equal(bulkTotals.committedCount, 1, "a committed batch row must count as committed");
      assert.equal(bulkTotals.processingCount, 1, "a still-validating batch row must count as processing");
      assert.equal(bulkTotals.otherCount, 0);
      assert.equal(
        bulkTotals.totalCount,
        bulkTotals.validatedCount + bulkTotals.failedCount + bulkTotals.cancelledCount +
          bulkTotals.committedCount + bulkTotals.processingCount + bulkTotals.otherCount,
        "Excel row totals must reconcile with the underlying row validation states",
      );

      const formResponse = await fetch(
        `${api.baseUrl}/submissions/summary?schemeCode=STORAGE-REGRESSION&moduleId=scheme-workflow-claim&channelType=form`,
      );
      assert.equal(formResponse.status, 200);
      const formTotals = await formResponse.json();
      assert.equal(formTotals.reduce((sum, row) => sum + row.committedCount, 0), 2, "saved form rows must count as committed");
    }

    await assertSubmissionTotalsPersist();
    await stopApi(api);
    api = await startApi(database, emptyEnvFile);
    await assertSubmissionTotalsPersist();

    const cgpanMli = {
      id: "cgpan-regression-mli",
      mliCode: "CGPAN-TEST",
      bankName: "CGPAN Regression MLI",
      bankSector: "Public Sector Bank",
      status: "active",
      users: [],
    };
    const cgpanModuleId = "el-new-cg";
    const cgpanScheme = {
      id: "cgpan-regression-scheme",
      code: "CGFEL",
      name: "CGFEL CGPAN Regression",
      status: "published",
      fields: [
        {
          id: "applicant-name",
          key: "applicant_name",
          label: "Applicant Name",
          type: "Text",
          requirement: "Mandatory",
          flow: "New CG Application",
          sourceTable: "newcg_application",
          sourceColumn: "APPLICANT_NAME",
          sourceType: "VARCHAR(100)",
        },
        {
          id: "canonical-cgpan",
          key: "cgpan",
          label: "CGPAN",
          type: "Text",
          requirement: "Mandatory",
          flow: "New CG Application",
          sourceTable: "newcg_application",
          sourceColumn: "CGPAN",
          sourceType: "VARCHAR(15)",
          rules: { max: 15 },
        },
        {
          id: "mudra-restructured-cgpan",
          key: "mudra_restructured_cgpan",
          label: "MUDRA RESTRUCTURED CGPAN",
          type: "Text",
          requirement: "Optional",
          flow: "New CG Application",
          sourceTable: "newcg_application",
          sourceColumn: "MUDRA_RESTRUCTURED_CGPAN",
          sourceType: "VARCHAR(20)",
          rules: { max: 20 },
        },
      ],
      dataTables: [{
        name: "newcg_application",
        workflow: "el-new-cg",
        columns: [
          { name: "LEGACY_ID", mysqlType: "INT", primaryKey: true, autoIncrement: true },
          { name: "APPLICANT_NAME", mysqlType: "VARCHAR(100)", primaryKey: false, autoIncrement: false },
          { name: "CGPAN", mysqlType: "VARCHAR(15)", primaryKey: false, autoIncrement: false },
          { name: "MUDRA_RESTRUCTURED_CGPAN", mysqlType: "VARCHAR(20)", primaryKey: false, autoIncrement: false },
        ],
      }],
      inputChannels: [
        { id: "form-entry", type: "form", label: "Form entry", enabled: true, workflows: "New CG Application" },
        {
          id: "bulk-excel",
          type: "bulkExcel",
          label: "Bulk Excel",
          enabled: true,
          workflows: "New CG Application",
          validationMode: "strict",
          maxRows: 20,
        },
      ],
      mlis: [{ id: cgpanMli.id }],
    };
    await putRegistry(api, cgpanScheme, [cgpanMli]);

    const cgpanModuleTable = moduleResponseTableName(cgpanModuleId);
    const cgpanModuleFields = collectMysqlModuleResponseFields([cgpanScheme]);
    const canonicalCgpanColumn = cgpanModuleFields.find((field) => field.fieldKey === "cgpan")?.columnName;
    const mudraCgpanColumn = cgpanModuleFields.find((field) => field.fieldKey === "mudra_restructured_cgpan")?.columnName;
    const physicalCgpanTable = physicalMysqlTableName(cgpanScheme.code, "newcg_application", cgpanScheme.id);
    const cgpanStageTable = responseValueTableName(cgpanScheme.code, "newcg");
    const cgpanStageFields = collectMysqlResponseValueFields([{ ...cgpanScheme, versionNumber: 1 }]);
    const cgpanStageColumn = cgpanStageFields.find((field) => field.fieldKey === "cgpan")?.columnName;
    assert.ok(canonicalCgpanColumn && mudraCgpanColumn && cgpanStageColumn);
    assert.equal(cgpanModuleTable, "newcg_response");

    const testMudraValue = (suffix) => `MUDRA-${String(suffix).padStart(14, "0")}`;
    const newCgRecord = (id, channelType, sourceName, rowNumber, applicantName, mudraValue, cgpanInput) => ({
      id,
      schemeCode: cgpanScheme.code,
      moduleId: cgpanModuleId,
      mliId: cgpanMli.id,
      channelType,
      sourceName,
      rowNumber,
      values: {
        applicant_name: applicantName,
        cgpan: cgpanInput,
        mudra_restructured_cgpan: mudraValue,
      },
      validationMessages: [],
      status: "submitted",
      submittedAt: new Date().toISOString(),
    });
    const assertNoSavedCgpan = async (responseId, mudraValue) => {
      const [indexedRows] = await testDb.execute(
        "SELECT id, cgpan FROM scheme_responses WHERE id = ?",
        [responseId],
      );
      assert.equal(indexedRows.length, 0, "a failed New CG row must not enter the shared response index");
      const [moduleRows] = await testDb.execute(
        `SELECT response_id, cgpan, \`${canonicalCgpanColumn}\` AS canonical_cgpan
           FROM \`${cgpanModuleTable}\` WHERE response_id = ?`,
        [responseId],
      );
      assert.equal(moduleRows.length, 0, "a failed New CG row must not enter the committed module response table");
      const [legacyRows] = await testDb.execute(
        `SELECT LEGACY_ID FROM \`${physicalCgpanTable}\` WHERE MUDRA_RESTRUCTURED_CGPAN = ?`,
        [mudraValue],
      );
      assert.equal(legacyRows.length, 0, "a failed New CG row must not enter its mapped legacy table");
      const [stageRows] = await testDb.execute(
        `SELECT response_id, status FROM scheme_response_values WHERE id = ?`,
        [responseId],
      );
      assert.equal(stageRows.length, 1, "the failed row should remain available in staging");
      assert.equal(stageRows[0].response_id, null, "a failed staged row must not link to a committed response");
      const [typedStageRows] = await testDb.execute(
        `SELECT \`${cgpanStageColumn}\` AS cgpan FROM \`${cgpanStageTable}\` WHERE id = ?`,
        [responseId],
      );
      assert.equal(typedStageRows.length, 1);
      assert.equal(typedStageRows[0].cgpan, null, "a failed New CG row must not retain an assigned CGPAN");
    };

    const invalidFormId = "cgpan-invalid-form";
    const invalidFormMudra = testMudraValue(1);
    const invalidForm = await postSubmission(api, newCgRecord(
      invalidFormId,
      "form",
      null,
      null,
      "",
      invalidFormMudra,
      "CLIENT-SUPPLIED-CGPAN",
    ));
    assert.equal(invalidForm.status, 201);
    assert.equal(invalidForm.body.status, "failed", "a form row that fails validation must remain failed");
    assert.equal(invalidForm.body.cgpan, null, "a failed form row must not receive a generated CGPAN");
    await assertNoSavedCgpan(invalidFormId, invalidFormMudra);

    const invalidExcelId = "cgpan-invalid-excel";
    const invalidExcelMudra = testMudraValue(2);
    const invalidExcelValidation = await validateSubmissionBatch(api, [newCgRecord(
      invalidExcelId,
      "bulkExcel",
      "cgpan-invalid.xlsx",
      2,
      "",
      invalidExcelMudra,
      "CLIENT-SUPPLIED-CGPAN",
    )]);
    assert.equal(invalidExcelValidation.status, 200);
    assert.equal(invalidExcelValidation.body.invalidRowCount, 1);
    assert.equal(invalidExcelValidation.body.rows[0].status, "invalid");
    assert.equal(invalidExcelValidation.body.status, "blocked", "strict Excel mode must block the invalid row");
    const invalidExcelCommit = await commitSubmissionBatch(api, invalidExcelValidation.body.batchId, cgpanMli.id);
    assert.equal(invalidExcelCommit.status, 400, "an invalid strict Excel batch must not commit");
    await assertNoSavedCgpan(invalidExcelId, invalidExcelMudra);
    const [sequenceBeforeValid] = await testDb.execute(
      "SELECT last_sequence FROM scheme_response_sequences WHERE scheme_code = ?",
      [cgpanScheme.code],
    );
    assert.equal(sequenceBeforeValid.length, 0, "invalid form and Excel rows must not allocate CGPAN sequences");

    const validFormId = "cgpan-valid-form";
    const validFormMudra = testMudraValue(3);
    const validForm = await postSubmission(api, newCgRecord(
      validFormId,
      "form",
      null,
      null,
      "FORM TEST APPLICANT",
      validFormMudra,
      "CLIENT-SUPPLIED-CGPAN",
    ));
    assert.equal(validForm.status, 201);
    assert.equal(validForm.body.status, "submitted");
    assert.match(validForm.body.cgpan, /^CGFEL\\d{10}$/);
    assert.equal(validForm.body.cgpan.length, 15);
    assert.equal(validForm.body.values.cgpan, validForm.body.cgpan, "the generated CGPAN must populate the canonical field");
    assert.equal(validForm.body.values.mudra_restructured_cgpan, validFormMudra, "the MUDRA field must survive form submission");
    assert.notEqual(validForm.body.cgpan, "CLIENT-SUPPLIED-CGPAN", "New CG must ignore a client-supplied CGPAN");

    const validExcelId = "cgpan-valid-excel";
    const validExcelMudra = testMudraValue(4);
    const validExcelValidation = await validateSubmissionBatch(api, [newCgRecord(
      validExcelId,
      "bulkExcel",
      "cgpan-valid.xlsx",
      2,
      "EXCEL TEST APPLICANT",
      validExcelMudra,
      "CLIENT-SUPPLIED-CGPAN",
    )]);
    assert.equal(validExcelValidation.status, 200);
    assert.equal(validExcelValidation.body.status, "validated");
    assert.equal(validExcelValidation.body.validRowCount, 1);
    const [stagedBeforeCommit] = await testDb.execute(
      `SELECT \`${cgpanStageColumn}\` AS cgpan FROM \`${cgpanStageTable}\` WHERE id = ?`,
      [validExcelId],
    );
    assert.equal(stagedBeforeCommit[0]?.cgpan, null, "validation must not assign CGPAN before the Excel row is committed");
    const validExcelCommit = await commitSubmissionBatch(api, validExcelValidation.body.batchId, cgpanMli.id);
    assert.equal(validExcelCommit.status, 201);
    assert.equal(validExcelCommit.body.saved.length, 1);
    const validExcel = validExcelCommit.body.saved[0];
    assert.match(validExcel.cgpan, /^CGFEL\\d{10}$/);
    assert.equal(validExcel.cgpan.length, 15);
    assert.equal(validExcel.values.cgpan, validExcel.cgpan, "the Excel commit must populate the canonical CGPAN field");
    assert.equal(validExcel.values.mudra_restructured_cgpan, validExcelMudra, "the MUDRA field must survive Excel commit");
    assert.notEqual(validExcel.cgpan, "CLIENT-SUPPLIED-CGPAN", "New CG Excel commit must ignore a client-supplied CGPAN");
    assert.notEqual(validExcel.cgpan, validForm.body.cgpan, "successful form and Excel rows must receive distinct CGPANs");

    const assertCommittedCgpan = async (responseId, applicantName, generatedCgpan, mudraValue) => {
      const [indexedRows] = await testDb.execute(
        "SELECT id, cgpan FROM scheme_responses WHERE id = ?",
        [responseId],
      );
      assert.equal(indexedRows.length, 1, "the saved response index must contain the New CG row");
      assert.equal(indexedRows[0].cgpan, generatedCgpan);
      const [moduleRows] = await testDb.execute(
        `SELECT cgpan, \`${canonicalCgpanColumn}\` AS canonical_cgpan,
                \`${mudraCgpanColumn}\` AS mudra_cgpan
           FROM \`${cgpanModuleTable}\` WHERE response_id = ?`,
        [responseId],
      );
      assert.equal(moduleRows.length, 1);
      assert.equal(moduleRows[0].cgpan, generatedCgpan, "the module response index must store the generated CGPAN");
      assert.equal(moduleRows[0].canonical_cgpan, generatedCgpan, "the canonical CGPAN field must store the generated value");
      assert.equal(moduleRows[0].mudra_cgpan, mudraValue, "the MUDRA field must not be overwritten");
      const [legacyRows] = await testDb.execute(
        `SELECT CGPAN, MUDRA_RESTRUCTURED_CGPAN FROM \`${physicalCgpanTable}\` WHERE APPLICANT_NAME = ?`,
        [applicantName],
      );
      assert.equal(legacyRows.length, 1, "the New CG row must also be saved to the mapped legacy table");
      assert.equal(legacyRows[0].CGPAN, generatedCgpan);
      assert.ok(String(legacyRows[0].CGPAN).length <= 15, "the generated CGPAN must fit the legacy varchar column");
      assert.equal(legacyRows[0].MUDRA_RESTRUCTURED_CGPAN, mudraValue, "the legacy MUDRA value must remain unchanged");
    };
    await assertCommittedCgpan(validFormId, "FORM TEST APPLICANT", validForm.body.cgpan, validFormMudra);
    await assertCommittedCgpan(validExcelId, "EXCEL TEST APPLICANT", validExcel.cgpan, validExcelMudra);

    const reportResponse = await fetch(`${api.baseUrl}/submissions?schemeCode=CGFEL&moduleId=el-new-cg`);
    assert.equal(reportResponse.status, 200);
    const committedCgpanRecords = await reportResponse.json();
    assert.equal(committedCgpanRecords.length, 2, "the submissions report source must include both committed New CG rows");
    const committedReport = buildMliSchemeSubmissionWorkbook(
      cgpanScheme,
      [cgpanMli],
      committedCgpanRecords,
      new Date("2026-12-22T10:00:00.000Z"),
      { key: "newcg", label: "New CG Application" },
    );
    const committedReportRows = XLSX.utils.sheet_to_json(
      committedReport.Sheets.Submissions,
      { header: 1, defval: "" },
    );
    const committedReportHeaders = committedReportRows[0];
    const generatedCgpanIndex = committedReportHeaders.indexOf("Generated CGPAN");
    const canonicalCgpanIndex = committedReportHeaders.indexOf("New CG Application — CGPAN");
    const mudraCgpanIndex = committedReportHeaders.indexOf("New CG Application — MUDRA RESTRUCTURED CGPAN");
    const applicantIndex = committedReportHeaders.indexOf("New CG Application — Applicant Name");
    assert.ok(generatedCgpanIndex >= 0 && canonicalCgpanIndex >= 0 && mudraCgpanIndex >= 0 && applicantIndex >= 0);
    const committedReportById = new Map(committedReportRows.slice(1).map((row) => [row[0], row]));
    for (const record of committedCgpanRecords) {
      const row = committedReportById.get(record.id);
      assert.ok(row, `the Excel report must contain response ${record.id}`);
      assert.equal(row[generatedCgpanIndex], record.cgpan);
      assert.equal(row[canonicalCgpanIndex], record.values.cgpan);
      assert.equal(row[mudraCgpanIndex], record.values.mudra_restructured_cgpan);
      assert.equal(row[applicantIndex], record.values.applicant_name);
      assert.notEqual(row[mudraCgpanIndex], row[generatedCgpanIndex]);
    }

    const cgpanFailingScheme = {
      ...cgpanScheme,
      fields: cgpanScheme.fields.map((field) =>
        field.key === "cgpan" ? { ...field, rules: { ...(field.rules || {}), max: 14 } } : field,
      ),
    };
    await putRegistry(api, cgpanFailingScheme, [cgpanMli]);
    const failedCommitId = "cgpan-failed-after-generation";
    const failedCommitMudra = testMudraValue(5);
    const failedCommitValidation = await validateSubmissionBatch(api, [newCgRecord(
      failedCommitId,
      "bulkExcel",
      "cgpan-generation-failure.xlsx",
      2,
      "FAILED COMMIT APPLICANT",
      failedCommitMudra,
      "CLIENT-SUPPLIED-CGPAN",
    )]);
    assert.equal(failedCommitValidation.status, 200);
    assert.equal(failedCommitValidation.body.status, "validated");
    const failedCommit = await commitSubmissionBatch(api, failedCommitValidation.body.batchId, cgpanMli.id);
    assert.equal(failedCommit.status, 400);
    assert.match(failedCommit.body.error, /generated CGPAN did not pass scheme validation/i);
    await assertNoSavedCgpan(failedCommitId, failedCommitMudra);
    const [sequenceAfterFailedCommit] = await testDb.execute(
      "SELECT last_sequence FROM scheme_response_sequences WHERE scheme_code = ?",
      [cgpanScheme.code],
    );
    assert.equal(Number(sequenceAfterFailedCommit[0]?.last_sequence), 2, "a rolled-back commit must not consume a CGPAN sequence");

    console.info(
      "MySQL storage regressions passed: scheme-versioned values, batch totals, and CGPAN form/Excel commit behavior were verified.",
    );
  } finally {
    if (api) await stopApi(api);
    if (testDb) await testDb.end();
    if (databaseCreated) await admin.query(`DROP DATABASE ${quotedDatabase}`);
    await admin.end();
    await rm(tempDir, { recursive: true, force: true });
  }
}

await runMysqlStartupBackfillIntegration();
