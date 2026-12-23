import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiServerDir = path.join(rootDir, "artifacts", "api-server");
const require = createRequire(import.meta.url);
const dotenv = require(require.resolve("dotenv", { paths: [apiServerDir] }));
const backupScript = path.join(rootDir, "scripts", "mysql-backup.mjs");

function appDatabaseConfig() {
  const envPath = process.env["DOTENV_CONFIG_PATH"]
    ? path.resolve(process.env["DOTENV_CONFIG_PATH"])
    : path.join(rootDir, ".env");
  const fileValues = existsSync(envPath)
    ? dotenv.parse(readFileSync(envPath))
    : {};
  return {
    host: process.env["MYSQL_HOST"] || fileValues["MYSQL_HOST"],
    port: process.env["MYSQL_PORT"] || fileValues["MYSQL_PORT"] || "3306",
    database: process.env["MYSQL_DATABASE"] || fileValues["MYSQL_DATABASE"],
  };
}

function testConfig() {
  if (process.env["MYSQL_BACKUP_TEST_ALLOW_CREATE_DROP"] !== "1") {
    throw new Error(
      "Set MYSQL_BACKUP_TEST_ALLOW_CREATE_DROP=1 to confirm this test may create and drop its uniquely named disposable database.",
    );
  }

  const required = [
    "MYSQL_TEST_HOST",
    "MYSQL_TEST_USER",
    "MYSQL_TEST_PASSWORD",
  ];
  const missing = required.filter((name) => process.env[name] === undefined || process.env[name] === "");
  if (missing.length) {
    throw new Error(`Set dedicated test-server values: ${missing.join(", ")}.`);
  }

  const rawPort = process.env["MYSQL_TEST_PORT"] || "3306";
  const port = Number(rawPort);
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

function clientArgs(config, database) {
  return [
    "--host", config.host,
    "--port", String(config.port),
    "--user", config.user,
    "--default-character-set=utf8mb4",
    "--batch",
    "--skip-column-names",
    ...(database ? ["--database", database] : []),
  ];
}

function run(binary, args, config, { input = "", outputFd, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd: rootDir,
      env: { ...process.env, ...env, MYSQL_PWD: config.password },
      stdio: ["pipe", outputFd ?? "pipe", "pipe"],
      windowsHide: true,
    });
    const stdout = [];
    const stderr = [];
    if (!outputFd) child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.once("error", reject);
    child.once("close", (code, signal) => {
      const errorText = Buffer.concat(stderr).toString("utf8").trim();
      if (code !== 0) {
        reject(new Error(`${binary} exited with ${signal || `code ${code}`}.${errorText ? `\n${errorText}` : ""}`));
        return;
      }
      resolve(Buffer.concat(stdout).toString("utf8").trim());
    });
    child.stdin.end(input);
  });
}

function quoteIdentifier(identifier) {
  if (!/^[A-Za-z0-9_]+$/.test(identifier)) {
    throw new Error("Refusing to use an unexpected disposable database name.");
  }
  return `\`${identifier}\``;
}

