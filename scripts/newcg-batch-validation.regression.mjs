import assert from "node:assert/strict";
import { generateNewCgBatchProcedure, validateNewCgBatch } from "../artifacts/api-server/src/lib/newcg-batch-validation.ts";
import { generateValidationProcedures } from "../artifacts/api-server/src/lib/scheme-validation-procedure.ts";
import { responseValueTableName } from "../artifacts/api-server/src/lib/mysql-response-values.ts";

const sources = [
  "JANSAMARTH_ID", "CUSTOMER_ID", "SANCTION_DATE", "SANCTION_AMOUNT", "UNIT_ITPAN",
  "AIRLINE_FLAG", "TYPE_OF_ENTITY", "UDYAM_REG_NO", "UNIT_NAME", "UNIT_ADDRESS",
  "CITY", "DISTRICT", "STATE", "PINCODE", "INDUSTRY_NATURE", "INDUSTRY_SECTOR",
  "NO_OF_EMPLOYEES", "PROMOTER_GENDER", "GST_EXEMPTION", "GST_NO", "TURNOVER",
  "MOBILE", "CASE_TYPE", "MUDRA_TYPE", "FUND_BASE_AMT", "NON_FUND_BASE_AMT",
  "INTEREST_RATE", "PEAK_OUTSTANDING", "TENURE", "MORATORIUM_PERIOD",
  "HIGHEST_DPD", "COLLATERAL_AMT", "CASTE_CATEGORY", "CONSTITUTION", "BORROWER_TYPE",
  "MEM_BNK_ID",
];
const fields = sources.map((source) => ({
  id: `field-${source}`,
  key: source.toLowerCase(),
  label: source,
  sourceColumn: source,
  type: ["SANCTION_AMOUNT", "FUND_BASE_AMT", "NON_FUND_BASE_AMT", "INTEREST_RATE", "PEAK_OUTSTANDING", "TURNOVER", "COLLATERAL_AMT"].includes(source) ? "Currency" : "Text",
  requirement: "Optional",
  flow: "New CG Application",
}));
const eclgs5 = { code: "ECLGS5.0", id: "eclgs-5", fields };
const cgf = {
  code: "CGFEL",
  id: "cgfel",
  fields: [{ id: "cgpan", key: "cgpan", label: "CGPAN", sourceColumn: "CGPAN", type: "Text", flow: "New CG Application" }],
};

const masters = new Map([
  ["state", [{ code: "MH", label: "Maharashtra", active: true }]],
  ["district", [{ code: "MUM", label: "Mumbai", active: true, parentCode: "MH", stateCode: "Maharashtra" }]],
  ["industry", [{ code: "SVC", label: "Services", active: true }]],
  ["sector", [{ code: "SOFT", label: "Software", active: true, parentCode: "SVC", stateCode: "SVC" }]],
]);
const refs = {
  externalApplications: new Map([
    ["JS-001", { status: "1", sanctionAmount: 100000, sanctionDate: "01/12/2026" }],
    ["JS-002", { status: "1", sanctionAmount: 600000000, sanctionDate: "01/12/2026" }],
    ["JS-003", { status: "1", sanctionAmount: 600000000, sanctionDate: "01/12/2026" }],
    ["JS-004", { status: "1", sanctionAmount: 14800000000, sanctionDate: "01/12/2026" }],
    ["JS-005", { status: "1", sanctionAmount: 800000000, sanctionDate: "01/12/2026" }],
  ]),
  existingApplications: new Map(),
  approvedAmountsByItpan: new Map(),
  approvedTotals: { nonAir: 0, airline: 0, nonMsme: 0 },
  mliTypes: new Map([["BANK-1", "NON-NBFC"]]),
  masters,
};
const validPayload = {
  jansamarth_id: "JS-001",
  customer_id: "CUST100",
  sanction_date: "2026-12-01",
  sanction_amount: "100000",
  unit_itpan: "ABCPZ1234A",
  airline_flag: "N",
  type_of_entity: "MICRO",
  udyam_reg_no: "UDYAM-MH-12-1234567",
  unit_name: "Example Unit",
  unit_address: "12 Main Road",
  city: "Mumbai",
  district: "Mumbai",
  state: "Maharashtra",
  pincode: "400001",
  industry_nature: "Services",
  industry_sector: "Software",
  no_of_employees: "2",
  promoter_gender: "F",
  gst_exemption: "Y",
  gst_no: "",
  turnover: "250000",
  mobile: "9876543210",
  case_type: "Non-Mudra",
  mudra_type: "",
  fund_base_amt: "",
  non_fund_base_amt: "",
  interest_rate: "8",
  peak_outstanding: "600000",
  tenure: "60",
  moratorium_period: "12",
  highest_dpd: "0",
  collateral_amt: "0",
  caste_category: "General",
  constitution: "PROPRIETARY/INDIVIDUAL",
  borrower_type: "Services",
  mem_bnk_id: "BANK-1",
};

const valid = validateNewCgBatch(eclgs5, [{ id: "row-1", rowNumber: 2, values: validPayload }], refs);
assert.deepEqual(valid.fileIssues, [], "a valid single-row upload should not produce file-level errors");
assert.deepEqual(valid.rowIssues.get("row-1"), [], "supported ECLGS5.0 field and lookup checks should pass");
assert.deepEqual(valid.warnings, [], "available reference datasets should be reported as checked");

