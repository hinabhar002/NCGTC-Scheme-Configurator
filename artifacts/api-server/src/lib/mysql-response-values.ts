import { createHash } from "node:crypto";
import { moduleKeyForFlow, mysqlTypeForSchemeField } from "./mysql-module-response-tables.ts";
import { normalizeMysqlTemporalFieldValue } from "./mysql-temporal-values.ts";
import { toMysqlIndiaDateTime } from "./mysql-system-timestamps.ts";

const identifier = /^[a-z][a-z0-9_]{0,63}$/;

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function quoteIdentifier(value: string): string {
  if (!identifier.test(value)) throw new Error("A response field produced an invalid database column name.");
  return `\`${value}\``;
}

export interface MysqlResponseValueField {
  schemeCode: string;
  moduleKey: string;
  tableName: string;
  fieldKey: string;
  fieldType: string;
  schemeVersion: number;
  columnName: string;
  mysqlType: string;
}

export function responseValueColumnName(
  schemeCode: string,
  moduleKey: string,
  fieldKey: string,
  fieldType: string,
): string {
  const identity = [schemeCode.toUpperCase(), moduleKey, fieldKey, mysqlTypeForSchemeField(fieldType)].join("\u0000");
  const readable = `f_${slug(schemeCode)}_${slug(moduleKey)}_${slug(fieldKey)}`;
  const suffix = createHash("sha256").update(identity).digest("hex").slice(0, 10);
  const name = `${readable.slice(0, 53)}_${suffix}`;
  if (!identifier.test(name)) throw new Error("A response field produced an invalid database column name.");
  return name;
}

export function responseValueTableName(schemeCode: string, moduleKey: string): string {
  const readable = `scheme_response_values_${slug(schemeCode)}_${slug(moduleKey)}`;
  const suffix = createHash("sha256").update(`${schemeCode.toUpperCase()}\u0000${moduleKey}`).digest("hex").slice(0, 8);
  const name = `${readable.slice(0, 54)}_${suffix}`;
  if (!identifier.test(name)) throw new Error("A response value table produced an invalid MySQL identifier.");
  return name;
}

export function collectMysqlResponseValueFields(
  schemes: Array<Record<string, unknown>>,
): MysqlResponseValueField[] {
  const fields = new Map<string, MysqlResponseValueField>();
  for (const scheme of schemes) {
    const schemeCode = String(scheme["code"] || "").trim().toUpperCase();
    if (!schemeCode) continue;
    const schemeVersion = Number(scheme["versionNumber"] || 1);
    const definitions = Array.isArray(scheme["fields"])
      ? scheme["fields"] as Array<Record<string, unknown>>
      : [];
    for (const field of definitions) {
      const fieldKey = String(field["key"] || "").trim();
      const flow = String(field["flow"] || "General Submission").trim() || "General Submission";
      const fieldType = String(field["type"] || "Text");
      if (!fieldKey) continue;
      const moduleKey = moduleKeyForFlow(flow);
      const columnName = responseValueColumnName(schemeCode, moduleKey, fieldKey, fieldType);
      const identity = `${schemeCode}\u0000${moduleKey}\u0000${fieldKey}\u0000${fieldType}\u0000${schemeVersion}`;
      fields.set(identity, {
        schemeCode,
        moduleKey,
        tableName: responseValueTableName(schemeCode, moduleKey),
        fieldKey,
        fieldType,
        schemeVersion,
        columnName,
        mysqlType: mysqlTypeForSchemeField(fieldType),
      });
    }
  }
  return Array.from(fields.values());
}

