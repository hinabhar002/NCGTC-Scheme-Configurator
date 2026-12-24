import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  generateValidationProcedures,
  moduleIdPatterns,
  moduleValidationTestStatement,
  rewriteLegacyPayloadQuery,
} from "../artifacts/api-server/src/lib/scheme-validation-procedure.ts";
import { generateNewCgBatchProcedure } from "../artifacts/api-server/src/lib/newcg-batch-validation.ts";
import {
  previewModuleValidationBranch,
  prepareModuleValidationTestQuery,
  validateModuleValidationQuery,
} from "../artifacts/api-server/src/lib/module-validation-query.ts";
import {
  executeReadOnlyModuleValidationTestQuery,
  moduleValidationTestUnavailableReason,
  moduleValidationUnsavedSchemeWarning,
  validateSavedModuleValidationTestCase,
} from "../artifacts/api-server/src/lib/module-validation-test-runner.ts";
import {
  responseValueColumnName,
  responseValueTableName,
} from "../artifacts/api-server/src/lib/mysql-response-values.ts";
import { moduleKeyForFlow } from "../artifacts/api-server/src/lib/mysql-module-response-tables.ts";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiServerDir = path.join(rootDir, "artifacts", "api-server");
const require = createRequire(import.meta.url);
const mysql = require(require.resolve("mysql2/promise", { paths: [apiServerDir] }));

const scheme = {
  code: "ECLGS",
  id: "eclgs-original",
  fields: [
    { key: "cgpan", label: "CGPAN", type: "Text", flow: "New CG" },
    { key: "claim_cgpan", label: "Claim CGPAN", type: "Text", flow: "Claim" },
    { key: "claim_approval", label: "NCGTC approval status", type: "Text", flow: "Claim" },
    { key: "recovery_cgpan", label: "Recovery CGPAN", type: "Text", flow: "Recovery" },
    { key: "recovery_amount", label: "Recovery amount", type: "Currency", flow: "Recovery" },
  ],
  moduleValidations: [
    {
      id: "recovery-approved-claim",
      moduleId: "scheme-workflow-recovery",
      name: "Recovery requires an approved claim",
      failureMessage: "An NCGTC-approved claim for this CGPAN is required before recovery.",
      conditions: [
        {
          id: "recovery-amount-positive",
          kind: "currentField",
          fieldKey: "recovery_amount",
          operator: "greaterThan",
          value: "0",
        },
        {
          id: "same-cgpan-approved-claim",
          kind: "priorApproval",
          sourceModuleId: "scheme-workflow-claim",
          currentMatchFieldKey: "recovery_cgpan",
        },
      ],
    },
  ],
};

