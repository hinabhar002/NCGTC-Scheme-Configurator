import { createHash } from "node:crypto";

const identifier = /^[a-z][a-z0-9_]{0,63}$/;

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "master";
}

function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 8);
}

export interface MysqlMasterValue {
  code: string;
  label: string;
  active: boolean;
  parentCode: string | null;
  stateCode: string | null;
  districtCode: string | null;
  address: string | null;
}

export interface MysqlPhysicalMaster {
  scopeKey: string;
  scopeType: "shared" | "scheme";
  schemeCode: string | null;
  masterKey: string;
  tableName: string;
  label: string;
  source: string;
  versionDate: string;
  values: MysqlMasterValue[];
}

export function collectMysqlPhysicalMasters(
  schemes: Array<Record<string, unknown>>,
  sharedMasters: Array<Record<string, unknown>>,
): MysqlPhysicalMaster[] {
  const masters: MysqlPhysicalMaster[] = [];
  const addMaster = (master: Record<string, unknown>, scopeType: "shared" | "scheme", schemeCode: string | null) => {
    const masterKey = String(master["key"] || "").trim().toLowerCase();
    if (!masterKey) throw new Error("Every master requires a key before it can be saved.");
    const scopeKey = scopeType === "shared" ? `shared:${masterKey}` : `scheme:${schemeCode}:${masterKey}`;
    const readable = scopeType === "shared" ? masterKey : `${schemeCode}_${masterKey}`;
    const baseName = `master_${slug(readable)}`;
    const tableName = `${baseName.slice(0, 54)}_${shortHash(scopeKey)}`;
    if (!identifier.test(tableName)) throw new Error(`Master ${masterKey} produced an invalid MySQL table name.`);
    const sourceValues = Array.isArray(master["values"]) ? master["values"] as Array<Record<string, unknown>> : [];
    const values = sourceValues.map((item) => {
      const code = String(item["code"] || "").trim();
      if (!code) throw new Error(`Master ${masterKey} contains a row without a code.`);
      return {
        code,
        label: String(item["label"] || code),
        active: item["active"] !== false,
        parentCode: item["parentCode"] ? String(item["parentCode"]) : null,
        stateCode: item["stateCode"] ? String(item["stateCode"]) : null,
        districtCode: item["districtCode"] ? String(item["districtCode"]) : null,
        address: item["address"] ? String(item["address"]) : null,
      };
    });
    masters.push({
      scopeKey,
      scopeType,
      schemeCode,
      masterKey,
      tableName,
      label: String(master["label"] || masterKey),
      source: String(master["source"] || ""),
      versionDate: String(master["versionDate"] || ""),
      values,
    });
  };

  for (const master of sharedMasters) addMaster(master, "shared", null);
  for (const scheme of schemes) {
    const schemeCode = String(scheme["code"] || "").trim().toUpperCase();
    const schemeMasters = Array.isArray(scheme["masters"]) ? scheme["masters"] as Array<Record<string, unknown>> : [];
    for (const master of schemeMasters) addMaster(master, "scheme", schemeCode);
  }
  const names = new Set<string>();
  for (const master of masters) {
    if (names.has(master.tableName)) throw new Error(`More than one master maps to ${master.tableName}.`);
    names.add(master.tableName);
  }
  return masters;
}

export function createMysqlPhysicalMasterSql(tableName: string): string {
  if (!identifier.test(tableName)) throw new Error("Master table name is not a valid MySQL identifier.");
  return `CREATE TABLE IF NOT EXISTS \`${tableName}\` (
    \`master_code\` VARCHAR(191) NOT NULL,
    \`label\` VARCHAR(255) NOT NULL,
    \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
    \`parent_code\` VARCHAR(191) NULL,
    \`state_code\` VARCHAR(191) NULL,
    \`district_code\` VARCHAR(191) NULL,
    \`address\` TEXT NULL,
    \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`master_code\`),
    KEY \`idx_master_parent\` (\`parent_code\`(128)),
    KEY \`idx_master_state_district\` (\`state_code\`(64), \`district_code\`(64))
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
}
