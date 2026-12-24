import type { PoolConnection, RowDataPacket } from "mysql2/promise";

const INDIA_OFFSET_MINUTES = 330;
const INDIA_OFFSET_MS = INDIA_OFFSET_MINUTES * 60_000;
const identifier = /^[a-z][a-z0-9_]{0,63}$/;

const SYSTEM_TIMESTAMP_COLUMNS: Array<{ table: string; column: string }> = [
  { table: "scheme_master", column: "updated_at" },
  { table: "scheme_versions", column: "created_at" },
  { table: "scheme_audit_history", column: "created_at" },
  { table: "shared_master_data", column: "updated_at" },
  { table: "mli_master", column: "updated_at" },
  { table: "scheme_responses", column: "approval_decided_at" },
  { table: "scheme_responses", column: "submitted_at" },
  { table: "scheme_responses", column: "created_at" },
  { table: "scheme_submission_batches", column: "created_at" },
  { table: "scheme_submission_batches", column: "validated_at" },
  { table: "scheme_submission_batches", column: "committed_at" },
  { table: "scheme_submission_batches", column: "cancelled_at" },
  { table: "scheme_module_validation_test_cases", column: "created_at" },
  { table: "scheme_module_validation_test_cases", column: "updated_at" },
  { table: "scheme_response_values", column: "created_at" },
  { table: "scheme_response_values", column: "updated_at" },
  { table: "scheme_response_value_field_registry", column: "updated_at" },
  { table: "mli_user", column: "created_at" },
  { table: "mli_user", column: "updated_at" },
  { table: "module_response_table_registry", column: "updated_at" },
  { table: "scheme_module_field_columns", column: "updated_at" },
  { table: "master_table_registry", column: "updated_at" },
];

export function toMysqlIndiaDateTime(value: Date): string {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error("A valid timestamp is required for MySQL storage.");
  }
  return new Date(value.getTime() + INDIA_OFFSET_MS)
    .toISOString()
    .slice(0, 23)
    .replace("T", " ");
}

export function fromMysqlIndiaDateTime(value: unknown): Date {
  let parsed: Date;
  if (value instanceof Date) {
    parsed = new Date(value.getTime());
  } else if (typeof value === "string" && value.trim()) {
    const text = value.trim();
    const withUtcMarker = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)
      ? text
      : `${text.replace(" ", "T")}Z`;
    parsed = new Date(withUtcMarker);
  } else {
    throw new Error("A valid MySQL India-time timestamp is required.");
  }
  if (Number.isNaN(parsed.getTime())) throw new Error("A valid MySQL India-time timestamp is required.");
  return new Date(parsed.getTime() - INDIA_OFFSET_MS);
}

function migrationColumnKey(table: string, column: string): string {
  return `${table}.${column}`;
}

function timestampToDatetimeDefinition(row: RowDataPacket): string {
  const precision = Number(row["DATETIME_PRECISION"] || 0);
  const type = precision > 0 ? `DATETIME(${precision})` : "DATETIME";
  const nullable = String(row["IS_NULLABLE"] || "NO") === "YES";
  const defaultValue = row["COLUMN_DEFAULT"] == null ? null : String(row["COLUMN_DEFAULT"]);
  const extra = String(row["EXTRA"] || "");

  let definition = `${type} ${nullable ? "NULL" : "NOT NULL"}`;
  if (defaultValue !== null) {
    if (!/^CURRENT_TIMESTAMP(?:\(\d+\))?$/i.test(defaultValue)) {
      throw new Error(`Cannot safely migrate the default for timestamp column ${String(row["TABLE_NAME"])}.${String(row["COLUMN_NAME"])}`);
    }
    definition += ` DEFAULT ${defaultValue.toUpperCase()}`;
  } else if (nullable) {
    definition += " DEFAULT NULL";
  }
  if (/ON UPDATE CURRENT_TIMESTAMP(?:\(\d+\))?/i.test(extra)) {
    definition += ` ON UPDATE CURRENT_TIMESTAMP${precision > 0 ? `(${precision})` : ""}`;
  }
  return definition;
}