const duplicate = validateNewCgBatch(eclgs5, [
  { id: "row-1", rowNumber: 2, values: validPayload },
  { id: "row-2", rowNumber: 3, values: { ...validPayload, customer_id: "CUST101" } },
], refs);
assert.match(duplicate.fileIssues.join(" "), /Duplicate JANSAMARTH_ID/);
assert.ok(duplicate.rowIssues.get("row-1")?.some((message) => message.includes("appears more than once")));
assert.ok(duplicate.rowIssues.get("row-2")?.some((message) => message.includes("appears more than once")));

const externalMismatch = validateNewCgBatch(eclgs5, [{
  id: "row-3",
  rowNumber: 4,
  values: { ...validPayload, sanction_amount: "100001", unit_itpan: "BADPAN" },
}], refs);
assert.ok(externalMismatch.rowIssues.get("row-3")?.some((message) => message.includes("does not match Jansamarth")));
assert.ok(externalMismatch.rowIssues.get("row-3")?.some((message) => message.includes("valid 10-character PAN")));

const malformedValues = validateNewCgBatch(eclgs5, [{
  id: "row-7",
  rowNumber: 5,
  values: { ...validPayload, unit_itpan: "abcpz1234a", sanction_date: "2026-02-31" },
}], refs);
assert.ok(malformedValues.rowIssues.get("row-7")?.some((message) => message.includes("must be uppercase")));
assert.ok(malformedValues.rowIssues.get("row-7")?.some((message) => message.includes("present and valid")));

const mixedPanLimits = validateNewCgBatch(eclgs5, [
  {
    id: "row-airline",
    rowNumber: 6,
    values: {
      ...validPayload,
      jansamarth_id: "JS-004",
      sanction_amount: "14800000000",
      type_of_entity: "OTHER BUSINESS ENTERPRISES",
      udyam_reg_no: "",
      airline_flag: "Y",
      fund_base_amt: "14800000000",
      non_fund_base_amt: "0",
      peak_outstanding: "15000000000",
      tenure: "84",
      moratorium_period: "24",
    },
  },
  {
    id: "row-nonairline",
    rowNumber: 7,
    values: {
      ...validPayload,
      jansamarth_id: "JS-005",
      sanction_amount: "800000000",
      peak_outstanding: "4000000000",
    },
  },
], refs);
assert.deepEqual(mixedPanLimits.rowIssues.get("row-airline"), []);
assert.deepEqual(mixedPanLimits.rowIssues.get("row-nonairline"), []);

const panCap = validateNewCgBatch(eclgs5, [
  { id: "row-5", rowNumber: 6, values: { ...validPayload, jansamarth_id: "JS-002", sanction_amount: "600000000", peak_outstanding: "4000000000" } },
  { id: "row-6", rowNumber: 7, values: { ...validPayload, jansamarth_id: "JS-003", sanction_amount: "600000000", peak_outstanding: "4000000000" } },
], refs);
assert.ok(panCap.rowIssues.get("row-5")?.some((message) => message.includes("Combined sanctions exceed")));
assert.ok(panCap.rowIssues.get("row-6")?.some((message) => message.includes("Combined sanctions exceed")));

const otherScheme = validateNewCgBatch(cgf, [{ id: "row-4", rowNumber: 5, values: {} }], refs);
assert.deepEqual(otherScheme.fileIssues, [], "ECLGS5-specific rules must not leak into another scheme sharing New CG");
assert.deepEqual(otherScheme.rowIssues.size, 0);

const moduleProcedure = generateValidationProcedures([eclgs5, cgf]).find((procedure) => procedure.name === "sp_validate_newcg");
assert.ok(moduleProcedure, "the shared New CG row validation procedure should be retained");
const batchProcedure = generateNewCgBatchProcedure([eclgs5, cgf]);
assert.ok(batchProcedure, "a batch-level New CG procedure should be generated");
assert.equal(batchProcedure.name, "sp_validate_newcg_batch");
assert.ok(batchProcedure.sql.includes("CALL `sp_validate_newcg`"), "one batch procedure call should dispatch module validations across staged rows");
assert.ok(batchProcedure.sql.includes("Duplicate JANSAMARTH_ID values"), "duplicate identifiers must block the whole file in SQL");
assert.ok(batchProcedure.sql.includes(responseValueTableName("ECLGS5.0", "newcg")), "batch validations must read values from the per-scheme/module typed table");
assert.ok(!batchProcedure.sql.includes(".payload"), "batch validation must not read a JSON payload column");
assert.ok(batchProcedure.sql.includes("STR_TO_DATE"), "ECLGS5 New CG date checks must be inside the batch procedure");
assert.ok(batchProcedure.sql.includes("JSON_CONTAINS(v_row_messages"), "the batch procedure must return field validation messages per row");
assert.ok(batchProcedure.sql.includes("2500000000000"), "the non-airline aggregate cap must be enforced in SQL");
assert.ok(batchProcedure.sql.includes("50000000000"), "the airline aggregate cap must be enforced in SQL");
assert.ok(batchProcedure.sql.includes("500000000000"), "the non-MSME aggregate cap must be enforced in SQL");
assert.ok(!batchProcedure.sql.includes("BATCH_MAKER_VALIDATIONS"), "the uploaded DEFINER procedure is not executed or embedded");

console.info("New CG batch regression passed: static checks, references, duplicate-file handling, scheme isolation, and batch procedure generation.");
