import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";
import type { PoolConnection } from "mysql2/promise";
import type { SchemeSubmissionRecord } from "./memory-store";
import {
  customValidationIssues,
  generateValidationProcedures,
  validationFieldsForModule,
  validationProcedureHasBranch,
  validationProcedureForSubmission,
} from "./scheme-validation-procedure";

export interface SchemeRegistrySnapshot {
  schemes: Array<Record<string, unknown>>;
  mlis: Array<Record<string, unknown>>;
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
  const [cgpanIndex] = await db.query<RowDataPacket[]>(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scheme_responses' AND INDEX_NAME = 'uq_scheme_response_cgpan'`,
  );
  if (cgpanIndex.length === 0) {
    await db.query("ALTER TABLE scheme_responses ADD UNIQUE KEY uq_scheme_response_cgpan (cgpan)");
  }
  await db.query("SELECT 1");
  const [schemeRows] = await db.query<RowDataPacket[]>("SELECT data FROM scheme_master");
  const schemes = schemeRows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
  await replaceValidationProcedures(generateValidationProcedures(schemes));
}

function parseJson<T>(value: unknown): T {
  if (typeof value === "string") return JSON.parse(value) as T;
  return value as T;
}

export async function readSchemeRegistry(): Promise<SchemeRegistrySnapshot | null> {
  const db = getPool();
  const [rows] = await db.query<RowDataPacket[]>("SELECT data FROM scheme_master ORDER BY scheme_code");
  if (rows.length === 0) return null;
  const schemes = rows.map((row) => parseJson<Record<string, unknown>>(row["data"]));
  const [mliRows] = await db.query<RowDataPacket[]>("SELECT mli_id, mli_code, bank_name, bank_sector, status, users FROM mli_master ORDER BY bank_name");
  const mlis = mliRows.map((row) => ({
    id: row["mli_id"],
    mliCode: row["mli_code"],
    bankName: row["bank_name"],
    bankSector: row["bank_sector"],
    status: row["status"],
    users: parseJson<unknown[]>(row["users"]),
  }));
  return { schemes, mlis };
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
  const plannedProcedures = generateValidationProcedures(snapshot.schemes);
  const connection = await db.getConnection();
  let schemesChanged = false;
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.query<RowDataPacket[]>(
      "SELECT scheme_code, current_version, data FROM scheme_master",
    );
    const existing = new Map(existingRows.map((row) => [
      String(row["scheme_code"]),
      { version: Number(row["current_version"]), data: parseJson<Record<string, unknown>>(row["data"]) },
    ]));
    const codes = snapshot.schemes.map((scheme) => String(scheme["code"] || "").toUpperCase());
    if (codes.some((code) => !code)) throw new Error("Every scheme requires a code before it can be saved.");
    if (new Set(codes).size !== codes.length) throw new Error("Scheme codes must be unique.");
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
      const assigned = Array.isArray(scheme["mlis"]) ? scheme["mlis"] as Array<Record<string, unknown>> : [];
      for (const assignedMli of assigned) {
        const mliId = String(assignedMli["id"] || "");
        if (mliId && mlis.has(mliId)) {
          await connection.execute("INSERT INTO scheme_mli_access (scheme_code, mli_id) VALUES (?, ?)", [code, mliId]);
        }
      }
    }

    await connection.query("DELETE FROM mli_master");
    for (const mli of snapshot.mlis) {
      await connection.execute(
        "INSERT INTO mli_master (mli_id, mli_code, bank_name, bank_sector, status, users) VALUES (?, ?, ?, ?, ?, ?)",
        [
          String(mli["id"] || ""), String(mli["mliCode"] || ""), String(mli["bankName"] || ""),
          String(mli["bankSector"] || ""), String(mli["status"] || "inactive"),
          JSON.stringify(Array.isArray(mli["users"]) ? mli["users"] : []),
        ],
      );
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
      const allowed = master && Array.isArray(master["values"])
        ? (master["values"] as Array<Record<string, unknown>>).filter((item) => item["active"]).some((item) =>
            [asText(item["code"]).toLowerCase(), asText(item["label"]).toLowerCase()].includes(text.toLowerCase()))
        : true;
      if (!allowed) issues.push(message(`${label} must match an active value in ${String(master?.["label"] || "the selected master")}.`));
    }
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
  const validationMessages = validateResponse(scheme, record.moduleId, record.values);
  if (validationMessages.length) throw new Error(validationMessages.join(" "));
  const procedure = validationProcedureForSubmission(record.moduleId, scheme);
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
        JSON.stringify(record.values),
      ]);
    }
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
  }
  const createdAt = new Date();
  await connection.execute(
    `INSERT INTO scheme_responses
      (id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type, source_name, row_number, payload, validation_messages, status, submitted_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id, cgpan, record.schemeCode.toUpperCase(), Number(schemeRow["current_version"]), record.moduleId,
      record.mliId, record.channelType, record.sourceName, record.rowNumber, JSON.stringify(record.values),
      JSON.stringify(record.validationMessages), record.status, record.submittedAt, createdAt,
    ],
  );
  return { ...record, cgpan, createdAt };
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
    `SELECT id, cgpan, scheme_code, module_id, mli_id, channel_type, source_name, row_number, payload, validation_messages, status, submitted_at, created_at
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
    submittedAt: new Date(row["submitted_at"]),
    createdAt: new Date(row["created_at"]),
  }));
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

