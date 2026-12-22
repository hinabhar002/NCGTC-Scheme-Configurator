import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import type { PoolConnection } from "mysql2/promise";
import type { SchemeSubmissionRecord } from "./memory-store";
import {
  customValidationIssues,
  generateValidationProcedures,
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
import {
  previewModuleValidationBranch,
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
  collectMysqlPhysicalMasters,
  createMysqlPhysicalMasterSql,
} from "./mysql-master-tables";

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
  return pool;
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
): Promise<{ querySql: string; branchSql: string }> {
  const schema = await readValidationQuerySchema(getPool());
  const addColumns = (tableName: string, columns: string[]) => {
    const key = tableName.toLowerCase();
    schema[key] = Array.from(new Set([...(schema[key] || []), ...columns]));
  };
  const moduleCoreColumns = [
    "response_id", "scheme_code", "scheme_version", "module_id", "mli_id", "cgpan",
    "channel_type", "source_name", "row_number", "payload", "validation_messages", "status",
    "approval_decision", "approval_decided_at", "approval_decided_by", "submitted_at", "created_at",
  ];
  for (const field of collectMysqlModuleResponseFields([scheme])) {
    addColumns(field.tableName, [...moduleCoreColumns, field.columnName]);
  }
  for (const master of collectMysqlPhysicalMasters([scheme], [])) {
    addColumns(master.tableName, [
      "master_code", "label", "is_active", "parent_code", "state_code", "district_code", "address", "updated_at",
    ]);
  }
  const schemeCode = String(scheme["code"] || "").trim().toUpperCase();
  const schemeId = String(scheme["id"] || schemeCode);
  for (const table of schemeDataTables(scheme)) {
    addColumns(physicalMysqlTableName(schemeCode, table.name, schemeId), table.columns.map((column) => column.name));
  }
  return previewModuleValidationBranch(queryText, failureMessage, schemeCode, schema);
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
    CREATE TABLE IF NOT EXISTS scheme_master (
      scheme_code VARCHAR(100) PRIMARY KEY,
      scheme_id VARCHAR(191) NOT NULL,
      name VARCHAR(255) NOT NULL,
      status VARCHAR(32) NOT NULL,
      current_version INT NOT NULL DEFAULT 1,
      data JSON NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS scheme_versions (
      scheme_code VARCHAR(100) NOT NULL,
      version_number INT NOT NULL,
      data JSON NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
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
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_scheme_audit_history_created (created_at),
      KEY idx_scheme_audit_history_code (scheme_code, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS shared_master_data (
      master_key VARCHAR(100) PRIMARY KEY,
      data JSON NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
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
      custom_validation TEXT NOT NULL DEFAULT '',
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
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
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
      row_number INT NULL,
      payload JSON NOT NULL,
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
      display_order INT NOT NULL,
      PRIMARY KEY (scheme_code, rule_id),
      KEY idx_module_validation_target (scheme_code, module_id, display_order)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS mli_user (
      mli_user_id VARCHAR(191) PRIMARY KEY,
      mli_id VARCHAR(191) NOT NULL,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(320) NOT NULL,
      role VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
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
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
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
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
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
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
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
  const [customValidationColumn] = await db.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_field_master' AND COLUMN_NAME = 'custom_validation'`,
  );
  if (customValidationColumn.length === 0) {
    await db.query("ALTER TABLE scheme_field_master ADD COLUMN custom_validation TEXT NOT NULL DEFAULT '' AFTER validation");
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
  const [sharedMasterRows] = await db.query<RowDataPacket[]>("SELECT data FROM shared_master_data");
  const sharedMasters = sharedMasterRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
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
        await db.execute(
          `UPDATE scheme_responses
           SET cgpan = NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(payload, ?))), '')
           WHERE scheme_code = ? AND cgpan IS NULL`,
          [`$.${JSON.stringify(cgpanKey)}`, schemeCode],
        );
      }
    }
  }
  await ensureLegacyTablesForSchemes(db, schemes);
  await ensureSharedModuleResponseTables(db, allSchemeVersions);
  await ensureMysqlPhysicalMasterTables(db, schemes, sharedMasters);
  await writeMysqlPhysicalMasters(db, schemes, sharedMasters);
  await migrateMliUsersFromLegacyJson(db);
  await backfillSharedModuleResponseTables(db, allSchemeVersions);
  await replaceValidationProcedures(generateValidationProcedures(schemes, await readValidationQuerySchema(db)));
}

function parseJson<T>(value: unknown): T {
  if (typeof value === "string") return JSON.parse(value) as T;
  return value as T;
}

async function ensureSharedModuleResponseTables(
  db: Pool | PoolConnection,
  schemes: Array<Record<string, unknown>>,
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
      "source_name", "row_number", "payload", "validation_messages", "status", "approval_decision",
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
          createdAt,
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
      `SELECT id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type, source_name, row_number,
              payload, validation_messages, status, approval_decision, approval_decided_at, approval_decided_by,
              submitted_at, created_at
       FROM scheme_responses WHERE id > ? ORDER BY id LIMIT 500`,
      [lastId],
    );
    if (!rows.length) break;
    for (const row of rows) {
      const id = String(row["id"]);
      lastId = id;
      const schemeCode = String(row["scheme_code"] || "").toUpperCase();
      const schemeVersion = Number(row["scheme_version"]);
      const scheme = schemesByCodeVersion.get(`${schemeCode}:${schemeVersion}`) || schemesByCode.get(schemeCode);
      if (!scheme) continue;
      const rawMessages = parseJson<unknown[]>(row["validation_messages"]);
      const values = parseJson<Record<string, unknown>>(row["payload"]);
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
        approvalDecidedAt: row["approval_decided_at"] == null ? null : row["approval_decided_at"] as Date | string,
        approvalDecidedBy: row["approval_decided_by"] == null ? null : String(row["approval_decided_by"]),
        submittedAt: row["submitted_at"] as Date | string,
        createdAt: row["created_at"] as Date,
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
      createdAt: row["created_at"] instanceof Date
        ? row["created_at"].toISOString()
        : new Date(String(row["created_at"])).toISOString(),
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
    timestamp: row["created_at"] instanceof Date
      ? row["created_at"].toISOString()
      : new Date(String(row["created_at"])).toISOString(),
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
  await ensureMysqlPhysicalMasterTables(db, snapshot.schemes, sharedMasters);
  const plannedProcedures = generateValidationProcedures(snapshot.schemes, await readValidationQuerySchema(db));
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
            (scheme_code, rule_id, module_id, rule_name, failure_message, query_text, conditions, display_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            code,
            String(rule["id"] || `rule-${order + 1}`),
            String(rule["moduleId"] || ""),
            String(rule["name"] || ""),
            String(rule["failureMessage"] || ""),
            String(rule["queryText"] || "").trim() || null,
            JSON.stringify(Array.isArray(rule["conditions"]) ? rule["conditions"] : []),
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
            String(user["role"] || "Maker"), String(user["status"] || "active"), createdAt,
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

async function saveSubmissionOnConnection(connection: PoolConnection, record: SchemeSubmissionRecord): Promise<SchemeSubmissionRecord> {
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
       INNER JOIN mli_master m ON m.mli_id = access.mli_id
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
  const values = applyCalculatedResponseValues(schemeForValidation, record.moduleId, record.values);
  const dataTables = schemeDataTables(scheme);
  const physicalTable = schemeDataTableForModule(dataTables, record.moduleId);
  const procedure = validationProcedureForSubmission(record.moduleId, scheme);
  const moduleValidationRules = Array.isArray(scheme["moduleValidations"])
    ? (scheme["moduleValidations"] as Array<Record<string, unknown>>).filter((rule) => String(rule["moduleId"] || "") === record.moduleId)
    : [];
  if (moduleValidationRules.length && (!procedure || !validationProcedureHasBranch(record.moduleId, scheme))) {
    throw new Error(`The module validation procedure for ${record.moduleId} is not configured. Save the scheme again before accepting responses.`);
  }
  let cgpan: string | null = null;
  if (procedure === "sp_validate_newcg") {
    const sequenceYear = new Date().getUTCFullYear();
    await connection.execute(
      `INSERT INTO scheme_response_sequences (scheme_code, sequence_year, last_sequence)
       VALUES (?, ?, LAST_INSERT_ID(1))
       ON DUPLICATE KEY UPDATE last_sequence = LAST_INSERT_ID(last_sequence + 1)`,
      [record.schemeCode.toUpperCase(), sequenceYear],
    );
    const [sequenceRows] = await connection.query<RowDataPacket[]>("SELECT LAST_INSERT_ID() AS next_sequence");
    const sequence = Number(sequenceRows[0]?.["next_sequence"] || 0);
    if (!Number.isSafeInteger(sequence) || sequence <= 0) throw new Error("Could not allocate a unique CGPAN sequence.");
    cgpan = `CGPAN-${record.schemeCode.toUpperCase()}-${sequenceYear}-${String(sequence).padStart(6, "0")}`;
    if (physicalTable) {
      const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
      for (const field of fields) {
        if (
          String(field["sourceTable"] || "").toLowerCase() === physicalTable.name.toLowerCase() &&
          String(field["flow"] || "").toLowerCase() === physicalTable.workflow.toLowerCase() &&
          String(field["sourceColumn"] || "").toUpperCase() === "CGPAN"
        ) {
          const key = String(field["key"] || "");
          if (key) values[key] = cgpan;
        }
      }
    }
    const cgpanFields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
    for (const field of cgpanFields) {
      const key = String(field["key"] || "");
      const flow = String(field["flow"] || "General Submission");
      const isCgpanField = [field["key"], field["label"], field["sourceColumn"]]
        .some((value) => String(value || "").trim().toLowerCase().includes("cgpan"));
      if (key && isCgpanField && moduleKeyForFlow(flow) === "newcg") values[key] = cgpan;
    }
  }
  if (!cgpan) {
    const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
    const cgpanFields = fields.filter((field) =>
      [field["key"], field["label"], field["sourceColumn"]]
        .some((value) => String(value || "").trim().toLowerCase().includes("cgpan")),
    );
    for (const cgpanField of cgpanFields) {
      const key = String(cgpanField["key"] || "");
      const submittedCgpan = key ? asText(values[key]).trim() : "";
      if (submittedCgpan) {
        cgpan = submittedCgpan;
        break;
      }
    }
  }
  const bankCodeField = validationFieldsForModule(schemeForValidation, record.moduleId)
    .find((field) => field["masterKey"] === "mli-bank-codes");
  const bankCodeKey = String(bankCodeField?.["key"] || (
    String(scheme["code"] || "").toUpperCase() === "CGFEL" && record.moduleId === "el-new-cg" ? "bankcd" : ""
  ));
  if (record.mliId && bankCodeKey && !isBlank(values[bankCodeKey])) {
    const selectedCode = asText(values[bankCodeKey]);
    const assignedMli = activeMliRows.find((row) => String(row["mli_id"]) === record.mliId);
    if (!assignedMli || String(assignedMli["mli_code"]) !== selectedCode) {
      throw new Error("The selected bank code must match the signed-in MLI.");
    }
  }
  const validationMessages = [
    ...validateResponse(schemeForValidation, record.moduleId, values),
    ...validateCgfelSharedMasters(schemeForValidation, record.moduleId, values),
  ];
  if (validationMessages.length) throw new Error(validationMessages.join(" "));
  if (procedure && validationProcedureHasBranch(record.moduleId, scheme)) {
    const [procedureRows] = await connection.execute<RowDataPacket[]>(
      `SELECT 1 FROM INFORMATION_SCHEMA.ROUTINES
       WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_TYPE = 'PROCEDURE' AND ROUTINE_NAME = ? LIMIT 1`,
      [procedure],
    );
    if (procedureRows.length) {
      await connection.query(`CALL \`${procedure}\`(?, ?, ?)`, [
        record.schemeCode.toUpperCase(),
        record.moduleId,
        JSON.stringify(values),
      ]);
    } else if (moduleValidationRules.length) {
      throw new Error(`The required module validation procedure ${procedure} is missing. Save the scheme again before accepting responses.`);
    }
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
      (id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type, source_name, row_number, payload, validation_messages, status, approval_decision, approval_decided_at, approval_decided_by, submitted_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
    [
      record.id, cgpan, record.schemeCode.toUpperCase(), Number(schemeRow["current_version"]), record.moduleId,
      record.mliId, record.channelType, record.sourceName, record.rowNumber, JSON.stringify(values),
      JSON.stringify(record.validationMessages), record.status, record.submittedAt, createdAt,
    ],
  );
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

export async function listMysqlSubmissions(filters: { schemeCode?: string; mliId?: string; moduleId?: string; status?: string }): Promise<SchemeSubmissionRecord[]> {
  const db = getPool();
  const clauses: string[] = [];
  const parameters: string[] = [];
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
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id, cgpan, scheme_code, module_id, mli_id, channel_type, source_name, row_number, payload, validation_messages, status,
            approval_decision, approval_decided_at, approval_decided_by, submitted_at, created_at
     FROM scheme_responses ${where} ORDER BY submitted_at DESC LIMIT 1000`,
    parameters,
  );
  return rows.map((row) => ({
    id: String(row["id"]),
    cgpan: row["cgpan"] == null ? null : String(row["cgpan"]),
    schemeCode: String(row["scheme_code"]),
    moduleId: String(row["module_id"]),
    mliId: row["mli_id"] == null ? null : String(row["mli_id"]),
    channelType: String(row["channel_type"]),
    sourceName: row["source_name"] == null ? null : String(row["source_name"]),
    rowNumber: row["row_number"] == null ? null : Number(row["row_number"]),
    values: parseJson<Record<string, unknown>>(row["payload"]),
    validationMessages: parseJson<string[]>(row["validation_messages"]),
    status: String(row["status"]),
    approvalDecision: row["approval_decision"] == null ? null : row["approval_decision"] as "approved" | "rejected",
    approvalDecidedAt: row["approval_decided_at"] == null ? null : new Date(row["approval_decided_at"]),
    approvalDecidedBy: row["approval_decided_by"] == null ? null : String(row["approval_decided_by"]),
    submittedAt: new Date(row["submitted_at"]),
    createdAt: new Date(row["created_at"]),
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
       SET approval_decision = ?, approval_decided_at = UTC_TIMESTAMP(3), approval_decided_by = ?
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
      `SELECT id, cgpan, scheme_code, module_id, mli_id, channel_type, source_name, row_number,
              payload, validation_messages, status, approval_decision, approval_decided_at,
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
      [row["approval_decision"], row["approval_decided_at"], row["approval_decided_by"], id],
    );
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
      values: parseJson<Record<string, unknown>>(row["payload"]),
      validationMessages: parseJson<string[]>(row["validation_messages"]),
      status: String(row["status"]),
      approvalDecision: row["approval_decision"] == null ? null : row["approval_decision"] as "approved" | "rejected",
      approvalDecidedAt: row["approval_decided_at"] == null ? null : new Date(row["approval_decided_at"]),
      approvalDecidedBy: row["approval_decided_by"] == null ? null : String(row["approval_decided_by"]),
      submittedAt: new Date(row["submitted_at"]),
      createdAt: new Date(row["created_at"]),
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

export async function closeMysqlStore(): Promise<void> {
  if (pool) await pool.end();
  pool = undefined;
}