const procedures = generateValidationProcedures([scheme]);
assert.ok(
  moduleIdPatterns("New CG Application").includes("workflow-new-cg-application"),
  "generated API module IDs must resolve to their validation workflow branch",
);
const copiedNewCgProcedure = generateValidationProcedures([{
  code: "ECLGS 6.0",
  fields: [{ key: "sanctionAmount", type: "Currency", flow: "New CG Application" }],
}]).find((item) => item.name === "sp_validate_newcg");
const generatedApiModuleIdHex = Buffer.from("workflow-new-cg-application", "utf8").toString("hex");
assert.ok(
  copiedNewCgProcedure?.sql.includes(`CONVERT(0x${generatedApiModuleIdHex} USING utf8mb4)`),
  "the copied ECLGS 6.0 procedure must include the generated New CG API module branch",
);
const batchProcedure = generateNewCgBatchProcedure([
  {
    code: "ECLGS 6.0",
    fields: [{ key: "cgpan", type: "Text", flow: "New CG Application" }],
  },
]);
assert.match(
  batchProcedure.sql,
  /IN p_batch_id VARBINARY\(64\),\s+IN p_scheme_code VARBINARY\(100\),\s+IN p_module_id VARBINARY\(191\)/,
  "batch procedure identifiers must not inherit a conflicting database collation",
);
assert.match(
  batchProcedure.sql,
  /DECLARE v_row_id VARBINARY\(191\)/,
  "the batch cursor row ID must not inherit a conflicting database collation",
);
const recoveryCgpanColumn = responseValueColumnName("ECLGS", moduleKeyForFlow("Recovery"), "recovery_cgpan", "Text");
const recoveryAmountColumn = responseValueColumnName("ECLGS", moduleKeyForFlow("Recovery"), "recovery_amount", "Currency");
const claimCgpanColumn = responseValueColumnName("ECLGS", moduleKeyForFlow("Claim"), "claim_cgpan", "Text");
const recoveryValueTable = responseValueTableName("ECLGS", moduleKeyForFlow("Recovery"));
const claimValueTable = responseValueTableName("ECLGS", moduleKeyForFlow("Claim"));
const recoveryProcedure = procedures.find((item) => item.name.startsWith("sp_validate_recovery_"));
assert.ok(recoveryProcedure, "a dedicated recovery procedure should be generated");
assert.ok(recoveryProcedure.sql.includes("scheme_responses prior_response"), "cross-module rules should read earlier responses");
assert.ok(recoveryProcedure.sql.includes("prior_response.module_id IN"), "cross-module lookups must be scoped to the selected source module");
assert.ok(recoveryProcedure.sql.includes("prior_response.approval_decision = 'approved'"), "claim approval must use the NCGTC decision column");
assert.ok(recoveryProcedure.sql.includes(`prior_fields.\`${claimCgpanColumn}\` = current_response.\`${recoveryCgpanColumn}\``), "approved claims must match typed values from both staged and prior responses");
assert.ok(recoveryProcedure.sql.includes("current_response.id = p_stage_id"), "module rules must validate the staged table row");
assert.match(
  recoveryProcedure.sql,
  /IN p_scheme_code VARBINARY\(100\), IN p_module_id VARBINARY\(191\), IN p_stage_id VARBINARY\(191\)/,
  "validation procedure identifiers must not inherit a conflicting database collation",
);
assert.ok(recoveryProcedure.sql.includes("DECIMAL(30,8)"), "numeric comparisons should use numeric casts");
const failureMessageHex = Buffer.from("An NCGTC-approved claim for this CGPAN is required before recovery.", "utf8").toString("hex");
assert.ok(recoveryProcedure.sql.includes(`CONVERT(0x${failureMessageHex} USING utf8mb4)`), "the configured failure message should be safely encoded in the generated procedure");
assert.ok(!recoveryProcedure.sql.includes("claim_approval"), "an MLI-provided approval field must not satisfy the decision rule");
assert.ok(procedures.some((item) => item.name === "sp_validate_newcg"), "New CG should retain its module procedure");

assert.throws(
  () => generateValidationProcedures([{
    ...scheme,
    moduleValidations: [{
      ...scheme.moduleValidations[0],
      conditions: [{
        id: "unsafe",
        kind: "currentField",
        fieldKey: "recovery_amount",
        operator: "rawSql",
        value: "1; DROP TABLE scheme_responses",
      }],
    }],
  }]),
  /unsupported comparison/,
  "arbitrary SQL must not be accepted as a validation operator",
);
assert.throws(
  () => generateValidationProcedures([{
    ...scheme,
    moduleValidations: [{
      ...scheme.moduleValidations[0],
      conditions: [{
        id: "missing-field",
        kind: "currentField",
        fieldKey: "not-a-recovery-field",
        operator: "equals",
        value: "x",
      }],
    }],
  }]),
  /outside its target module/,
  "validation rules must not reference fields outside their target module",
);

const querySchema = {
  scheme_responses: ["id", "scheme_code", "module_id", "cgpan", "approval_decision", "status"],
  scheme_response_values: [
    "id", "response_id", "batch_id", "test_case_id", "scheme_code", "scheme_version", "module_id", "status",
  ],
  [recoveryValueTable]: ["id", recoveryCgpanColumn, recoveryAmountColumn, "validation_date"],
  [claimValueTable]: ["id", claimCgpanColumn],
};
const queryScheme = {
  ...scheme,
  moduleValidations: [{
    id: "no-duplicate-cgpan",
    moduleId: "scheme-workflow-recovery",
    name: "Prevent duplicate recovery entries",
    failureMessage: "A recovery entry already exists for this CGPAN.",
    conditions: [],
    queryText: `SELECT 1
      FROM scheme_responses r
      WHERE r.scheme_code = p_scheme_code
        AND r.module_id = 'scheme-workflow-recovery'
        AND r.cgpan = JSON_UNQUOTE(JSON_EXTRACT(p_payload, '$.recovery_cgpan'))`,
  }],
};
const queryProcedure = generateValidationProcedures([queryScheme], querySchema)
  .find((item) => item.name.startsWith("sp_validate_recovery_"));
