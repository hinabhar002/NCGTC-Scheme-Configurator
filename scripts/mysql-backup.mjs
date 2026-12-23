import { existsSync, mkdirSync, openSync, closeSync, renameSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline/promises";
import process from "node:process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiServerDir = path.join(rootDir, "artifacts", "api-server");
const require = createRequire(import.meta.url);
const dotenv = require(require.resolve("dotenv", { paths: [apiServerDir] }));
const envPath = process.env["DOTENV_CONFIG_PATH"] || path.join(rootDir, ".env");
dotenv.config({ path: envPath, quiet: true });

const commandArgs = process.argv.slice(2);
if (commandArgs[1] === "--") commandArgs.splice(1, 1);
const operation = commandArgs[0];
const requiredTables = [
  "scheme_master",
  "scheme_field_master",
  "mli_master",
  "scheme_mli_access",
  "scheme_responses",
  "scheme_response_values",
  "scheme_response_value_field_registry",
];

function usage() {
  console.info("Usage:");
  console.info("  pnpm db:backup");
  console.info("  pnpm db:restore -- <backup.sql>");
}

function mysqlConfig() {
  const host = process.env["MYSQL_HOST"];
  const database = process.env["MYSQL_DATABASE"];
  const user = process.env["MYSQL_USER"];
  const password = process.env["MYSQL_PASSWORD"];
  const rawPort = process.env["MYSQL_PORT"] || "3306";
  const port = Number(rawPort);
  if (!host || !database || !user || password === undefined) {
    throw new Error(`MySQL backup requires MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER, and MYSQL_PASSWORD in ${envPath}.`);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("MYSQL_PORT must be a valid TCP port.");
  }
  return { host, database, user, password, port };
}

function clientArgs(config) {
  return [
    "--host", config.host,
    "--port", String(config.port),
    "--user", config.user,
    "--default-character-set=utf8mb4",
  ];
}

function safeStderr(stderr, password) {
  const text = stderr.toString("utf8").trim();
  if (!text) return "";
  return (password ? text.replaceAll(password, "[redacted]") : text).slice(-4000);
}

async function validateBackupTables(filePath) {
  const foundTables = new Set();
  const lines = createInterface({
    input: createReadStream(filePath),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    const match = /^CREATE TABLE(?: IF NOT EXISTS)?\s+`?([A-Za-z0-9_]+)`?/i.exec(line);
    if (match) foundTables.add(match[1].toLowerCase());
  }
  const missing = requiredTables.filter((table) => !foundTables.has(table));
  if (missing.length) {
    throw new Error(`SQL dump is missing required local data tables: ${missing.join(", ")}.`);
  }
}

async function runClient(binary, args, config, { inputPath, outputFd } = {}) {
  const child = spawn(binary, args, {
    env: { ...process.env, MYSQL_PWD: config.password },
    stdio: [inputPath ? "pipe" : "ignore", outputFd ?? "ignore", "pipe"],
    windowsHide: true,
  });
  const stderrChunks = [];
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk));
  const exit = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  const input = inputPath
    ? pipeline(createReadStream(inputPath), child.stdin)
    : Promise.resolve();

  let result;
  try {
    [result] = await Promise.all([exit, input]);
  } catch (error) {
    child.kill();
    throw error;
  }
  if (result.code !== 0) {
    const detail = safeStderr(Buffer.concat(stderrChunks), config.password);
    throw new Error(`${binary} exited with ${result.signal || `code ${result.code}`}.${detail ? `\n${detail}` : ""}`);
  }
}

function timestamp() {
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

async function backup(config) {
  const backupDir = path.join(rootDir, "backups", "mysql");
  mkdirSync(backupDir, { recursive: true });
  const finalPath = path.join(backupDir, `${config.database}-${timestamp()}.sql`);
  const partialPath = `${finalPath}.partial`;
  const outputFd = openSync(partialPath, "wx", 0o600);
  try {
    await runClient(
      "mysqldump",
      [
        ...clientArgs(config),
        "--single-transaction",
        "--routines",
        "--events",
        "--triggers",
        "--hex-blob",
        "--no-tablespaces",
        config.database,
      ],
      config,
      { outputFd },
    );
    await validateBackupTables(partialPath);
    closeSync(outputFd);
    renameSync(partialPath, finalPath);
    console.info(`Backup saved: ${path.relative(rootDir, finalPath)}`);
  } catch (error) {
    try { closeSync(outputFd); } catch {}
    rmSync(partialPath, { force: true });
    throw error;
  }
}

async function confirmRestore(database) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(
      `This replaces matching tables in "${database}". Type the database name to continue: `,
    );
    return answer === database;
  } finally {
    prompt.close();
  }
}

async function restore(config, inputFile) {
  if (!inputFile) throw new Error("Choose a backup file to restore.");
  const backupPath = path.resolve(process.cwd(), inputFile);
  if (!existsSync(backupPath) || !statSync(backupPath).isFile()) {
    throw new Error(`Backup file not found: ${inputFile}`);
  }
  if (!backupPath.toLowerCase().endsWith(".sql")) {
    throw new Error("The restore file must have a .sql extension.");
  }
  await validateBackupTables(backupPath);
  if (!await confirmRestore(config.database)) {
    throw new Error("Restore cancelled; the database was not changed.");
  }
  await runClient(
    "mysql",
    [...clientArgs(config), config.database],
    config,
    { inputPath: backupPath },
  );
  console.info(`Restore completed for database "${config.database}".`);
}

try {
  if (operation === "--help" || operation === "help") {
    usage();
  } else if (operation === "backup") {
    await backup(mysqlConfig());
  } else if (operation === "restore") {
    await restore(mysqlConfig(), commandArgs[1]);
  } else {
    usage();
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "MySQL backup operation failed.");
  process.exitCode = 1;
}
