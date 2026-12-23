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
import { moduleFieldColumnName, moduleKeyForFlow } from "../artifacts/api-server/src/lib/mysql-module-response-tables.ts";
import { responseValueColumnName, responseValueTableName } from "../artifacts/api-server/src/lib/mysql-response-values.ts";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiServerDir = path.join(rootDir, "artifacts", "api-server");
const require = createRequire(import.meta.url);
const mysql = require(require.resolve("mysql2/promise", { paths: [apiServerDir] }));

const coreTables = [
  "scheme_master",
  "scheme_versions",
  "scheme_audit_history",
  "shared_master_data",
  "scheme_field_master",
  "mli_master",
  "scheme_mli_access",
  "scheme_responses",
  "scheme_response_values",
  "scheme_response_value_field_registry",
  "scheme_submission_batches",
  "scheme_submission_batch_rows",
  "scheme_response_sequences",
  "scheme_validation_procedure_registry",
  "scheme_module_validations",
  "scheme_module_validation_test_cases",
  "mli_user",
  "module_response_table_registry",
  "scheme_module_field_columns",
  "master_table_registry",
];

function testConfig() {
  if (process.env["MYSQL_LOCAL_INIT_TEST_ALLOW_CREATE_DROP"] !== "1") {
    console.info(
      "MySQL local-initializer integration test skipped. Set MYSQL_LOCAL_INIT_TEST_ALLOW_CREATE_DROP=1 and dedicated MYSQL_TEST_* credentials to run it.",
    );
    return null;
  }

  const required = ["MYSQL_TEST_HOST", "MYSQL_TEST_USER", "MYSQL_TEST_PASSWORD"];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) {
    throw new Error(`Set dedicated test-server values: ${missing.join(", ")}.`);
  }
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

function quoteIdentifier(value) {
  if (!/^[A-Za-z0-9_]+$/.test(value)) {
    throw new Error("Refusing to use an unexpected disposable database name.");
  }
  return `\`${value}\``;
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
  if (!address || typeof address === "string") {
    throw new Error("Could not select a local API port for the integration test.");
  }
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
  const baseUrl = `http://127.0.0.1:${port}/api`;
  const deadline = Date.now() + 90_000;

  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`The local API exited during startup:\n${Buffer.concat(output).toString("utf8")}`);
    }
    try {
      const response = await fetch(`${baseUrl}/scheme-registry`, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) {
        return {
          server,
          closed,
          baseUrl,
          output,
        };
      }
    } catch {
      // The server may still be building or initializing its database.
    }
    await wait(250);
  }
  await stopApi({ server, closed });
  throw new Error(`The local API did not become ready:\n${Buffer.concat(output).toString("utf8")}`);
}