export function buildMysqlResponseValueInsert(input: {
  id: string;
  responseId?: string | null;
  batchId?: string | null;
  testCaseId?: string | null;
  schemeCode: string;
  schemeVersion: number;
  moduleId: string;
  mliId?: string | null;
  channelType: string;
  sourceName?: string | null;
  rowNumber?: number | null;
  status: string;
  validationRemarks?: string | null;
  values: Record<string, unknown>;
  fields: MysqlResponseValueField[];
  ignoreExisting?: boolean;
}): { sql: string; parameters: unknown[] } {
  const schemeCode = input.schemeCode.toUpperCase();
  const columns = [
    "id", "response_id", "batch_id", "test_case_id", "scheme_code", "scheme_version",
    "module_id", "mli_id", "channel_type", "source_name", "row_number", "status",
    "validation_remarks", "created_at", "updated_at",
  ];
  return {
    sql: `INSERT ${input.ignoreExisting ? "IGNORE " : ""}INTO \`scheme_response_values\` (${columns.map(quoteIdentifier).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    parameters: [
      input.id,
      input.responseId || null,
      input.batchId || null,
      input.testCaseId || null,
      schemeCode,
      input.schemeVersion,
      input.moduleId,
      input.mliId || null,
      input.channelType,
      input.sourceName || null,
      input.rowNumber ?? null,
      input.status,
      input.validationRemarks || null,
      toMysqlIndiaDateTime(new Date()),
      toMysqlIndiaDateTime(new Date()),
    ],
  };
}

export function buildMysqlResponseValueFieldsUpsert(input: {
  id: string;
  schemeCode: string;
  moduleId: string;
  schemeVersion: number;
  values: Record<string, unknown>;
  fields: MysqlResponseValueField[];
  ignoreExisting?: boolean;
}): { tableName: string; sql: string; parameters: unknown[] } {
  const schemeCode = input.schemeCode.toUpperCase();
  const moduleKey = moduleKeyForFlow(input.moduleId);
  const moduleFields = input.fields.filter((field) =>
    field.schemeCode === schemeCode && field.moduleKey === moduleKey &&
    field.schemeVersion === input.schemeVersion,
  );
  const tableName = responseValueTableName(schemeCode, moduleKey);
  const columns = ["id", ...moduleFields.map((field) => field.columnName)];
  const updates = moduleFields.map((field) => `\`${field.columnName}\` = VALUES(\`${field.columnName}\`)`);
  return {
    tableName,
    sql: `INSERT ${input.ignoreExisting ? "IGNORE " : ""}INTO \`${tableName}\` (${columns.map(quoteIdentifier).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})${input.ignoreExisting ? "" : ` ON DUPLICATE KEY UPDATE ${updates.length ? `${updates.join(", ")}, ` : ""}\`id\` = VALUES(\`id\`)`}`,
    parameters: [
      input.id,
      ...moduleFields.map((field) => {
        const value = normalizeMysqlTemporalFieldValue(input.values[field.fieldKey], field.mysqlType);
        if (value === undefined || value === null || value === "") return null;
        return typeof value === "object" ? JSON.stringify(value) : value;
      }),
    ],
  };
}

export function mysqlResponseValuesFieldTableSql(
  tableName: string,
  fields: MysqlResponseValueField[],
): string {
  if (!identifier.test(tableName)) throw new Error("A response value table produced an invalid MySQL identifier.");
  const columns = new Map<string, string>();
  for (const field of fields) {
    const priorType = columns.get(field.columnName);
    if (priorType && priorType !== field.mysqlType) {
      throw new Error(`The response field column ${field.columnName} maps to incompatible MySQL types.`);
    }
    columns.set(field.columnName, field.mysqlType);
  }
  return `CREATE TABLE IF NOT EXISTS \`${tableName}\` (
    id VARCHAR(191) NOT NULL PRIMARY KEY,
    ${Array.from(columns, ([name, type]) => `\`${name}\` ${type} NULL`).join(",\n    ") || "reserved_value TINYINT NULL"},
    CONSTRAINT \`fk_${tableName.slice(-18)}_stage\` FOREIGN KEY (id) REFERENCES scheme_response_values (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
}

export function responseValueColumnsForModule(
  schemeCode: string,
  moduleId: string,
  schemeVersion: number,
  scheme: Record<string, unknown>,
): Map<string, string> {
  const fields = collectMysqlResponseValueFields([{ ...scheme, versionNumber: schemeVersion }]);
  const moduleKey = moduleKeyForFlow(moduleId);
  return new Map(fields
    .filter((field) => field.schemeCode === schemeCode.toUpperCase() && field.moduleKey === moduleKey)
    .map((field) => [field.fieldKey, field.columnName]));
}

export function mysqlResponseValuesTableSql(): string {
  return `CREATE TABLE IF NOT EXISTS scheme_response_values (
    id VARCHAR(191) PRIMARY KEY,
    response_id VARCHAR(191) NULL,
    batch_id VARCHAR(64) NULL,
    test_case_id VARCHAR(36) NULL,
    scheme_code VARCHAR(100) NOT NULL,
    scheme_version INT NOT NULL,
    module_id VARCHAR(191) NOT NULL,
    mli_id VARCHAR(191) NULL,
    channel_type VARCHAR(32) NOT NULL,
    source_name VARCHAR(255) NULL,
    \`row_number\` INT NULL,
    status VARCHAR(32) NOT NULL,
    validation_remarks LONGTEXT NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    KEY idx_response_values_response (response_id),
    KEY idx_response_values_batch (batch_id, status),
    KEY idx_response_values_scope (scheme_code, module_id, status, created_at),
    KEY idx_response_values_created (created_at),
    KEY idx_response_values_mli (mli_id, module_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
}
