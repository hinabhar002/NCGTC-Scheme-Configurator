import { logger } from "./lib/logger";
import { validatePublishedContracts } from "./lib/scheme-api";

const errors = validatePublishedContracts();

if (errors.length > 0) {
  logger.error({ errors }, "Published scheme contract validation failed");
  process.exit(1);
}

logger.info("Published scheme contract validation passed");