function schemaAndRowsSql() {
  return `
CREATE TABLE scheme_master (
  scheme_code VARCHAR(100) PRIMARY KEY,
  scheme_id VARCHAR(191) NOT NULL,
  name VARCHAR(255) NOT NULL,
  status VARCHAR(32) NOT NULL,
  current_version INT NOT NULL DEFAULT 1,
  data JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE scheme_field_master (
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
  UNIQUE KEY uq_scheme_field_key (scheme_code, field_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE mli_master (
  mli_id VARCHAR(191) PRIMARY KEY,
  mli_code VARCHAR(32) NOT NULL,
  bank_name VARCHAR(255) NOT NULL,
  bank_sector VARCHAR(100) NOT NULL,
  status VARCHAR(32) NOT NULL,
  users JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE scheme_mli_access (
  scheme_code VARCHAR(100) NOT NULL,
  mli_id VARCHAR(191) NOT NULL,
  PRIMARY KEY (scheme_code, mli_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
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
  validation_messages JSON NOT NULL,
  status VARCHAR(32) NOT NULL,
  submitted_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE scheme_response_values (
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
  updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE scheme_response_values_test_scheme_test_module (
  id VARCHAR(191) PRIMARY KEY,
  applicant LONGTEXT NULL,
  amount DECIMAL(30,8) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE scheme_response_value_field_registry (
  scheme_code VARCHAR(100) NOT NULL,
  module_key VARCHAR(100) NOT NULL,
  field_key VARCHAR(191) NOT NULL,
  field_type VARCHAR(64) NOT NULL,
  table_name VARCHAR(64) NOT NULL,
  scheme_version INT NOT NULL,
  column_name VARCHAR(64) NOT NULL,
  mysql_type VARCHAR(64) NOT NULL,
  active BOOLEAN NOT NULL,
  PRIMARY KEY (scheme_code, module_key, field_key, field_type, scheme_version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO scheme_master
  (scheme_code, scheme_id, name, status, current_version, data)
VALUES
  ('TEST-SCHEME', 'test-scheme-id', 'Restore Test Scheme', 'published', 3,
   '{"code":"TEST-SCHEME","name":"Restore Test Scheme","fields":[{"id":"amount","key":"amount","label":"Amount"}]}');
INSERT INTO scheme_field_master
  (scheme_code, field_id, field_key, label, field_type, requirement, description,
   validation, custom_validation, flow, master_key, rules, display_order)
VALUES
  ('TEST-SCHEME', 'amount', 'amount', 'Requested amount', 'number', 'required',
   'Requested funding amount', 'positive number', '', 'application', NULL,
   '{"minimum":1}', 1);
INSERT INTO mli_master
  (mli_id, mli_code, bank_name, bank_sector, status, users)
VALUES
  ('test-mli-id', 'TEST-MLI', 'Restore Test Bank', 'public', 'active',
   '[{"name":"Test Operator","email":"operator@example.invalid"}]');
INSERT INTO scheme_mli_access (scheme_code, mli_id)
VALUES ('TEST-SCHEME', 'test-mli-id');
INSERT INTO scheme_responses
  (id, cgpan, scheme_code, scheme_version, module_id, mli_id, channel_type,
   source_name, \`row_number\`, validation_messages, status, submitted_at, created_at)
VALUES
  ('response-restore-test', 'CGPAN-RESTORE-TEST', 'TEST-SCHEME', 3,
   'test-module-id', 'test-mli-id', 'portal', NULL, NULL,
   '[{"field":"amount","message":"Validated"}]', 'submitted',
   '2026-06-15 10:30:00.000', '2026-06-15 10:30:00.000');
INSERT INTO scheme_response_values
  (id, response_id, scheme_code, scheme_version, module_id, mli_id, channel_type,
   status, created_at, updated_at)
VALUES
  ('response-restore-test', 'response-restore-test', 'TEST-SCHEME', 3,
   'test-module-id', 'test-mli-id', 'portal', 'passed',
   '2026-06-15 10:30:00.000', '2026-06-15 10:30:00.000');
INSERT INTO scheme_response_values_test_scheme_test_module (id, applicant, amount)
VALUES ('response-restore-test', 'Example Applicant', 125000);
`;
}

async function assertRestoredRows(config, database) {
  const counts = await run(
    "mysql",
    [...clientArgs(config, database), "--execute",
      "SELECT (SELECT COUNT(*) FROM scheme_master), (SELECT COUNT(*) FROM scheme_field_master), (SELECT COUNT(*) FROM mli_master), (SELECT COUNT(*) FROM scheme_mli_access), (SELECT COUNT(*) FROM scheme_responses), (SELECT COUNT(*) FROM scheme_response_values);"],
    config,
  );
  if (counts !== "1\t1\t1\t1\t1\t1") {
    throw new Error(`Expected one restored row in each required table; received "${counts}".`);
  }

  const scheme = await run(
    "mysql",
    [...clientArgs(config, database), "--execute",
      "SELECT CONCAT(scheme_code, '|', scheme_id, '|', name, '|', status, '|', current_version, '|', JSON_UNQUOTE(JSON_EXTRACT(data, '$.fields[0].key'))) FROM scheme_master;"],
    config,
  );
  if (scheme !== "TEST-SCHEME|test-scheme-id|Restore Test Scheme|published|3|amount") {
    throw new Error(`The restored scheme did not match the saved definition: "${scheme}".`);
  }

  const field = await run(
    "mysql",
    [...clientArgs(config, database), "--execute",
      "SELECT CONCAT(scheme_code, '|', field_id, '|', field_key, '|', label, '|', requirement, '|', JSON_UNQUOTE(JSON_EXTRACT(rules, '$.minimum'))) FROM scheme_field_master;"],
    config,
  );
  if (field !== "TEST-SCHEME|amount|amount|Requested amount|required|1") {
    throw new Error(`The restored scheme field did not match: "${field}".`);
  }

  const mli = await run(
    "mysql",
    [...clientArgs(config, database), "--execute",
      "SELECT CONCAT(mli_id, '|', mli_code, '|', bank_name, '|', status, '|', JSON_UNQUOTE(JSON_EXTRACT(users, '$[0].name'))) FROM mli_master;"],
    config,
  );
  if (mli !== "test-mli-id|TEST-MLI|Restore Test Bank|active|Test Operator") {
    throw new Error(`The restored MLI did not match: "${mli}".`);
  }

  const assignment = await run(
    "mysql",
    [...clientArgs(config, database), "--execute",
      "SELECT CONCAT(scheme_code, '|', mli_id) FROM scheme_mli_access;"],
    config,
  );
  if (assignment !== "TEST-SCHEME|test-mli-id") {
    throw new Error(`The restored scheme assignment did not match: "${assignment}".`);
  }

  const response = await run(
    "mysql",
    [...clientArgs(config, database), "--execute",
      "SELECT CONCAT(r.id, '|', r.cgpan, '|', r.scheme_code, '|', r.scheme_version, '|', r.module_id, '|', r.mli_id, '|', r.status, '|', typed_values.applicant, '|', typed_values.amount, '|', JSON_UNQUOTE(JSON_EXTRACT(r.validation_messages, '$[0].message'))) FROM scheme_responses r INNER JOIN scheme_response_values v ON v.response_id = r.id INNER JOIN scheme_response_values_test_scheme_test_module typed_values ON typed_values.id = v.id;"],
    config,
  );
  if (response !== "response-restore-test|CGPAN-RESTORE-TEST|TEST-SCHEME|3|test-module-id|test-mli-id|submitted|Example Applicant|125000|Validated") {
    throw new Error(`The restored saved response did not match: "${response}".`);
  }
}

