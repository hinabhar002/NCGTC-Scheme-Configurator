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

const server = spawn(process.execPath, ["--enable-source-maps", "./dist/index.mjs"], {
  env,
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.kill(signal));
}

server.once("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
server.once("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