assert.ok(queryProcedure?.sql.includes("IF EXISTS (SELECT 1 FROM `scheme_responses`"), "read-only queries should compile into module-specific procedure branches");
assert.ok(queryProcedure?.sql.includes("`p_scheme_code`"), "procedure parameters should remain available to custom validation queries");
assert.ok(queryProcedure?.sql.includes(`\`current_response\`.\`${recoveryCgpanColumn}\``), "current response values should come from individual typed columns");
assert.ok(!queryProcedure?.sql.includes("p_payload"), "compiled MySQL validation procedures must not receive a payload parameter");
const legacyQuotedPayloadRules = [
  {
    id: "sanction-amount",
    moduleId: "scheme-workflow-new-cg-application",
    name: "Sanction amt",
    failureMessage: "Sanction amount must be greater than zero.",
    conditions: [],
    queryText: "SELECT 1 FROM `scheme_master` AS `sm` WHERE `sm`.`scheme_code` = `p_scheme_code` AND CAST(JSON_UNQUOTE(JSON_EXTRACT(`p_payload`, '$.egs_application_detail__trm_amount_sanctioned')) AS DECIMAL(30, 8)) <= 0",
  },
  {
    id: "sanction-date",
    moduleId: "scheme-workflow-new-cg-application",
    name: "Sanction Date",
    failureMessage: "Sanction date is outside the allowed range.",
    conditions: [],
    queryText: "SELECT 1 FROM `scheme_master` AS `sm` WHERE `sm`.`scheme_code` = `p_scheme_code` AND (CAST(JSON_UNQUOTE(JSON_EXTRACT(`p_payload`, '$.egs_application_detail__trm_amount_sanctioned_dt')) AS DATE) <= '2020-01-01' OR CAST(JSON_UNQUOTE(JSON_EXTRACT(`p_payload`, '$.egs_application_detail__trm_amount_sanctioned_dt')) AS DATE) > CURRENT_DATE)",
  },
];
const legacyQuotedPayloadScheme = {
  code: "ECLGS 6.0",
  fields: [
    { key: "egs_application_detail__trm_amount_sanctioned", label: "Sanction amount", type: "Currency", flow: "New CG Application" },
    { key: "egs_application_detail__trm_amount_sanctioned_dt", label: "Sanction date", type: "Date", flow: "New CG Application" },
  ],
  moduleValidations: legacyQuotedPayloadRules,
};
const legacyQuotedPayloadTable = responseValueTableName("ECLGS 6.0", "newcg");
const sanctionAmountColumn = responseValueColumnName(
  "ECLGS 6.0",
  "newcg",
  "egs_application_detail__trm_amount_sanctioned",
  "Currency",
);
const sanctionDateColumn = responseValueColumnName(
  "ECLGS 6.0",
  "newcg",
  "egs_application_detail__trm_amount_sanctioned_dt",
  "Date",
);
const legacyQuotedPayloadProcedures = generateValidationProcedures([legacyQuotedPayloadScheme], {
  scheme_master: ["scheme_code"],
  [legacyQuotedPayloadTable]: ["id", sanctionAmountColumn, sanctionDateColumn],
});
assert.equal(legacyQuotedPayloadProcedures.length, 1, "legacy quoted-payload rules should compile into the selected module procedure");
assert.ok(
  legacyQuotedPayloadProcedures[0].sql.includes(`INNER JOIN \`${legacyQuotedPayloadTable}\` AS \`current_response\` ON \`current_response\`.\`id\` = \`p_stage_id\``),
  "legacy quoted-payload rules should join the new typed-value row by its stage ID",
);
assert.ok(
  legacyQuotedPayloadProcedures[0].sql.includes(`\`current_response\`.\`${sanctionAmountColumn}\``) &&
    legacyQuotedPayloadProcedures[0].sql.includes(`\`current_response\`.\`${sanctionDateColumn}\``),
  "legacy quoted-payload field paths should resolve to their typed columns",
);
assert.ok(!legacyQuotedPayloadProcedures[0].sql.includes("p_payload"), "compiled legacy rules must no longer depend on payload variables");
assert.match(
  legacyQuotedPayloadProcedures[0].sql,
  /IN p_scheme_code VARBINARY\(100\)/,
  "legacy saved validation queries must receive a collation-safe scheme-code parameter",
);
assert.equal(
  rewriteLegacyPayloadQuery(
    legacyQuotedPayloadRules[0].queryText,
    legacyQuotedPayloadScheme.fields,
    "ECLGS 6.0",
  ).includes("p_payload"),
  false,
  "backtick-quoted p_payload references should be recognized by the compatibility rewrite",
);
assert.match(
  validateModuleValidationQuery("SELECT 1 FROM scheme_responses r WHERE r.scheme_code = p_scheme_code", querySchema),
  /^SELECT 1 FROM `scheme_responses` AS `r` WHERE `r`\.`scheme_code` = `p_scheme_code`$/,
  "safe query text should be normalized before procedure compilation",
);
const preview = previewModuleValidationBranch(
  "SELECT 1 FROM scheme_responses r WHERE r.scheme_code = p_scheme_code",
  "Duplicate response is not allowed.",
  "ECLGS",
  querySchema,
);
assert.ok(preview.branchSql.includes("IF p_scheme_code = CONVERT(0x45434c4753 USING utf8mb4) THEN"));
assert.ok(preview.branchSql.includes("IF EXISTS (SELECT 1 FROM `scheme_responses`"));
assert.ok(preview.branchSql.includes("SIGNAL SQLSTATE '45000'"));
assert.throws(
  () => validateModuleValidationQuery("DELETE FROM scheme_responses", querySchema),
  /SELECT queries only/,
  "data-changing statements must be rejected",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM information_schema.tables", querySchema),
  /current application database only/,
  "system schemas must be rejected",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM scheme_responses r WHERE SLEEP(1) = 0", querySchema),
  /function SLEEP is not allowed/,
  "non-allowlisted and potentially expensive functions must be rejected",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM scheme_responses r WHERE r.private_column = 1", querySchema),
  /unknown field/,
  "queries must reference actual table columns",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM scheme_responses r JOIN scheme_responses x USING (private_column)", querySchema),
  /USING field private_column must exist/,
  "USING joins must reference columns present in both tables",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM scheme_responses r WHERE @unsafe = 1", querySchema),
  /Variables/,
  "user-defined variables must be rejected",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM scheme_responses r WHERE r.scheme_code = 'X' UNION SELECT 1 FROM scheme_responses", querySchema),
  /query is not valid|SELECT 1 FROM/,
  "set operations must be rejected",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM scheme_responses r INTO OUTFILE '/tmp/export' WHERE r.scheme_code = 'X'", querySchema),
  /SELECT 1 FROM/,
  "file output must be rejected",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM scheme_responses; DROP TABLE scheme_responses", querySchema),
  /one SQL query without comments or statement separators/,
  "multiple statements must be rejected",
);
const preparedTestQuery = prepareModuleValidationTestQuery(
  `SELECT 1 FROM \`${recoveryValueTable}\` current_response WHERE current_response.id = p_stage_id AND current_response.\`${recoveryCgpanColumn}\` = 'CGPAN-ECLGS-2026-000001'`,
  querySchema,
  {
    stageId: "stage-current",
    schemeCode: "ECLGS",
    moduleId: "scheme-workflow-recovery",
  },
);
assert.equal(
  preparedTestQuery.querySql,
  `SELECT 1 FROM \`${recoveryValueTable}\` AS \`current_response\` WHERE \`current_response\`.\`id\` = ? AND \`current_response\`.\`${recoveryCgpanColumn}\` = 'CGPAN-ECLGS-2026-000001'`,
  "test parameter values must be substituted as prepared-statement placeholders",
);
assert.deepEqual(
  preparedTestQuery.parameters,
  ["stage-current"],
  "test parameters must follow the final query placeholder order",
);
const structuredTestStatement = moduleValidationTestStatement(scheme, "scheme-workflow-recovery", scheme.moduleValidations[0]);
assert.equal(structuredTestStatement.kind, "conditions", "legacy structured rules should use their existing condition compiler for tests");
assert.match(structuredTestStatement.queryText, new RegExp(`^SELECT 1 FROM \`${recoveryValueTable}\` current_response`), "structured rule tests should read the staged typed-value row");
assert.ok(structuredTestStatement.queryText.includes("p_stage_id"), "structured rule tests should target the staged row ID");
assert.throws(
  () => prepareModuleValidationTestQuery("DELETE FROM scheme_responses", querySchema, {
    stageId: "stage-current",
    schemeCode: "ECLGS",
    moduleId: "scheme-workflow-recovery",
  }),
  /SELECT queries only/,
  "the test-query preparer must enforce the same read-only SELECT restrictions",
);
assert.equal(
  moduleValidationTestUnavailableReason("memory", "http://localhost:21476"),
  "Module validation tests are available in local MySQL mode only.",
  "tests without a database context must fail closed instead of returning PASS",
);
assert.equal(
  moduleValidationTestUnavailableReason("mysql", "https://untrusted.example"),
  "Module validation tests can only be requested from the local configurator.",
  "draft test execution must reject cross-origin requests",
);
assert.match(
  moduleValidationUnsavedSchemeWarning(false) || "",
  /scheme code is not saved yet/,
  "unsaved scheme tests must warn that scheme_master does not contain the draft",
);
assert.equal(moduleValidationUnsavedSchemeWarning(true), undefined, "saved schemes should not show the unsaved-scheme warning");
assert.deepEqual(
  validateSavedModuleValidationTestCase(
    "Synthetic case",
    { recovery_cgpan: "TEST-CGPAN-001", recovery_amount: 2500 },
    [
      { key: "recovery_cgpan", label: "Recovery CGPAN" },
      { key: "recovery_amount", label: "Recovery amount" },
    ],
  ),
  { name: "Synthetic case", samplePayload: { recovery_cgpan: "TEST-CGPAN-001", recovery_amount: 2500 } },
  "reusable test cases should accept explicitly synthetic CGPAN values",
);
assert.deepEqual(
  validateSavedModuleValidationTestCase(
    "Scheme type code",
    { schemeType: "ECLGS5.0" },
    [{ key: "schemeType", label: "Scheme type" }],
  ).samplePayload,
  { schemeType: "ECLGS5.0" },
  "short code-shaped scheme type values should remain reusable",
);
assert.throws(
  () => validateSavedModuleValidationTestCase(
    "Real CGPAN",
    { recovery_cgpan: "CGPAN-ECLGS-2026-000001" },
    [{ key: "recovery_cgpan", label: "Recovery CGPAN" }],
  ),
  /synthetic TEST-CGPAN/,
  "reusable test cases must reject real-looking CGPAN values",
);
assert.throws(
  () => validateSavedModuleValidationTestCase(
    "Customer details",
    { customer_email: "example@example.com" },
    [{ key: "customer_email", label: "Customer email" }],
  ),
  /customer information/,
  "reusable test cases must reject fields that can store customer information",
);
assert.throws(
  () => validateSavedModuleValidationTestCase(
    "Phone number",
    { reference: "+1 212 555 0199" },
    [{ key: "reference", label: "Reference" }],
  ),
  /phone numbers/,
  "reusable test cases must reject customer contact values",
);
assert.throws(
  () => validateSavedModuleValidationTestCase(
    "Field metadata bypass",
    { applicant_name: "TEST-APPLICANT-001" },
    [{ key: "applicant_name", label: "Synthetic reference" }],
  ),
  /customer information/,
  "client-provided labels must not override sensitive field keys",
);
assert.throws(
  () => validateSavedModuleValidationTestCase(
    "Free text bypass",
    { reference: "Jane Doe" },
    [{ key: "reference", label: "Safe reference" }],
  ),
  /Free-text sample values must be synthetic/,
  "free-text fields with innocuous metadata must reject apparent personal names",
);
assert.throws(
  () => validateSavedModuleValidationTestCase(
    "Synthetic prefix bypass",
    { reference: "TEST-JANE-DOE" },
    [{ key: "reference", label: "Safe reference" }],
  ),
  /Free-text sample values must be synthetic/,
  "a synthetic prefix must not make a likely customer name safe",
);
assert.deepEqual(
  validateSavedModuleValidationTestCase(
    "Safe synthetic",
    { reference: "TEST-REF-001" },
    [{ key: "reference", label: "Safe reference" }],
  ).samplePayload,
  { reference: "TEST-REF-001" },
  "clearly synthetic token values should remain reusable",
);
assert.throws(
  () => validateSavedModuleValidationTestCase(
    "Large numeric identifier",
    { reference: 9876543210 },
    [{ key: "reference", label: "Safe reference" }],
  ),
  /Large numeric identifiers/,
  "large numeric identifiers must not be stored as reusable test values",
);
const backtickQuoted = validateModuleValidationQuery(
  "SELECT 1 FROM `scheme_responses` AS `r` WHERE `r`.`scheme_code` = `p_scheme_code`",
  querySchema,
);
assert.equal(
  validateModuleValidationQuery(backtickQuoted, querySchema),
  backtickQuoted,
  "a reformatted query must pass validation again",
);
assert.throws(
  () => validateModuleValidationQuery("SELECT 1 FROM `scheme_responses` AS `r` WHERE `r`.`private_column` = 1", querySchema),
  /unknown field/,
  "backtick quoting must not bypass the field check",
);
for (const today of ["CURRENT_DATE", "CURRENT_DATE()", "CURDATE()"]) {
  const dated = validateModuleValidationQuery(
    `SELECT 1 FROM \`${recoveryValueTable}\` r WHERE r.id = p_stage_id AND CAST(r.validation_date AS DATE) > ${today}`,
    querySchema,
  );
  assert.equal(validateModuleValidationQuery(dated, querySchema), dated, `${today} must survive revalidation`);
}
console.info("Module-validation compiler regression passed: module procedures, legacy-rule compatibility, SQL branch generation, and query-safety checks.");