async function stopApi(api) {
  if (api.server.exitCode !== null) return;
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

async function tableNames(db) {
  const [rows] = await db.query(
    "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'",
  );
  return new Set(rows.map((row) => String(row["TABLE_NAME"]).toLowerCase()));
}

async function assertCoreSchema(db) {
  const names = await tableNames(db);
  for (const table of coreTables) {
    assert.ok(names.has(table), `the empty-database initializer must create ${table}`);
  }
  const [foreignKeys] = await db.execute(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mli_user'
       AND CONSTRAINT_TYPE = 'FOREIGN KEY' AND CONSTRAINT_NAME = 'fk_mli_user_master'`,
  );
  assert.equal(foreignKeys.length, 1, "relational MLI users must reference their parent MLI");
  const [customValidationColumns] = await db.execute(
    `SELECT COLUMN_DEFAULT, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_field_master'
       AND COLUMN_NAME = 'custom_validation'`,
  );
  assert.equal(customValidationColumns.length, 1, "the field validation column should be present");
  assert.equal(customValidationColumns[0]?.["COLUMN_DEFAULT"], null, "TEXT fields must not use unsupported literal defaults on MySQL");
  assert.equal(customValidationColumns[0]?.["IS_NULLABLE"], "YES");
  const [schemes] = await db.query("SELECT COUNT(*) AS total FROM scheme_master");
  assert.equal(Number(schemes[0]["total"]), 0, "the first launch must begin with an empty scheme registry");
}

async function saveFixture(api, db) {
  const snapshot = {
    schemes: [{
      id: "local-init-test-scheme",
      code: "LOCAL-INIT-TEST",
      name: "Local Initializer Test",
      status: "published",
      fields: [
        { id: "new-cg-cgpan", key: "cgpan", label: "CGPAN", type: "Text", flow: "New CG", sourceTable: "local_init_newcg_legacy", sourceColumn: "CGPAN" },
        { id: "new-cg-app-ref", key: "app_ref_no", label: "Application reference", type: "Text", flow: "New CG", sourceTable: "local_init_newcg_legacy", sourceColumn: "APP_REF_NO" },
        { id: "new-cg-jansamarth", key: "jansamarth_id", label: "Jansamarth ID", type: "Text", flow: "New CG", customValidation: "required", sourceTable: "local_init_newcg_legacy", sourceColumn: "JANSAMARTH_ID" },
        { id: "claim-cgpan", key: "claim_cgpan", label: "Claim CGPAN", type: "Text", flow: "Claim" },
        { id: "recovery-cgpan", key: "recovery_cgpan", label: "Recovery CGPAN", type: "Text", flow: "Recovery" },
        { id: "recovery-amount", key: "recovery_amount", label: "Recovery amount", type: "Currency", flow: "Recovery" },
      ],
      masters: [{
        key: "test_sector",
        label: "Test sectors",
        source: "integration fixture",
        versionDate: "2026-12-22",
        values: [{ code: "AGRI", label: "Agriculture", active: true }],
      }],
      moduleValidations: [{
        id: "approved-claim-required",
        moduleId: "scheme-workflow-recovery",
        name: "Require an approved claim",
        failureMessage: "An approved claim is required.",
        conditions: [
          {
            id: "positive-recovery",
            kind: "currentField",
            fieldKey: "recovery_amount",
            operator: "greaterThan",
            value: "0",
          },
          {
            id: "matching-approved-claim",
            kind: "priorApproval",
            sourceModuleId: "scheme-workflow-claim",
            currentMatchFieldKey: "recovery_cgpan",
          },
        ],
      }],
      inputChannels: [{ type: "bulkExcel", enabled: true, validationMode: "warn" }],
      mlis: [{ id: "local-init-test-mli" }],
      dataTables: [{
        name: "local_init_newcg_legacy",
        workflow: "New CG",
        columns: [
          { name: "APP_REF_NO", mysqlType: "varchar(100)", primaryKey: false, autoIncrement: false },
          { name: "CGPAN", mysqlType: "varchar(191)", primaryKey: false, autoIncrement: false },
          { name: "JANSAMARTH_ID", mysqlType: "varchar(100)", primaryKey: false, autoIncrement: false },
        ],
      }],
    }],
    mlis: [{
      id: "local-init-test-mli",
      mliCode: "INIT-TEST",
      bankName: "Local Initializer Test Bank",
      bankSector: "public",
      status: "active",
      users: [{
        id: "local-init-test-user",
        name: "Integration User",
        email: "integration-user@example.invalid",
        role: "Maker",
        status: "active",
        createdAt: "2026-12-22T00:00:00.000Z",
      }],
    }],
    sharedMasters: [{
      key: "test_region",
      label: "Test regions",
      source: "integration fixture",
      versionDate: "2026-12-22",
      values: [{ code: "WEST", label: "West", active: true }],
    }],
  };
  const response = await fetch(`${api.baseUrl}/scheme-registry`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...snapshot, actor: "mysql-local-initializer-test" }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, `saving initializer fixtures failed: ${JSON.stringify(body)}`);
  const validation = await fetch(`${api.baseUrl}/submissions/batches/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      records: [
        {
          id: "local-init-batch-row-1",
          schemeCode: "LOCAL-INIT-TEST",
          moduleId: "scheme-workflow-new-cg",
          mliId: "local-init-test-mli",
          channelType: "bulkExcel",
          sourceName: "local-init-test.xlsx",
          rowNumber: 2,
          values: { app_ref_no: "APP-100", jansamarth_id: "JS-100" },
          validationMessages: [],
          status: "submitted",
          submittedAt: new Date().toISOString(),
        },
        {
          id: "local-init-batch-row-2",
          schemeCode: "LOCAL-INIT-TEST",
          moduleId: "scheme-workflow-new-cg",
          mliId: "local-init-test-mli",
          channelType: "bulkExcel",
          sourceName: "local-init-test.xlsx",
          rowNumber: 3,
          values: { app_ref_no: "APP-101" },
          validationMessages: [],
          status: "submitted",
          submittedAt: new Date().toISOString(),
        },
      ],
    }),
  });
  const staged = await validation.json();
  assert.equal(validation.status, 200, `staging New CG fixture failed: ${JSON.stringify(staged)}`);
  assert.equal(staged.status, "validated");
  assert.equal(staged.validRowCount, 1);
  assert.equal(staged.invalidRowCount, 1);
  const committedResponse = await fetch(`${api.baseUrl}/submissions/batches/${staged.batchId}/commit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mliId: "local-init-test-mli" }),
  });
  const committed = await committedResponse.json();
  assert.equal(committedResponse.status, 201, `committing New CG fixture failed: ${JSON.stringify(committed)}`);
  assert.equal(committed.saved.length, 1);
  assert.match(committed.saved[0].cgpan, /^CGPAN-LOCAL-INIT-TEST-\d{4}-\d{6}$/);
  assert.equal(committed.skippedRowCount, 1);
  const [storedResponse] = await db.execute(
    "SELECT id, cgpan FROM scheme_responses WHERE id = ?",
    ["local-init-batch-row-1"],
  );
  assert.equal(storedResponse.length, 1, "a committed batch row must be written to the cross-module response index");
  assert.equal(storedResponse[0].cgpan, committed.saved[0].cgpan);
  const [moduleRows] = await db.execute(
    "SELECT response_id FROM newcg_response WHERE response_id = ?",
    ["local-init-batch-row-1"],
  );
  assert.equal(moduleRows.length, 1, "a committed batch row must be written to the shared New CG table");
  const [legacyTables] = await db.execute(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'local_init_newcg_legacy_local_init_test_%'`,
  );
  assert.equal(legacyTables.length, 1, "the configured legacy New CG table must be created");
  const legacyTableName = String(legacyTables[0].TABLE_NAME);
  const [legacyRows] = await db.execute(
    `SELECT APP_REF_NO, CGPAN, JANSAMARTH_ID FROM \`${legacyTableName}\` WHERE APP_REF_NO = ?`,
    ["APP-100"],
  );
  assert.equal(legacyRows.length, 1, "only the committed batch row must be written to its configured legacy table");
  assert.equal(legacyRows[0].CGPAN, committed.saved[0].cgpan);
  const [batchStatus] = await db.execute(
    "SELECT status FROM scheme_submission_batches WHERE batch_id = ?",
    [staged.batchId],
  );
  assert.equal(batchStatus[0].status, "committed");
  const [rowStatus] = await db.execute(
    "SELECT validation_status, response_id FROM scheme_submission_batch_rows WHERE batch_id = ? AND row_id = ?",
    [staged.batchId, "local-init-batch-row-1"],
  );
  assert.equal(rowStatus[0].validation_status, "committed");
  assert.equal(rowStatus[0].response_id, "local-init-batch-row-1");
  const [invalidStatus] = await db.execute(
    "SELECT validation_status FROM scheme_submission_batch_rows WHERE batch_id = ? AND row_id = ?",
    [staged.batchId, "local-init-batch-row-2"],
  );
  assert.equal(invalidStatus[0].validation_status, "invalid");
  const [invalidStage] = await db.execute(
    "SELECT status, validation_remarks, response_id FROM scheme_response_values WHERE id = ? AND batch_id = ?",
    ["local-init-batch-row-2", staged.batchId],
  );
  assert.equal(invalidStage[0].status, "failed");
  assert.ok(invalidStage[0].validation_remarks, "failed staged values must retain validation remarks");
  assert.equal(invalidStage[0].response_id, null, "failed staged rows must not link to an accepted response");
  const [invalidResponses] = await db.execute(
    "SELECT id FROM scheme_responses WHERE id = ?",
    ["local-init-batch-row-2"],
  );
  assert.equal(invalidResponses.length, 0, "an invalid staged row must never be saved as an accepted response");
  const [passedStage] = await db.execute(
    "SELECT status, response_id, batch_id FROM scheme_response_values WHERE id = ?",
    ["local-init-batch-row-1"],
  );
  assert.equal(passedStage[0].status, "passed");
  assert.equal(passedStage[0].response_id, "local-init-batch-row-1");
  assert.equal(passedStage[0].batch_id, staged.batchId, "the promoted row must retain its source batch link");

  const rollbackValidation = await fetch(`${api.baseUrl}/submissions/batches/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      records: [{
        id: "local-init-batch-row-rollback",
        schemeCode: "LOCAL-INIT-TEST",
        moduleId: "scheme-workflow-new-cg",
        mliId: "local-init-test-mli",
        channelType: "bulkExcel",
        sourceName: "rollback-test.xlsx",
        rowNumber: 2,
        values: { app_ref_no: "APP-ROLLBACK", jansamarth_id: "JS-ROLLBACK" },
        validationMessages: [],
        status: "submitted",
        submittedAt: new Date().toISOString(),
      }],
    }),
  });
  const rollbackBatch = await rollbackValidation.json();
  assert.equal(rollbackValidation.status, 200);
  const legacyTableForRollback = legacyTableName;
  await db.query(`DROP TABLE \`${legacyTableForRollback}\``);
  const rollbackCommit = await fetch(`${api.baseUrl}/submissions/batches/${rollbackBatch.batchId}/commit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mliId: "local-init-test-mli" }),
  });
  assert.equal(rollbackCommit.status, 400, "a legacy-table write failure must abort the whole batch commit");
  const [rolledBackResponse] = await db.execute(
    "SELECT id FROM scheme_responses WHERE id = ?",
    ["local-init-batch-row-rollback"],
  );
  const [rolledBackModuleRow] = await db.execute(
    "SELECT response_id FROM newcg_response WHERE response_id = ?",
    ["local-init-batch-row-rollback"],
  );
  assert.equal(rolledBackResponse.length, 0, "failed batch commit must roll back the shared response index");
  assert.equal(rolledBackModuleRow.length, 0, "failed batch commit must roll back the shared New CG response table");
  const [uncommittedBatch] = await db.execute(
    "SELECT status FROM scheme_submission_batches WHERE batch_id = ?",
    [rollbackBatch.batchId],
  );
  assert.equal(uncommittedBatch[0].status, "validated", "failed commits must leave the staged batch available for retry");
}

async function removeDynamicStructures(db) {
  const [tables] = await db.query(
    `SELECT table_name FROM module_response_table_registry
     UNION
     SELECT table_name FROM master_table_registry
     UNION
     SELECT DISTINCT table_name FROM scheme_response_value_field_registry WHERE table_name <> ''`,
  );
  for (const row of tables) {
    const table = String(row["table_name"]);
    assert.match(table, /^[a-z][a-z0-9_]{0,63}$/i, "only registered generated tables may be removed");
    await db.query(`DROP TABLE IF EXISTS \`${table}\``);
  }

  const [procedures] = await db.query("SELECT procedure_name FROM scheme_validation_procedure_registry");
  for (const row of procedures) {
    const procedure = String(row["procedure_name"]);
    assert.match(procedure, /^sp_validate_[a-z0-9_]+$/);
    await db.query(`DROP PROCEDURE IF EXISTS \`${procedure}\``);
  }
}

