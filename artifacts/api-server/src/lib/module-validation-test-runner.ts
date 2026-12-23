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
      localFrontendRequest ||=
        process.env["NODE_ENV"] !== "production" &&
        originUrl.protocol === "https:" &&
        originUrl.hostname === process.env["REPLIT_DEV_DOMAIN"];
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

export function validateSavedModuleValidationTestCase(
  name: unknown,
  samplePayload: unknown,
  fieldMetadata: unknown,
): { name: string; samplePayload: Record<string, unknown> } {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) {
    throw new Error("Give this test case a name of 1 to 120 characters.");
  }
  if (!samplePayload || typeof samplePayload !== "object" || Array.isArray(samplePayload)) {
    throw new Error("Test case values must be an object.");
  }
  const payload = samplePayload as Record<string, unknown>;
  if (!Array.isArray(fieldMetadata) || !fieldMetadata.every((field) =>
    field !== null && typeof field === "object" && !Array.isArray(field) &&
    typeof (field as Record<string, unknown>)["key"] === "string" &&
    typeof (field as Record<string, unknown>)["label"] === "string",
  )) {
    throw new Error("Include the selected module’s field labels so test values can be checked for customer information.");
  }
  if (fieldMetadata.length > 1000) throw new Error("Too many module fields were included for a reusable test case.");
  if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 65536) {
    throw new Error("Test case values must be 64 KB or smaller.");
  }
  const prohibitedField = /customer|client.?id|applicant|borrower|beneficiary|person|(^|[^a-z])name([^a-z]|$)|address|email|phone|mobile|aadhaar|aadhar|pan.?number|account.?number|ifsc|gstin|birth.?date|date.?of.?birth|(^|[^a-z])dob([^a-z]|$)|passport|social.?security|national.?id/i;
  const fieldLabels = new Map((fieldMetadata as Array<Record<string, unknown>>).map((field) => [
    String(field["key"]),
    `${String(field["key"])} ${String(field["label"])} ${String(field["sourceColumn"] || "")}`,
  ]));
  const unknownFields = Object.keys(payload).filter((key) => !fieldLabels.has(key));
  if (unknownFields.length) throw new Error(`Test case values include fields outside the selected module: ${unknownFields.slice(0, 5).join(", ")}.`);
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const phone = /(?:\+?\d[\s().-]*){10,}/;
  const syntheticPrefix = /^(?:TEST|SAMPLE|SYNTHETIC)(?:[-_][A-Z0-9]+)*$/i;
  const syntheticVocabulary = new Set([
    "TEST", "SAMPLE", "SYNTHETIC", "CGPAN", "ID", "VALUE", "CODE", "REF",
    "KEY", "CASE", "INPUT", "EXAMPLE", "STATUS", "FIELD", "USER", "APPROVED",
    "REJECTED", "PENDING", "PASS", "FAIL", "YES", "NO",
  ]);
  const safeEnumValues = new Set([
    "active", "inactive", "approved", "rejected", "pending", "pass", "fail",
    "yes", "no", "true", "false", "open", "closed", "new", "existing",
    "male", "female", "other", "na", "n/a", "not_applicable",
  ]);
  const safeScalarString = (value: string, businessCodeField: boolean) => {
    const normalized = value.trim().toUpperCase();
    const syntheticTokens = normalized.split(/[-_]/);
    const markedSynthetic = syntheticPrefix.test(normalized) &&
      syntheticTokens.length > 1 &&
      syntheticTokens.every((token) =>
        syntheticVocabulary.has(token) || /^\d{1,8}$/.test(token),
      );
    const codeShapedBusinessValue = businessCodeField &&
      value.length <= 32 &&
      /^[A-Z][A-Z0-9._-]*$/i.test(value) &&
      (/[0-9._-]/.test(value) || value.length <= 5);
    return markedSynthetic ||
      codeShapedBusinessValue ||
      safeEnumValues.has(value.trim().toLowerCase()) ||
      /^\d{1,9}(?:\.\d{1,6})?$/.test(value) ||
      /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(value);
  };
  const inspect = (key: string, value: unknown): void => {
    const label = fieldLabels.get(key) || key;
    if (prohibitedField.test(key) || prohibitedField.test(label)) {
      throw new Error(`The field “${key}” may contain customer information and cannot be saved in a reusable test case.`);
    }
    if (/cgpan/i.test(key) && value !== undefined && value !== null && value !== "") {
      const text = String(value).trim();
      if (!/^TEST-CGPAN(?:-[A-Z0-9]+)*$/i.test(text)) {
        throw new Error("Use a clearly synthetic TEST-CGPAN value instead of a real CGPAN.");
      }
    }
    if (typeof value === "string") {
      if (/cgpan/i.test(value) && !/^TEST-CGPAN(?:-[A-Z0-9]+)*$/i.test(value.trim())) {
        throw new Error("Use a clearly synthetic TEST-CGPAN value instead of a real CGPAN.");
      }
      if (email.test(value) || phone.test(value)) {
        throw new Error("Reusable test cases cannot contain email addresses or phone numbers.");
      }
      if (/^\s*(?:CGPAN[-_ ]?)?[A-Z0-9]{10,20}\s*$/i.test(value) && !/^TEST-CGPAN(?:-[A-Z0-9]+)*$/i.test(value.trim())) {
        throw new Error("Use a clearly synthetic TEST-CGPAN value instead of a real CGPAN.");
      }
      const businessCodeField = /(scheme|product|category|status|type|code)/i.test(label);
      if (!safeScalarString(value, businessCodeField)) {
        throw new Error("Free-text sample values must be synthetic (start with TEST-, SAMPLE-, or SYNTHETIC-) or use a recognized test-safe status value.");
      }
    } else if (typeof value === "number") {
      if (!Number.isFinite(value) || Math.abs(value) >= 1_000_000_000) {
        throw new Error("Large numeric identifiers cannot be stored in reusable test cases.");
      }
    } else if (value !== null && typeof value !== "boolean") {
      throw new Error("Reusable test cases only support scalar field values.");
    }
  };
  for (const [key, value] of Object.entries(payload)) {
    inspect(key, value);
  }
  return { name: name.trim(), samplePayload: payload };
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
