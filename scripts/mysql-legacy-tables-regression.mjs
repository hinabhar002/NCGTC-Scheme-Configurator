import assert from "node:assert/strict";
import {
  createEclgsOldFields,
  eclgsOldDataTables,
} from "../artifacts/ncgtc-scheme-configurator/src/data/eclgs-old-schema.ts";
import {
  buildMysqlLegacyInsert,
  createMysqlSchemeDataTableSql,
  parseMysqlSchemeDataTable,
  physicalMysqlTableName,
  schemeDataTableForModule,
} from "../artifacts/api-server/src/lib/mysql-scheme-data-tables.ts";

const fields = createEclgsOldFields();
assert.equal(eclgsOldDataTables.length, 6, "ECLGS OLD should define six operational tables");
assert.equal(new Set(fields.map((field) => field.key)).size, fields.length, "mapped field keys must be unique");

const originalNames = eclgsOldDataTables.map((table) => table.name);
const originalPhysicalNames = originalNames.map((name) => physicalMysqlTableName("ECLGS", name));
assert.deepEqual(originalPhysicalNames, originalNames, "the original ECLGS scheme should preserve legacy names");

const copyNames = originalNames.map((name) => physicalMysqlTableName("ECLGSX", name, "scheme-copy-one"));
assert.equal(new Set(copyNames).size, originalNames.length, "copied schemes need distinct module tables");
assert.ok(copyNames.every((name) => name.length <= 64 && name.startsWith("egs_")));
assert.notEqual(
  physicalMysqlTableName("ECLGSX", originalNames[0], "scheme-copy-one"),
  physicalMysqlTableName("ECLGSX", originalNames[0], "scheme-copy-two"),
  "two copies with the same code must not share physical tables",
);
assert.notEqual(
  physicalMysqlTableName("ECLGSX", originalNames[0], "scheme-copy-one"),
  physicalMysqlTableName("ECLGSY", originalNames[0], "scheme-copy-two"),
  "different scheme codes must not share physical tables",
);

const statements = eclgsOldDataTables.map((table) => createMysqlSchemeDataTableSql("ECLGS", table));
assert.equal(statements.length, 6);
assert.ok(statements[0].includes("CREATE TABLE IF NOT EXISTS `egs_intirim_final_claim`"));
assert.ok(statements[3].includes("`APP_ID` bigint NOT NULL AUTO_INCREMENT"));
assert.ok(statements[3].includes("PRIMARY KEY (`APP_ID`)"));
assert.ok(statements.every((sql) => sql.includes("ENGINE=InnoDB DEFAULT CHARSET=utf8mb4")));

const moduleIds = [
  "scheme-workflow-interim-final-claim",
  "scheme-workflow-npa-marking",
  "scheme-workflow-npa-standardization",
  "scheme-workflow-new-cg-application",
  "scheme-workflow-extension-guarantee-details",
  "scheme-workflow-payment-details",
];
for (const [index, moduleId] of moduleIds.entries()) {
  assert.equal(
    schemeDataTableForModule(eclgsOldDataTables.map(parseMysqlSchemeDataTable), moduleId)?.name,
    eclgsOldDataTables[index]?.name,
    `${moduleId} should map to its physical legacy table`,
  );
}

const application = eclgsOldDataTables.find((table) => table.name === "egs_application_detail");
assert.ok(application);
assert.equal(
  schemeDataTableForModule(eclgsOldDataTables.map(parseMysqlSchemeDataTable), "scheme-workflow-new-cg-application")?.name,
  application.name,
);
const applicationFields = fields.filter((field) => field.sourceTable === application.name);
const cgpanField = applicationFields.find((field) => field.sourceColumn === "CGPAN");
const appReferenceField = applicationFields.find((field) => field.sourceColumn === "APP_REF_NO");
assert.ok(cgpanField && appReferenceField);
const insert = buildMysqlLegacyInsert(
  "ECLGS",
  "eclgs-original-id",
  application,
  "scheme-workflow-new-cg-application",
  applicationFields,
  {
    [cgpanField.key]: "CGPAN-ECLGS-2026-000001",
    [appReferenceField.key]: "APP-001",
  },
);
assert.equal(insert.tableName, "egs_application_detail");
assert.ok(insert.sql.includes("`CGPAN`"));
assert.ok(insert.sql.includes("`APP_REF_NO`"));
assert.ok(!insert.sql.includes("`APP_ID`"), "the database must generate the auto-increment key");
assert.deepEqual(insert.parameters, ["APP-001", "CGPAN-ECLGS-2026-000001"]);

assert.throws(
  () => createMysqlSchemeDataTableSql("ECLGS", { ...application, name: "bad-name; DROP TABLE" }),
  /identifier/,
);
assert.throws(
  () => parseMysqlSchemeDataTable({ ...application, columns: [{ name: "field", mysqlType: "varchar(5)); DROP TABLE x", primaryKey: false, autoIncrement: false }] }),
  /unsupported MySQL type/,
);

console.log("MySQL legacy-table regression passed: six tables, isolated clone names, mapped inserts, generated primary keys, and identifier/type validation.");