async function main() {
  const config = testConfig();
  const database = `ncgtc_backup_it_${process.pid}_${randomBytes(5).toString("hex")}`;
  const safeDatabase = quoteIdentifier(database);
  const appConfig = appDatabaseConfig();
  if (appConfig.database && database.toLowerCase() === appConfig.database.toLowerCase()) {
    throw new Error("Refusing to test against the configured application database.");
  }

  const tempDir = mkdtempSync(path.join(os.tmpdir(), "mysql-backup-restore-test-"));
  const emptyEnvPath = path.join(tempDir, "empty.env");
  writeFileSync(emptyEnvPath, "", { mode: 0o600 });
  const childEnv = {
    ...process.env,
    DOTENV_CONFIG_PATH: emptyEnvPath,
    MYSQL_HOST: config.host,
    MYSQL_PORT: String(config.port),
    MYSQL_DATABASE: database,
    MYSQL_USER: config.user,
    MYSQL_PASSWORD: config.password,
  };
  let databaseCreated = false;
  let backupFile;
  try {
    const existing = await run(
      "mysql",
      [...clientArgs(config), "--execute",
        `SELECT COUNT(*) FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = '${database}';`],
      config,
    );
    if (existing !== "0") {
      throw new Error(`Refusing to use existing database "${database}".`);
    }

    await run("mysql", [...clientArgs(config), "--execute",
      `CREATE DATABASE ${safeDatabase} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`], config);
    databaseCreated = true;
    await run("mysql", [...clientArgs(config, database)], config, { input: schemaAndRowsSql() });

    const backupResult = await run(process.execPath, [backupScript, "backup"], config, { env: childEnv });
    const backupMatch = /^Backup saved: (.+)$/m.exec(backupResult);
    if (!backupMatch) throw new Error(`Backup command did not report its output file:\n${backupResult}`);
    backupFile = path.resolve(rootDir, backupMatch[1]);
    const backupDir = path.resolve(rootDir, "backups", "mysql") + path.sep;
    if (!backupFile.startsWith(backupDir) || !backupFile.toLowerCase().endsWith(".sql")) {
      throw new Error("Backup command reported an unexpected output location.");
    }

    await run("mysql", [...clientArgs(config), "--execute", `DROP DATABASE ${safeDatabase};`], config);
    databaseCreated = false;
    await run("mysql", [...clientArgs(config), "--execute",
      `CREATE DATABASE ${safeDatabase} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`], config);
    databaseCreated = true;

    const restore = spawn(process.execPath, [backupScript, "restore", "--", backupFile], {
      cwd: rootDir,
      env: childEnv,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const restoreStdout = [];
    const restoreStderr = [];
    restore.stdout.on("data", (chunk) => restoreStdout.push(chunk));
    restore.stderr.on("data", (chunk) => restoreStderr.push(chunk));
    const restoreExit = new Promise((resolve, reject) => {
      restore.once("error", reject);
      restore.once("close", (code, signal) => resolve({ code, signal }));
    });
    restore.stdin.end(`${database}\n`);
    const result = await restoreExit;
    const restoreError = Buffer.concat(restoreStderr).toString("utf8").trim();
    if (result.code !== 0) {
      throw new Error(`Restore command exited with ${result.signal || `code ${result.code}`}.${restoreError ? `\n${restoreError}` : ""}`);
    }

    await assertRestoredRows(config, database);
    console.info("MySQL backup/restore integration test passed: schemes, fields, MLIs, assignments, and saved responses survived a database reset.");
  } finally {
    if (databaseCreated) {
      try {
        await run("mysql", [...clientArgs(config), "--execute", `DROP DATABASE ${safeDatabase};`], config);
      } catch (error) {
        console.error(`Could not remove disposable database "${database}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (backupFile) rmSync(backupFile, { force: true });
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "MySQL backup/restore integration test failed.");
  process.exitCode = 1;
});