if (process.env["MYSQL_MODULE_VALIDATION_TEST_ALLOW_CREATE_DROP"] !== "1") {
  console.info("MySQL procedure execution was skipped. Set MYSQL_MODULE_VALIDATION_TEST_ALLOW_CREATE_DROP=1 with dedicated MYSQL_TEST_* credentials to run the disposable-database cases.");
  process.exit(0);
}

const required = ["MYSQL_TEST_HOST", "MYSQL_TEST_USER", "MYSQL_TEST_PASSWORD"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) throw new Error(`Set dedicated test-server values: ${missing.join(", ")}.`);
const port = Number(process.env["MYSQL_TEST_PORT"] || "3306");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("MYSQL_TEST_PORT must be a valid TCP port.");

const databaseName = `ncgtc_module_validation_it_${randomBytes(6).toString("hex")}`;
if (databaseName === process.env["MYSQL_DATABASE"]) {
  throw new Error("Refusing to use the configured application database for this integration test.");
}
const quoteDatabase = `\`${databaseName}\``;
const admin = await mysql.createConnection({
  host: process.env["MYSQL_TEST_HOST"],
  port,
  user: process.env["MYSQL_TEST_USER"],
  password: process.env["MYSQL_TEST_PASSWORD"],
  multipleStatements: true,
});
let created = false;
try {
  const [existing] = await admin.execute(
    "SELECT schema_name FROM information_schema.schemata WHERE schema_name = ?",
    [databaseName],
  );
  if (existing.length) throw new Error("The generated disposable test database already exists; refusing to overwrite it.");
  await admin.query(`CREATE DATABASE ${quoteDatabase} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  created = true;
  const testDb = await mysql.createConnection({
    host: process.env["MYSQL_TEST_HOST"],
    port,
    user: process.env["MYSQL_TEST_USER"],
    password: process.env["MYSQL_TEST_PASSWORD"],
    database: databaseName,
    multipleStatements: true,
  });
  try {
    await testDb.query(`
      CREATE TABLE scheme_responses (
        id VARCHAR(191) PRIMARY KEY,
        scheme_code VARCHAR(100) NOT NULL,
        module_id VARCHAR(191) NOT NULL,
        cgpan VARCHAR(191) NULL,
        approval_decision VARCHAR(16) NULL,
        status VARCHAR(32) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await testDb.query(`
      CREATE TABLE scheme_response_values (
        id VARCHAR(191) PRIMARY KEY,
        response_id VARCHAR(191) NULL,
        scheme_code VARCHAR(100) NOT NULL,
        scheme_version INT NOT NULL,
        module_id VARCHAR(191) NOT NULL,
        status VARCHAR(32) NOT NULL,
        validation_remarks LONGTEXT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await testDb.query(`
      CREATE TABLE \`${recoveryValueTable}\` (
        id VARCHAR(191) PRIMARY KEY,
        \`${recoveryCgpanColumn}\` LONGTEXT NULL,
        \`${recoveryAmountColumn}\` DECIMAL(30,8) NULL,
        validation_date DATE NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await testDb.query(`
      CREATE TABLE \`${claimValueTable}\` (
        id VARCHAR(191) PRIMARY KEY,
        \`${claimCgpanColumn}\` LONGTEXT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await testDb.query(`
      CREATE TABLE scheme_master (
        scheme_code VARCHAR(100) PRIMARY KEY
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await testDb.query(recoveryProcedure.sql);
    const call = `CALL \`${recoveryProcedure.name}\`(?, ?, ?)`;
    const current = { recovery_cgpan: "CGPAN-ECLGS-2026-000001", recovery_amount: 2500 };
    await testDb.execute(
      `INSERT INTO scheme_response_values
       (id, scheme_code, scheme_version, module_id, status)
       VALUES ('current-stage', 'ECLGS', 1, 'scheme-workflow-recovery', 'validating')`,
    );
    await testDb.execute(
      `INSERT INTO \`${recoveryValueTable}\` (id, \`${recoveryCgpanColumn}\`, \`${recoveryAmountColumn}\`)
       VALUES ('current-stage', ?, ?)`,
      [current.recovery_cgpan, current.recovery_amount],
    );
    const blocked = async (message) => {
      await assert.rejects(
        testDb.query(call, ["ECLGS", "scheme-workflow-recovery", "current-stage"]),
        (error) => error?.code === "ER_SIGNAL_EXCEPTION" || error?.errno === 1644,
        message,
      );
    };
    await blocked("recovery should be blocked when no matching claim exists");
    await testDb.execute(
      "INSERT INTO scheme_responses (id, scheme_code, module_id, cgpan, approval_decision, status) VALUES (?, ?, ?, ?, ?, ?)",
      ["claim-stage", "ECLGS", "scheme-workflow-claim", current.recovery_cgpan, null, "submitted"],
    );
    await testDb.execute(
      `INSERT INTO scheme_response_values
       (id, response_id, scheme_code, scheme_version, module_id, status)
       VALUES ('claim-stage', 'claim-stage', 'ECLGS', 1, 'scheme-workflow-claim', 'passed')`,
    );
    await testDb.execute(
      `INSERT INTO \`${claimValueTable}\` (id, \`${claimCgpanColumn}\`)
       VALUES ('claim-stage', ?)`,
      [current.recovery_cgpan],
    );
    await blocked("recovery should be blocked when the matching claim is not approved");
    await testDb.execute(
      "UPDATE scheme_responses SET cgpan = ?, approval_decision = ? WHERE scheme_code = ? AND module_id = ?",
      ["CGPAN-ECLGS-2026-OTHER", "approved", "ECLGS", "scheme-workflow-claim"],
    );
    await testDb.execute(
      `UPDATE \`${claimValueTable}\` SET \`${claimCgpanColumn}\` = ? WHERE id = 'claim-stage'`,
      ["CGPAN-ECLGS-2026-OTHER"],
    );
    await blocked("an approved claim with a different CGPAN must not authorize recovery");
    await testDb.execute(
      "UPDATE scheme_responses SET cgpan = ?, approval_decision = ? WHERE scheme_code = ? AND module_id = ?",
      [current.recovery_cgpan, null, "ECLGS", "scheme-workflow-claim"],
    );
    await testDb.execute(
      `UPDATE \`${claimValueTable}\` SET \`${claimCgpanColumn}\` = ? WHERE id = 'claim-stage'`,
      [current.recovery_cgpan],
    );
    await blocked("an MLI-provided approval value must not authorize recovery without the NCGTC decision");
    await testDb.execute(
      "UPDATE scheme_responses SET cgpan = ?, approval_decision = ? WHERE scheme_code = ? AND module_id = ?",
      [current.recovery_cgpan, "approved", "ECLGS", "scheme-workflow-claim"],
    );
    await testDb.query(call, ["ECLGS", "scheme-workflow-recovery", "current-stage"]);
    await testDb.query(`
      CREATE TABLE \`${legacyQuotedPayloadTable}\` (
        id VARCHAR(191) PRIMARY KEY,
        \`${sanctionAmountColumn}\` DECIMAL(30,8) NULL,
        \`${sanctionDateColumn}\` DATE NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await testDb.execute(
      "INSERT INTO scheme_master (scheme_code) VALUES (?)",
      ["ECLGS 6.0"],
    );
    await testDb.execute(
      `INSERT INTO scheme_response_values (id, scheme_code, scheme_version, module_id, status)
       VALUES (?, ?, 1, ?, 'validating')`,
      ["collation-stage", "ECLGS 6.0", "scheme-workflow-new-cg-application"],
    );
    await testDb.execute(
      `INSERT INTO \`${legacyQuotedPayloadTable}\` (id, \`${sanctionAmountColumn}\`, \`${sanctionDateColumn}\`)
       VALUES (?, ?, ?)`,
      ["collation-stage", 0, "2026-01-01"],
    );
    await testDb.query(legacyQuotedPayloadProcedures[0].sql);
    await assert.rejects(
      testDb.query("CALL `sp_validate_newcg`(?, ?, ?)", [
        "ECLGS 6.0",
        "scheme-workflow-new-cg-application",
        "collation-stage",
      ]),
      (error) => error?.code === "ER_SIGNAL_EXCEPTION" || error?.errno === 1644,
      "the ECLGS 6.0 rule should run against mixed-collation scheme data instead of failing on comparison",
    );
    await testDb.query(`
      CREATE TABLE scheme_response_sequences (
        scheme_code VARCHAR(100) PRIMARY KEY,
        next_sequence BIGINT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await testDb.execute("INSERT INTO scheme_response_sequences (scheme_code, next_sequence) VALUES (?, ?)", ["ECLGS", 42]);
    const testQuery = prepareModuleValidationTestQuery(
      `SELECT 1 FROM \`${recoveryValueTable}\` current_response INNER JOIN scheme_response_values current_stage ON current_stage.id = current_response.id INNER JOIN scheme_responses r ON r.scheme_code = current_stage.scheme_code INNER JOIN scheme_response_values prior_value ON prior_value.response_id = r.id INNER JOIN \`${claimValueTable}\` prior_fields ON prior_fields.id = prior_value.id WHERE current_response.id = p_stage_id AND r.module_id = 'scheme-workflow-claim' AND prior_fields.\`${claimCgpanColumn}\` = current_response.\`${recoveryCgpanColumn}\``,
      {
        scheme_responses: ["id", "scheme_code", "module_id", "cgpan", "approval_decision", "status"],
        scheme_response_values: ["id", "response_id", "scheme_code", "module_id", "status"],
        [recoveryValueTable]: ["id", recoveryCgpanColumn, recoveryAmountColumn],
        [claimValueTable]: ["id", claimCgpanColumn],
      },
      {
        stageId: "current-stage",
        schemeCode: "ECLGS",
        moduleId: "scheme-workflow-recovery",
      },
    );
    const [[beforeCounts]] = await testDb.query(`
      SELECT
        (SELECT COUNT(*) FROM scheme_responses) AS responses,
        (SELECT next_sequence FROM scheme_response_sequences WHERE scheme_code = 'ECLGS') AS next_sequence,
        (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = DATABASE() AND routine_type = 'PROCEDURE') AS procedures
    `);
    assert.equal(
      await executeReadOnlyModuleValidationTestQuery(testDb, testQuery.querySql, testQuery.parameters),
      true,
      "a matching existing response should make a draft test return BLOCK",
    );
    const mismatchQuery = prepareModuleValidationTestQuery(
      `SELECT 1 FROM \`${recoveryValueTable}\` current_response INNER JOIN scheme_response_values current_stage ON current_stage.id = current_response.id INNER JOIN scheme_responses r ON r.scheme_code = current_stage.scheme_code INNER JOIN scheme_response_values prior_value ON prior_value.response_id = r.id INNER JOIN \`${claimValueTable}\` prior_fields ON prior_fields.id = prior_value.id WHERE current_response.id = p_stage_id AND r.module_id = 'scheme-workflow-claim' AND prior_fields.\`${claimCgpanColumn}\` = current_response.\`${recoveryCgpanColumn}\``,
      {
        scheme_responses: ["id", "scheme_code", "module_id", "cgpan", "approval_decision", "status"],
        scheme_response_values: ["id", "response_id", "scheme_code", "module_id", "status"],
        [recoveryValueTable]: ["id", recoveryCgpanColumn, recoveryAmountColumn],
        [claimValueTable]: ["id", claimCgpanColumn],
      },
      {
        stageId: "current-stage",
        schemeCode: "ECLGS",
        moduleId: "scheme-workflow-recovery",
      },
    );
    await testDb.execute(
      `UPDATE \`${recoveryValueTable}\` SET \`${recoveryCgpanColumn}\` = ? WHERE id = 'current-stage'`,
      ["CGPAN-ECLGS-2026-NO-MATCH"],
    );
    assert.equal(
      await executeReadOnlyModuleValidationTestQuery(testDb, mismatchQuery.querySql, mismatchQuery.parameters),
      false,
      "a non-matching sample should make a draft test return PASS",
    );
    const [[afterCounts]] = await testDb.query(`
      SELECT
        (SELECT COUNT(*) FROM scheme_responses) AS responses,
        (SELECT next_sequence FROM scheme_response_sequences WHERE scheme_code = 'ECLGS') AS next_sequence,
        (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = DATABASE() AND routine_type = 'PROCEDURE') AS procedures
    `);
    assert.deepEqual(afterCounts, beforeCounts, "draft tests must not save responses, allocate sequences, or create procedures");
    console.info("MySQL procedure and draft-test execution regressions passed: test queries block/pass read-only without changing response, sequence, or procedure counts.");
  } finally {
    await testDb.end();
  }
} finally {
  if (created) await admin.query(`DROP DATABASE ${quoteDatabase}`);
  await admin.end();
}