async function assertInitializedStructures(db, api) {
  const names = await tableNames(db);
  const [legacyPayloadColumns] = await db.query(
    `SELECT TABLE_NAME, COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND COLUMN_NAME IN ('payload', 'sample_payload')
        AND TABLE_NAME IN ('scheme_responses', 'scheme_submission_batch_rows', 'scheme_module_validation_test_cases')`,
  );
  assert.equal(legacyPayloadColumns.length, 0, "canonical response and validation tables must store values in typed columns");
  const [newCgColumns] = await db.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'newcg_response'`,
  );
  assert.equal(newCgColumns.some((row) => String(row.COLUMN_NAME) === "payload"), false);
  const [moduleRows] = await db.query(
    "SELECT module_key, table_name FROM module_response_table_registry ORDER BY module_key",
  );
  const moduleTables = new Map(moduleRows.map((row) => [String(row["module_key"]), String(row["table_name"])]));
  assert.equal(moduleTables.get("newcg"), "newcg_response");
  assert.equal(moduleTables.get("claim"), "claim_response");
  assert.equal(moduleTables.get("recovery_refund"), "recovery_refund_response");
  for (const table of moduleTables.values()) {
    assert.ok(names.has(table), `the initializer must recreate shared module table ${table}`);
  }
  const [valueTables] = await db.query(
    "SELECT DISTINCT table_name FROM scheme_response_value_field_registry ORDER BY table_name",
  );
  assert.ok(valueTables.length > 0, "scheme fields must receive registered per-scheme/module value tables");
  for (const row of valueTables) {
    assert.ok(names.has(String(row["table_name"])), `the initializer must recreate typed value table ${String(row["table_name"])}`);
  }

  const [masters] = await db.query("SELECT scope_type, table_name FROM master_table_registry ORDER BY scope_type");
  assert.equal(masters.length, 2, "scheme and shared masters must each receive a physical table");
  for (const master of masters) {
    const table = String(master["table_name"]);
    assert.ok(names.has(table), `the initializer must recreate master table ${table}`);
  }
  assert.deepEqual(new Set(masters.map((master) => String(master["scope_type"]))), new Set(["scheme", "shared"]));

  const [users] = await db.execute(
    `SELECT mli_user_id, mli_id, email FROM mli_user WHERE mli_user_id = ?`,
    ["local-init-test-user"],
  );
  assert.deepEqual(
    users.map((user) => [String(user["mli_user_id"]), String(user["mli_id"]), String(user["email"])]),
    [["local-init-test-user", "local-init-test-mli", "integration-user@example.invalid"]],
    "MLI users must be stored relationally and linked to their MLI",
  );

  const [registeredProcedures] = await db.query(
    "SELECT procedure_name FROM scheme_validation_procedure_registry ORDER BY procedure_name",
  );
  const procedureNames = registeredProcedures.map((row) => String(row["procedure_name"]));
  assert.ok(procedureNames.includes("sp_validate_newcg"), "the New CG procedure must be installed");
  assert.ok(procedureNames.includes("sp_validate_newcg_batch"), "the New CG batch procedure must be installed");
  assert.ok(procedureNames.some((name) => name.startsWith("sp_validate_claim_")), "the Claim procedure must be installed");
  const recoveryProcedure = procedureNames.find((name) => name.startsWith("sp_validate_recovery_"));
  assert.ok(recoveryProcedure, "the Recovery procedure with its configured module rule must be installed");
  const [routines] = await db.query(
    `SELECT ROUTINE_NAME FROM INFORMATION_SCHEMA.ROUTINES
     WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_TYPE = 'PROCEDURE'`,
  );
  const installedRoutines = new Set(routines.map((row) => String(row["ROUTINE_NAME"])));
  for (const procedure of procedureNames) {
    assert.ok(installedRoutines.has(procedure), `procedure ${procedure} must exist in MySQL`);
  }

  await assert.rejects(
    db.query(`CALL \`${recoveryProcedure}\`(?, ?, ?)`, [
      "LOCAL-INIT-TEST",
      "scheme-workflow-recovery",
      JSON.stringify({ recovery_cgpan: "CGPAN-1", recovery_amount: 100 }),
    ]),
    (error) => error?.code === "ER_SIGNAL_EXCEPTION" || error?.errno === 1644,
    "the installed module validation procedure must execute and reject a recovery without an approved claim",
  );

  const saved = await fetch(`${api.baseUrl}/scheme-registry`);
  assert.equal(saved.status, 200);
  const registry = await saved.json();
  assert.equal(registry.schemes.length, 1);
  assert.equal(registry.mlis[0].users[0].id, "local-init-test-user");
}

