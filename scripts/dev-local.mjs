import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const packageManager = windows ? "pnpm.cmd" : "pnpm";
const apiPort = process.env.API_PORT ?? "8080";
const webPort = process.env.WEB_PORT ?? "21476";
const apiBaseUrl = process.env.VITE_API_BASE_URL ?? `http://127.0.0.1:${apiPort}/api`;
const localEnvFile = path.join(rootDir, ".env");

const services = [
  {
    name: "api",
    args: ["--filter", "@workspace/api-server", "run", "dev"],
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: apiPort,
      DATA_STORE: "mysql",
      DOTENV_CONFIG_PATH: localEnvFile,
      REPORT_EMAIL_DRY_RUN: process.env.REPORT_EMAIL_DRY_RUN ?? "true",
    },
  },
  {
    name: "web",
    args: ["--filter", "@workspace/ncgtc-scheme-configurator", "run", "dev"],
    env: {
      ...process.env,
      PORT: webPort,
      BASE_PATH: "/",
      VITE_API_BASE_URL: apiBaseUrl,
      VITE_DATA_STORE: "mysql",
    },
  },
];

console.info(`Starting NCGTC locally: web http://localhost:${webPort}, API ${apiBaseUrl}`);
console.info("Scheme, field, MLI, assignment, and response data use the configured local MySQL database.");
console.info("Helpdesk attachments and unrelated API Collection contract edits remain local/in-memory.");

const children = services.map((service) => {
  const child = spawn(packageManager, service.args, {
    cwd: rootDir,
    env: service.env,
    stdio: "inherit",
    shell: windows,
  });
  return { ...service, child };
});

let stopping = false;
function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const { child } of children) {
    if (child.exitCode !== null) continue;
    if (windows && child.pid) {
      const result = spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      if ((result.error || result.status !== 0) && !child.killed) child.kill("SIGTERM");
    } else if (!child.killed) {
      child.kill("SIGTERM");
    }
  }
  setTimeout(() => {
    for (const { child } of children) {
      if (child.exitCode === null && !child.killed) child.kill("SIGKILL");
    }
  }, 3000).unref();
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

for (const { name, child } of children) {
  child.once("error", (error) => {
    console.error(`Unable to start ${name}:`, error);
    stop(1);
  });
  child.once("exit", (code, signal) => {
    if (!stopping) {
      console.error(`${name} exited (${signal ?? code ?? "unknown"}); stopping the other service.`);
      stop(code ?? 1);
    }
  });
}
