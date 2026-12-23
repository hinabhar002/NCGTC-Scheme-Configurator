import type { PoolConnection, RowDataPacket } from "mysql2/promise";

export function moduleValidationTestUnavailableReason(
  dataStore: string | undefined,
  origin: string | undefined,
): string | null {
  let localFrontendRequest = false;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      localFrontendRequest =
        originUrl.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(originUrl.hostname.toLowerCase());
    } catch {
      localFrontendRequest = false;
    }
  }
  if (!localFrontendRequest) {
    return "Module validation tests can only be requested from the local configurator.";
  }
  if (dataStore !== "mysql") {
    return "Module validation tests are available in local MySQL mode only.";
  }
  return null;
}

export function moduleValidationUnsavedSchemeWarning(schemeExists: boolean): string | undefined {
  return schemeExists
    ? undefined
    : "This scheme code is not saved yet. Checks against scheme_master will not see this draft.";
}

export async function executeReadOnlyModuleValidationTestQuery(
  connection: PoolConnection,
  querySql: string,
  parameters: string[],
): Promise<boolean> {
  let transactionStarted = false;
  try {
    await connection.query("START TRANSACTION READ ONLY");
    transactionStarted = true;
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT EXISTS (${querySql}) AS validation_blocks`,
      parameters,
    );
    const blocked = Number(rows[0]?.["validation_blocks"]) === 1;
    await connection.rollback();
    transactionStarted = false;
    return blocked;
  } finally {
    if (transactionStarted) await connection.rollback();
  }
}
