import app from "./app";
import { logger } from "./lib/logger";
import { processDueSchedules } from "./routes/report-schedules";
import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { closeMysqlStore, initializeMysqlStore } from "./lib/mysql-store";
import { initializeReplitAuthStore } from "./lib/replit-auth";

loadEnv({ path: process.env["DOTENV_CONFIG_PATH"] || resolve(process.cwd(), "../../.env") });

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

if (process.env["DATA_STORE"] === "mysql") {
  await initializeMysqlStore();
  logger.info("Local MySQL schema and connection are ready");
}

if (process.env["DATA_STORE"] !== "mysql" && process.env["REPL_ID"] && process.env["DATABASE_URL"]) {
  try {
    await initializeReplitAuthStore();
    logger.info("Replit Auth session storage is ready");
  } catch (error) {
    logger.error({ err: error }, "Replit Auth session storage is unavailable; staff sign-in will fail closed");
  }
}

// The Replit preview proxy must reach the server, so only a computer-local MySQL run is limited to loopback.
const host = process.env["DATA_STORE"] === "mysql" && !process.env["REPLIT_PREVIEW_MYSQL"] ? "127.0.0.1" : undefined;

const onListen = (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
};

if (host) app.listen(port, host, onListen);
else app.listen(port, onListen);

const workerInterval = setInterval(() => {
  processDueSchedules().catch((error) => {
    logger.error({ err: error }, "Scheduled report worker failed");
  });
}, 60_000);

processDueSchedules().catch((error) => {
  logger.error({ err: error }, "Initial scheduled report worker run failed");
});

process.on("SIGTERM", () => {
  clearInterval(workerInterval);
  void closeMysqlStore();
});
process.on("SIGINT", () => {
  clearInterval(workerInterval);
  void closeMysqlStore();
});
