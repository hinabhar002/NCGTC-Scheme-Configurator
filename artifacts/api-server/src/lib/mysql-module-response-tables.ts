import { createHash } from "node:crypto";
import { normalizeMysqlTemporalFieldValue } from "./mysql-temporal-values.ts";
import { toMysqlIndiaDateTime } from "./mysql-system-timestamps.ts";

const identifier = /^[a-z][a-z0-9_]{0,63}$/;

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function stableSuffix(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 8);
}

export function moduleKeyForFlow(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normalized.includes("newcg") || normalized.includes("newguarantee")) return "newcg";
  if (normalized.includes("npa") && normalized.includes("standard")) return "npa_standardization";
  if (normalized.includes("npa")) return "npa";
  if (normalized.includes("claim")) return "claim";
  if (normalized.includes("recovery") || normalized.includes("refund")) return "recovery_refund";
  if (normalized.includes("disbursement")) return "disbursement";
  const fallback = slug(value) || "general";
  return fallback.slice(0, 46);
}

export function moduleResponseTableName(flowOrModuleId: string): string {
  const key = moduleKeyForFlow(flowOrModuleId.replace(/^scheme-workflow-/, "").replace(/-/g, " "));
  const table = `${key.slice(0, 54)}_response`;
  if (!identifier.test(table)) throw new Error("Module response table name is not a valid MySQL identifier.");
  return table;
}

export function mysqlTypeForSchemeField(fieldType: string): string {
  switch (fieldType.trim().toLowerCase()) {
    case "number":
    case "decimal":
    case "currency":
      return "DECIMAL(30,8)";
    case "percentage":
      return "DECIMAL(12,6)";
    case "boolean":
      return "TINYINT(1)";
    case "date":
      return "DATE";
    case "datetime":
      return "DATETIME(3)";
    case "text":
    case "long text":
    case "alphanumeric":
    case "email":
    case "phone":
    case "list":
    case "file":
    default:
      return "LONGTEXT";
  }
}

export function moduleFieldColumnName(schemeCode: string, fieldKey: string, fieldType: string): string {
  const type = mysqlTypeForSchemeField(fieldType);
  const readable = `f_${slug(schemeCode)}_${slug(fieldKey)}` || "f_field";
  const suffix = stableSuffix(`${schemeCode.toUpperCase()}\u0000${fieldKey}\u0000${type}`);
  return `${readable.slice(0, 55)}_${suffix}`;
}

export interface MysqlModuleResponseField {
  schemeCode: string;
  moduleKey: string;
  flow: string;
  tableName: string;
  fieldKey: string;
  fieldType: string;
  columnName: string;
  mysqlType: string;
}

export function collectMysqlModuleResponseFields(
  schemes: Array<Record<string, unknown>>,
): MysqlModuleResponseField[] {
  const output: MysqlModuleResponseField[] = [];
  for (const scheme of schemes) {
    const schemeCode = String(scheme["code"] || "").trim().toUpperCase();
    if (!schemeCode) continue;
    const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
    for (const field of fields) {
      const fieldKey = String(field["key"] || "").trim();
      const flow = String(field["flow"] || "General Submission").trim() || "General Submission";
      const fieldType = String(field["type"] || "Text");
      if (!fieldKey) continue;
      const moduleKey = moduleKeyForFlow(flow);
      output.push({
        schemeCode,
        moduleKey,
        flow,
        tableName: moduleResponseTableName(flow),
        fieldKey,
        fieldType,
        columnName: moduleFieldColumnName(schemeCode, fieldKey, fieldType),
        mysqlType: mysqlTypeForSchemeField(fieldType),
      });
    }
  }
  return output;
}