async function prepareLegacyPayloadFixture(db) {
  const scheme = {
    code: "LEGACY-MIGRATION",
    id: "legacy-migration",
    name: "Legacy payload migration fixture",
    status: "published",
    fields: [
      { id: "cgpan", key: "cgpan", label: "CGPAN", type: "Text", flow: "New CG" },
      { id: "loan-amount", key: "loan_amount", label: "Loan amount", type: "Currency", flow: "New CG" },
    ],
  };
  await db.query(`
    CREATE TABLE scheme_master (
      scheme_code VARCHAR(100) PRIMARY KEY,
      scheme_id VARCHAR(191) NOT NULL,
      name VARCHAR(255) NOT NULL,
      status VARCHAR(32) NOT NULL,
      current_version INT NOT NULL DEFAULT 1,
      data JSON NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.execute(
    `INSERT INTO scheme_master (scheme_code, scheme_id, name, status, current_version, data)
     VALUES (?, ?, ?, ?, 1, ?)`,
    ["LEGACY-MIGRATION", "legacy-migration", scheme.name, "published", JSON.stringify(scheme)],
  );
  await db.query(`
    CREATE TABLE scheme_responses (
      id VARCHAR(191) PRIMARY KEY,
      cgpan VARCHAR(191) NULL,
      scheme_code VARCHAR(100) NOT NULL,
      scheme_version INT NOT NULL,
      module_id VARCHAR(191) NOT NULL,
      mli_id VARCHAR(191) NULL,
      channel_type VARCHAR(32) NOT NULL,
      source_name VARCHAR(255) NULL,
      \`row_number\` INT NULL,
      payload JSON NOT NULL,
      validation_messages JSON NOT NULL,
      status VARCHAR(32) NOT NULL,
      approval_decision VARCHAR(16) NULL,
      approval_decided_at DATETIME(3) NULL,
      approval_decided_by VARCHAR(120) NULL,
      submitted_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      KEY idx_response_scheme_module (scheme_code, module_id, submitted_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.execute(
    `INSERT INTO scheme_responses
      (id, cgpan, scheme_code, scheme_version, module_id, channel_type, payload,
       validation_messages, status, submitted_at, created_at)
     VALUES (?, ?, ?, 1, ?, 'form', ?, JSON_ARRAY(), 'submitted', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
    [
      "legacy-migration-response",
      "CGPAN-LEGACY-MIGRATION-000001",
      "LEGACY-MIGRATION",
      "scheme-workflow-new-cg",
      JSON.stringify({ cgpan: "CGPAN-LEGACY-MIGRATION-000001", loan_amount: 42000 }),
    ],
  );
}

async function assertLegacyPayloadMigrated(db) {
  const cgpanColumn = responseValueColumnName(
    "LEGACY-MIGRATION",
    moduleKeyForFlow("New CG"),
    "cgpan",
    "Text",
  );
  const amountColumn = responseValueColumnName(
    "LEGACY-MIGRATION",
    moduleKeyForFlow("New CG"),
    "loan_amount",
    "Currency",
  );
  const moduleAmountColumn = moduleFieldColumnName("LEGACY-MIGRATION", "loan_amount", "Currency");
  const valueTable = responseValueTableName("LEGACY-MIGRATION", moduleKeyForFlow("New CG"));
  const [rows] = await db.execute(
    `SELECT staged.response_id, staged.status, field_values.\`${cgpanColumn}\` AS cgpan,
            field_values.\`${amountColumn}\` AS loan_amount
       FROM scheme_response_values staged
       INNER JOIN \`${valueTable}\` field_values ON field_values.id = staged.id
      WHERE staged.id = ?`,
    ["legacy-migration-response"],
  );
  assert.equal(rows.length, 1, "an existing JSON response must migrate into the common value table");
  assert.equal(rows[0].response_id, "legacy-migration-response");
  assert.equal(rows[0].status, "passed");
  assert.equal(rows[0].cgpan, "CGPAN-LEGACY-MIGRATION-000001");
  assert.equal(Number(rows[0].loan_amount), 42000);
  const [payloadColumns] = await db.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_responses' AND COLUMN_NAME = 'payload'`,
  );
  assert.equal(payloadColumns.length, 0, "legacy JSON columns must be removed only after the migration");
  const [moduleRows] = await db.execute(
    `SELECT \`${moduleAmountColumn}\` AS loan_amount FROM newcg_response WHERE response_id = ?`,
    ["legacy-migration-response"],
  );
  assert.equal(Number(moduleRows[0]?.loan_amount), 42000, "legacy response data must also backfill into the module table");
}

async function main() {
  const config = testConfig();
  if (!config) return;

  const database = `ncgtc_local_init_it_${process.pid}_${randomBytes(5).toString("hex")}`;
  const quotedDatabase = quoteIdentifier(database);
  const applicationDatabase = await configuredApplicationDatabase();
  assert.notEqual(
    database.toLowerCase(),
    applicationDatabase.toLowerCase(),
    "refusing to use the configured application database",
  );

  const admin = await mysql.createConnection({
    ...config,
    multipleStatements: true,
  });
  let databaseCreated = false;
  let testDb;
  let api;
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "mysql-local-initializer-"));
  const emptyEnvFile = path.join(tempDir, "empty.env");
  await writeFile(emptyEnvFile, "", { mode: 0o600 });
  try {
    const [existing] = await admin.execute(
      "SELECT schema_name FROM information_schema.schemata WHERE schema_name = ?",
      [database],
    );
    assert.equal(existing.length, 0, "refusing to use an existing database");
    await admin.query(`CREATE DATABASE ${quotedDatabase} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    databaseCreated = true;

    testDb = await mysql.createConnection({ ...config, database, multipleStatements: true });
    await prepareLegacyPayloadFixture(testDb);
    api = await startApi(database, emptyEnvFile);
    await assertCoreSchema(testDb);
    await assertLegacyPayloadMigrated(testDb);

    await saveFixture(api, testDb);
    await stopApi(api);
    api = undefined;

    // Remove only generated structures recorded by this disposable database. The next
    // server launch must rebuild them from the saved scheme and master definitions.
    await removeDynamicStructures(testDb);
    api = await startApi(database, emptyEnvFile);
    await assertInitializedStructures(testDb, api);
    const [backfilledRows] = await testDb.execute(
      "SELECT response_id, cgpan FROM newcg_response WHERE response_id = ?",
      ["local-init-batch-row-1"],
    );
    assert.equal(backfilledRows.length, 1, "a saved New CG batch response must be backfilled after the shared module table is recreated");
    console.info(
      "MySQL local-initializer integration test passed: an empty database received all shared tables, and a subsequent startup recreated module/master tables, relational MLI users, and executable validation procedures.",
    );
  } finally {
    if (api) await stopApi(api);
    if (testDb) await testDb.end();
    if (databaseCreated) await admin.query(`DROP DATABASE ${quotedDatabase}`);
    await admin.end();
    await rm(tempDir, { recursive: true, force: true });
  }
}

await main();
