import { createHash } from "node:crypto";
import { normalizeMysqlTemporalFieldValue } from "./mysql-temporal-values.ts";

export interface MysqlSchemeDataTable {
  name: string;
  workflow: string;
  columns: Array<{
    name: string;
    mysqlType: string;
    primaryKey: boolean;
    autoIncrement: boolean;
  }>;
}

export interface MysqlSchemeDataField {
  key?: unknown;
  flow?: unknown;
  sourceTable?: unknown;
  sourceColumn?: unknown;
}

export interface MysqlLegacyInsert {
  tableName: string;
  sql: string;
  parameters: Array<string | number | boolean | bigint | Date | null>;
}

const identifierPattern = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function assertIdentifier(value: string, context: string): string {
  if (!identifierPattern.test(value)) {
    throw new Error(`${context} must be a MySQL identifier containing only letters, numbers, and underscores.`);
  }
  return value;
}

function assertMysqlType(value: string, context: string): string {
  const type = value.trim();
  const integerType = /^(?:tinyint|smallint|mediumint|int|integer|bigint)(?:\s+unsigned)?$/i;
  const simpleType = /^(?:date|datetime|text|mediumtext|longtext)$/i;
  const sizedText = /^(?:varchar|char)\((\d{1,5})\)$/i;
  const decimal = /^(?:decimal|numeric)\((\d{1,2}),(\d{1,2})\)$/i;
  if (integerType.test(type) || simpleType.test(type)) return type;
  const textMatch = type.match(sizedText);
  if (textMatch && Number(textMatch[1]) > 0 && Number(textMatch[1]) <= 65535) return type;
  const decimalMatch = type.match(decimal);
  if (decimalMatch) {
    const precision = Number(decimalMatch[1]);
    const scale = Number(decimalMatch[2]);
    if (precision >= 1 && precision <= 65 && scale <= 30 && scale <= precision) return type;
  }
  throw new Error(`${context} has an unsupported MySQL type.`);
}

export function parseMysqlSchemeDataTable(value: unknown): MysqlSchemeDataTable {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("A scheme data-table definition must be an object.");
  }
  const candidate = value as Record<string, unknown>;
  const name = assertIdentifier(String(candidate["name"] || ""), "Scheme data-table name");
  const workflow = String(candidate["workflow"] || "").trim();
  if (!workflow) throw new Error(`Scheme data table ${name} requires a workflow.`);
  if (!Array.isArray(candidate["columns"]) || candidate["columns"].length === 0) {
    throw new Error(`Scheme data table ${name} requires at least one column.`);
  }
  const columns = candidate["columns"].map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`Scheme data table ${name} contains an invalid column.`);
    }
    const column = item as Record<string, unknown>;
    const columnName = assertIdentifier(String(column["name"] || ""), `Column name in ${name}`);
    const mysqlType = assertMysqlType(String(column["mysqlType"] || ""), `${name}.${columnName}`);
    const primaryKey = column["primaryKey"] === true;
    const autoIncrement = column["autoIncrement"] === true;
    if (autoIncrement && !primaryKey) {
      throw new Error(`${name}.${columnName} cannot auto-increment unless it is a primary key.`);
    }
    return { name: columnName, mysqlType, primaryKey, autoIncrement };
  });
  if (new Set(columns.map((column) => column.name.toLowerCase())).size !== columns.length) {
    throw new Error(`Scheme data table ${name} contains duplicate column names.`);
  }
  if (columns.filter((column) => column.primaryKey).length > 1) {
    throw new Error(`Scheme data table ${name} uses a composite primary key, which is not supported.`);
  }
  if (columns.filter((column) => column.autoIncrement).length > 1) {
    throw new Error(`Scheme data table ${name} can have only one auto-increment column.`);
  }
  return { name, workflow, columns };
}

export function physicalMysqlTableName(schemeCode: string, logicalName: string, schemeId?: string): string {
  const tableName = assertIdentifier(logicalName, "Scheme data-table name");
  const code = schemeCode.trim().toUpperCase();
  if (!code || code.length > 100) throw new Error("Scheme code is required for physical table naming.");
  if (code === "ECLGS") return tableName;

  const readableCode = code.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 16) || "scheme";
  const uniqueCode = createHash("sha256").update(`${code}:${schemeId || code}`).digest("hex").slice(0, 8);
  const suffix = `_${readableCode}_${uniqueCode}`;
  return `${tableName.slice(0, 64 - suffix.length)}${suffix}`;
}

