import assert from "node:assert/strict";
import {
  buildMysqlModuleResponseInsert,
  collectMysqlModuleResponseFields,
  createMysqlModuleResponseTableSql,
  moduleFieldColumnName,
  moduleResponseTableName,
} from "../artifacts/api-server/src/lib/mysql-module-response-tables.ts";
import {
  collectMysqlPhysicalMasters,
  createMysqlPhysicalMasterSql,
} from "../artifacts/api-server/src/lib/mysql-master-tables.ts";
import {
  buildMysqlResponseValueFieldsUpsert,
  buildMysqlResponseValueInsert,
  collectMysqlResponseValueFields,
  mysqlResponseValuesTableSql,
  mysqlResponseValuesFieldTableSql,
  responseValueTableName,
} from "../artifacts/api-server/src/lib/mysql-response-values.ts";

const schemes = [
  {
    code: "ECLGS",
    fields: [
      { key: "cgpan", type: "Text", flow: "New CG Application" },
      { key: "sanctionAmount", type: "Currency", flow: "New CG Application" },
      { key: "cgpan", type: "Text", flow: "Claim" },
    ],
  },
  {
    code: "ECLGS5.0",
    fields: [
      { key: "cgpan", type: "Text", flow: "New CG Application" },
      { key: "sanctionAmount", type: "Long Text", flow: "New CG Application" },
    ],
  },
];

const fields = collectMysqlModuleResponseFields(schemes);
assert.equal(moduleResponseTableName("New CG Application"), "newcg_response");
assert.equal(moduleResponseTableName("scheme-workflow-new-cg-application"), "newcg_response");
assert.equal(moduleResponseTableName("NPA Standardization"), "npa_standardization_response");
assert.notEqual(
  moduleFieldColumnName("ECLGS", "cgpan", "Text"),
  moduleFieldColumnName("ECLGS5.0", "cgpan", "Text"),
  "same-named fields from separate schemes must use separate physical columns",
);
assert.notEqual(
  moduleFieldColumnName("ECLGS5.0", "sanctionAmount", "Currency"),
  moduleFieldColumnName("ECLGS5.0", "sanctionAmount", "Long Text"),
  "type changes must preserve the old field column and add a new one",
);
const newCgFields = fields.filter((field) => field.moduleKey === "newcg");
const moduleTableSql = createMysqlModuleResponseTableSql("newcg_response", newCgFields);
assert.match(moduleTableSql, /`scheme_code` VARCHAR\(100\) NOT NULL/);
assert.match(moduleTableSql, /`cgpan` VARCHAR\(191\) NULL/);
assert.match(moduleTableSql, /PRIMARY KEY \(`response_id`\)/);
assert.ok(newCgFields.some((field) => moduleTableSql.includes(`\`${field.columnName}\``)));

const insert = buildMysqlModuleResponseInsert({
  id: "response-1",
  schemeCode: "ECLGS",
  schemeVersion: 3,
  moduleId: "scheme-workflow-new-cg-application",
  mliId: "mli-1",
  cgpan: "CGPAN-ECLGS-2026-000001",
  channelType: "form",
  values: { cgpan: "CGPAN-ECLGS-2026-000001", sanctionAmount: 250000 },
  validationMessages: [],
  status: "submitted",
  submittedAt: "2026-12-22T10:00:00.000Z",
  createdAt: new Date("2026-12-22T10:00:00.000Z"),
}, fields);
assert.equal(insert.tableName, "newcg_response");
assert.ok(insert.sql.startsWith("INSERT INTO `newcg_response`"));
assert.ok(insert.parameters.includes("CGPAN-ECLGS-2026-000001"));
assert.ok(insert.parameters.includes(250000));

const responseValueFields = collectMysqlResponseValueFields(schemes);
const responseValuesSql = mysqlResponseValuesTableSql();
assert.match(responseValuesSql, /CREATE TABLE IF NOT EXISTS scheme_response_values/);
assert.doesNotMatch(responseValuesSql, /\bpayload\b/i, "staged response values must not use a JSON payload column");
assert.doesNotMatch(responseValuesSql, /f_eclgs/i, "the shared staging table should contain metadata, not every scheme field");
const newCgValueTable = responseValueTableName("ECLGS", "newcg");
const newCgValueFields = responseValueFields.filter((field) => field.tableName === newCgValueTable);
const newCgValueTableSql = mysqlResponseValuesFieldTableSql(newCgValueTable, newCgValueFields);
assert.match(newCgValueTableSql, /FOREIGN KEY \(id\) REFERENCES scheme_response_values \(id\)/);
assert.ok(newCgValueFields.every((field) => newCgValueTableSql.includes(`\`${field.columnName}\``)));
assert.notEqual(
  responseValueFields.find((field) => field.schemeCode === "ECLGS" && field.fieldKey === "cgpan")?.columnName,
  responseValueFields.find((field) => field.schemeCode === "ECLGS5.0" && field.fieldKey === "cgpan")?.columnName,
  "response-value columns must be namespaced by scheme",
);
const valueInsert = buildMysqlResponseValueInsert({
  id: "stage-1",
  responseId: null,
  schemeCode: "ECLGS",
  schemeVersion: 3,
  moduleId: "scheme-workflow-new-cg-application",
  mliId: "mli-1",
  channelType: "form",
  status: "staged",
  values: { cgpan: "CGPAN-ECLGS-2026-000001", sanctionAmount: 250000 },
  fields: collectMysqlResponseValueFields([{ ...schemes[0], versionNumber: 3 }]),
});
assert.match(valueInsert.sql, /INSERT INTO `scheme_response_values`/);
assert.equal(valueInsert.parameters.includes("CGPAN-ECLGS-2026-000001"), false);
const stagedFields = buildMysqlResponseValueFieldsUpsert({
  id: "stage-1",
  schemeCode: "ECLGS",
  schemeVersion: 3,
  moduleId: "scheme-workflow-new-cg-application",
  values: { cgpan: "CGPAN-ECLGS-2026-000001", sanctionAmount: 250000 },
  fields: collectMysqlResponseValueFields([{ ...schemes[0], versionNumber: 3 }]),
});
assert.equal(stagedFields.tableName, newCgValueTable);
assert.ok(stagedFields.parameters.includes("CGPAN-ECLGS-2026-000001"));
assert.ok(stagedFields.parameters.includes(250000));

const masters = collectMysqlPhysicalMasters(
  [{
    code: "ECLGS",
    masters: [{
      key: "sector",
      label: "Industry sector",
      source: "uploaded workbook",
      versionDate: "2026-12-22",
      values: [{ code: "A", label: "Agriculture", active: true }],
    }],
  }],
  [{
    key: "state",
    label: "States",
    values: [{ code: "MH", label: "Maharashtra", active: true }],
  }],
);
assert.equal(masters.length, 2);
assert.notEqual(masters[0].tableName, masters[1].tableName);
assert.ok(masters.every((master) => master.tableName.startsWith("master_")));
const masterSql = createMysqlPhysicalMasterSql(masters[0].tableName);
assert.match(masterSql, /PRIMARY KEY \(`master_code`\)/);
assert.match(masterSql, /`state_code` VARCHAR\(191\) NULL/);
console.info("MySQL storage regression passed: shared staging metadata, per-scheme/module typed value columns, and additive schema provisioning.");
