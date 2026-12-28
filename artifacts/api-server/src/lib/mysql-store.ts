import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import type { PoolConnection } from "mysql2/promise";
import { randomUUID } from "node:crypto";
import { logger } from "./logger";
import type { SchemeSubmissionRecord } from "./memory-store";
import {
  customValidationIssues,
  generateValidationProcedures,
  moduleIdPatterns,
  moduleValidationTestStatement,
  rewriteLegacyPayloadQuery,
  validationFieldsForModule,
  validationProcedureHasBranch,
  validationProcedureForSubmission,
} from "./scheme-validation-procedure";
import {
  buildMysqlLegacyInsert,
  createMysqlSchemeDataTableSql,
  parseMysqlSchemeDataTable,
  physicalMysqlTableName,
  schemeDataTableForModule,
  type MysqlSchemeDataTable,
} from "./mysql-scheme-data-tables";
import { formatGeneratedCgpan, isCanonicalCgpanField } from "./mysql-cgpan";
import {
  previewModuleValidationBranch,
  prepareModuleValidationTestQuery,
  type ValidationQuerySchema,
} from "./module-validation-query.ts";
import {
  buildMysqlModuleResponseInsert,
  collectMysqlModuleResponseFields,
  createMysqlModuleResponseTableSql,
  moduleKeyForFlow,
  moduleResponseTableName,
  type MysqlModuleResponseField,
} from "./mysql-module-response-tables";
import {
  buildMysqlResponseValueFieldsUpsert,
  buildMysqlResponseValueInsert,
  collectMysqlResponseValueFields,
  mysqlResponseValuesFieldTableSql,
  mysqlResponseValuesTableSql,
  responseValueColumnName,
  responseValueTableName,
} from "./mysql-response-values";
import {
  fromMysqlIndiaDateTime,
  migrateMysqlSystemTimestamps,
  toMysqlIndiaDateTime,
} from "./mysql-system-timestamps";
import {
  executeReadOnlyModuleValidationTestQuery,
  moduleValidationUnsavedSchemeWarning,
  validateSavedModuleValidationTestCase,
} from "./module-validation-test-runner.ts";
import {
  collectMysqlPhysicalMasters,
  createMysqlPhysicalMasterSql,
} from "./mysql-master-tables";
import {
  generateNewCgBatchProcedure,
  validateNewCgBatch,
  type NewCgBatchInputRow,
  type NewCgBatchReferences,
} from "./newcg-batch-validation";
import { persistMysqlSubmissionBatchFailure } from "./mysql-submission-batch-errors";

export interface SchemeRegistrySnapshot {
  schemes: Array<Record<string, unknown>>;
  mlis: Array<Record<string, unknown>>;
  sharedMasters?: Array<Record<string, unknown>>;
}

export interface SchemeAuditEvent {
  id: number;
  schemeCode: string;
  schemeName: string;
  action: string;
  actor: string;
  details: string;
  timestamp: string;
}

let pool: Pool | undefined;

function getPool(): Pool {
  if (pool) return pool;
  const host = process.env["MYSQL_HOST"];
  const database = process.env["MYSQL_DATABASE"];
  const user = process.env["MYSQL_USER"];
  const password = process.env["MYSQL_PASSWORD"];
  if (!host || !database || !user || password === undefined) {
    throw new Error("MySQL mode requires MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER, and MYSQL_PASSWORD in the local environment.");
  }
  pool = mysql.createPool({
    host,
    port: Number(process.env["MYSQL_PORT"] || "3306"),
    database,
    user,
    password,
    waitForConnections: true,
    connectionLimit: 10,
    charset: "utf8mb4",
    timezone: "Z",
  });
  pool.on("connection", (connection) => {
    const rawConnection = connection as unknown as {
      query: (sql: string, callback: (error: Error | null) => void) => unknown;
      destroy: () => void;
    };
    rawConnection.query("SET SESSION time_zone = '+05:30'", (error) => {
      if (error) {
        logger.error({ error }, "Could not set the MySQL session time zone to India Standard Time");
        rawConnection.destroy();
      }
    });
  });
  return pool;
}

export function getMysqlPool(): Pool {
  return getPool();
}

function validationProceduresForSchemes(
  schemes: Array<Record<string, unknown>>,
  querySchema?: ValidationQuerySchema,
): Array<{ name: string; sql: string }> {
  const procedures = generateValidationProcedures(schemes, querySchema);
  const batchProcedure = generateNewCgBatchProcedure(schemes);
  return batchProcedure ? [...procedures, batchProcedure] : procedures;
}

async function readValidationQuerySchema(db: Pool | PoolConnection): Promise<ValidationQuerySchema> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT TABLE_NAME, COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
     ORDER BY TABLE_NAME, ORDINAL_POSITION`,
  );
  const schema: ValidationQuerySchema = {};
  for (const row of rows) {
    const tableName = String(row["TABLE_NAME"]).toLowerCase();
    schema[tableName] ||= [];
    schema[tableName].push(String(row["COLUMN_NAME"]));
  }
  return schema;
}

export async function previewMysqlModuleValidation(
  scheme: Record<string, unknown>,
  queryText: string,
  failureMessage: string,
  moduleId?: string,
): Promise<{ querySql: string; branchSql: string }> {
  const schema = await readValidationQuerySchema(getPool());
  const addColumns = (tableName: string, columns: string[]) => {
    const key = tableName.toLowerCase();
    schema[key] = Array.from(new Set([...(schema[key] || []), ...columns]));
  };
  const moduleCoreColumns = [
    "response_id", "scheme_code", "scheme_version", "module_id", "mli_id", "cgpan",
    "channel_type", "source_name", "row_number", "validation_messages", "status",
    "approval_decision", "approval_decided_at", "approval_decided_by", "submitted_at", "created_at",
  ];
  addColumns("scheme_response_values", [
    "id", "response_id", "batch_id", "test_case_id", "scheme_code", "scheme_version", "module_id",
    "mli_id", "channel_type", "source_name", "row_number", "status", "validation_remarks",
    "created_at", "updated_at",
  ]);
  for (const field of collectMysqlResponseValueFields([scheme])) {
    addColumns(field.tableName, ["id", field.columnName]);
  }
  for (const field of collectMysqlModuleResponseFields([scheme])) {
    addColumns(field.tableName, [...moduleCoreColumns, field.columnName]);
  }
  for (const master of collectMysqlPhysicalMasters([scheme], [])) {
    addColumns(master.tableName, [
      "master_code", "label", "is_active", "parent_code", "state_code", "district_code", "address", "updated_at",
    ]);
  }
  const schemeCode = String(scheme["code"] || "").trim().toUpperCase();
  const allFields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  const targetFields = moduleId
    ? allFields.filter((field) => moduleIdPatterns(String(field["flow"] || "General Submission")).includes(moduleId))
    : allFields;
  const schemeId = String(scheme["id"] || schemeCode);
  for (const table of schemeDataTables(scheme)) {
    addColumns(physicalMysqlTableName(schemeCode, table.name, schemeId), table.columns.map((column) => column.name));
  }
  const normalizedQuery = rewriteLegacyPayloadQuery(queryText, targetFields, schemeCode);
  return previewModuleValidationBranch(normalizedQuery, failureMessage, schemeCode, schema);
}

export async function testMysqlModuleValidation(
  scheme: Record<string, unknown>,
  moduleId: string,
  rule: Record<string, unknown>,
  samplePayload: Record<string, unknown>,
): Promise<{ outcome: "pass" | "blocked"; message: string; warning?: string }> {
  const statement = moduleValidationTestStatement(scheme, moduleId, rule);
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  const targetFields = fields.filter((field) =>
    moduleIdPatterns(String(field["flow"] || "General Submission")).includes(moduleId),
  );
  if (!targetFields.length) throw new Error("The selected module has no fields to test.");
  const allowedKeys = new Set(targetFields.map((field) => String(field["key"] || "")).filter(Boolean));
  const unknownKeys = Object.keys(samplePayload).filter((key) => !allowedKeys.has(key));
  if (unknownKeys.length) {
    throw new Error(`Test values include fields outside the selected module: ${unknownKeys.slice(0, 5).join(", ")}.`);
  }
  const payloadBytes = Buffer.byteLength(JSON.stringify(samplePayload), "utf8");
  if (payloadBytes > 65536) throw new Error("Test values must be 64 KB or smaller.");

  const connection = await getPool().getConnection();
  const testStageId = `test-run-${randomUUID()}`;
  const schemeVersion = Number(scheme["versionNumber"] || 1);
  let previousMaxExecutionTime: number | null = null;
  try {
    await ensureResponseValueFieldColumns(connection, [scheme]);
    await registerResponseValueFields(connection, scheme, schemeVersion);
    await writeResponseValues(connection, {
      id: testStageId,
      testCaseId: null,
      scheme,
      schemeVersion,
      moduleId,
      channelType: "validationTest",
      status: "test_case",
      values: samplePayload,
    });
    const [settings] = await connection.query<RowDataPacket[]>("SELECT @@SESSION.max_execution_time AS max_execution_time");
    const prior = Number(settings[0]?.["max_execution_time"]);
    if (Number.isFinite(prior) && prior >= 0) previousMaxExecutionTime = prior;
    await connection.query("SET SESSION max_execution_time = 3000");

    const querySchema = await readValidationQuerySchema(connection);
    let warning: string | undefined;
    if (querySchema["scheme_master"]?.includes("scheme_code")) {
      const [schemeRows] = await connection.execute<RowDataPacket[]>(
        "SELECT 1 FROM scheme_master WHERE scheme_code = ? LIMIT 1",
        [String(scheme["code"] || "").trim().toUpperCase()],
      );
      warning = moduleValidationUnsavedSchemeWarning(schemeRows.length > 0);
    }
    let querySql: string;
    let parameters: string[];
    if (statement.kind === "query") {
      const prepared = prepareModuleValidationTestQuery(statement.queryText, querySchema, {
        stageId: testStageId,
        schemeCode: String(scheme["code"] || "").trim().toUpperCase(),
        moduleId,
      });
      querySql = prepared.querySql;
      parameters = prepared.parameters;
    } else {
      querySql = statement.queryText;
      const prepared = prepareModuleValidationTestQuery(querySql, querySchema, {
        stageId: testStageId,
        schemeCode: String(scheme["code"] || "").trim().toUpperCase(),
        moduleId,
      });
      querySql = prepared.querySql;
      parameters = prepared.parameters;
    }

    const blocked = await executeReadOnlyModuleValidationTestQuery(connection, querySql, parameters);
    return {
      outcome: blocked ? "blocked" : "pass",
      message: blocked
        ? String(rule["failureMessage"] || "This submission does not meet the configured module validation.")
        : "The example would pass this module validation.",
      ...(warning ? { warning } : {}),
    };
  } finally {
    try {
      await connection.execute("DELETE FROM scheme_response_values WHERE id = ?", [testStageId]).catch(() => undefined);
      if (previousMaxExecutionTime !== null) {
        await connection.query(`SET SESSION max_execution_time = ${previousMaxExecutionTime}`).catch(() => undefined);
      }
    } finally {
      connection.release();
    }
  }
}

export interface SavedModuleValidationTestCase {
  id: string;
  schemeCode: string;
  moduleId: string;
  ruleId: string;
  name: string;
  samplePayload: Record<string, unknown>;
  isTestData: true;
  createdAt: string;
  updatedAt: string;
}

export async function readMysqlModuleValidationTestCases(
  schemeCode: string,
  moduleId: string,
  ruleId: string,
): Promise<SavedModuleValidationTestCase[]> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT case_id, scheme_code, module_id, rule_id, case_name, created_at, updated_at
     FROM scheme_module_validation_test_cases
     WHERE scheme_code = ? AND module_id = ? AND rule_id = ? AND is_test_data = TRUE
     ORDER BY case_name, created_at`,
    [schemeCode, moduleId, ruleId],
  );
  const output: SavedModuleValidationTestCase[] = [];
  for (const row of rows) {
    const [valueRows] = await getPool().execute<RowDataPacket[]>(
      `SELECT * FROM scheme_response_values WHERE test_case_id = ? LIMIT 1`,
      [String(row["case_id"])],
    );
    const valueRow = valueRows[0];
    const samplePayload = valueRow
      ? await responseValuesForRecord(
        getPool(),
        valueRow,
        String(row["scheme_code"]),
        String(row["module_id"]),
        Number(valueRow["scheme_version"]),
      )
      : {};
    output.push({
      id: String(row["case_id"]),
      schemeCode: String(row["scheme_code"]),
      moduleId: String(row["module_id"]),
      ruleId: String(row["rule_id"]),
      name: String(row["case_name"]),
      samplePayload,
      isTestData: true,
      createdAt: fromMysqlIndiaDateTime(row["created_at"]).toISOString(),
      updatedAt: fromMysqlIndiaDateTime(row["updated_at"]).toISOString(),
    });
  }
  return output;
}

