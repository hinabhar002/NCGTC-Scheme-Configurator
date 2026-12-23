import { spawn } from "node:child_process";
import process from "node:process";

const env = {
  ...process.env,
  NODE_ENV: process.env.NODE_ENV ?? "development",
};

function runBuild() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["./build.mjs"], {
      env,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`API build failed (${signal ?? code ?? "unknown"})`));
    });
  });
}

try {
  await runBuild();
} catch (error) {
  console.error(error);
  process.exit(1);
}

// The Replit preview gets its own MySQL server so validation rules can be checked and saved there.
let previewMysql;
if (env.REPL_ID && env.NODE_ENV !== "production" && !env.DATA_STORE) {
  const { startPreviewMysql } = await import("../../scripts/replit-preview-mysql.mjs");
  previewMysql = await startPreviewMysql();
  Object.assign(env, previewMysql.env);
}

const server = spawn(process.execPath, ["--enable-source-maps", "./dist/index.mjs"], {
  env,
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.kill(signal);
    previewMysql?.server.kill("SIGTERM");
  });
}

server.once("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
server.once("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
  previewMysql?.server.kill("SIGTERM");
});