export function createMysqlModuleResponseTableSql(tableName: string, fields: MysqlModuleResponseField[]): string {
  if (!identifier.test(tableName)) throw new Error("Module response table name is not a valid MySQL identifier.");
  const columns = new Map<string, string>();
  for (const field of fields) {
    if (!identifier.test(field.columnName)) throw new Error("Module response field name is not a valid MySQL identifier.");
    const existing = columns.get(field.columnName);
    if (existing && existing !== field.mysqlType) throw new Error(`Module field column ${field.columnName} has incompatible types.`);
    columns.set(field.columnName, field.mysqlType);
  }
  const definitions = [
    "`response_id` VARCHAR(191) NOT NULL",
    "`scheme_code` VARCHAR(100) NOT NULL",
    "`scheme_version` INT NOT NULL",
    "`module_id` VARCHAR(191) NOT NULL",
    "`mli_id` VARCHAR(191) NULL",
    "`cgpan` VARCHAR(191) NULL",
    "`channel_type` VARCHAR(32) NOT NULL",
    "`source_name` VARCHAR(255) NULL",
    "`row_number` INT NULL",
    "`validation_messages` JSON NOT NULL",
    "`status` VARCHAR(32) NOT NULL",
    "`approval_decision` VARCHAR(16) NULL",
    "`approval_decided_at` DATETIME(3) NULL",
    "`approval_decided_by` VARCHAR(120) NULL",
    "`submitted_at` DATETIME(3) NOT NULL",
    "`created_at` DATETIME(3) NOT NULL",
    ...Array.from(columns, ([name, type]) => `\`${name}\` ${type} NULL`),
    "PRIMARY KEY (`response_id`)",
    "KEY `idx_module_response_scheme` (`scheme_code`, `submitted_at`)",
    "KEY `idx_module_response_cgpan` (`cgpan`)",
    "KEY `idx_module_response_mli` (`mli_id`(128), `submitted_at`)",
  ];
  return `CREATE TABLE IF NOT EXISTS \`${tableName}\` (${definitions.join(", ")}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
}

export interface MysqlModuleResponseRecord {
  id: string;
  schemeCode: string;
  schemeVersion: number;
  moduleId: string;
  mliId: string | null;
  cgpan: string | null;
  channelType: string;
  sourceName?: string | null;
  rowNumber?: number | null;
  values: Record<string, unknown>;
  validationMessages: string[];
  status: string;
  approvalDecision?: string | null;
  approvalDecidedAt?: Date | string | null;
  approvalDecidedBy?: string | null;
  submittedAt: string | Date;
  createdAt: Date;
}

export function buildMysqlModuleResponseInsert(
  record: MysqlModuleResponseRecord,
  fields: MysqlModuleResponseField[],
  ignoreExisting = false,
): { tableName: string; sql: string; parameters: Array<string | number | boolean | Date | null> } {
  const moduleKey = moduleKeyForFlow(record.moduleId);
  const moduleFields = fields.filter((field) => field.schemeCode === record.schemeCode.toUpperCase() && field.moduleKey === moduleKey);
  if (!moduleFields.length) throw new Error(`No shared response-table fields are configured for module ${record.moduleId}.`);
  const tableName = moduleFields[0]!.tableName;
  if (moduleFields.some((field) => field.tableName !== tableName)) {
    throw new Error(`Module ${record.moduleId} maps to inconsistent shared response tables.`);
  }
  const columns = [
    "response_id", "scheme_code", "scheme_version", "module_id", "mli_id", "cgpan",
    "channel_type", "source_name", "row_number", "validation_messages", "status",
    "approval_decision", "approval_decided_at", "approval_decided_by", "submitted_at", "created_at",
    ...moduleFields.map((field) => field.columnName),
  ];
  const values: Array<string | number | boolean | Date | null> = [
    record.id,
    record.schemeCode.toUpperCase(),
    record.schemeVersion,
    record.moduleId,
    record.mliId,
    record.cgpan,
    record.channelType,
    record.sourceName || null,
    record.rowNumber ?? null,
    JSON.stringify(record.validationMessages),
    record.status,
    record.approvalDecision || null,
    record.approvalDecidedAt ? toMysqlIndiaDateTime(record.approvalDecidedAt instanceof Date ? record.approvalDecidedAt : new Date(record.approvalDecidedAt)) : null,
    record.approvalDecidedBy || null,
    toMysqlIndiaDateTime(record.submittedAt instanceof Date ? record.submittedAt : new Date(record.submittedAt)),
    toMysqlIndiaDateTime(record.createdAt),
  ];
  for (const field of moduleFields) {
    const value = normalizeMysqlTemporalFieldValue(record.values[field.fieldKey], field.mysqlType);
    if (value === undefined || value === null || value === "") {
      values.push(null);
    } else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value instanceof Date) {
      values.push(value);
    } else {
      values.push(JSON.stringify(value));
    }
  }
  return {
    tableName,
    sql: `INSERT ${ignoreExisting ? "IGNORE " : ""}INTO \`${tableName}\` (${columns.map((column) => `\`${column}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    parameters: values,
  };
}