export async function saveMysqlModuleValidationTestCase(input: {
  id?: string;
  schemeCode: string;
  moduleId: string;
  ruleId: string;
  name: unknown;
  samplePayload: unknown;
  fieldMetadata: unknown;
}): Promise<SavedModuleValidationTestCase> {
  const schemeCode = input.schemeCode.trim().toUpperCase();
  const moduleId = input.moduleId.trim();
  const ruleId = input.ruleId.trim();
  if (!schemeCode || schemeCode.length > 100 || !moduleId || moduleId.length > 191 || !ruleId || ruleId.length > 191) {
    throw new Error("A valid scheme, module, and validation rule are required.");
  }
  const validated = validateSavedModuleValidationTestCase(input.name, input.samplePayload, input.fieldMetadata);
  const caseId = input.id || randomUUID();
  const db = getPool();
  const [schemeRows] = await db.execute<RowDataPacket[]>(
    "SELECT data, current_version FROM scheme_master WHERE scheme_code = ? LIMIT 1",
    [schemeCode],
  );
  if (!schemeRows[0]) throw new Error(`Scheme ${schemeCode} was not found.`);
  const scheme = { ...parseJson<Record<string, unknown>>(schemeRows[0]["data"]), versionNumber: Number(schemeRows[0]["current_version"]) };
  await ensureResponseValueFieldColumns(db, [scheme]);
  await registerResponseValueFields(db, scheme, Number(scheme["versionNumber"]));
  if (input.id) {
    const [result] = await db.execute<ResultSetHeader>(
      `UPDATE scheme_module_validation_test_cases
       SET case_name = ?
       WHERE case_id = ? AND scheme_code = ? AND module_id = ? AND rule_id = ? AND is_test_data = TRUE`,
      [validated.name, caseId, schemeCode, moduleId, ruleId],
    );
    if (!result.affectedRows) {
      const [existing] = await db.execute<RowDataPacket[]>(
        `SELECT case_id FROM scheme_module_validation_test_cases
         WHERE case_id = ? AND scheme_code = ? AND module_id = ? AND rule_id = ? AND is_test_data = TRUE LIMIT 1`,
        [caseId, schemeCode, moduleId, ruleId],
      );
      if (!existing.length) throw new Error("This saved test case no longer exists for the selected rule.");
    }
  } else {
    await db.execute(
      `INSERT INTO scheme_module_validation_test_cases
       (case_id, scheme_code, module_id, rule_id, case_name, is_test_data)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [caseId, schemeCode, moduleId, ruleId, validated.name],
    );
  }
  const valueStageId = `test-${caseId}`;
  const [existingValueRows] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM scheme_response_values WHERE test_case_id = ? LIMIT 1",
    [caseId],
  );
  const valueInput = {
    id: existingValueRows[0] ? String(existingValueRows[0]["id"]) : valueStageId,
    testCaseId: caseId,
    scheme,
    schemeVersion: Number(scheme["versionNumber"]),
    moduleId,
    channelType: "validationTest",
    status: "test_case",
    values: validated.samplePayload,
  };
  if (existingValueRows.length) await updateResponseValues(db, valueInput);
  else await writeResponseValues(db, valueInput);
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT case_id, scheme_code, module_id, rule_id, case_name, created_at, updated_at
     FROM scheme_module_validation_test_cases
     WHERE case_id = ? AND scheme_code = ? AND module_id = ? AND rule_id = ? AND is_test_data = TRUE`,
    [caseId, schemeCode, moduleId, ruleId],
  );
  const row = rows[0];
  if (!row) throw new Error("The saved test case could not be read back.");
  const [valueRows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM scheme_response_values WHERE test_case_id = ? LIMIT 1",
    [caseId],
  );
  const samplePayload = valueRows[0]
    ? await responseValuesForRecord(db, valueRows[0], schemeCode, moduleId, Number(valueRows[0]["scheme_version"]))
    : {};
  return {
    id: String(row["case_id"]),
    schemeCode: String(row["scheme_code"]),
    moduleId: String(row["module_id"]),
    ruleId: String(row["rule_id"]),
    name: String(row["case_name"]),
    samplePayload,
    isTestData: true,
    createdAt: fromMysqlIndiaDateTime(row["created_at"]).toISOString(),
    updatedAt: fromMysqlIndiaDateTime(row["updated_at"]).toISOString(),
  };
}

export async function deleteMysqlModuleValidationTestCase(
  id: string,
  schemeCode: string,
  moduleId: string,
  ruleId: string,
): Promise<boolean> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute<ResultSetHeader>(
      `DELETE FROM scheme_module_validation_test_cases
       WHERE case_id = ? AND scheme_code = ? AND module_id = ? AND rule_id = ? AND is_test_data = TRUE`,
      [id, schemeCode.trim().toUpperCase(), moduleId, ruleId],
    );
    if (result.affectedRows) {
      await connection.execute("DELETE FROM scheme_response_values WHERE test_case_id = ?", [id]);
    }
    await connection.commit();
    return result.affectedRows > 0;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function readMysqlModuleValidationTables(): Promise<Array<{ name: string; columns: string[] }>> {
  const schema = await readValidationQuerySchema(getPool());
  return Object.entries(schema)
    .map(([name, columns]) => ({ name, columns }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function initializeMysqlStore(): Promise<void> {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS ncgtc_staff_users (
      id CHAR(36) NOT NULL PRIMARY KEY,
      username VARCHAR(80) NOT NULL,
      display_name VARCHAR(120) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      role VARCHAR(24) NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      last_login_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_ncgtc_staff_username (username),
      KEY idx_ncgtc_staff_role_active (role, is_active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS ncgtc_staff_sessions (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_ncgtc_staff_sessions_user (user_id),
      KEY idx_ncgtc_staff_sessions_expire (expires_at),
      CONSTRAINT fk_ncgtc_staff_sessions_user
        FOREIGN KEY (user_id) REFERENCES ncgtc_staff_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_master (
      scheme_code VARCHAR(100) PRIMARY KEY,
      scheme_id VARCHAR(191) NOT NULL,
      name VARCHAR(255) NOT NULL,
      status VARCHAR(32) NOT NULL,
      current_version INT NOT NULL DEFAULT 1,
      data JSON NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_versions (
      scheme_code VARCHAR(100) NOT NULL,
      version_number INT NOT NULL,
      data JSON NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (scheme_code, version_number)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_audit_history (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      scheme_code VARCHAR(100) NOT NULL,
      scheme_name VARCHAR(255) NOT NULL,
      action VARCHAR(64) NOT NULL,
      actor VARCHAR(120) NOT NULL,
      details TEXT NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_scheme_audit_history_created (created_at),
      KEY idx_scheme_audit_history_code (scheme_code, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS shared_master_data (
      master_key VARCHAR(100) PRIMARY KEY,
      data JSON NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_field_master (
      scheme_code VARCHAR(100) NOT NULL,
      field_id VARCHAR(191) NOT NULL,
      field_key VARCHAR(191) NOT NULL,
      label VARCHAR(255) NOT NULL,
      field_type VARCHAR(64) NOT NULL,
      requirement VARCHAR(32) NOT NULL,
      description TEXT NOT NULL,
      validation TEXT NOT NULL,
      custom_validation LONGTEXT NULL,
      flow VARCHAR(191) NOT NULL,
      master_key VARCHAR(191) NULL,
      rules JSON NULL,
      display_order INT NOT NULL,
      PRIMARY KEY (scheme_code, field_id),
      UNIQUE KEY uq_scheme_field_key (scheme_code, field_key),
      KEY idx_field_master_lookup (scheme_code, master_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS mli_master (
      mli_id VARCHAR(191) PRIMARY KEY,
      mli_code VARCHAR(32) NOT NULL,
      bank_name VARCHAR(255) NOT NULL,
      bank_sector VARCHAR(100) NOT NULL,
      status VARCHAR(32) NOT NULL,
      users JSON NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_mli_code (mli_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_mli_access (
      scheme_code VARCHAR(100) NOT NULL,
      mli_id VARCHAR(191) NOT NULL,
      PRIMARY KEY (scheme_code, mli_id),
      KEY idx_access_mli (mli_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_responses (
      id VARCHAR(191) PRIMARY KEY,
      cgpan VARCHAR(191) NULL,
      scheme_code VARCHAR(100) NOT NULL,
      scheme_version INT NOT NULL,
      module_id VARCHAR(191) NOT NULL,
      mli_id VARCHAR(191) NULL,
      channel_type VARCHAR(32) NOT NULL,
      source_name VARCHAR(255) NULL,
      \`row_number\` INT NULL,
      validation_messages JSON NOT NULL,
      status VARCHAR(32) NOT NULL,
      approval_decision VARCHAR(16) NULL,
      approval_decided_at DATETIME(3) NULL,
      approval_decided_by VARCHAR(120) NULL,
      submitted_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      KEY idx_response_scheme_module (scheme_code, module_id, submitted_at),
      KEY idx_response_mli_module (mli_id, module_id, submitted_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_submission_batches (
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
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_submission_batch_rows (
      batch_id VARCHAR(64) NOT NULL,
      row_id VARCHAR(191) NOT NULL,
      source_row_number INT NULL,
      validation_messages JSON NOT NULL,
      validation_status VARCHAR(16) NOT NULL,
      response_id VARCHAR(191) NULL,
      PRIMARY KEY (batch_id, row_id),
      KEY idx_submission_batch_row_status (batch_id, validation_status, source_row_number),
      CONSTRAINT fk_submission_batch_rows_batch
        FOREIGN KEY (batch_id) REFERENCES scheme_submission_batches (batch_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_response_sequences (
      scheme_code VARCHAR(100) NOT NULL,
      sequence_year INT NOT NULL,
      last_sequence BIGINT NOT NULL,
      PRIMARY KEY (scheme_code, sequence_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_validation_procedure_registry (
      procedure_name VARCHAR(64) PRIMARY KEY
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_module_validations (
      scheme_code VARCHAR(100) NOT NULL,
      rule_id VARCHAR(191) NOT NULL,
      module_id VARCHAR(191) NOT NULL,
      rule_name VARCHAR(255) NOT NULL,
      failure_message TEXT NOT NULL,
      query_text LONGTEXT NULL,
      conditions JSON NOT NULL,
      assumptions JSON NULL,
      display_order INT NOT NULL,
      PRIMARY KEY (scheme_code, rule_id),
      KEY idx_module_validation_target (scheme_code, module_id, display_order)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_module_validation_test_cases (
      case_id VARCHAR(36) PRIMARY KEY,
      scheme_code VARCHAR(100) NOT NULL,
      module_id VARCHAR(191) NOT NULL,
      rule_id VARCHAR(191) NOT NULL,
      case_name VARCHAR(120) NOT NULL,
      is_test_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      KEY idx_validation_test_case_scope (scheme_code, module_id, rule_id, case_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(mysqlResponseValuesTableSql());
  const [responseValueDateIndexRows] = await db.query<RowDataPacket[]>(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_response_values'
        AND INDEX_NAME = 'idx_response_values_created'`,
  );
  if (!responseValueDateIndexRows.length) {
    await db.query("ALTER TABLE scheme_response_values ADD KEY idx_response_values_created (created_at)");
  }
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_response_value_field_registry (
      scheme_code VARCHAR(100) NOT NULL,
      module_key VARCHAR(100) NOT NULL,
      field_key VARCHAR(191) NOT NULL,
      field_type VARCHAR(64) NOT NULL,
      table_name VARCHAR(64) NOT NULL,
      scheme_version INT NOT NULL,
      column_name VARCHAR(64) NOT NULL,
      mysql_type VARCHAR(64) NOT NULL,
      active BOOLEAN NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (scheme_code, module_key, field_key, field_type, scheme_version),
      KEY idx_response_value_column (column_name),
      KEY idx_response_value_field (scheme_code, module_key, field_key, scheme_version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  if (!await tableHasColumn(db, "scheme_response_value_field_registry", "table_name")) {
    await db.query("ALTER TABLE scheme_response_value_field_registry ADD COLUMN table_name VARCHAR(64) NOT NULL DEFAULT '' AFTER field_type");
  }
  const [uniqueResponseValueColumnIndex] = await db.query<RowDataPacket[]>(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_response_value_field_registry'
        AND INDEX_NAME = 'uq_response_value_column' AND NON_UNIQUE = 0`,
  );
  if (uniqueResponseValueColumnIndex.length) {
    await db.query("ALTER TABLE scheme_response_value_field_registry DROP INDEX uq_response_value_column");
  }
  const [responseValueColumnIndex] = await db.query<RowDataPacket[]>(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_response_value_field_registry'
        AND INDEX_NAME = 'idx_response_value_column'`,
  );
  if (!responseValueColumnIndex.length) {
    await db.query("ALTER TABLE scheme_response_value_field_registry ADD KEY idx_response_value_column (column_name)");
  }
  await db.query(`
    CREATE TABLE IF NOT EXISTS mli_user (
      mli_user_id VARCHAR(191) PRIMARY KEY,
      mli_id VARCHAR(191) NOT NULL,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(320) NOT NULL,
      role VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_mli_user_owner_status (mli_id(128), status),
      KEY idx_mli_user_email (email(191)),
      CONSTRAINT fk_mli_user_master FOREIGN KEY (mli_id) REFERENCES mli_master (mli_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS module_response_table_registry (
      module_key VARCHAR(100) PRIMARY KEY,
      display_name VARCHAR(191) NOT NULL,
      table_name VARCHAR(64) NOT NULL UNIQUE,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_module_field_columns (
      scheme_code VARCHAR(100) NOT NULL,
      module_key VARCHAR(100) NOT NULL,
      field_key VARCHAR(191) NOT NULL,
      field_type VARCHAR(64) NOT NULL,
      table_name VARCHAR(64) NOT NULL,
      column_name VARCHAR(64) NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (scheme_code, module_key, field_key, field_type),
      KEY idx_module_field_columns_table (table_name, column_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS master_table_registry (
      scope_key VARCHAR(191) PRIMARY KEY,
      scope_type VARCHAR(16) NOT NULL,
      scheme_code VARCHAR(100) NULL,
      master_key VARCHAR(100) NOT NULL,
      table_name VARCHAR(64) NOT NULL UNIQUE,
      label VARCHAR(255) NOT NULL,
      source TEXT NOT NULL,
      version_date VARCHAR(32) NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_master_table_scope (scope_type, scheme_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  const [queryTextColumn] = await db.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_module_validations' AND COLUMN_NAME = 'query_text'`,
  );
  if (queryTextColumn.length === 0) {
    await db.query("ALTER TABLE scheme_module_validations ADD COLUMN query_text LONGTEXT NULL AFTER failure_message");
  }
  if (!await tableHasColumn(db, "scheme_module_validations", "assumptions")) {
    await db.query("ALTER TABLE scheme_module_validations ADD COLUMN assumptions JSON NULL AFTER conditions");
  }
  const [customValidationColumn] = await db.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_field_master' AND COLUMN_NAME = 'custom_validation'`,
  );
  if (customValidationColumn.length === 0) {
    await db.query("ALTER TABLE scheme_field_master ADD COLUMN custom_validation LONGTEXT NULL AFTER validation");
  }
  const [cgpanColumn] = await db.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_responses' AND COLUMN_NAME = 'cgpan'`,
  );
  if (cgpanColumn.length === 0) {
    await db.query("ALTER TABLE scheme_responses ADD COLUMN cgpan VARCHAR(191) NULL AFTER id");
  }
  const [approvalColumns] = await db.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_responses'
       AND COLUMN_NAME IN ('approval_decision', 'approval_decided_at', 'approval_decided_by')`,
  );
  const existingApprovalColumns = new Set(approvalColumns.map((row) => String(row["COLUMN_NAME"])));
  if (!existingApprovalColumns.has("approval_decision")) {
    await db.query("ALTER TABLE scheme_responses ADD COLUMN approval_decision VARCHAR(16) NULL AFTER status");
  }
  if (!existingApprovalColumns.has("approval_decided_at")) {
    await db.query("ALTER TABLE scheme_responses ADD COLUMN approval_decided_at DATETIME(3) NULL AFTER approval_decision");
  }
  if (!existingApprovalColumns.has("approval_decided_by")) {
    await db.query("ALTER TABLE scheme_responses ADD COLUMN approval_decided_by VARCHAR(120) NULL AFTER approval_decided_at");
  }
  const [uniqueCgpanIndex] = await db.query<RowDataPacket[]>(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_responses'
       AND INDEX_NAME = 'uq_scheme_response_cgpan' AND NON_UNIQUE = 0`,
  );
  if (uniqueCgpanIndex.length) {
    await db.query("ALTER TABLE scheme_responses DROP INDEX uq_scheme_response_cgpan");
  }
  const [approvalLookupIndex] = await db.query<RowDataPacket[]>(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_responses'
       AND INDEX_NAME = 'idx_response_approval_lookup'`,
  );
  if (approvalLookupIndex.length === 0) {
    await db.query("ALTER TABLE scheme_responses ADD KEY idx_response_approval_lookup (scheme_code, module_id, cgpan, approval_decision)");
  }
  await db.query("SELECT 1");
  const [schemeRows] = await db.query<RowDataPacket[]>("SELECT current_version, data FROM scheme_master");
  const schemes: Array<Record<string, unknown>> = schemeRows.map((row) => ({
    ...parseJson<Record<string, unknown>>(row["data"]),
    versionNumber: Number(row["current_version"]),
  }));
  const [schemeVersionRows] = await db.query<RowDataPacket[]>("SELECT version_number, data FROM scheme_versions");
  const schemeVersions: Array<Record<string, unknown>> = schemeVersionRows.map((row) => ({
    ...parseJson<Record<string, unknown>>(row["data"]),
    versionNumber: Number(row["version_number"]),
  }));
  const allSchemeVersions = [...schemes, ...schemeVersions];
  await ensureResponseValueFieldColumns(db, allSchemeVersions);
  const [sharedMasterRows] = await db.query<RowDataPacket[]>("SELECT data FROM shared_master_data");
  const sharedMasters = sharedMasterRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
  await ensureLegacyTablesForSchemes(db, schemes);
  await ensureSharedModuleResponseTables(db, allSchemeVersions, false);
  await ensureMysqlPhysicalMasterTables(db, schemes, sharedMasters);
  const [moduleRegistryRows] = await db.query<RowDataPacket[]>(
    "SELECT table_name FROM module_response_table_registry",
  );
  const moduleTableNames = Array.from(new Set([
    ...collectMysqlModuleResponseFields(allSchemeVersions).map((field) => field.tableName),
    ...moduleRegistryRows.map((row) => String(row["table_name"] || "")),
  ].filter(Boolean)));
  const [masterRegistryRows] = await db.query<RowDataPacket[]>(
    "SELECT table_name FROM master_table_registry",
  );
  const physicalMasterTableNames = Array.from(new Set([
    ...collectMysqlPhysicalMasters(schemes, sharedMasters).map((master) => master.tableName),
    ...masterRegistryRows.map((row) => String(row["table_name"] || "")),
  ].filter(Boolean)));
  const timestampConnection = await db.getConnection();
  try {
    await migrateMysqlSystemTimestamps(timestampConnection, moduleTableNames, physicalMasterTableNames);
  } finally {
    timestampConnection.release();
  }
  for (const scheme of allSchemeVersions) {
    await registerResponseValueFields(db, scheme, Number(scheme["versionNumber"] || 1));
  }
  await ensureSharedModuleResponseTables(db, allSchemeVersions);
  await migrateLegacyWideResponseValueColumns(db, allSchemeVersions);
  await backfillPayloadValues(db, allSchemeVersions);
  for (const scheme of schemes) {
    const schemeCode = String(scheme["code"] || "").toUpperCase();
    const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
    const cgpanFields = fields.filter((field) =>
      [field["key"], field["label"], field["sourceColumn"]]
        .some((value) => String(value || "").trim().toLowerCase().includes("cgpan")),
    );
    for (const cgpanField of cgpanFields) {
      const cgpanKey = String(cgpanField["key"] || "");
      if (schemeCode && cgpanKey) {
        const flow = String(cgpanField["flow"] || "General Submission");
        const column = responseValueColumnName(
          schemeCode,
          moduleKeyForFlow(flow),
          cgpanKey,
          String(cgpanField["type"] || "Text"),
        );
        const valueTable = responseValueTableName(schemeCode, moduleKeyForFlow(flow));
        await db.execute(
          `UPDATE scheme_responses AS response_row
             INNER JOIN scheme_response_values AS value_row ON value_row.response_id = response_row.id
             INNER JOIN \`${valueTable}\` AS field_row ON field_row.id = value_row.id
           SET response_row.cgpan = NULLIF(TRIM(field_row.\`${column}\`), '')
           WHERE response_row.scheme_code = ? AND response_row.cgpan IS NULL
             AND response_row.module_id IN (${moduleIdPatterns(flow).map(() => "?").join(", ")})`,
          [schemeCode, ...moduleIdPatterns(flow)],
        );
      }
    }
  }
  await writeMysqlPhysicalMasters(db, schemes, sharedMasters);
  await migrateMliUsersFromLegacyJson(db);
  const [moduleRows] = await db.query<RowDataPacket[]>(
    "SELECT table_name FROM module_response_table_registry",
  );
  for (const row of moduleRows) {
    const tableName = String(row["table_name"] || "");
    if (/^[a-z][a-z0-9_]{0,63}$/.test(tableName) && await tableHasColumn(db, tableName, "payload")) {
      await db.query(`ALTER TABLE \`${tableName}\` DROP COLUMN \`payload\``);
    }
  }
  await backfillSharedModuleResponseTables(db, allSchemeVersions);
  await dropLegacyPayloadColumns(db);
  await replaceValidationProcedures(validationProceduresForSchemes(schemes, await readValidationQuerySchema(db)));
}

function parseJson<T>(value: unknown): T {
  if (typeof value === "string") return JSON.parse(value) as T;
  return value as T;
}

async function tableHasColumn(db: Pool | PoolConnection, tableName: string, columnName: string): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [tableName, columnName],
  );
  return rows.length > 0;
}

async function ensureResponseValueFieldColumns(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
): Promise<void> {
  const fields = collectMysqlResponseValueFields(schemes);
  const fieldsByTable = new Map<string, typeof fields>();
  for (const field of fields) {
    fieldsByTable.set(field.tableName, [...(fieldsByTable.get(field.tableName) || []), field]);
  }
  for (const [tableName, tableFields] of fieldsByTable) {
    await db.query(mysqlResponseValuesFieldTableSql(tableName, tableFields));
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [tableName],
    );
    const existing = new Set(rows.map((row) => String(row["COLUMN_NAME"]).toLowerCase()));
    const types = new Map<string, string>();
    for (const field of tableFields) {
      const name = field.columnName.toLowerCase();
      const priorType = types.get(name);
      if (priorType && priorType !== field.mysqlType) {
        throw new Error(`The response field column ${field.columnName} maps to incompatible MySQL types.`);
      }
      types.set(name, field.mysqlType);
      if (existing.has(name)) continue;
      await db.query(
        `ALTER TABLE \`${tableName}\` ADD COLUMN \`${field.columnName}\` ${field.mysqlType} NULL`,
      );
      existing.add(name);
    }
  }
}

async function registerResponseValueFields(
  db: Pool | PoolConnection,
  scheme: Record<string, unknown>,
  schemeVersion: number,
): Promise<void> {
  const fields = collectMysqlResponseValueFields([{ ...scheme, versionNumber: schemeVersion }]);
  for (const field of fields) {
    await db.execute(
      `INSERT INTO scheme_response_value_field_registry
        (scheme_code, module_key, field_key, field_type, table_name, scheme_version, column_name, mysql_type, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE table_name = VALUES(table_name), column_name = VALUES(column_name), mysql_type = VALUES(mysql_type), active = 1`,
      [
        field.schemeCode,
        field.moduleKey,
        field.fieldKey,
        field.fieldType,
        field.tableName,
        schemeVersion,
        field.columnName,
        field.mysqlType,
      ],
    );
  }
}

async function migrateLegacyWideResponseValueColumns(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
): Promise<void> {
  const fields = collectMysqlResponseValueFields(schemes);
  const [columnRows] = await db.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_response_values'`,
  );
  const existing = new Set(columnRows.map((row) => String(row["COLUMN_NAME"]).toLowerCase()));
  const fieldsByTable = new Map<string, typeof fields>();
  for (const field of fields) {
    if (!existing.has(field.columnName.toLowerCase())) continue;
    fieldsByTable.set(field.tableName, [...(fieldsByTable.get(field.tableName) || []), field]);
  }
  for (const [tableName, tableFields] of fieldsByTable) {
    const uniqueFields = Array.from(new Map(tableFields.map((field) => [field.columnName, field])).values());
    const columns = uniqueFields.map((field) => `\`${field.columnName}\``);
    const updates = uniqueFields.map((field) =>
      `\`${field.columnName}\` = COALESCE(VALUES(\`${field.columnName}\`), \`${tableName}\`.\`${field.columnName}\`)`,
    );
    const firstField = uniqueFields[0]!;
    const moduleIds = Array.from(new Set(schemes
      .filter((scheme) => String(scheme["code"] || "").toUpperCase() === firstField.schemeCode)
      .flatMap((scheme) => (Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [])
        .filter((field) => moduleKeyForFlow(String(field["flow"] || "General Submission")) === firstField.moduleKey)
        .flatMap((field) => moduleIdPatterns(String(field["flow"] || "General Submission"))))));
    await db.execute(
      `INSERT INTO \`${tableName}\` (id, ${columns.join(", ")})
         SELECT stage_row.id, ${columns.map((column) => `stage_row.${column}`).join(", ")}
           FROM scheme_response_values AS stage_row
          WHERE stage_row.scheme_code = ? AND stage_row.module_id IN (${moduleIds.map(() => "?").join(", ")})
            AND (${columns.map((column) => `stage_row.${column} IS NOT NULL`).join(" OR ")})
         ON DUPLICATE KEY UPDATE ${updates.join(", ")}`,
      [firstField.schemeCode, ...moduleIds],
    );
  }
  const legacyColumns = Array.from(new Set(
    Array.from(fieldsByTable.values()).flat().map((field) => field.columnName),
  ));
  if (legacyColumns.length) {
    await db.query(
      `ALTER TABLE scheme_response_values ${legacyColumns.map((column) => `DROP COLUMN \`${column}\``).join(", ")}`,
    );
  }
}

async function writeResponseValues(
  db: Pool | PoolConnection,
  input: {
    id: string;
    responseId?: string | null;
    batchId?: string | null;
    testCaseId?: string | null;
    scheme: Record<string, unknown>;
    schemeVersion: number;
    moduleId: string;
    mliId?: string | null;
    channelType: string;
    sourceName?: string | null;
    rowNumber?: number | null;
    status: string;
    validationRemarks?: string | null;
    values: Record<string, unknown>;
    ignoreExisting?: boolean;
  },
): Promise<void> {
  const fields = collectMysqlResponseValueFields([{ ...input.scheme, versionNumber: input.schemeVersion }]);
  const insert = buildMysqlResponseValueInsert({
    ...input,
    schemeCode: String(input.scheme["code"] || ""),
    fields,
  });
  await db.execute(insert.sql, insert.parameters as never[]);
  const valueInsert = buildMysqlResponseValueFieldsUpsert({
    id: input.id,
    schemeCode: String(input.scheme["code"] || ""),
    moduleId: input.moduleId,
    schemeVersion: input.schemeVersion,
    values: input.values,
    fields,
    ignoreExisting: input.ignoreExisting,
  });
  await db.execute(valueInsert.sql, valueInsert.parameters as never[]);
}

async function updateResponseValues(
  db: Pool | PoolConnection,
  input: {
    id: string;
    responseId?: string | null;
    batchId?: string | null;
    testCaseId?: string | null;
    scheme: Record<string, unknown>;
    schemeVersion: number;
    moduleId: string;
    mliId?: string | null;
    channelType: string;
    sourceName?: string | null;
    rowNumber?: number | null;
    status: string;
    validationRemarks?: string | null;
    values: Record<string, unknown>;
  },
): Promise<void> {
  const setColumns = [
    "response_id = ?", "batch_id = ?", "test_case_id = ?", "scheme_code = ?",
    "scheme_version = ?", "module_id = ?", "mli_id = ?", "channel_type = ?",
    "source_name = ?", "`row_number` = ?", "status = ?", "validation_remarks = ?",
    "updated_at = CURRENT_TIMESTAMP(3)",
  ];
  const parameters: unknown[] = [
    input.responseId || null,
    input.batchId || null,
    input.testCaseId || null,
    String(input.scheme["code"] || "").toUpperCase(),
    input.schemeVersion,
    input.moduleId,
    input.mliId || null,
    input.channelType,
    input.sourceName || null,
    input.rowNumber ?? null,
    input.status,
    input.validationRemarks || null,
    input.id,
  ];
  await db.execute(
    `UPDATE scheme_response_values SET ${setColumns.join(", ")} WHERE id = ?`,
    parameters as never[],
  );
  const fields = collectMysqlResponseValueFields([{ ...input.scheme, versionNumber: input.schemeVersion }]);
  const valueUpsert = buildMysqlResponseValueFieldsUpsert({
    id: input.id,
    schemeCode: String(input.scheme["code"] || ""),
    moduleId: input.moduleId,
    schemeVersion: input.schemeVersion,
    values: input.values,
    fields,
  });
  await db.execute(valueUpsert.sql, valueUpsert.parameters as never[]);
}

async function upsertResponseValues(
  db: Pool | PoolConnection,
  input: Parameters<typeof writeResponseValues>[1],
): Promise<void> {
  const [existing] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM scheme_response_values WHERE id = ? LIMIT 1",
    [input.id],
  );
  if (existing.length) {
    await updateResponseValues(db, input);
  } else {
    await writeResponseValues(db, input);
  }
}

async function responseValuesForRecord(
  db: Pool | PoolConnection,
  row: Record<string, unknown>,
  schemeCode: string,
  moduleId: string,
  schemeVersion: number,
): Promise<Record<string, unknown>> {
  const [registryRows] = await db.execute<RowDataPacket[]>(
    `SELECT field_key, column_name, table_name
       FROM scheme_response_value_field_registry
      WHERE scheme_code = ? AND module_key = ? AND scheme_version = ?`,
    [schemeCode.toUpperCase(), moduleKeyForFlow(moduleId), schemeVersion],
  );
  const tableName = responseValueTableName(schemeCode, moduleKeyForFlow(moduleId));
  const [valueRows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM \`${tableName}\` WHERE id = ? LIMIT 1`,
    [String(row["id"] || "")],
  );
  const valueRow = valueRows[0];
  const values: Record<string, unknown> = {};
  for (const field of registryRows) {
    const key = String(field["field_key"]);
    const column = String(field["column_name"]);
    if (valueRow && valueRow[column] !== null && valueRow[column] !== undefined) values[key] = valueRow[column];
  }
  return values;
}

async function responseValuesForRows(
  db: Pool | PoolConnection,
  records: Array<{ id: string; schemeCode: string; moduleId: string; schemeVersion: number }>,
): Promise<Map<string, Record<string, unknown>>> {
  const output = new Map<string, Record<string, unknown>>();
  if (!records.length) return output;
  const ids = records.map((record) => record.id);
  const [stageRows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM scheme_response_values
      WHERE id IN (${ids.map(() => "?").join(", ")})
         OR response_id IN (${ids.map(() => "?").join(", ")})`,
    [...ids, ...ids],
  );
  const metadata = new Map(records.map((record) => [record.id, record]));
  const recordsByStageId = new Map<string, typeof records[number]>();
  for (const stageRow of stageRows) {
    const stageId = String(stageRow["id"]);
    const responseId = metadata.has(stageId) ? stageId : String(stageRow["response_id"] || "");
    const record = metadata.get(responseId);
    if (record) recordsByStageId.set(stageId, record);
  }
  const stagesByTable = new Map<string, Array<{ stageId: string; record: typeof records[number] }>>();
  for (const [stageId, record] of recordsByStageId) {
    const tableName = responseValueTableName(record.schemeCode, moduleKeyForFlow(record.moduleId));
    stagesByTable.set(tableName, [...(stagesByTable.get(tableName) || []), { stageId, record }]);
  }
  const registryCache = new Map<string, RowDataPacket[]>();
  for (const [tableName, group] of stagesByTable) {
    const stageIds = group.map((item) => item.stageId);
    const [valueRows] = await db.execute<RowDataPacket[]>(
      `SELECT * FROM \`${tableName}\` WHERE id IN (${stageIds.map(() => "?").join(", ")})`,
      stageIds,
    );
    for (const valueRow of valueRows) {
      const stageId = String(valueRow["id"]);
      const record = recordsByStageId.get(stageId);
      if (!record) continue;
      const moduleKey = moduleKeyForFlow(record.moduleId);
      const scope = `${record.schemeCode.toUpperCase()}:${moduleKey}:${record.schemeVersion}`;
      let registryRows = registryCache.get(scope);
      if (!registryRows) {
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT field_key, column_name FROM scheme_response_value_field_registry
            WHERE scheme_code = ? AND module_key = ? AND scheme_version = ?`,
          [record.schemeCode.toUpperCase(), moduleKey, record.schemeVersion],
        );
        registryRows = rows;
        registryCache.set(scope, rows);
      }
      const values: Record<string, unknown> = {};
      for (const field of registryRows) {
        const column = String(field["column_name"]);
        if (valueRow[column] !== null && valueRow[column] !== undefined) {
          values[String(field["field_key"])] = valueRow[column];
        }
      }
      output.set(record.id, values);
    }
  }
  return output;
}

async function backfillPayloadValues(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
): Promise<void> {
  const schemeByVersion = new Map(schemes.map((scheme) => [
    `${String(scheme["code"] || "").toUpperCase()}:${Number(scheme["versionNumber"] || 1)}`,
    scheme,
  ]));
  if (await tableHasColumn(db, "scheme_responses", "payload")) {
    let lastId = "";
    while (true) {
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type,
                source_name, \`row_number\`, payload, validation_messages, status, submitted_at, created_at
           FROM scheme_responses WHERE id > ? ORDER BY id LIMIT 250`,
        [lastId],
      );
      if (!rows.length) break;
      for (const row of rows) {
        const id = String(row["id"]);
        lastId = id;
        const schemeCode = String(row["scheme_code"] || "").toUpperCase();
        const schemeVersion = Number(row["scheme_version"] || 1);
        const scheme = schemeByVersion.get(`${schemeCode}:${schemeVersion}`);
        if (!scheme) throw new Error(`Cannot migrate response ${id}: scheme version ${schemeCode} ${schemeVersion} was not found.`);
        const values = parseJson<Record<string, unknown>>(row["payload"]);
        if (row["cgpan"] != null) {
          for (const field of (Array.isArray(scheme["fields"]) ? scheme["fields"] : []) as Array<Record<string, unknown>>) {
            const key = String(field["key"] || "");
            if (key && [field["key"], field["label"], field["sourceColumn"]]
              .some((value) => String(value || "").trim().toLowerCase().includes("cgpan"))) {
              values[key] ??= String(row["cgpan"]);
            }
          }
        }
        await writeResponseValues(db, {
          id,
          responseId: id,
          scheme,
          schemeVersion,
          moduleId: String(row["module_id"]),
          mliId: row["mli_id"] == null ? null : String(row["mli_id"]),
          channelType: String(row["channel_type"]),
          sourceName: row["source_name"] == null ? null : String(row["source_name"]),
          rowNumber: row["row_number"] == null ? null : Number(row["row_number"]),
          status: "passed",
          validationRemarks: Array.isArray(parseJson<unknown[]>(row["validation_messages"]))
            ? (parseJson<unknown[]>(row["validation_messages"]) as unknown[]).map(String).join("\n")
            : null,
          values,
          ignoreExisting: true,
        });
      }
      if (rows.length < 250) break;
    }
  }

  if (await tableHasColumn(db, "scheme_submission_batch_rows", "payload")) {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT r.batch_id, r.row_id, r.source_row_number, r.payload, r.validation_messages,
              r.validation_status, b.scheme_code, b.scheme_version, b.module_id, b.mli_id, b.source_name
         FROM scheme_submission_batch_rows r
         INNER JOIN scheme_submission_batches b ON b.batch_id = r.batch_id`,
    );
    for (const row of rows) {
      const schemeCode = String(row["scheme_code"] || "").toUpperCase();
      const schemeVersion = Number(row["scheme_version"] || 1);
      const scheme = schemeByVersion.get(`${schemeCode}:${schemeVersion}`);
      if (!scheme) throw new Error(`Cannot migrate staged row ${String(row["row_id"])}: scheme version was not found.`);
      const messages = parseJson<unknown[]>(row["validation_messages"] || []);
      await writeResponseValues(db, {
        id: String(row["row_id"]),
        batchId: String(row["batch_id"]),
        scheme,
        schemeVersion,
        moduleId: String(row["module_id"]),
        mliId: String(row["mli_id"]),
        channelType: "bulkExcel",
        sourceName: String(row["source_name"]),
        rowNumber: row["source_row_number"] == null ? null : Number(row["source_row_number"]),
        status: String(row["validation_status"]) === "invalid" ? "failed" : "staged",
        validationRemarks: Array.isArray(messages) ? messages.map(String).join("\n") : null,
        values: parseJson<Record<string, unknown>>(row["payload"]),
        ignoreExisting: true,
      });
    }
  }

  if (await tableHasColumn(db, "scheme_module_validation_test_cases", "sample_payload")) {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT c.case_id, c.scheme_code, c.module_id, c.sample_payload, s.current_version, s.data
         FROM scheme_module_validation_test_cases c
         INNER JOIN scheme_master s ON s.scheme_code = c.scheme_code`,
    );
    for (const row of rows) {
      const schemeCode = String(row["scheme_code"] || "").toUpperCase();
      const schemeVersion = Number(row["current_version"] || 1);
      const scheme = schemeByVersion.get(`${schemeCode}:${schemeVersion}`) ||
        { ...parseJson<Record<string, unknown>>(row["data"]), versionNumber: schemeVersion };
      await writeResponseValues(db, {
        id: `test-${String(row["case_id"])}`,
        testCaseId: String(row["case_id"]),
        scheme,
        schemeVersion,
        moduleId: String(row["module_id"]),
        channelType: "validationTest",
        status: "test_case",
        values: parseJson<Record<string, unknown>>(row["sample_payload"]),
        ignoreExisting: true,
      });
    }
  }
}

async function dropLegacyPayloadColumns(db: Pool | PoolConnection): Promise<void> {
  for (const tableName of ["scheme_responses", "scheme_submission_batch_rows", "scheme_module_validation_test_cases"]) {
    const columnName = tableName === "scheme_module_validation_test_cases" ? "sample_payload" : "payload";
    if (await tableHasColumn(db, tableName, columnName)) {
      await db.query(`ALTER TABLE \`${tableName}\` DROP COLUMN \`${columnName}\``);
    }
  }
}

async function ensureSharedModuleResponseTables(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
  registerTables = true,
): Promise<MysqlModuleResponseField[]> {
  const fields = collectMysqlModuleResponseFields(schemes);
  const byTable = new Map<string, MysqlModuleResponseField[]>();
  for (const field of fields) {
    byTable.set(field.tableName, [...(byTable.get(field.tableName) || []), field]);
  }
  for (const [tableName, tableFields] of byTable) {
    await db.query(createMysqlModuleResponseTableSql(tableName, tableFields));
    const [columnRows] = await db.execute<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [tableName],
    );
    const existing = new Set(columnRows.map((row) => String(row["COLUMN_NAME"]).toLowerCase()));
    const coreColumns = new Set([
      "response_id", "scheme_code", "scheme_version", "module_id", "mli_id", "cgpan", "channel_type",
      "source_name", "row_number", "validation_messages", "status", "approval_decision",
      "approval_decided_at", "approval_decided_by", "submitted_at", "created_at",
    ]);
    const added = new Set<string>();
    for (const field of tableFields) {
      const column = field.columnName.toLowerCase();
      if (coreColumns.has(column) || existing.has(column) || added.has(column)) continue;
      await db.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${field.columnName}\` ${field.mysqlType} NULL`);
      added.add(column);
    }
  }
  if (!registerTables) return fields;
  const modules = new Map<string, string>();
  for (const field of fields) {
    if (!modules.has(field.moduleKey)) modules.set(field.moduleKey, field.flow);
  }
  for (const [moduleKey, displayName] of modules) {
    const tableName = fields.find((field) => field.moduleKey === moduleKey)!.tableName;
    await db.execute(
      `INSERT INTO module_response_table_registry (module_key, display_name, table_name)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), table_name = VALUES(table_name)`,
      [moduleKey, displayName, tableName],
    );
  }
  for (const field of fields) {
    await db.execute(
      `INSERT INTO scheme_module_field_columns
        (scheme_code, module_key, field_key, field_type, table_name, column_name)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE table_name = VALUES(table_name), column_name = VALUES(column_name)`,
      [field.schemeCode, field.moduleKey, field.fieldKey, field.fieldType, field.tableName, field.columnName],
    );
  }
  return fields;
}

async function ensureMysqlPhysicalMasterTables(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
  sharedMasters: Array<Record<string, unknown>>,
): Promise<void> {
  const masters = collectMysqlPhysicalMasters(schemes, sharedMasters);
  for (const master of masters) {
    await db.query(createMysqlPhysicalMasterSql(master.tableName));
  }
}

async function writeMysqlPhysicalMasters(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
  sharedMasters: Array<Record<string, unknown>>,
): Promise<void> {
  const masters = collectMysqlPhysicalMasters(schemes, sharedMasters);
  for (const master of masters) {
    await db.execute(
      `INSERT INTO master_table_registry
        (scope_key, scope_type, scheme_code, master_key, table_name, label, source, version_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         scope_type = VALUES(scope_type), scheme_code = VALUES(scheme_code), master_key = VALUES(master_key),
         table_name = VALUES(table_name), label = VALUES(label), source = VALUES(source), version_date = VALUES(version_date)`,
      [
        master.scopeKey, master.scopeType, master.schemeCode, master.masterKey, master.tableName,
        master.label, master.source, master.versionDate,
      ],
    );
    for (const value of master.values) {
      await db.execute(
        `INSERT INTO \`${master.tableName}\`
          (master_code, label, is_active, parent_code, state_code, district_code, address)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE label = VALUES(label), is_active = VALUES(is_active),
           parent_code = VALUES(parent_code), state_code = VALUES(state_code),
           district_code = VALUES(district_code), address = VALUES(address)`,
        [
          value.code, value.label, value.active ? 1 : 0, value.parentCode,
          value.stateCode, value.districtCode, value.address,
        ],
      );
    }
  }
}

async function migrateMliUsersFromLegacyJson(db: Pool | PoolConnection): Promise<void> {
  const [rows] = await db.query<RowDataPacket[]>("SELECT mli_id, users FROM mli_master");
  for (const row of rows) {
    const mliId = String(row["mli_id"] || "");
    const users = parseJson<unknown[]>(row["users"]);
    if (!mliId || !Array.isArray(users)) continue;
    for (const item of users) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const user = item as Record<string, unknown>;
      const userId = String(user["id"] || "").trim();
      if (!userId) continue;
      const createdAtValue = user["createdAt"] ? new Date(String(user["createdAt"])) : new Date();
      const createdAt = Number.isNaN(createdAtValue.getTime()) ? new Date() : createdAtValue;
      await db.execute(
        `INSERT IGNORE INTO mli_user (mli_user_id, mli_id, name, email, role, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          mliId,
          String(user["name"] || ""),
          String(user["email"] || ""),
          String(user["role"] || "Maker"),
          String(user["status"] || "active"),
          toMysqlIndiaDateTime(createdAt),
        ],
      );
    }
  }
}

async function backfillSharedModuleResponseTables(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
): Promise<void> {
  const schemesByCodeVersion = new Map(schemes.map((scheme) => [
    `${String(scheme["code"] || "").toUpperCase()}:${Number(scheme["versionNumber"] || 0)}`,
    scheme,
  ]));
  const schemesByCode = new Map<string, Record<string, unknown>>();
  for (const scheme of schemes) {
    const code = String(scheme["code"] || "").toUpperCase();
    if (code && !schemesByCode.has(code)) schemesByCode.set(code, scheme);
  }
  let lastId = "";
  while (true) {
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type, source_name, \`row_number\`,
              validation_messages, status, approval_decision, approval_decided_at, approval_decided_by,
              submitted_at, created_at
       FROM scheme_responses WHERE id > ? ORDER BY id LIMIT 500`,
      [lastId],
    );
    if (!rows.length) break;
    const valuesByResponse = await responseValuesForRows(db, rows.map((row) => ({
      id: String(row["id"]),
      schemeCode: String(row["scheme_code"] || "").toUpperCase(),
      moduleId: String(row["module_id"]),
      schemeVersion: Number(row["scheme_version"]),
    })));
    for (const row of rows) {
      const id = String(row["id"]);
      lastId = id;
      const schemeCode = String(row["scheme_code"] || "").toUpperCase();
      const schemeVersion = Number(row["scheme_version"]);
      const scheme = schemesByCodeVersion.get(`${schemeCode}:${schemeVersion}`) || schemesByCode.get(schemeCode);
      if (!scheme) continue;
      const rawMessages = parseJson<unknown[]>(row["validation_messages"]);
      const values = valuesByResponse.get(id) || {};
      if (row["cgpan"] != null) {
        const schemeFields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
        for (const field of schemeFields) {
          const key = String(field["key"] || "");
          const flow = String(field["flow"] || "General Submission");
          const isCgpanField = [field["key"], field["label"], field["sourceColumn"]]
            .some((value) => String(value || "").trim().toLowerCase().includes("cgpan"));
          if (key && isCgpanField && moduleKeyForFlow(flow) === moduleKeyForFlow(String(row["module_id"]))) {
            values[key] ??= String(row["cgpan"]);
          }
        }
      }
      const insert = buildMysqlModuleResponseInsert({
        id,
        schemeCode,
        schemeVersion: Number(row["scheme_version"]),
        moduleId: String(row["module_id"]),
        mliId: row["mli_id"] == null ? null : String(row["mli_id"]),
        cgpan: row["cgpan"] == null ? null : String(row["cgpan"]),
        channelType: String(row["channel_type"]),
        sourceName: row["source_name"] == null ? null : String(row["source_name"]),
        rowNumber: row["row_number"] == null ? null : Number(row["row_number"]),
        values,
        validationMessages: Array.isArray(rawMessages) ? rawMessages.map(String) : [],
        status: String(row["status"]),
        approvalDecision: row["approval_decision"] == null ? null : String(row["approval_decision"]),
        approvalDecidedAt: row["approval_decided_at"] == null
          ? null
          : fromMysqlIndiaDateTime(row["approval_decided_at"]),
        approvalDecidedBy: row["approval_decided_by"] == null ? null : String(row["approval_decided_by"]),
        submittedAt: fromMysqlIndiaDateTime(row["submitted_at"]),
        createdAt: fromMysqlIndiaDateTime(row["created_at"]),
      }, collectMysqlModuleResponseFields([scheme]), true);
      await db.execute(insert.sql, insert.parameters);
    }
    if (rows.length < 500) break;
  }
}

function schemeDataTables(scheme: Record<string, unknown>): MysqlSchemeDataTable[] {
  if (!Array.isArray(scheme["dataTables"])) return [];
  return scheme["dataTables"].map(parseMysqlSchemeDataTable);
}

async function ensureLegacyTablesForSchemes(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
): Promise<void> {
  const physicalTableOwners = new Map<string, string>();
  for (const scheme of schemes) {
    const schemeCode = String(scheme["code"] || "").toUpperCase();
    const schemeId = String(scheme["id"] || schemeCode);
    for (const table of schemeDataTables(scheme)) {
      const physicalName = physicalMysqlTableName(schemeCode, table.name, schemeId);
      const physicalKey = physicalName.toLowerCase();
      const priorOwner = physicalTableOwners.get(physicalKey);
      if (priorOwner) {
        throw new Error(`Schemes or modules ${priorOwner} and ${schemeCode}:${table.name} resolve to the same physical table ${physicalName}.`);
      }
      physicalTableOwners.set(physicalKey, `${schemeCode}:${table.name}`);
      await db.query(createMysqlSchemeDataTableSql(schemeCode, table, schemeId));
    }
  }
}

export async function readSchemeRegistry(): Promise<SchemeRegistrySnapshot | null> {
  const db = getPool();
  const [rows] = await db.query<RowDataPacket[]>("SELECT data FROM scheme_master ORDER BY scheme_code");
  if (rows.length === 0) return null;
  const schemes = rows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
  const [mliRows] = await db.query<RowDataPacket[]>("SELECT mli_id, mli_code, bank_name, bank_sector, status, users FROM mli_master ORDER BY bank_name");
  const [mliUserRows] = await db.query<RowDataPacket[]>(
    "SELECT mli_user_id, mli_id, name, email, role, status, created_at FROM mli_user ORDER BY name",
  );
  const usersByMli = new Map<string, Array<Record<string, unknown>>>();
  for (const row of mliUserRows) {
    const mliId = String(row["mli_id"]);
    usersByMli.set(mliId, [...(usersByMli.get(mliId) || []), {
      id: String(row["mli_user_id"]),
      name: String(row["name"]),
      email: String(row["email"]),
      role: String(row["role"]),
      status: String(row["status"]),
      createdAt: fromMysqlIndiaDateTime(row["created_at"]).toISOString(),
    }]);
  }
  const mlis = mliRows.map((row) => ({
    id: row["mli_id"],
    mliCode: row["mli_code"],
    bankName: row["bank_name"],
    bankSector: row["bank_sector"],
    status: row["status"],
    users: usersByMli.get(String(row["mli_id"])) ?? parseJson<unknown[]>(row["users"]),
  }));
  const [masterRows] = await db.query<RowDataPacket[]>("SELECT data FROM shared_master_data ORDER BY master_key");
  const sharedMasters = masterRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
  return { schemes, mlis, sharedMasters };
}

function describeSchemeChanges(
  code: string,
  previous: Record<string, unknown> | undefined,
  current: Record<string, unknown>,
  actor: string,
): Array<Omit<SchemeAuditEvent, "id" | "timestamp">> {
  const schemeName = String(current["name"] || previous?.["name"] || code);
  const events: Array<Omit<SchemeAuditEvent, "id" | "timestamp">> = [];
  const statusBefore = String(previous?.["status"] || "draft");
  const statusAfter = String(current["status"] || "draft");
  if (!previous) {
    events.push({ schemeCode: code, schemeName, action: "scheme_created", actor, details: "Scheme created." });
    if (statusAfter === "published" || statusAfter === "archived") {
      events.push({
        schemeCode: code,
        schemeName,
        action: statusAfter,
        actor,
        details: `Scheme created with ${statusAfter} status.`,
      });
    }
  } else if (statusBefore !== statusAfter) {
    const action = statusAfter === "published"
      ? "published"
      : statusAfter === "archived"
        ? "archived"
        : "status_changed";
    events.push({
      schemeCode: code,
      schemeName,
      action,
      actor,
      details: `Status changed from ${statusBefore} to ${statusAfter}.`,
    });
  }

  const priorFields = Array.isArray(previous?.["fields"]) ? previous["fields"] as Array<Record<string, unknown>> : [];
  const nextFields = Array.isArray(current["fields"]) ? current["fields"] as Array<Record<string, unknown>> : [];
  const fieldId = (field: Record<string, unknown>) => String(field["id"] || field["key"] || "");
  const priorById = new Map(priorFields.map((field) => [fieldId(field), field]));
  const nextById = new Map(nextFields.map((field) => [fieldId(field), field]));
  for (const [id, field] of nextById) {
    const oldField = priorById.get(id);
    const label = String(field["label"] || field["key"] || id);
    if (!oldField) {
      events.push({ schemeCode: code, schemeName, action: "field_added", actor, details: `Added field “${label}”.` });
    } else if (JSON.stringify(oldField) !== JSON.stringify(field)) {
      events.push({ schemeCode: code, schemeName, action: "field_updated", actor, details: `Updated field “${label}”.` });
    }
  }
  for (const [id, field] of priorById) {
    if (!nextById.has(id)) {
      const label = String(field["label"] || field["key"] || id);
      events.push({ schemeCode: code, schemeName, action: "field_removed", actor, details: `Removed field “${label}”.` });
    }
  }
  const priorRules = Array.isArray(previous?.["moduleValidations"])
    ? previous["moduleValidations"] as Array<Record<string, unknown>>
    : [];
  const nextRules = Array.isArray(current["moduleValidations"])
    ? current["moduleValidations"] as Array<Record<string, unknown>>
    : [];
  const ruleId = (rule: Record<string, unknown>) => String(rule["id"] || "");
  const priorRulesById = new Map(priorRules.map((rule) => [ruleId(rule), rule]));
  const nextRulesById = new Map(nextRules.map((rule) => [ruleId(rule), rule]));
  for (const [id, rule] of nextRulesById) {
    const oldRule = priorRulesById.get(id);
    const name = String(rule["name"] || id);
    const moduleId = String(rule["moduleId"] || "module");
    if (!oldRule) {
      events.push({ schemeCode: code, schemeName, action: "module_validation_added", actor, details: `Added module validation “${name}” for ${moduleId}.` });
    } else if (JSON.stringify(oldRule) !== JSON.stringify(rule)) {
      events.push({ schemeCode: code, schemeName, action: "module_validation_updated", actor, details: `Updated module validation “${name}” for ${moduleId}.` });
    }
  }
  for (const [id, rule] of priorRulesById) {
    if (!nextRulesById.has(id)) {
      const name = String(rule["name"] || id);
      events.push({ schemeCode: code, schemeName, action: "module_validation_removed", actor, details: `Removed module validation “${name}”.` });
    }
  }
  if (previous) {
    const priorScheme = { ...previous };
    const nextScheme = { ...current };
    delete priorScheme["fields"];
    delete nextScheme["fields"];
    delete priorScheme["status"];
    delete nextScheme["status"];
    if (JSON.stringify(priorScheme) !== JSON.stringify(nextScheme)) {
      events.push({ schemeCode: code, schemeName, action: "scheme_updated", actor, details: "Updated scheme details, sections, masters, or input settings." });
    }
  }
  return events;
}

export async function readSchemeAuditHistory(): Promise<SchemeAuditEvent[]> {
  const db = getPool();
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, scheme_code, scheme_name, action, actor, details, created_at
     FROM scheme_audit_history ORDER BY created_at DESC, id DESC LIMIT 1000`,
  );
  return rows.map((row) => ({
    id: Number(row["id"]),
    schemeCode: String(row["scheme_code"]),
    schemeName: String(row["scheme_name"]),
    action: String(row["action"]),
    actor: String(row["actor"]),
    details: String(row["details"]),
    timestamp: fromMysqlIndiaDateTime(row["created_at"]).toISOString(),
  }));
}

export async function writeSchemeRegistry(snapshot: SchemeRegistrySnapshot, actor: string): Promise<void> {
  const db = getPool();
  const codes = snapshot.schemes.map((scheme) => String(scheme["code"] || "").toUpperCase());
  if (codes.some((code) => !code)) throw new Error("Every scheme requires a code before it can be saved.");
  if (new Set(codes).size !== codes.length) throw new Error("Scheme codes must be unique.");
  await ensureLegacyTablesForSchemes(db, snapshot.schemes);
  let sharedMasters = snapshot.sharedMasters || [];
  if (snapshot.sharedMasters === undefined) {
    const [existingMasterRows] = await db.query<RowDataPacket[]>("SELECT data FROM shared_master_data");
    sharedMasters = existingMasterRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
  }
  await ensureSharedModuleResponseTables(db, snapshot.schemes);
  await ensureResponseValueFieldColumns(db, snapshot.schemes);
  await ensureMysqlPhysicalMasterTables(db, snapshot.schemes, sharedMasters);
  const plannedProcedures = validationProceduresForSchemes(snapshot.schemes, await readValidationQuerySchema(db));
  const connection = await db.getConnection();
  let schemesChanged = false;
  try {
    await connection.beginTransaction();
    await writeMysqlPhysicalMasters(connection, snapshot.schemes, sharedMasters);
    const [existingRows] = await connection.query<RowDataPacket[]>(
      "SELECT scheme_code, current_version, data FROM scheme_master",
    );
    const existing = new Map(existingRows.map((row) => [
      String(row["scheme_code"]),
      { version: Number(row["current_version"]), data: parseJson<Record<string, unknown>>(row["data"]) },
    ]));
    const mlis = new Map(snapshot.mlis.map((mli) => [String(mli["id"] || ""), mli]));
    for (const [code, prior] of existing) {
      if (!codes.includes(code)) {
        schemesChanged = true;
        await connection.execute(
          "INSERT INTO scheme_audit_history (scheme_code, scheme_name, action, actor, details) VALUES (?, ?, ?, ?, ?)",
          [code, String(prior.data["name"] || code), "scheme_deleted", actor, "Scheme removed from the active registry; saved versions were retained."],
        );
      }
    }
    await connection.query("DELETE FROM scheme_field_master");
    await connection.query("DELETE FROM scheme_mli_access");
    await connection.query("DELETE FROM scheme_module_validations");
    await connection.query("DELETE FROM scheme_master");

    for (const scheme of snapshot.schemes) {
      const code = String(scheme["code"]).toUpperCase();
      const prior = existing.get(code);
      const serialized = JSON.stringify(scheme);
      const priorSerialized = prior ? JSON.stringify(prior.data) : "";
      if (!prior || priorSerialized !== serialized) schemesChanged = true;
      let version = prior ? prior.version + (priorSerialized === serialized ? 0 : 1) : 0;
      if (!prior) {
        const [versionRows] = await connection.execute<RowDataPacket[]>(
          "SELECT COALESCE(MAX(version_number), 0) AS max_version FROM scheme_versions WHERE scheme_code = ?",
          [code],
        );
        version = Number(versionRows[0]?.["max_version"] || 0) + 1;
      }
      await connection.execute(
        "INSERT INTO scheme_master (scheme_code, scheme_id, name, status, current_version, data) VALUES (?, ?, ?, ?, ?, ?)",
        [code, String(scheme["id"] || code), String(scheme["name"] || code), String(scheme["status"] || "draft"), version, serialized],
      );
      if (!prior || version > prior.version) {
        await connection.execute(
          "INSERT IGNORE INTO scheme_versions (scheme_code, version_number, data) VALUES (?, ?, ?)",
          [code, version, serialized],
        );
      }
      if (!prior || priorSerialized !== serialized) {
        const events = describeSchemeChanges(code, prior?.data, scheme, actor);
        for (const event of events) {
          await connection.execute(
            "INSERT INTO scheme_audit_history (scheme_code, scheme_name, action, actor, details) VALUES (?, ?, ?, ?, ?)",
            [event.schemeCode, event.schemeName, event.action, event.actor, event.details],
          );
        }
      }
      await registerResponseValueFields(connection, scheme, version);
      const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
      for (const [order, field] of fields.entries()) {
        await connection.execute(
          `INSERT INTO scheme_field_master
            (scheme_code, field_id, field_key, label, field_type, requirement, description, validation, custom_validation, flow, master_key, rules, display_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            code, String(field["id"] || field["key"]), String(field["key"] || ""),
            String(field["label"] || field["key"] || ""), String(field["type"] || "Text"),
            String(field["requirement"] || "Optional"), String(field["description"] || ""),
            String(field["validation"] || ""), String(field["customValidation"] || ""), String(field["flow"] || ""),
            field["masterKey"] ? String(field["masterKey"]) : null,
            JSON.stringify(field["rules"] || null), order,
          ],
        );
      }
      const moduleValidations = Array.isArray(scheme["moduleValidations"])
        ? scheme["moduleValidations"] as Array<Record<string, unknown>>
        : [];
      for (const [order, rule] of moduleValidations.entries()) {
        await connection.execute(
          `INSERT INTO scheme_module_validations
            (scheme_code, rule_id, module_id, rule_name, failure_message, query_text, conditions, assumptions, display_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            code,
            String(rule["id"] || `rule-${order + 1}`),
            String(rule["moduleId"] || ""),
            String(rule["name"] || ""),
            String(rule["failureMessage"] || ""),
            String(rule["queryText"] || "").trim() || null,
            JSON.stringify(Array.isArray(rule["conditions"]) ? rule["conditions"] : []),
            Array.isArray(rule["assumptions"]) ? JSON.stringify(rule["assumptions"]) : null,
            order,
          ],
        );
      }
      const assigned = Array.isArray(scheme["mlis"]) ? scheme["mlis"] as Array<Record<string, unknown>> : [];
      for (const assignedMli of assigned) {
        const mliId = String(assignedMli["id"] || "");
        if (mliId && mlis.has(mliId)) {
          await connection.execute("INSERT INTO scheme_mli_access (scheme_code, mli_id) VALUES (?, ?)", [code, mliId]);
        }
      }
    }

    await connection.query("DELETE FROM mli_user");
    await connection.query("DELETE FROM mli_master");
    for (const mli of snapshot.mlis) {
      const mliId = String(mli["id"] || "");
      await connection.execute(
        "INSERT INTO mli_master (mli_id, mli_code, bank_name, bank_sector, status, users) VALUES (?, ?, ?, ?, ?, ?)",
        [
          mliId, String(mli["mliCode"] || ""), String(mli["bankName"] || ""),
          String(mli["bankSector"] || ""), String(mli["status"] || "inactive"),
          JSON.stringify(Array.isArray(mli["users"]) ? mli["users"] : []),
        ],
      );
      const users = Array.isArray(mli["users"]) ? mli["users"] as Array<Record<string, unknown>> : [];
      for (const user of users) {
        const userId = String(user["id"] || "").trim();
        if (!userId) continue;
        const createdAtValue = user["createdAt"] ? new Date(String(user["createdAt"])) : new Date();
        const createdAt = Number.isNaN(createdAtValue.getTime()) ? new Date() : createdAtValue;
        await connection.execute(
          `INSERT INTO mli_user (mli_user_id, mli_id, name, email, role, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            userId, mliId, String(user["name"] || ""), String(user["email"] || ""),
            String(user["role"] || "Maker"), String(user["status"] || "active"), toMysqlIndiaDateTime(createdAt),
          ],
        );
      }
    }
    if (snapshot.sharedMasters !== undefined) {
      for (const master of snapshot.sharedMasters) {
        const key = String(master["key"] || "").trim().toLowerCase();
        if (!key) throw new Error("Every shared master requires a key.");
        await connection.execute(
          `INSERT INTO shared_master_data (master_key, data) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE data = VALUES(data)`,
          [key, JSON.stringify(master)],
        );
      }
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  if (schemesChanged) await replaceValidationProcedures(plannedProcedures);
}

async function replaceValidationProcedures(procedures: Array<{ name: string; sql: string }>): Promise<void> {
  const db = getPool();
  const [ownedRows] = await db.query<RowDataPacket[]>(
    "SELECT procedure_name FROM scheme_validation_procedure_registry",
  );
  const ownedNames = new Set(ownedRows.map((row) => String(row["procedure_name"])));
  const [routineRows] = await db.query<RowDataPacket[]>(
    `SELECT ROUTINE_NAME FROM INFORMATION_SCHEMA.ROUTINES
     WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_TYPE = 'PROCEDURE'`,
  );
  const existingNames = new Set(routineRows.map((row) => String(row["ROUTINE_NAME"])));
  for (const procedure of procedures) {
    if (existingNames.has(procedure.name) && !ownedNames.has(procedure.name)) {
      throw new Error(`MySQL procedure ${procedure.name} already exists and is not owned by the scheme configurator.`);
    }
  }
  for (const name of ownedNames) {
    if (/^sp_validate_[a-z0-9_]+$/.test(name)) {
      await db.query(`DROP PROCEDURE IF EXISTS \`${name}\``);
    }
  }
  await db.query("DELETE FROM scheme_validation_procedure_registry");
  for (const procedure of procedures) {
    await db.execute(
      "INSERT INTO scheme_validation_procedure_registry (procedure_name) VALUES (?)",
      [procedure.name],
    );
    await db.query(procedure.sql);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

function mysqlCharacterLimit(mysqlType: unknown): number | undefined {
  const match = String(mysqlType || "").trim().match(/^(?:varchar|char)\((\d+)\)$/i);
  return match ? Number(match[1]) : undefined;
}

function withoutGeneratedCgpanInput(
  scheme: Record<string, unknown>,
  moduleId: string,
  input: Record<string, unknown>,
): Record<string, unknown> {
  const values = { ...input };
  if (moduleKeyForFlow(moduleId) !== "newcg") return values;

  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  for (const field of fields) {
    if (!isCanonicalCgpanField(field) || moduleKeyForFlow(String(field["flow"] || "General Submission")) !== "newcg") continue;
    const key = String(field["key"] || "");
    if (key) delete values[key];
  }
  return values;
}

function schemeForIncomingNewCgValidation(
  scheme: Record<string, unknown>,
  moduleId: string,
): Record<string, unknown> {
  if (moduleKeyForFlow(moduleId) !== "newcg") return scheme;
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  return {
    ...scheme,
    fields: fields.filter((field) =>
      !isCanonicalCgpanField(field) || moduleKeyForFlow(String(field["flow"] || "General Submission")) !== "newcg",
    ),
  };
}

function conditionMatches(field: Record<string, unknown>, values: Record<string, unknown>): boolean {
  const rules = isRecord(field["rules"]) ? field["rules"] : {};
  const key = String(rules["conditionField"] || "");
  if (!key) return false;
  const actual = values[key];
  const actualText = asText(actual).toLowerCase();
  const expectedText = asText(rules["conditionValue"]).toLowerCase();
  switch (rules["conditionOperator"]) {
    case "notEquals": return actualText !== expectedText;
    case "notEmpty": return !isBlank(actual);
    case "empty": return isBlank(actual);
    case "contains": return actualText.includes(expectedText);
    case "greaterThan":
    case "lessThan": {
      const left = Number(actual);
      const right = Number(rules["conditionValue"]);
      if (Number.isFinite(left) && Number.isFinite(right)) return rules["conditionOperator"] === "greaterThan" ? left > right : left < right;
      const leftDate = Date.parse(actualText);
      const rightDate = Date.parse(expectedText);
      return !Number.isNaN(leftDate) && !Number.isNaN(rightDate) &&
        (rules["conditionOperator"] === "greaterThan" ? leftDate > rightDate : leftDate < rightDate);
    }
    default: return actualText === expectedText;
  }
}

function dateAfterMonths(value: unknown, monthsValue: unknown): string {
  const dateText = asText(value);
  const months = Number(asText(monthsValue));
  if (!dateText || !Number.isInteger(months) || months < 0) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, 1));
  const check = new Date(Date.UTC(year, month, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day) return "";
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

function applyCalculatedResponseValues(
  scheme: Record<string, unknown>,
  moduleId: string,
  input: Record<string, unknown>,
): Record<string, unknown> {
  const values = { ...input };
  const fields = validationFieldsForModule(scheme, moduleId);
  const calculatedFields = fields.filter((field) => isRecord(field["rules"]) && isRecord((field["rules"] as Record<string, unknown>)["calculation"]));
  if (String(scheme["code"] || "").toUpperCase() === "CGFEL" && moduleId === "el-new-cg") {
    if (!calculatedFields.some((field) => field["key"] === "enddt")) {
      calculatedFields.push({ key: "enddt", rules: { calculation: { type: "dateAfterMonths", dateField: "sancdt", monthsField: "tenure" } } });
    }
    if (!calculatedFields.some((field) => field["key"] === "outamt")) {
      calculatedFields.push({ key: "outamt", rules: { calculation: { type: "amountDifference", minuendField: "sancamt", subtrahendField: "frstdisamt" } } });
    }
  }
  for (const field of calculatedFields) {
    const key = String(field["key"] || "");
    const rules = isRecord(field["rules"]) ? field["rules"] : {};
    const calculation = isRecord(rules["calculation"]) ? rules["calculation"] : {};
    if (calculation["type"] === "dateAfterMonths") {
      const dateField = String(calculation["dateField"] || "");
      const monthsField = String(calculation["monthsField"] || "");
      if (!isBlank(values[dateField]) && !isBlank(values[monthsField])) {
        values[key] = dateAfterMonths(values[dateField], values[monthsField]);
      }
    } else if (calculation["type"] === "amountDifference") {
      const minuendValue = values[String(calculation["minuendField"] || "")];
      const subtrahendValue = values[String(calculation["subtrahendField"] || "")];
      if (!isBlank(minuendValue) && !isBlank(subtrahendValue)) {
        const minuend = Number(asText(minuendValue).replace(/,/g, ""));
        const subtrahend = Number(asText(subtrahendValue).replace(/,/g, ""));
        if (Number.isFinite(minuend) && Number.isFinite(subtrahend)) values[key] = Number((minuend - subtrahend).toFixed(2));
      }
    }
  }
  return values;
}

function validateResponse(scheme: Record<string, unknown>, moduleId: string, values: Record<string, unknown>): string[] {
  const fields = validationFieldsForModule(scheme, moduleId);
  const masters = Array.isArray(scheme["masters"]) ? scheme["masters"] as Array<Record<string, unknown>> : [];
  const issues: string[] = [];
  for (const field of fields) {
    const key = String(field["key"] || "");
    const label = String(field["label"] || key);
    const type = String(field["type"] || "Text");
    const value = values[key];
    const text = asText(value);
    const blank = isBlank(value);
    const requirement = field["requirement"];
    const required = requirement === "Mandatory" || (requirement === "Conditional" && conditionMatches(field, values));
    const rules = isRecord(field["rules"]) ? field["rules"] : {};
    const message = (fallback: string) => String(rules["errorMessage"] || fallback);
    if (required && blank) {
      issues.push(message(`${label} is required.`));
      continue;
    }
    issues.push(...customValidationIssues(field, value));
    if (blank) continue;
    let typeError = "";
    switch (type) {
      case "Text":
      case "Long Text":
      case "List":
        if (typeof value !== "string") typeError = `${label} must be text.`;
        break;
      case "Alphanumeric":
        if (!/^[a-z0-9 _-]+$/i.test(text)) typeError = `${label} may contain only letters, numbers, spaces, underscores, and hyphens.`;
        break;
      case "Email":
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) typeError = `${label} must be a valid email address.`;
        break;
      case "Phone":
        if (!/^[+()\d\s-]{7,20}$/.test(text) || text.replace(/\D/g, "").length < 7) typeError = `${label} must be a valid phone number.`;
        break;
      case "Number":
        if (!Number.isInteger(Number(text.replace(/,/g, "")))) typeError = `${label} must be a whole number.`;
        break;
      case "Decimal":
      case "Currency":
      case "Percentage":
        if (!Number.isFinite(Number(text.replace(/,/g, "")))) typeError = `${label} must be a number.`;
        break;
      case "Date":
      case "DateTime":
        if (Number.isNaN(Date.parse(text))) typeError = `${label} must be a valid ${type === "Date" ? "date" : "date and time"}.`;
        break;
      case "Boolean":
        if (!["true", "false", "yes", "no", "y", "n", "1", "0"].includes(text.toLowerCase())) typeError = `${label} must be yes or no.`;
        break;
      case "File":
        if (typeof value !== "string") typeError = `${label} must be a file name or reference.`;
        break;
    }
    if (typeError) {
      issues.push(message(typeError));
      continue;
    }
    const number = Number(text.replace(/,/g, ""));
    const numeric = ["Number", "Decimal", "Currency", "Percentage"].includes(type);
    const min = asText(rules["min"]);
    const max = asText(rules["max"]);
    if (numeric && min && number < Number(min)) issues.push(message(`${label} must be at least ${min}.`));
    else if (numeric && max && number > Number(max)) issues.push(message(`${label} must be at most ${max}.`));
    else if (type === "Percentage" && (number < 0 || number > 100)) issues.push(message(`${label} must be between 0 and 100.`));
    else if (["Text", "Long Text", "Alphanumeric", "Email", "Phone"].includes(type) && min && text.length < Number(min)) issues.push(message(`${label} must be at least ${min} characters.`));
    else if (["Text", "Long Text", "Alphanumeric", "Email", "Phone"].includes(type) && max && text.length > Number(max)) issues.push(message(`${label} must be at most ${max} characters.`));
    else if (["Date", "DateTime"].includes(type) && min && Date.parse(text) < Date.parse(min)) issues.push(message(`${label} must be on or after ${min}.`));
    else if (["Date", "DateTime"].includes(type) && max && Date.parse(text) > Date.parse(max)) issues.push(message(`${label} must be on or before ${max}.`));
    if (rules["pattern"]) {
      try {
        if (!new RegExp(String(rules["pattern"])).test(text)) issues.push(message(`${label} does not match the required pattern.`));
      } catch {
        issues.push(`${label} has an invalid validation pattern.`);
      }
    }
    if (type === "List" && field["masterKey"]) {
      const master = masters.find((candidate) => candidate["key"] === field["masterKey"]);
      const parentField = String(rules["optionParentField"] || "");
      const parentCode = parentField ? asText(values[parentField]).toLowerCase() : "";
      const stateField = String(rules["optionStateField"] || "");
      const stateCode = stateField ? asText(values[stateField]).toLowerCase() : "";
      const districtField = String(rules["optionDistrictField"] || "");
      const districtCode = districtField ? asText(values[districtField]).toLowerCase() : "";
      const allowed = master && Array.isArray(master["values"])
        ? (master["values"] as Array<Record<string, unknown>>).filter((item) => item["active"]).some((item) =>
            (!parentField || (parentCode && asText(item["parentCode"]).toLowerCase() === parentCode)) &&
            (!stateCode || asText(item["stateCode"]).toLowerCase() === stateCode) &&
            (!districtCode || asText(item["districtCode"]).toLowerCase() === districtCode) &&
            [asText(item["code"]).toLowerCase(), asText(item["label"]).toLowerCase()].includes(text.toLowerCase()))
        : false;
      if (!allowed) issues.push(message(`${label} must match an active value in ${String(master?.["label"] || "the selected master")}.`));
    }
  }
  return issues;
}

function validateCgfelSharedMasters(
  scheme: Record<string, unknown>,
  moduleId: string,
  values: Record<string, unknown>,
): string[] {
  if (String(scheme["code"] || "").toUpperCase() !== "CGFEL" || moduleId !== "el-new-cg") return [];
  const masters = Array.isArray(scheme["masters"]) ? scheme["masters"] as Array<Record<string, unknown>> : [];
  const references: Array<{ field: string; key: string; parentField?: string; stateField?: string; districtField?: string }> = [
    { field: "gender", key: "gender" },
    { field: "rlgn", key: "religion" },
    { field: "cstcat", key: "casteCategory" },
    { field: "prsntstate", key: "state" },
    { field: "prmntstate", key: "state" },
    { field: "fgstate", key: "state" },
    { field: "prsntdist", key: "district", parentField: "prsntstate" },
    { field: "prmntdist", key: "district", parentField: "prmntstate" },
    { field: "fgdist", key: "district", parentField: "fgstate" },
    { field: "industry", key: "industry" },
    { field: "sector", key: "sector" },
    { field: "bankcd", key: "mli-bank-codes" },
    { field: "ifscode", key: "ifsc", parentField: "bankcd", stateField: "prsntstate", districtField: "prsntdist" },
    { field: "ifsccd", key: "ifsc", parentField: "bankcd", stateField: "prsntstate", districtField: "prsntdist" },
  ];
  const issues: string[] = [];
  for (const reference of references) {
    const value = values[reference.field];
    if (isBlank(value)) continue;
    const master = masters.find((candidate) => candidate["key"] === reference.key);
    const parentCode = reference.parentField ? asText(values[reference.parentField]).toLowerCase() : "";
    const stateCode = reference.stateField ? asText(values[reference.stateField]).toLowerCase() : "";
    const districtCode = reference.districtField ? asText(values[reference.districtField]).toLowerCase() : "";
    const matches = master && Array.isArray(master["values"])
      ? (master["values"] as Array<Record<string, unknown>>).some((item) =>
          Boolean(item["active"]) &&
          (!reference.parentField || (parentCode && asText(item["parentCode"]).toLowerCase() === parentCode)) &&
          (!stateCode || asText(item["stateCode"]).toLowerCase() === stateCode) &&
          (!districtCode || asText(item["districtCode"]).toLowerCase() === districtCode) &&
          [asText(item["code"]).toLowerCase(), asText(item["label"]).toLowerCase()].includes(asText(value).toLowerCase()))
      : false;
    if (!matches) issues.push(`${reference.field} must match an active value in ${reference.key}.`);
  }
  const tenureText = asText(values["tenure"]);
  if (tenureText) {
    const tenure = Number(tenureText);
    if (!Number.isInteger(tenure) || tenure < 1) issues.push("Loan tenure must be a whole number of months greater than zero.");
  }
  const sanctionAmount = Number(asText(values["sancamt"]).replace(/,/g, ""));
  const firstDisbursement = Number(asText(values["frstdisamt"]).replace(/,/g, ""));
  if (!isBlank(values["sancamt"]) && !isBlank(values["frstdisamt"]) &&
      Number.isFinite(sanctionAmount) && Number.isFinite(firstDisbursement) && firstDisbursement > sanctionAmount) {
    issues.push("The first disbursement cannot exceed the sanctioned loan amount.");
  }
  return issues;
}

export interface MysqlSubmissionBatchValidationResult {
  batchId: string;
  schemeCode: string;
  moduleId: string;
  status: "validated" | "blocked";
  fileIssues: string[];
  warnings: string[];
  validRowCount: number;
  invalidRowCount: number;
  rows: Array<{ rowId: string; rowNumber: number | null; status: "valid" | "invalid"; issues: string[] }>;
}

export interface MysqlSubmissionBatchCommitResult {
  batchId: string;
  saved: SchemeSubmissionRecord[];
  skippedRowCount: number;
}

function normalizedSourceName(value: unknown): string {
  return String(value ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function sourceFieldKey(scheme: Record<string, unknown>, source: string): string {
  const target = normalizedSourceName(source);
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  const found = fields.find((field) =>
    normalizedSourceName(field["sourceColumn"]) === target ||
    normalizedSourceName(field["key"]) === target ||
    normalizedSourceName(field["label"]) === target,
  );
  return String(found?.["key"] || source);
}

function sourceValue(scheme: Record<string, unknown>, values: Record<string, unknown>, source: string): unknown {
  const key = sourceFieldKey(scheme, source);
  if (Object.hasOwn(values, key)) return values[key];
  const match = Object.entries(values).find(([candidate]) => normalizedSourceName(candidate) === normalizedSourceName(source));
  return match?.[1];
}

function quoteMysqlIdentifier(value: string): string {
  return `\`${value.replaceAll("`", "``")}\``;
}

async function mysqlTableColumns(
  connection: PoolConnection,
  expectedTableName: string,
): Promise<Map<string, string> | null> {
  const [rows] = await connection.execute<RowDataPacket[]>(
    `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = LOWER(?)`,
    [expectedTableName],
  );
  if (!rows.length) return null;
  return new Map(rows.map((row) => [String(row["COLUMN_NAME"]).toLowerCase(), String(row["COLUMN_NAME"])]));
}

function optionalColumn(columns: Map<string, string>, name: string, alias: string): string {
  const column = columns.get(name.toLowerCase());
  return column ? `${quoteMysqlIdentifier(column)} AS ${quoteMysqlIdentifier(alias)}` : `NULL AS ${quoteMysqlIdentifier(alias)}`;
}

function mysqlNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function validMasterMap(
  scheme: Record<string, unknown>,
  sharedMasters: Array<Record<string, unknown>>,
): Map<string, Array<Record<string, unknown>>> {
  const merged = new Map<string, Array<Record<string, unknown>>>();
  const schemeMasters = Array.isArray(scheme["masters"]) ? scheme["masters"] as Array<Record<string, unknown>> : [];
  for (const master of [...schemeMasters, ...sharedMasters]) {
    const key = String(master["key"] || "").trim().toLowerCase();
    const values = Array.isArray(master["values"]) ? master["values"] as Array<Record<string, unknown>> : [];
    if (key && values.length) merged.set(key, values);
  }
  return merged;
}

async function loadNewCgBatchReferences(
  connection: PoolConnection,
  scheme: Record<string, unknown>,
  rows: SchemeSubmissionRecord[],
  sharedMasters: Array<Record<string, unknown>>,
): Promise<NewCgBatchReferences> {
  const references: NewCgBatchReferences = { masters: new Map() };
  for (const [key, values] of validMasterMap(scheme, sharedMasters)) {
    references.masters?.set(key, values.map((value) => ({
      code: String(value["code"] || ""),
      label: String(value["label"] || ""),
      active: Boolean(value["active"]),
      ...(value["parentCode"] ? { parentCode: String(value["parentCode"]) } : {}),
      ...(value["stateCode"] ? { stateCode: String(value["stateCode"]) } : {}),
    })));
  }
  const stateColumns = await mysqlTableColumns(connection, "state_master_eclgs5");
  const stateByCode = new Map<string, string>();
  for (const state of references.masters?.get("state") || []) {
    stateByCode.set(String(state.code).toUpperCase(), String(state.label));
  }
  if (stateColumns?.has("ste_name")) {
    const codeColumn = stateColumns.get("ste_code");
    const nameColumn = stateColumns.get("ste_name")!;
    const [stateRows] = await connection.query<RowDataPacket[]>(
      `SELECT ${codeColumn ? `${quoteMysqlIdentifier(codeColumn)} AS state_code,` : "NULL AS state_code,"}
              ${quoteMysqlIdentifier(nameColumn)} AS state_name
         FROM ${quoteMysqlIdentifier("state_master_eclgs5")}
        WHERE ${quoteMysqlIdentifier(nameColumn)} IS NOT NULL`,
    );
    const values = stateRows.map((row) => {
      const code = String(row["state_code"] || row["state_name"]);
      const label = String(row["state_name"]);
      stateByCode.set(code.toUpperCase(), label);
      return { code, label, active: true };
    });
    if (values.length) references.masters?.set("state", values);
  }
  const districtColumns = await mysqlTableColumns(connection, "district_master_eclgs5");
  if (districtColumns?.has("dst_name") && districtColumns.has("ste_code")) {
    const districtCode = districtColumns.get("dst_code");
    const districtName = districtColumns.get("dst_name")!;
    const stateCode = districtColumns.get("ste_code")!;
    const [districtRows] = await connection.execute<RowDataPacket[]>(
      `SELECT ${districtCode ? `${quoteMysqlIdentifier(districtCode)} AS district_code,` : "NULL AS district_code,"}
              ${quoteMysqlIdentifier(districtName)} AS district_name,
              ${quoteMysqlIdentifier(stateCode)} AS state_code
         FROM ${quoteMysqlIdentifier("district_master_eclgs5")}
        WHERE ${quoteMysqlIdentifier(districtName)} IS NOT NULL`,
    );
    const values = districtRows.map((row) => {
      const state = String(row["state_code"] || "");
      return {
        code: String(row["district_code"] || row["district_name"]),
        label: String(row["district_name"]),
        active: true,
        parentCode: state,
        stateCode: stateByCode.get(state.toUpperCase()) || state,
      };
    });
    if (values.length) references.masters?.set("district", values);
  }
  const industryColumns = await mysqlTableColumns(connection, "industry_nature_ECLGS5");
  const sectorColumns = await mysqlTableColumns(connection, "industry_sector_ECLGS5");
  if (industryColumns?.has("ind_code") && industryColumns.has("ind_name")) {
    const [industryRows] = await connection.query<RowDataPacket[]>(
      `SELECT ${quoteMysqlIdentifier(industryColumns.get("ind_code")!)} AS industry_code,
              ${quoteMysqlIdentifier(industryColumns.get("ind_name")!)} AS industry_name
         FROM ${quoteMysqlIdentifier("industry_nature_ECLGS5")}
        WHERE ${quoteMysqlIdentifier(industryColumns.get("ind_name")!)} IS NOT NULL`,
    );
    const values = industryRows.map((row) => ({
      code: String(row["industry_code"] || row["industry_name"]),
      label: String(row["industry_name"]),
      active: true,
    }));
    if (values.length) references.masters?.set("industry", values);
  }
  if (sectorColumns?.has("isc_name")) {
    const industryCode = sectorColumns.get("ind_code");
    const sectorCode = sectorColumns.get("isc_code");
    const sectorName = sectorColumns.get("isc_name")!;
    const [sectorRows] = await connection.query<RowDataPacket[]>(
      `SELECT ${industryCode ? `${quoteMysqlIdentifier(industryCode)} AS industry_code,` : "NULL AS industry_code,"}
              ${sectorCode ? `${quoteMysqlIdentifier(sectorCode)} AS sector_code,` : "NULL AS sector_code,"}
              ${quoteMysqlIdentifier(sectorName)} AS sector_name
         FROM ${quoteMysqlIdentifier("industry_sector_ECLGS5")}
        WHERE ${quoteMysqlIdentifier(sectorName)} IS NOT NULL`,
    );
    const values = sectorRows.map((row) => ({
      code: String(row["sector_code"] || row["sector_name"]),
      label: String(row["sector_name"]),
      active: true,
      ...(row["industry_code"] ? { parentCode: String(row["industry_code"]) } : {}),
      ...(row["industry_code"] ? { stateCode: String(row["industry_code"]) } : {}),
    }));
    if (values.length) references.masters?.set("sector", values);
  }
  const appIds = Array.from(new Set(rows.map((row) => String(sourceValue(scheme, row.values, "JANSAMARTH_ID") || "").trim()).filter(Boolean)));
  const bankIds = Array.from(new Set(rows.map((row) => String(sourceValue(scheme, row.values, "MEM_BNK_ID") || "").trim()).filter(Boolean)));
  const itpans = Array.from(new Set(rows.map((row) => String(sourceValue(scheme, row.values, "UNIT_ITPAN") || "").trim().toUpperCase()).filter(Boolean)));

  if (normalizedSourceName(scheme["code"]) === "ECLGS50" && appIds.length) {
    references.existingApplications = new Map();
    const cgpanKey = sourceFieldKey(scheme, "JANSAMARTH_ID");
    const appIdField = (Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [])
      .find((field) => String(field["key"] || "") === cgpanKey);
    if (!appIdField) throw new Error("The New CG application ID field has no scheme field definition.");
    const appIdColumn = responseValueColumnName(
      String(scheme["code"] || "").toUpperCase(),
      moduleKeyForFlow(String(appIdField["flow"] || "General Submission")),
      cgpanKey,
      String(appIdField["type"] || "Text"),
    );
    const appValueTable = responseValueTableName(
      String(scheme["code"] || "").toUpperCase(),
      moduleKeyForFlow(String(appIdField["flow"] || "General Submission")),
    );
    for (let offset = 0; offset < appIds.length; offset += 400) {
      const slice = appIds.slice(offset, offset + 400);
      const [responseRows] = await connection.execute<RowDataPacket[]>(
        `SELECT response_row.id, response_row.status
           FROM scheme_responses response_row
           INNER JOIN scheme_response_values value_row ON value_row.response_id = response_row.id
           INNER JOIN \`${appValueTable}\` field_row ON field_row.id = value_row.id
          WHERE response_row.scheme_code = ?
            AND REPLACE(REPLACE(LOWER(response_row.module_id), '-', ''), '_', '') LIKE '%newcg%'
            AND CAST(field_row.\`${appIdColumn}\` AS CHAR) IN (${slice.map(() => "?").join(", ")})`,
        [String(scheme["code"]).toUpperCase(), ...slice],
      );
      for (const row of responseRows) {
        const id = String(row["id"] || "").trim();
        if (id) references.existingApplications.set(id, {
          status: String(row["status"] || "submitted"),
          checkerUserId: null,
          unitItpan: null,
          sanctionAmount: null,
          airlineFlag: null,
          entityType: null,
        });
      }
    }
  }

  const externalColumns = await mysqlTableColumns(connection, "tbleximnewcgapi_staging");
  const externalRequired = ["applicationcode", "status", "sanctionamount", "sanctiondate", "createddate", "id"];
  if (externalColumns && externalRequired.every((column) => externalColumns.has(column))) {
    const applicationCode = externalColumns.get("applicationcode")!;
    const statusColumn = externalColumns.get("status")!;
    const amountColumn = externalColumns.get("sanctionamount")!;
    const dateColumn = externalColumns.get("sanctiondate")!;
    const createdDate = externalColumns.get("createddate")!;
    const idColumn = externalColumns.get("id")!;
    references.externalApplications = new Map();
    for (let offset = 0; offset < appIds.length; offset += 400) {
      const slice = appIds.slice(offset, offset + 400);
      if (!slice.length) continue;
      const order = [createdDate, idColumn].filter(Boolean).map((column) => `${quoteMysqlIdentifier(column!)} DESC`).join(", ");
      const [externalRows] = await connection.execute<RowDataPacket[]>(
        `SELECT ${quoteMysqlIdentifier(applicationCode)} AS application_code,
                ${quoteMysqlIdentifier(statusColumn)} AS application_status,
                ${quoteMysqlIdentifier(amountColumn)} AS sanction_amount,
                ${quoteMysqlIdentifier(dateColumn)} AS sanction_date
           FROM ${quoteMysqlIdentifier("tbleximnewcgapi_staging")}
          WHERE ${quoteMysqlIdentifier(applicationCode)} IN (${slice.map(() => "?").join(", ")})
          ${order ? `ORDER BY ${order}` : ""}`,
        slice,
      );
      for (const row of externalRows) {
        const code = String(row["application_code"] || "").trim();
        if (code && !references.externalApplications.has(code)) {
          references.externalApplications.set(code, {
            status: String(row["application_status"] || ""),
            sanctionAmount: mysqlNumberOrNull(row["sanction_amount"]),
            sanctionDate: String(row["sanction_date"] || ""),
          });
        }
      }
    }
  }

  const existingColumns = await mysqlTableColumns(connection, "egs_application_sanction_detail_5");
  if (existingColumns?.has("jansamarth_id") && existingColumns.has("status")) {
    const idColumn = existingColumns.get("jansamarth_id")!;
    const statusColumn = existingColumns.get("status")!;
    const checkerColumn = existingColumns.get("checker_usr_id") || existingColumns.get("checker_user_id");
    const itpanColumn = existingColumns.get("unit_itpan");
    const amountColumn = existingColumns.get("sanction_amount");
    const airlineColumn = existingColumns.get("airline_flag");
    const entityColumn = existingColumns.get("type_of_entity");
    const modifiedAmountColumn = existingColumns.get("modified_sanction_amt") || amountColumn;
    references.existingApplications ||= new Map();
    for (let offset = 0; offset < appIds.length; offset += 400) {
      const slice = appIds.slice(offset, offset + 400);
      if (!slice.length) continue;
      const [existingRows] = await connection.execute<RowDataPacket[]>(
        `SELECT ${quoteMysqlIdentifier(idColumn)} AS application_id,
                ${quoteMysqlIdentifier(statusColumn)} AS application_status,
                ${checkerColumn ? `${quoteMysqlIdentifier(checkerColumn)} AS ${quoteMysqlIdentifier("checker_user_id")}` : `NULL AS ${quoteMysqlIdentifier("checker_user_id")}`},
                ${optionalColumn(existingColumns, "unit_itpan", "unit_itpan")},
                ${optionalColumn(existingColumns, "sanction_amount", "sanction_amount")},
                ${optionalColumn(existingColumns, "airline_flag", "airline_flag")},
                ${optionalColumn(existingColumns, "type_of_entity", "entity_type")}
           FROM ${quoteMysqlIdentifier("egs_application_sanction_detail_5")}
          WHERE ${quoteMysqlIdentifier(idColumn)} IN (${slice.map(() => "?").join(", ")})`,
        slice,
      );
      for (const row of existingRows) {
        const id = String(row["application_id"] || "").trim();
        const current = references.existingApplications.get(id);
        if (id && (!current || row["checker_user_id"] != null)) {
          references.existingApplications.set(id, {
            status: String(row["application_status"] || ""),
            checkerUserId: row["checker_user_id"] == null ? null : String(row["checker_user_id"]),
            unitItpan: row["unit_itpan"] == null ? null : String(row["unit_itpan"]),
            sanctionAmount: mysqlNumberOrNull(row["sanction_amount"]),
            airlineFlag: row["airline_flag"] == null ? null : String(row["airline_flag"]),
            entityType: row["entity_type"] == null ? null : String(row["entity_type"]),
          });
        }
      }
    }

    if (itpanColumn && amountColumn) {
      references.approvedAmountsByItpan = new Map();
      for (let offset = 0; offset < itpans.length; offset += 400) {
        const slice = itpans.slice(offset, offset + 400);
        if (!slice.length) continue;
        const [amountRows] = await connection.execute<RowDataPacket[]>(
          `SELECT ${quoteMysqlIdentifier(itpanColumn)} AS itpan,
                  SUM(COALESCE(${quoteMysqlIdentifier(amountColumn)}, 0)) AS approved_amount
             FROM ${quoteMysqlIdentifier("egs_application_sanction_detail_5")}
            WHERE UPPER(${quoteMysqlIdentifier(statusColumn)}) = 'APPROVE'
              AND ${quoteMysqlIdentifier(itpanColumn)} IN (${slice.map(() => "?").join(", ")})
            GROUP BY ${quoteMysqlIdentifier(itpanColumn)}`,
          slice,
        );
        for (const row of amountRows) references.approvedAmountsByItpan.set(
          String(row["itpan"] || "").toUpperCase(),
          Number(row["approved_amount"]) || 0,
        );
      }
    }
    if (modifiedAmountColumn && airlineColumn && entityColumn) {
      const [totalsRows] = await connection.execute<RowDataPacket[]>(
        `SELECT
           COALESCE(SUM(CASE WHEN UPPER(COALESCE(${quoteMysqlIdentifier(airlineColumn)}, '')) <> 'Y' THEN ${quoteMysqlIdentifier(modifiedAmountColumn)} ELSE 0 END), 0) AS non_air,
           COALESCE(SUM(CASE WHEN UPPER(COALESCE(${quoteMysqlIdentifier(airlineColumn)}, '')) = 'Y' THEN ${quoteMysqlIdentifier(modifiedAmountColumn)} ELSE 0 END), 0) AS airline,
           COALESCE(SUM(CASE WHEN UPPER(COALESCE(${quoteMysqlIdentifier(airlineColumn)}, '')) <> 'Y' AND UPPER(${quoteMysqlIdentifier(entityColumn)}) = 'OTHER BUSINESS ENTERPRISES' THEN ${quoteMysqlIdentifier(modifiedAmountColumn)} ELSE 0 END), 0) AS non_msme
         FROM ${quoteMysqlIdentifier("egs_application_sanction_detail_5")}
         WHERE UPPER(${quoteMysqlIdentifier(statusColumn)}) = 'APPROVE'`,
      );
      references.approvedTotals = {
        nonAir: Number(totalsRows[0]?.["non_air"]) || 0,
        airline: Number(totalsRows[0]?.["airline"]) || 0,
        nonMsme: Number(totalsRows[0]?.["non_msme"]) || 0,
      };
    }
  }

  const memberColumns = await mysqlTableColumns(connection, "member_info");
  if (memberColumns?.has("mem_bnk_id") && memberColumns.has("mli_type") && memberColumns.has("mem_zne_id")) {
    references.mliTypes = new Map();
    if (bankIds.length) {
      const bankColumn = memberColumns.get("mem_bnk_id")!;
      const typeColumn = memberColumns.get("mli_type")!;
      const zoneColumn = memberColumns.get("mem_zne_id")!;
      const [memberRows] = await connection.execute<RowDataPacket[]>(
        `SELECT ${quoteMysqlIdentifier(bankColumn)} AS bank_id,
                MIN(${quoteMysqlIdentifier(typeColumn)}) AS member_type
           FROM ${quoteMysqlIdentifier("member_info")}
          WHERE ${quoteMysqlIdentifier(bankColumn)} IN (${bankIds.map(() => "?").join(", ")})
          ${zoneColumn ? `AND ${quoteMysqlIdentifier(zoneColumn)} = '0000'` : ""}
          GROUP BY ${quoteMysqlIdentifier(bankColumn)}`,
        bankIds,
      );
      for (const row of memberRows) references.mliTypes.set(String(row["bank_id"]), String(row["member_type"] || ""));
    }
  }
  return references;
}

async function saveSubmissionOnConnection(
  connection: PoolConnection,
  record: SchemeSubmissionRecord,
  runModuleProcedure = true,
): Promise<SchemeSubmissionRecord> {
  const [rows] = await connection.execute<RowDataPacket[]>(
    "SELECT data, current_version, status FROM scheme_master WHERE scheme_code = ?",
    [record.schemeCode.toUpperCase()],
  );
  const schemeRow = rows[0];
  if (!schemeRow) throw new Error(`Scheme ${record.schemeCode} does not exist in the scheme master.`);
  const scheme = parseJson<Record<string, unknown>>(schemeRow["data"]);
  if (schemeRow["status"] !== "published") throw new Error("Responses can only be submitted to a published scheme.");
  if (record.mliId) {
    const [accessRows] = await connection.execute<RowDataPacket[]>(
      `SELECT m.status FROM scheme_mli_access access
       INNER JOIN mli_master m ON BINARY m.mli_id = BINARY access.mli_id
       WHERE access.scheme_code = ? AND access.mli_id = ? LIMIT 1`,
      [record.schemeCode.toUpperCase(), record.mliId],
    );
    if (accessRows.length === 0 || accessRows[0]?.["status"] !== "active") {
      throw new Error("This MLI is not active or assigned to the selected scheme.");
    }
  }
  const [sharedMasterRows] = await connection.query<RowDataPacket[]>("SELECT data FROM shared_master_data ORDER BY master_key");
  const sharedMasters = sharedMasterRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
  const [activeMliRows] = await connection.execute<RowDataPacket[]>(
    "SELECT mli_id, mli_code, bank_name FROM mli_master WHERE status = 'active' ORDER BY bank_name",
  );
  const mliBankCodeMaster = {
    key: "mli-bank-codes",
    label: "Active MLI bank codes",
    values: activeMliRows.map((row) => ({ code: String(row["mli_code"]), label: String(row["bank_name"]), active: true })),
  };
  const existingMasters = Array.isArray(scheme["masters"]) ? scheme["masters"] as Array<Record<string, unknown>> : [];
  const mastersByKey = new Map(existingMasters.map((master) => [String(master["key"] || ""), master]));
  sharedMasters.forEach((master) => mastersByKey.set(String(master["key"] || ""), master));
  mastersByKey.set("mli-bank-codes", mliBankCodeMaster);
  const schemeForValidation = { ...scheme, masters: Array.from(mastersByKey.values()) };
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  const inputValidationScheme = schemeForIncomingNewCgValidation(schemeForValidation, record.moduleId);
  let values = withoutGeneratedCgpanInput(
    scheme,
    record.moduleId,
    applyCalculatedResponseValues(schemeForValidation, record.moduleId, record.values),
  );
  const dataTables = schemeDataTables(scheme);
  const physicalTable = schemeDataTableForModule(dataTables, record.moduleId);
  const procedure = validationProcedureForSubmission(record.moduleId, scheme);
  const isNewCgModule = moduleKeyForFlow(record.moduleId) === "newcg";
  const moduleValidationRules = Array.isArray(scheme["moduleValidations"])
    ? (scheme["moduleValidations"] as Array<Record<string, unknown>>).filter((rule) => String(rule["moduleId"] || "") === record.moduleId)
    : [];
  if (moduleValidationRules.length && (!procedure || !validationProcedureHasBranch(record.moduleId, scheme))) {
    throw new Error(`The module validation procedure for ${record.moduleId} is not configured. Save the scheme again before accepting responses.`);
  }
  let cgpan: string | null = null;
  if (!isNewCgModule) {
    const canonicalCgpanField = fields.find((field) =>
      isCanonicalCgpanField(field) &&
      moduleKeyForFlow(String(field["flow"] || "General Submission")) === moduleKeyForFlow(record.moduleId),
    );
    const key = String(canonicalCgpanField?.["key"] || "");
    const submittedCgpan = key ? asText(values[key]) : "";
    if (submittedCgpan) cgpan = submittedCgpan;
  }
  const schemeVersion = Number(schemeRow["current_version"]);
  await upsertResponseValues(connection, {
    id: record.id,
    scheme,
    schemeVersion,
    moduleId: record.moduleId,
    responseId: null,
    mliId: record.mliId,
    channelType: record.channelType,
    sourceName: record.sourceName,
    rowNumber: record.rowNumber,
    status: "validating",
    values,
  });
  const [valueRows] = await connection.execute<RowDataPacket[]>(
    "SELECT * FROM scheme_response_values WHERE id = ? LIMIT 1",
    [record.id],
  );
  values = valueRows[0]
    ? await responseValuesForRecord(
      connection,
      valueRows[0],
      record.schemeCode,
      record.moduleId,
      schemeVersion,
    )
    : {};
  const bankCodeField = validationFieldsForModule(schemeForValidation, record.moduleId)
    .find((field) => field["masterKey"] === "mli-bank-codes");
  const bankCodeKey = String(bankCodeField?.["key"] || (
    String(scheme["code"] || "").toUpperCase() === "CGFEL" && record.moduleId === "el-new-cg" ? "bankcd" : ""
  ));
  const bankCodeMessages: string[] = [];
  if (record.mliId && bankCodeKey && !isBlank(values[bankCodeKey])) {
    const selectedCode = asText(values[bankCodeKey]);
    const assignedMli = activeMliRows.find((row) => String(row["mli_id"]) === record.mliId);
    if (!assignedMli || String(assignedMli["mli_code"]) !== selectedCode) {
      bankCodeMessages.push("The selected bank code must match the signed-in MLI.");
    }
  }
  const validationMessages = [
    ...bankCodeMessages,
    ...validateResponse(inputValidationScheme, record.moduleId, values),
    ...validateCgfelSharedMasters(inputValidationScheme, record.moduleId, values),
  ];
  const stagedFailure = async (messages: string[]): Promise<SchemeSubmissionRecord> => {
    await updateResponseValues(connection, {
      id: record.id,
      scheme,
      schemeVersion,
      moduleId: record.moduleId,
      mliId: record.mliId,
      channelType: record.channelType,
      sourceName: record.sourceName,
      rowNumber: record.rowNumber,
      status: "failed",
      validationRemarks: messages.join("\n"),
      values,
    });
    return { ...record, values, cgpan, validationMessages: messages, status: "failed", createdAt: new Date() };
  };
  if (validationMessages.length) return stagedFailure(validationMessages);
  if (runModuleProcedure && procedure && validationProcedureHasBranch(record.moduleId, scheme)) {
    const [procedureRows] = await connection.execute<RowDataPacket[]>(
      `SELECT 1 FROM INFORMATION_SCHEMA.ROUTINES
       WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_TYPE = 'PROCEDURE' AND ROUTINE_NAME = ? LIMIT 1`,
      [procedure],
    );
    if (procedureRows.length) {
      try {
        await connection.query(`CALL \`${procedure}\`(?, ?, ?)`, [
          record.schemeCode.toUpperCase(),
          record.moduleId,
          record.id,
        ]);
      } catch (error) {
        return stagedFailure([error instanceof Error ? error.message : "The response failed module validation."]);
      }
    } else if (moduleValidationRules.length) {
      throw new Error(`The required module validation procedure ${procedure} is missing. Save the scheme again before accepting responses.`);
    }
  }
  if (isNewCgModule) {
    const sequenceYear = Number(new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(new Date()));
    await connection.execute(
      `INSERT INTO scheme_response_sequences (scheme_code, sequence_year, last_sequence)
       VALUES (?, ?, LAST_INSERT_ID(1))
       ON DUPLICATE KEY UPDATE last_sequence = LAST_INSERT_ID(last_sequence + 1)`,
      [record.schemeCode.toUpperCase(), sequenceYear],
    );
    const [sequenceRows] = await connection.query<RowDataPacket[]>("SELECT LAST_INSERT_ID() AS next_sequence");
    const sequence = Number(sequenceRows[0]?.["next_sequence"] || 0);
    if (!Number.isSafeInteger(sequence) || sequence <= 0) throw new Error("Could not allocate a unique CGPAN sequence.");
    const canonicalCgpanField = fields.find((field) =>
      isCanonicalCgpanField(field) && moduleKeyForFlow(String(field["flow"] || "General Submission")) === "newcg",
    );
    const physicalCgpanColumn = physicalTable?.columns.find((column) => column.name.toUpperCase() === "CGPAN");
    const cgpanMaxLength = mysqlCharacterLimit(physicalCgpanColumn?.mysqlType)
      ?? mysqlCharacterLimit(canonicalCgpanField?.["sourceType"])
      ?? (isRecord(canonicalCgpanField?.["rules"]) &&
        Number.isSafeInteger(Number(canonicalCgpanField["rules"]["max"])) &&
        Number(canonicalCgpanField["rules"]["max"]) > 0
        ? Number(canonicalCgpanField["rules"]["max"])
        : undefined);
    cgpan = formatGeneratedCgpan(record.schemeCode, sequenceYear, sequence, cgpanMaxLength);
    const generatedValues = { ...values };
    for (const field of fields) {
      if (!isCanonicalCgpanField(field) || moduleKeyForFlow(String(field["flow"] || "General Submission")) !== "newcg") continue;
      const key = String(field["key"] || "");
      if (key) generatedValues[key] = cgpan;
    }
    const generatedIssues = validateResponse(schemeForValidation, record.moduleId, generatedValues);
    if (generatedIssues.length) {
      throw new Error(`The generated CGPAN did not pass scheme validation: ${generatedIssues.join(" ")}`);
    }
    values = generatedValues;
  }
  if (physicalTable) {
    const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
    const legacyInsert = buildMysqlLegacyInsert(
      record.schemeCode.toUpperCase(),
      String(scheme["id"] || record.schemeCode.toUpperCase()),
      physicalTable,
      record.moduleId,
      fields,
      values,
    );
    await connection.execute(legacyInsert.sql, legacyInsert.parameters);
  }
  const createdAt = new Date();
  const moduleResponseFields = collectMysqlModuleResponseFields([scheme]);
  const moduleResponseInsert = buildMysqlModuleResponseInsert({
    id: record.id,
    schemeCode: record.schemeCode,
    schemeVersion: Number(schemeRow["current_version"]),
    moduleId: record.moduleId,
    mliId: record.mliId,
    cgpan,
    channelType: record.channelType,
    sourceName: record.sourceName,
    rowNumber: record.rowNumber,
    values,
    validationMessages: record.validationMessages,
    status: record.status,
    submittedAt: record.submittedAt,
    createdAt,
  }, moduleResponseFields);
  await connection.execute(moduleResponseInsert.sql, moduleResponseInsert.parameters);
  await connection.execute(
    `INSERT INTO scheme_responses
      (id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type, source_name, \`row_number\`, validation_messages, status, approval_decision, approval_decided_at, approval_decided_by, submitted_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
    [
      record.id, cgpan, record.schemeCode.toUpperCase(), schemeVersion, record.moduleId,
      record.mliId, record.channelType, record.sourceName, record.rowNumber,
      JSON.stringify(record.validationMessages), record.status,
      toMysqlIndiaDateTime(record.submittedAt), toMysqlIndiaDateTime(createdAt),
    ],
  );
  await updateResponseValues(connection, {
    id: record.id,
    responseId: record.id,
    scheme,
    schemeVersion,
    moduleId: record.moduleId,
    mliId: record.mliId,
    channelType: record.channelType,
    sourceName: record.sourceName,
    rowNumber: record.rowNumber,
    status: "passed",
    validationRemarks: record.validationMessages.length ? record.validationMessages.join("\n") : null,
    values,
  });
  return { ...record, values, cgpan, createdAt };
}

export async function saveMysqlSubmission(record: SchemeSubmissionRecord): Promise<SchemeSubmissionRecord> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const saved = await saveSubmissionOnConnection(connection, record);
    await connection.commit();
    return saved;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function listMysqlSubmissions(filters: {
  schemeCode?: string;
  mliId?: string;
  moduleId?: string;
  status?: string;
  mliOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<SchemeSubmissionRecord[]> {
  const db = getPool();
  const clauses: string[] = [];
  const parameters: Array<string | number> = [];
  if (filters.schemeCode) {
    clauses.push("scheme_code = ?");
    parameters.push(filters.schemeCode.toUpperCase());
  }
  if (filters.mliId) {
    clauses.push("mli_id = ?");
    parameters.push(filters.mliId);
  }
  if (filters.moduleId) {
    clauses.push("module_id = ?");
    parameters.push(filters.moduleId);
  }
  if (filters.status) {
    clauses.push("status = ?");
    parameters.push(filters.status);
  }
  if (filters.mliOnly) clauses.push("mli_id IS NOT NULL");
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = Math.max(1, Math.min(1000, Math.trunc(filters.limit ?? 1000)));
  const offset = Math.max(0, Math.trunc(filters.offset ?? 0));
  parameters.push(limit, offset);
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type, source_name, \`row_number\`, validation_messages, status,
            approval_decision, approval_decided_at, approval_decided_by, submitted_at, created_at
      FROM scheme_responses ${where} ORDER BY submitted_at DESC, id DESC LIMIT ? OFFSET ?`,
    parameters,
  );
  const valuesByResponse = await responseValuesForRows(db, rows.map((row) => ({
    id: String(row["id"]),
    schemeCode: String(row["scheme_code"]),
    moduleId: String(row["module_id"]),
    schemeVersion: Number(row["scheme_version"]),
  })));
  return rows.map((row) => ({
    id: String(row["id"]),
    cgpan: row["cgpan"] == null ? null : String(row["cgpan"]),
    schemeCode: String(row["scheme_code"]),
    moduleId: String(row["module_id"]),
    mliId: row["mli_id"] == null ? null : String(row["mli_id"]),
    channelType: String(row["channel_type"]),
    sourceName: row["source_name"] == null ? null : String(row["source_name"]),
    rowNumber: row["row_number"] == null ? null : Number(row["row_number"]),
    values: valuesByResponse.get(String(row["id"])) || {},
    validationMessages: parseJson<string[]>(row["validation_messages"]),
    status: String(row["status"]),
    approvalDecision: row["approval_decision"] == null ? null : row["approval_decision"] as "approved" | "rejected",
    approvalDecidedAt: row["approval_decided_at"] == null ? null : fromMysqlIndiaDateTime(row["approval_decided_at"]),
    approvalDecidedBy: row["approval_decided_by"] == null ? null : String(row["approval_decided_by"]),
    submittedAt: fromMysqlIndiaDateTime(row["submitted_at"]),
    createdAt: fromMysqlIndiaDateTime(row["created_at"]),
  }));
}

export interface MysqlSubmissionTotalsFilter {
  schemeCode?: string;
  moduleId?: string;
  startDate?: string;
  endDate?: string;
  channelType?: string;
}

export interface MysqlSubmissionTotalsRow {
  schemeCode: string;
  moduleId: string;
  date: string;
  channelType: string;
  totalCount: number;
  validatedCount: number;
  failedCount: number;
  cancelledCount: number;
  committedCount: number;
  processingCount: number;
  otherCount: number;
}

export async function listMysqlSubmissionTotals(
  filters: MysqlSubmissionTotalsFilter,
): Promise<MysqlSubmissionTotalsRow[]> {
  const clauses = ["v.test_case_id IS NULL", "v.status <> 'test_case'"];
  const parameters: string[] = [];
  if (filters.schemeCode) {
    clauses.push("v.scheme_code = ?");
    parameters.push(filters.schemeCode.toUpperCase());
  }
  if (filters.moduleId) {
    clauses.push("v.module_id = ?");
    parameters.push(filters.moduleId);
  }
  if (filters.startDate) {
    clauses.push("v.created_at >= ?");
    parameters.push(`${filters.startDate} 00:00:00`);
  }
  if (filters.endDate) {
    clauses.push("v.created_at < DATE_ADD(?, INTERVAL 1 DAY)");
    parameters.push(`${filters.endDate} 00:00:00`);
  }
  if (filters.channelType) {
    clauses.push("v.channel_type = ?");
    parameters.push(filters.channelType);
  }
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT
       classified.scheme_code,
       classified.module_id,
       classified.submission_date,
       classified.channel_type,
       COUNT(*) AS total_count,
       SUM(CASE WHEN classified.intake_state = 'validated' THEN 1 ELSE 0 END) AS validated_count,
       SUM(CASE WHEN classified.intake_state = 'failed' THEN 1 ELSE 0 END) AS failed_count,
       SUM(CASE WHEN classified.intake_state = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count,
       SUM(CASE WHEN classified.intake_state = 'committed' THEN 1 ELSE 0 END) AS committed_count,
       SUM(CASE WHEN classified.intake_state = 'processing' THEN 1 ELSE 0 END) AS processing_count,
       SUM(CASE WHEN classified.intake_state = 'other' THEN 1 ELSE 0 END) AS other_count
     FROM (
       SELECT
         v.scheme_code,
         v.module_id,
         DATE_FORMAT(v.created_at, '%Y-%m-%d') AS submission_date,
         v.channel_type,
         CASE
           WHEN v.response_id IS NOT NULL OR batch_row.validation_status = 'committed' THEN 'committed'
           WHEN v.status = 'cancelled' OR batch.status = 'cancelled' THEN 'cancelled'
           WHEN v.status = 'failed' OR batch_row.validation_status = 'invalid' THEN 'failed'
           WHEN batch_row.validation_status = 'valid'
             OR (v.status = 'passed' AND v.batch_id IS NOT NULL AND v.response_id IS NULL) THEN 'validated'
           WHEN v.status IN ('validating', 'staged') OR batch_row.validation_status = 'validating' THEN 'processing'
           ELSE 'other'
         END AS intake_state
       FROM scheme_response_values AS v
       LEFT JOIN scheme_submission_batch_rows AS batch_row
         ON batch_row.batch_id = v.batch_id AND batch_row.row_id = v.id
       LEFT JOIN scheme_submission_batches AS batch
         ON batch.batch_id = v.batch_id
       WHERE ${clauses.join(" AND ")}
     ) AS classified
     GROUP BY classified.scheme_code, classified.module_id, classified.submission_date, classified.channel_type
     ORDER BY classified.submission_date DESC, classified.scheme_code, classified.module_id, classified.channel_type`,
    parameters,
  );
  const toCount = (value: unknown) => Number(value || 0);
  return rows.map((row) => ({
    schemeCode: String(row["scheme_code"]),
    moduleId: String(row["module_id"]),
    date: String(row["submission_date"]),
    channelType: String(row["channel_type"]),
    totalCount: toCount(row["total_count"]),
    validatedCount: toCount(row["validated_count"]),
    failedCount: toCount(row["failed_count"]),
    cancelledCount: toCount(row["cancelled_count"]),
    committedCount: toCount(row["committed_count"]),
    processingCount: toCount(row["processing_count"]),
    otherCount: toCount(row["other_count"]),
  }));
}

export async function updateMysqlSubmissionDecision(
  id: string,
  decision: "approved" | "rejected",
  actor: string,
): Promise<SchemeSubmissionRecord | null> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE scheme_responses
       SET approval_decision = ?, approval_decided_at = CURRENT_TIMESTAMP(3), approval_decided_by = ?
       WHERE id = ? AND LOWER(module_id) LIKE '%claim%'`,
      [decision, actor, id],
    );
    if (!result.affectedRows) {
      const [existingRows] = await connection.execute<RowDataPacket[]>(
        "SELECT id, module_id FROM scheme_responses WHERE id = ? LIMIT 1",
        [id],
      );
      if (!existingRows.length || !String(existingRows[0]?.["module_id"] || "").toLowerCase().includes("claim")) {
        await connection.commit();
        return null;
      }
    }
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type, source_name, \`row_number\`,
              validation_messages, status, approval_decision, approval_decided_at,
              approval_decided_by, submitted_at, created_at
       FROM scheme_responses WHERE id = ? LIMIT 1`,
      [id],
    );
    const row = rows[0];
    if (!row) {
      await connection.commit();
      return null;
    }
    const tableName = moduleResponseTableName(String(row["module_id"]));
    await connection.execute(
      `UPDATE \`${tableName}\`
       SET approval_decision = ?, approval_decided_at = ?, approval_decided_by = ?
       WHERE response_id = ?`,
      [
        row["approval_decision"],
        row["approval_decided_at"] == null
          ? null
          : toMysqlIndiaDateTime(fromMysqlIndiaDateTime(row["approval_decided_at"])),
        row["approval_decided_by"],
        id,
      ],
    );
    const valuesByResponse = await responseValuesForRows(connection, [{
      id,
      schemeCode: String(row["scheme_code"]),
      moduleId: String(row["module_id"]),
      schemeVersion: Number(row["scheme_version"]),
    }]);
    await connection.commit();
    return {
      id: String(row["id"]),
      cgpan: row["cgpan"] == null ? null : String(row["cgpan"]),
      schemeCode: String(row["scheme_code"]),
      moduleId: String(row["module_id"]),
      mliId: row["mli_id"] == null ? null : String(row["mli_id"]),
      channelType: String(row["channel_type"]),
      sourceName: row["source_name"] == null ? null : String(row["source_name"]),
      rowNumber: row["row_number"] == null ? null : Number(row["row_number"]),
      values: valuesByResponse.get(id) || {},
      validationMessages: parseJson<string[]>(row["validation_messages"]),
      status: String(row["status"]),
      approvalDecision: row["approval_decision"] == null ? null : row["approval_decision"] as "approved" | "rejected",
      approvalDecidedAt: row["approval_decided_at"] == null ? null : fromMysqlIndiaDateTime(row["approval_decided_at"]),
      approvalDecidedBy: row["approval_decided_by"] == null ? null : String(row["approval_decided_by"]),
      submittedAt: fromMysqlIndiaDateTime(row["submitted_at"]),
      createdAt: fromMysqlIndiaDateTime(row["created_at"]),
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function saveMysqlSubmissions(records: SchemeSubmissionRecord[]): Promise<SchemeSubmissionRecord[]> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const saved: SchemeSubmissionRecord[] = [];
    for (const record of records) saved.push(await saveSubmissionOnConnection(connection, record));
    await connection.commit();
    return saved;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function validateMysqlSubmissionBatch(
  records: SchemeSubmissionRecord[],
): Promise<MysqlSubmissionBatchValidationResult> {
  if (!records.length) throw new Error("The upload does not contain any data rows.");
  if (records.length > 5000) throw new Error("A New CG batch can contain at most 5,000 rows.");
  const first = records[0]!;
  const moduleKey = normalizedSourceName(first.moduleId);
  if (!moduleKey.includes("NEWCG") && !moduleKey.includes("NEWGUARANTEE")) {
    throw new Error("Server-side batch validation is only available for New CG modules.");
  }
  const mliId = String(first.mliId || "").trim();
  const sourceName = String(first.sourceName || "").trim().slice(0, 255);
  if (!mliId) throw new Error("The signed-in MLI is required to stage a New CG upload.");
  if (!sourceName) throw new Error("The uploaded workbook name is required.");
  if (records.some((record) =>
    record.schemeCode.toUpperCase() !== first.schemeCode.toUpperCase() ||
    record.moduleId !== first.moduleId ||
    String(record.mliId || "").trim() !== mliId ||
    String(record.sourceName || "").trim() !== String(first.sourceName || "").trim() ||
    record.channelType !== "bulkExcel",
  )) {
    throw new Error("Every staged row must belong to the same scheme, New CG module, MLI, workbook, and upload channel.");
  }

  const connection = await getPool().getConnection();
  const batchId = randomUUID();
  let validationStep = "starting the database transaction";
  try {
    await connection.beginTransaction();
    validationStep = "loading the selected scheme";
    const [schemeRows] = await connection.execute<RowDataPacket[]>(
      "SELECT data, current_version, status FROM scheme_master WHERE scheme_code = ? LIMIT 1",
      [first.schemeCode.toUpperCase()],
    );
    const schemeRow = schemeRows[0];
    if (!schemeRow) throw new Error(`Scheme ${first.schemeCode} does not exist in the scheme master.`);
    if (schemeRow["status"] !== "published") throw new Error("Responses can only be submitted to a published scheme.");
    const scheme = parseJson<Record<string, unknown>>(schemeRow["data"]);
    validationStep = "checking the MLI assignment";
    const [accessRows] = await connection.execute<RowDataPacket[]>(
      `SELECT m.status FROM scheme_mli_access access
       INNER JOIN mli_master m ON BINARY m.mli_id = BINARY access.mli_id
       WHERE access.scheme_code = ? AND access.mli_id = ? LIMIT 1`,
      [first.schemeCode.toUpperCase(), mliId],
    );
    if (!accessRows.length || accessRows[0]?.["status"] !== "active") {
      throw new Error("This MLI is not active or assigned to the selected scheme.");
    }
    validationStep = "loading scheme and MLI reference data";
    const [sharedMasterRows] = await connection.query<RowDataPacket[]>("SELECT data FROM shared_master_data ORDER BY master_key");
    const sharedMasters = sharedMasterRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
    const [activeMliRows] = await connection.execute<RowDataPacket[]>(
      "SELECT mli_id, mli_code, bank_name FROM mli_master WHERE status = 'active' ORDER BY bank_name",
    );
    const mliBankCodeMaster = {
      key: "mli-bank-codes",
      label: "Active MLI bank codes",
      values: activeMliRows.map((row) => ({ code: String(row["mli_code"]), label: String(row["bank_name"]), active: true })),
    };
    const mastersByKey = new Map<string, Record<string, unknown>>();
    const existingMasters = Array.isArray(scheme["masters"]) ? scheme["masters"] as Array<Record<string, unknown>> : [];
    existingMasters.forEach((master) => mastersByKey.set(String(master["key"] || ""), master));
    sharedMasters.forEach((master) => mastersByKey.set(String(master["key"] || ""), master));
    mastersByKey.set("mli-bank-codes", mliBankCodeMaster);
    const schemeForValidation = { ...scheme, masters: Array.from(mastersByKey.values()) };
    const inputValidationScheme = schemeForIncomingNewCgValidation(schemeForValidation, first.moduleId);
    const uploadChannels = Array.isArray(scheme["inputChannels"]) ? scheme["inputChannels"] as Array<Record<string, unknown>> : [];
    const bulkChannel = uploadChannels.find((channel) => channel["type"] === "bulkExcel");
    if (!bulkChannel?.["enabled"]) {
      throw new Error("Bulk Excel submissions are disabled for this scheme.");
    }
    const configuredRowLimit = Number(bulkChannel["maxRows"]);
    if (Number.isFinite(configuredRowLimit) && configuredRowLimit > 0 && records.length > configuredRowLimit) {
      throw new Error(`This scheme accepts at most ${configuredRowLimit} rows per workbook.`);
    }
    const stagedRows: SchemeSubmissionRecord[] = records.map((record) => ({
      ...record,
      id: String(record.id || randomUUID()).slice(0, 191),
      schemeCode: first.schemeCode.toUpperCase(),
      moduleId: first.moduleId,
      mliId,
      channelType: "bulkExcel",
      sourceName,
      values: withoutGeneratedCgpanInput(
        scheme,
        first.moduleId,
        applyCalculatedResponseValues(schemeForValidation, first.moduleId, record.values),
      ),
      validationMessages: [],
      status: "staged",
    }));
    validationStep = "creating the staged batch";
    await connection.execute(
      `INSERT INTO scheme_submission_batches
        (batch_id, scheme_code, scheme_version, module_id, mli_id, source_name, status,
         file_messages, warning_messages, reference_totals, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'validating', JSON_ARRAY(), JSON_ARRAY(), JSON_OBJECT(), CURRENT_TIMESTAMP(3))`,
      [
        batchId,
        first.schemeCode.toUpperCase(),
        Number(schemeRow["current_version"]),
        first.moduleId,
        mliId,
        sourceName,
      ],
    );
    validationStep = "writing staged row values";
    for (const row of stagedRows) {
      await upsertResponseValues(connection, {
        id: row.id,
        batchId,
        scheme,
        schemeVersion: Number(schemeRow["current_version"]),
        moduleId: first.moduleId,
        mliId,
        channelType: "bulkExcel",
        sourceName,
        rowNumber: row.rowNumber,
        status: "validating",
        values: row.values,
      });
      await connection.execute(
        `INSERT INTO scheme_submission_batch_rows
          (batch_id, row_id, source_row_number, validation_messages, validation_status)
         VALUES (?, ?, ?, JSON_ARRAY(), 'validating')`,
        [batchId, row.id, row.rowNumber],
      );
    }
    validationStep = "reading staged values";
    const stagedValues = await responseValuesForRows(connection, stagedRows.map((row) => ({
      id: row.id,
      schemeCode: row.schemeCode,
      moduleId: row.moduleId,
      schemeVersion: Number(schemeRow["current_version"]),
    })));
    const rowsFromStorage = stagedRows.map((row) => ({
      ...row,
      values: stagedValues.get(row.id) || {},
    }));
    validationStep = "loading prior New CG reference data";
    const references = await loadNewCgBatchReferences(connection, scheme, rowsFromStorage, sharedMasters);
    validationStep = "checking workbook field and business rules";
    const domainValidation = validateNewCgBatch(
      inputValidationScheme,
      rowsFromStorage.map((row): NewCgBatchInputRow => ({ id: row.id, rowNumber: row.rowNumber, values: row.values })),
      references,
    );
    const validationMessages = new Map<string, string[]>();
    for (const row of rowsFromStorage) {
      const messages = [
        ...validateResponse(inputValidationScheme, row.moduleId, row.values),
        ...validateCgfelSharedMasters(inputValidationScheme, row.moduleId, row.values),
        ...(domainValidation.rowIssues.get(row.id) || []),
      ];
      validationMessages.set(row.id, Array.from(new Set(messages)));
    }
    const fileMessages = [...domainValidation.fileIssues];
    const strictUpload = String(bulkChannel?.["validationMode"] || "strict") === "strict";
    const invalidCount = Array.from(validationMessages.values()).filter((messages) => messages.length).length;
    if (strictUpload && invalidCount) {
      fileMessages.push("Strict upload policy blocks this workbook because one or more rows failed validation.");
    }
    const referenceTotals = references.approvedTotals || { nonAir: 0, airline: 0, nonMsme: 0 };
    validationStep = "saving initial row validation results";
    await connection.execute(
      `UPDATE scheme_submission_batches
          SET file_messages = ?, warning_messages = ?, reference_totals = ?
        WHERE batch_id = ?`,
      [JSON.stringify(fileMessages), JSON.stringify(domainValidation.warnings), JSON.stringify(referenceTotals), batchId],
    );
    for (const row of stagedRows) {
      const messages = validationMessages.get(row.id) || [];
      await connection.execute(
        `UPDATE scheme_submission_batch_rows
            SET validation_messages = ?, validation_status = ?
          WHERE batch_id = ? AND row_id = ?`,
        [
          JSON.stringify(messages),
          messages.length ? "invalid" : "valid",
          batchId,
          row.id,
        ],
      );
      await connection.execute(
        `UPDATE scheme_response_values
            SET status = ?, validation_remarks = ?, updated_at = CURRENT_TIMESTAMP(3)
          WHERE id = ? AND batch_id = ?`,
        [messages.length ? "failed" : "validating", messages.join("\n") || null, row.id, batchId],
      );
    }
    validationStep = "running the stored validation procedure";
    const [procedureRows] = await connection.execute<RowDataPacket[]>(
      `SELECT 1 FROM INFORMATION_SCHEMA.ROUTINES
       WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_TYPE = 'PROCEDURE'
         AND ROUTINE_NAME = 'sp_validate_newcg_batch' LIMIT 1`,
    );
    if (!procedureRows.length) {
      throw new Error("The New CG batch validation procedure is missing. Save or publish the scheme again, then retry.");
    }
    await connection.query("CALL `sp_validate_newcg_batch`(?, ?, ?)", [
      batchId,
      first.schemeCode.toUpperCase(),
      first.moduleId,
    ]);
    validationStep = "reading the final validation results";
    const [batchRows] = await connection.execute<RowDataPacket[]>(
      `SELECT status, file_messages, warning_messages
         FROM scheme_submission_batches WHERE batch_id = ? LIMIT 1`,
      [batchId],
    );
    const [stagedRowsResult] = await connection.execute<RowDataPacket[]>(
      `SELECT row_id, source_row_number, validation_status, validation_messages
         FROM scheme_submission_batch_rows
        WHERE batch_id = ? ORDER BY source_row_number, row_id`,
      [batchId],
    );
    for (const row of stagedRowsResult) {
      const messages = parseJson<string[]>(row["validation_messages"] || []);
      await connection.execute(
        `UPDATE scheme_response_values
            SET status = ?, validation_remarks = ?, updated_at = CURRENT_TIMESTAMP(3)
          WHERE id = ? AND batch_id = ?`,
        [
          String(row["validation_status"]) === "valid" ? "passed" : "failed",
          messages.join("\n") || null,
          String(row["row_id"]),
          batchId,
        ],
      );
    }
    validationStep = "committing the validation results";
    await connection.commit();
    const fileIssues = Array.from(new Set(parseJson<string[]>(batchRows[0]?.["file_messages"] || [])));
    const warnings = Array.from(new Set(parseJson<string[]>(batchRows[0]?.["warning_messages"] || [])));
    const resultRows = stagedRowsResult.map((row) => ({
      rowId: String(row["row_id"]),
      rowNumber: row["source_row_number"] == null ? null : Number(row["source_row_number"]),
      status: String(row["validation_status"]) === "valid" ? "valid" as const : "invalid" as const,
      issues: Array.from(new Set(parseJson<string[]>(row["validation_messages"] || []))),
    }));
    const validRowCount = resultRows.filter((row) => row.status === "valid").length;
    return {
      batchId,
      schemeCode: first.schemeCode.toUpperCase(),
      moduleId: first.moduleId,
      status: String(batchRows[0]?.["status"]) === "blocked" ? "blocked" : "validated",
      fileIssues,
      warnings,
      validRowCount,
      invalidRowCount: resultRows.length - validRowCount,
      rows: resultRows,
    };
  } catch (error) {
    await connection.rollback();
    const message = error instanceof Error ? error.message : "Unknown MySQL error.";
    throw new Error(`Excel batch validation failed while ${validationStep}: ${message}`, { cause: error });
  } finally {
    connection.release();
  }
}

export async function commitMysqlSubmissionBatch(
  batchId: string,
  mliId: string,
): Promise<MysqlSubmissionBatchCommitResult> {
  const connection = await getPool().getConnection();
  let rowFailure: { rowId: string; rowNumber: number | null; messages: string[] } | undefined;
  let activeRow: { rowId: string; rowNumber: number | null; messages: string[] } | undefined;
  try {
    await connection.beginTransaction();
    const [batchRows] = await connection.execute<RowDataPacket[]>(
      `SELECT batch_id, scheme_code, scheme_version, module_id, mli_id, source_name, status, file_messages
         FROM scheme_submission_batches WHERE batch_id = ? FOR UPDATE`,
      [batchId],
    );
    const batch = batchRows[0];
    if (!batch) throw new Error("The staged upload was not found; validate the workbook again.");
    if (String(batch["mli_id"]) !== mliId) throw new Error("This staged upload belongs to a different MLI.");
    if (String(batch["status"]) !== "validated") {
      const fileIssues = parseJson<string[]>(batch["file_messages"] || []);
      throw new Error(fileIssues.length
        ? `The upload is blocked: ${Array.from(new Set(fileIssues)).join(" ")}`
        : "This upload is not ready to commit. Validate the workbook again.");
    }
    const [schemeRows] = await connection.execute<RowDataPacket[]>(
      "SELECT data, current_version, status FROM scheme_master WHERE scheme_code = ? LIMIT 1",
      [String(batch["scheme_code"])],
    );
    const schemeRow = schemeRows[0];
    if (!schemeRow || schemeRow["status"] !== "published") throw new Error("The scheme is no longer published; validate the workbook again.");
    if (Number(schemeRow["current_version"]) !== Number(batch["scheme_version"])) {
      throw new Error("The scheme changed after validation. Re-upload the workbook to validate against the current version.");
    }
    const scheme = parseJson<Record<string, unknown>>(schemeRow["data"]);
    const inputValidationScheme = schemeForIncomingNewCgValidation(scheme, String(batch["module_id"]));
    const [stagedRows] = await connection.execute<RowDataPacket[]>(
      `SELECT row_id, source_row_number, validation_messages
         FROM scheme_submission_batch_rows
        WHERE batch_id = ? AND validation_status = 'valid'
        ORDER BY source_row_number, row_id FOR UPDATE`,
      [batchId],
    );
    if (!stagedRows.length) throw new Error("No valid rows are available to submit.");
    const stagedValues = await responseValuesForRows(connection, stagedRows.map((row) => ({
      id: String(row["row_id"]),
      schemeCode: String(batch["scheme_code"]),
      moduleId: String(batch["module_id"]),
      schemeVersion: Number(batch["scheme_version"]),
    })));
    const stagedRecords: SchemeSubmissionRecord[] = stagedRows.map((row) => ({
      id: String(row["row_id"]),
      cgpan: null,
      schemeCode: String(batch["scheme_code"]),
      moduleId: String(batch["module_id"]),
      mliId,
      channelType: "bulkExcel",
      sourceName: String(batch["source_name"]),
      rowNumber: row["source_row_number"] == null ? null : Number(row["source_row_number"]),
      values: stagedValues.get(String(row["row_id"])) || {},
      validationMessages: parseJson<string[]>(row["validation_messages"] || []),
      status: "submitted",
      submittedAt: new Date(),
      createdAt: new Date(),
    }));
    const [sharedMasterRows] = await connection.query<RowDataPacket[]>("SELECT data FROM shared_master_data ORDER BY master_key");
    const sharedMasters = sharedMasterRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
    const references = await loadNewCgBatchReferences(connection, scheme, stagedRecords, sharedMasters);
    const recheck = validateNewCgBatch(
      inputValidationScheme,
      stagedRecords.map((row): NewCgBatchInputRow => ({ id: row.id, rowNumber: row.rowNumber, values: row.values })),
      references,
    );
    if (recheck.fileIssues.length) throw new Error(`The upload no longer passes file-level checks: ${recheck.fileIssues.join(" ")}`);
    const invalidated = stagedRecords.find((row) => recheck.rowIssues.get(row.id)?.length);
    if (invalidated) {
      const messages = recheck.rowIssues.get(invalidated.id) || [];
      rowFailure = {
        rowId: invalidated.id,
        rowNumber: invalidated.rowNumber ?? null,
        messages,
      };
      throw new Error(
        `Row ${invalidated.rowNumber ?? "?"} no longer passes New CG validation: ${messages.join(" ") || "Validate the workbook again."}`,
      );
    }
    const saved: SchemeSubmissionRecord[] = [];
    for (const record of stagedRecords) {
      activeRow = {
        rowId: record.id,
        rowNumber: record.rowNumber ?? null,
        messages: [],
      };
      const response = await saveSubmissionOnConnection(connection, record, false);
      if (response.status !== "submitted") {
        rowFailure = {
          ...activeRow,
          messages: response.validationMessages.length ? response.validationMessages : ["The row did not pass server validation."],
        };
        throw new Error(`Row ${record.rowNumber ?? "?"} failed validation during commit: ${response.validationMessages.join(" ")}`);
      }
      saved.push(response);
      activeRow = undefined;
    }
    for (const record of saved) {
      await connection.execute(
        `UPDATE scheme_submission_batch_rows
            SET validation_status = 'committed', response_id = ?
         WHERE batch_id = ? AND row_id = ?`,
        [record.id, batchId, record.id],
      );
      await connection.execute(
        "UPDATE scheme_response_values SET batch_id = ? WHERE id = ?",
        [batchId, record.id],
      );
    }
    await connection.execute(
      `UPDATE scheme_submission_batches SET status = 'committed', committed_at = CURRENT_TIMESTAMP(3)
       WHERE batch_id = ?`,
      [batchId],
    );
    const [skippedRows] = await connection.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS skipped FROM scheme_submission_batch_rows
       WHERE batch_id = ? AND validation_status = 'invalid'`,
      [batchId],
    );
    const skippedRowCount = Number(skippedRows[0]?.["skipped"] || 0);
    await connection.commit();
    return {
      batchId,
      saved,
      skippedRowCount,
    };
  } catch (error) {
    await connection.rollback();
    const failureMessage = error instanceof Error ? error.message : "The upload could not be committed.";
    const failedRow = rowFailure || (activeRow
      ? { ...activeRow, messages: [failureMessage] }
      : undefined);
    try {
      await persistMysqlSubmissionBatchFailure(
        connection,
        batchId,
        mliId,
        failureMessage,
        failedRow,
      );
    } catch (persistError) {
      logger.error(
        { batchId, error: persistError },
        "Could not persist the failed submission batch validation result",
      );
    }
    throw error;
  } finally {
    connection.release();
  }
}

export async function cancelMysqlSubmissionBatch(batchId: string, mliId: string): Promise<boolean> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE scheme_submission_batches SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP(3)
       WHERE batch_id = ? AND mli_id = ? AND status IN ('validated', 'blocked')`,
      [batchId, mliId],
    );
    if (!result.affectedRows) {
      await connection.commit();
      return false;
    }
    await connection.execute(
      `UPDATE scheme_response_values
          SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP(3)
        WHERE batch_id = ? AND response_id IS NULL`,
      [batchId],
    );
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function closeMysqlStore(): Promise<void> {
  if (pool) await pool.end();
  pool = undefined;
}