export async function migrateMysqlSystemTimestamps(
  connection: PoolConnection,
  dynamicModuleTables: string[],
  dynamicMasterTables: string[],
): Promise<void> {
  await connection.query("SET SESSION time_zone = '+05:30'");
  await connection.query(`
    CREATE TABLE IF NOT EXISTS ncgtc_app_timestamp_migrations (
      migration_key VARCHAR(191) NOT NULL PRIMARY KEY,
      status VARCHAR(16) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  const [lockRows] = await connection.query<RowDataPacket[]>(
    "SELECT GET_LOCK('ncgtc_app_timestamp_migration', 30) AS acquired",
  );
  if (Number(lockRows[0]?.["acquired"]) !== 1) {
    throw new Error("Could not obtain the lock for the MySQL India-time migration.");
  }

  const columns = new Map(SYSTEM_TIMESTAMP_COLUMNS.map((item) => [
    migrationColumnKey(item.table, item.column),
    item,
  ]));
  for (const table of dynamicModuleTables) {
    if (!identifier.test(table)) throw new Error("A module response table has an invalid name.");
    for (const column of ["approval_decided_at", "submitted_at", "created_at"]) {
      columns.set(migrationColumnKey(table, column), { table, column });
    }
  }
  for (const table of dynamicMasterTables) {
    if (!identifier.test(table)) throw new Error("A physical master table has an invalid name.");
    columns.set(migrationColumnKey(table, "updated_at"), { table, column: "updated_at" });
  }

  try {
    for (const [migrationKey, target] of columns) {
      const [stepRows] = await connection.execute<RowDataPacket[]>(
        "SELECT status FROM ncgtc_app_timestamp_migrations WHERE migration_key = ? LIMIT 1",
        [migrationKey],
      );
      const stepStatus = String(stepRows[0]?.["status"] || "");
      if (stepStatus === "complete") continue;

      const [columnRows] = await connection.execute<RowDataPacket[]>(
        `SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, DATETIME_PRECISION, IS_NULLABLE, COLUMN_DEFAULT, EXTRA
           FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
          LIMIT 1`,
        [target.table, target.column],
      );
      const columnRow = columnRows[0];
      if (!columnRow) continue;

      const dataType = String(columnRow["DATA_TYPE"] || "").toLowerCase();
      if (dataType === "timestamp") {
        await connection.execute(
          `INSERT INTO ncgtc_app_timestamp_migrations (migration_key, status)
           VALUES (?, 'converting')
           ON DUPLICATE KEY UPDATE status = 'converting'`,
          [migrationKey],
        );
        await connection.query(
          `ALTER TABLE \`${target.table}\`
           MODIFY COLUMN \`${target.column}\` ${timestampToDatetimeDefinition(columnRow)}`,
        );
        await connection.execute(
          "UPDATE ncgtc_app_timestamp_migrations SET status = 'complete' WHERE migration_key = ?",
          [migrationKey],
        );
        continue;
      }

      if (dataType !== "datetime") {
        throw new Error(`Unexpected type ${dataType} for system timestamp ${migrationKey}.`);
      }
      if (stepStatus === "converting") {
        await connection.execute(
          "UPDATE ncgtc_app_timestamp_migrations SET status = 'complete' WHERE migration_key = ?",
          [migrationKey],
        );
        continue;
      }

      await connection.beginTransaction();
      try {
        await connection.execute(
          `INSERT INTO ncgtc_app_timestamp_migrations (migration_key, status)
           VALUES (?, 'running')
           ON DUPLICATE KEY UPDATE status = 'running'`,
          [migrationKey],
        );
        await connection.query(
          `UPDATE \`${target.table}\`
              SET \`${target.column}\` = DATE_ADD(\`${target.column}\`, INTERVAL 330 MINUTE)
            WHERE \`${target.column}\` IS NOT NULL`,
        );
        await connection.execute(
          "UPDATE ncgtc_app_timestamp_migrations SET status = 'complete' WHERE migration_key = ?",
          [migrationKey],
        );
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      }
    }
  } finally {
    await connection.query("SELECT RELEASE_LOCK('ncgtc_app_timestamp_migration')");
  }
}