export function createMysqlSchemeDataTableSql(schemeCode: string, value: unknown, schemeId?: string): string {
  const table = parseMysqlSchemeDataTable(value);
  const physicalName = physicalMysqlTableName(schemeCode, table.name, schemeId);
  const primaryKey = table.columns.find((column) => column.primaryKey);
  const columnDefinitions = table.columns.map((column) => {
    const type = assertMysqlType(column.mysqlType, `${table.name}.${column.name}`);
    const nullability = column.primaryKey ? "NOT NULL" : "NULL";
    const autoIncrement = column.autoIncrement ? " AUTO_INCREMENT" : "";
    return `\`${column.name}\` ${type} ${nullability}${autoIncrement}`;
  });
  if (primaryKey) columnDefinitions.push(`PRIMARY KEY (\`${primaryKey.name}\`)`);
  return `CREATE TABLE IF NOT EXISTS \`${physicalName}\` (\n  ${columnDefinitions.join(",\n  ")}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
}

function normalizedFlow(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function schemeDataTableForModule(
  tables: MysqlSchemeDataTable[],
  moduleId: string,
): MysqlSchemeDataTable | undefined {
  const moduleToken = normalizedFlow(moduleId).replace(/^schemeworkflow/, "");
  if (!moduleToken) return undefined;
  const matches = tables.filter((table) => {
    const workflowToken = normalizedFlow(table.workflow);
    return moduleToken === workflowToken || moduleToken.endsWith(workflowToken) || workflowToken.endsWith(moduleToken);
  });
  if (matches.length > 1) {
    throw new Error(`More than one physical response table is mapped to module ${moduleId}.`);
  }
  return matches[0];
}

export function buildMysqlLegacyInsert(
  schemeCode: string,
  schemeId: string | undefined,
  tableValue: unknown,
  moduleId: string,
  fields: MysqlSchemeDataField[],
  values: Record<string, unknown>,
): MysqlLegacyInsert {
  const table = parseMysqlSchemeDataTable(tableValue);
  const workflowToken = normalizedFlow(table.workflow);
  const moduleToken = normalizedFlow(moduleId).replace(/^schemeworkflow/, "");
  if (!moduleToken) throw new Error("A module ID is required to write a legacy response.");
  if (!(moduleToken === workflowToken || moduleToken.endsWith(workflowToken) || workflowToken.endsWith(moduleToken))) {
    throw new Error(`Physical response table ${table.name} is not mapped to module ${moduleId}.`);
  }
  const physicalName = physicalMysqlTableName(schemeCode, table.name, schemeId);
  const mappedFields = fields.filter((field) =>
    String(field["sourceTable"] || "").toLowerCase() === table.name.toLowerCase() &&
    normalizedFlow(String(field["flow"] || "")) === workflowToken &&
    String(field["key"] || "") &&
    String(field["sourceColumn"] || ""),
  );
  const columns: string[] = [];
  const parameters: MysqlLegacyInsert["parameters"] = [];
  for (const column of table.columns) {
    if (column.autoIncrement) continue;
    const match = mappedFields.find((field) =>
      String(field["sourceColumn"] || "").toLowerCase() === column.name.toLowerCase(),
    );
    if (!match) continue;
    const key = String(match["key"]);
    if (!(key in values)) continue;
    columns.push(`\`${column.name}\``);
    const value = normalizeMysqlTemporalFieldValue(values[key], column.mysqlType);
    if (value === "" || value === undefined || value === null) {
      parameters.push(null);
    } else if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      typeof value === "bigint" ||
      value instanceof Date
    ) {
      parameters.push(value);
    } else {
      throw new Error(`Field ${key} has a value that cannot be written to a legacy MySQL table.`);
    }
  }
  const sql = columns.length
    ? `INSERT INTO \`${physicalName}\` (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
    : `INSERT INTO \`${physicalName}\` () VALUES ()`;
  return { tableName: physicalName, sql, parameters };
}
