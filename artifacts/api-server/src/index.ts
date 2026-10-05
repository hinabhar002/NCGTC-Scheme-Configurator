import app from "./app";
import { logger } from "./lib/logger";
import { processDueSchedules } from "./routes/report-schedules";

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

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

const workerInterval = setInterval(() => {
  processDueSchedules().catch((error) => {
    logger.error({ err: error }, "Scheduled report worker failed");
  });
}, 60_000);

processDueSchedules().catch((error) => {
  logger.error({ err: error }, "Initial scheduled report worker run failed");
});

process.on("SIGTERM", () => clearInterval(workerInterval));
process.on("SIGINT", () => clearInterval(workerInterval));
