// Private MySQL server for the Replit preview only. Windows local and the published app never use it.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const dataRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.data/preview-mysql");
const dataDir = path.join(dataRoot, "data");
const passwordFile = path.join(dataRoot, "app-password");
const pidFile = path.join(dataRoot, "mysqld.pid");
const socket = "/tmp/ncgtc-preview-mysql.sock";
const port = "33306";
const database = "ncgtc_preview";
const user = "ncgtc_app";

function runningPid() {
  try {
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("mysqld") ? pid : null;
  } catch {
    return null;
  }
}

async function stopPrevious() {
  const pid = runningPid();
  if (!pid) return;
  process.kill(pid, "SIGTERM");
  for (let attempt = 0; attempt < 120 && runningPid() === pid; attempt += 1) await delay(250);
  if (runningPid() === pid) throw new Error("The previous preview MySQL server did not stop.");
}

function initializeDataDir() {
  if (existsSync(dataDir)) return;
  // Initialize beside the target so an interrupted first run is never mistaken for a usable database.
  const staging = `${dataDir}.initializing`;
  rmSync(staging, { recursive: true, force: true });
  const result = spawnSync("mysqld", ["--no-defaults", "--initialize-insecure", `--datadir=${staging}`], {
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Error("Could not create the preview MySQL data directory.");
  renameSync(staging, dataDir);
}

function runAsRoot(sql) {
  return spawnSync("mysql", ["--no-defaults", `--socket=${socket}`, "--user=root"], {
    input: sql,
    encoding: "utf8",
  });
}

/** Starts the server and returns it with the connection settings the API needs. */
export async function startPreviewMysql() {
  mkdirSync(dataRoot, { recursive: true });
  await stopPrevious();
  initializeDataDir();
  for (const stale of [socket, `${socket}.lock`, pidFile]) rmSync(stale, { force: true });

  const server = spawn("mysqld", [
    "--no-defaults",
    `--datadir=${dataDir}`,
    `--socket=${socket}`,
    `--pid-file=${pidFile}`,
    `--port=${port}`,
    "--bind-address=127.0.0.1",
    "--mysqlx=OFF",
    "--skip-log-bin",
    "--performance-schema=OFF",
    "--innodb-buffer-pool-size=64M",
    `--log-error=${path.join(dataRoot, "error.log")}`,
  ], { stdio: "inherit" });
  let failure = null;
  server.once("error", (error) => { failure = error; });
  server.once("exit", (code) => { failure = new Error(`mysqld exited with code ${code}.`); });

  for (let attempt = 0; runAsRoot("SELECT 1").status !== 0; attempt += 1) {
    if (failure || attempt >= 240) {
      server.kill("SIGTERM");
      throw new Error(`The preview MySQL server did not start. See .data/preview-mysql/error.log. ${failure?.message ?? ""}`);
    }
    await delay(250);
  }

  if (!existsSync(passwordFile)) writeFileSync(passwordFile, randomBytes(24).toString("hex"), { mode: 0o600 });
  const password = readFileSync(passwordFile, "utf8").trim();
  const setup = runAsRoot(`
    CREATE DATABASE IF NOT EXISTS ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    CREATE USER IF NOT EXISTS '${user}'@'127.0.0.1' IDENTIFIED WITH mysql_native_password BY '${password}';
    ALTER USER '${user}'@'127.0.0.1' IDENTIFIED WITH mysql_native_password BY '${password}';
    GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES,
      CREATE ROUTINE, ALTER ROUTINE, EXECUTE ON ${database}.* TO '${user}'@'127.0.0.1';
  `);
  if (setup.status !== 0) {
    server.kill("SIGTERM");
    throw new Error(`Could not set up the preview database: ${setup.stderr}`);
  }

  return {
    server,
    env: {
      DATA_STORE: "mysql",
      REPLIT_PREVIEW_MYSQL: "1",
      MYSQL_HOST: "127.0.0.1",
      MYSQL_PORT: port,
      MYSQL_DATABASE: database,
      MYSQL_USER: user,
      MYSQL_PASSWORD: password,
    },
  };
}
