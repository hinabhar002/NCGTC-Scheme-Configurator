import { moduleKeyForFlow } from "./mysql-module-response-tables.ts";
import { responseValueColumnName, responseValueTableName } from "./mysql-response-values.ts";

export interface NewCgBatchInputRow {
  id: string;
  rowNumber: number | null;
  values: Record<string, unknown>;
}

export interface NewCgExternalApplication {
  status: string;
  sanctionAmount: number | null;
  sanctionDate: string | null;
}

export interface NewCgExistingApplication {
  status: string;
  checkerUserId: string | null;
  unitItpan: string | null;
  sanctionAmount: number | null;
  airlineFlag: string | null;
  entityType: string | null;
}

export interface NewCgMasterValue {
  code: string;
  label: string;
  active: boolean;
  parentCode?: string;
  stateCode?: string;
}

export interface NewCgBatchReferences {
  externalApplications?: Map<string, NewCgExternalApplication>;
  existingApplications?: Map<string, NewCgExistingApplication>;
  approvedAmountsByItpan?: Map<string, number>;
  approvedTotals?: { nonAir: number; airline: number; nonMsme: number };
  mliTypes?: Map<string, string>;
  masters?: Map<string, NewCgMasterValue[]>;
}

export interface NewCgBatchValidation {
  rowIssues: Map<string, string[]>;
  fileIssues: string[];
  warnings: string[];
}

function normalize(value: unknown): string {
  return String(value ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function isNewCgFlow(value: unknown): boolean {
  const flow = normalize(value);
  return flow.includes("NEWCG") || flow.includes("NEWGUARANTEE");
}

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function number(value: unknown): number | null {
  const normalized = text(value).replace(/,/g, "");
  if (!normalized || !/^-?[0-9]+(?:\.[0-9]+)?$/.test(normalized)) return null;
  const candidate = Number(normalized);
  return Number.isFinite(candidate) ? candidate : null;
}

function fieldKeyForSource(scheme: Record<string, unknown>, source: string): string {
  const expected = normalize(source);
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  const match = fields.find((field) =>
    normalize(field["sourceColumn"]) === expected ||
    normalize(field["key"]) === expected ||
    normalize(field["label"]) === expected,
  );
  return match ? String(match["key"] || "") : source;
}

function valueFor(
  scheme: Record<string, unknown>,
  values: Record<string, unknown>,
  source: string,
): unknown {
  const key = fieldKeyForSource(scheme, source);
  if (Object.hasOwn(values, key)) return values[key];
  const matching = Object.entries(values).find(([candidate]) => normalize(candidate) === normalize(source));
  return matching?.[1];
}

function parseDate(value: unknown): string | null {
  const input = text(value);
  if (!input) return null;
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input);
  if (dmy) {
    const candidate = new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])));
    if (candidate.getUTCFullYear() !== Number(dmy[3]) || candidate.getUTCMonth() !== Number(dmy[2]) - 1 || candidate.getUTCDate() !== Number(dmy[1])) return null;
    return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  const ymd = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(input);
  if (ymd) {
    const candidate = new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
    if (candidate.getUTCFullYear() !== Number(ymd[1]) || candidate.getUTCMonth() !== Number(ymd[2]) - 1 || candidate.getUTCDate() !== Number(ymd[3])) return null;
    return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  }
  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function allowedMasterValue(
  values: NewCgMasterValue[] | undefined,
  value: string,
  state?: string,
): boolean {
  if (!values?.length) return false;
  const wanted = normalize(value);
  return values.some((entry) => entry.active &&
    (normalize(entry.code) === wanted || normalize(entry.label) === wanted) &&
    (!state || !entry.stateCode && !entry.parentCode ||
      [entry.stateCode, entry.parentCode].some((candidate) => normalize(candidate) === normalize(state))),
  );
}

function issuesForRow(
  scheme: Record<string, unknown>,
  row: NewCgBatchInputRow,
  references: NewCgBatchReferences,
): string[] {
  const v = (key: string) => valueFor(scheme, row.values, key);
  const t = (key: string) => text(v(key));
  const n = (key: string) => number(v(key));
  const issues: string[] = [];
  const add = (condition: boolean, message: string) => {
    if (condition) issues.push(message);
  };

  const applicationId = t("JANSAMARTH_ID");
  const customerId = t("CUSTOMER_ID");
  const sanctionDate = parseDate(v("SANCTION_DATE"));
  const sanctionAmount = n("SANCTION_AMOUNT");
  const rawItpan = t("UNIT_ITPAN");
  const itpan = rawItpan.toUpperCase();
  const airline = t("AIRLINE_FLAG").toUpperCase();
  const entity = t("TYPE_OF_ENTITY").toUpperCase();

  add(!applicationId, "JANSAMARTH_ID cannot be blank.");
  add(!customerId, "CUSTOMER_ID cannot be blank.");
  add(!sanctionDate, "SANCTION_DATE must be present and valid.");
  add(sanctionAmount === null || sanctionAmount <= 0, "SANCTION_AMOUNT must be greater than zero.");
  add(!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(itpan), "UNIT_ITPAN must be a valid 10-character PAN.");
  add(Boolean(rawItpan && rawItpan !== itpan), "UNIT_ITPAN must be uppercase.");
  add(Boolean(itpan && !["P", "C", "H", "F", "A", "T", "B", "L", "J", "G"].includes(itpan[3] || "")), "UNIT_ITPAN has an invalid PAN holder type at its fourth character.");
  add(Boolean(itpan && /^([A-Z])\1{4}[0-9]{4}\1$/.test(itpan)), "UNIT_ITPAN cannot use the same letter in all PAN letter positions.");
  add(Boolean(customerId && /[^A-Za-z0-9]/.test(customerId)), "CUSTOMER_ID must be alphanumeric.");
  add(Boolean(airline && !["Y", "N"].includes(airline)), "AIRLINE_FLAG must be Y or N.");
  add(Boolean(entity && !["MICRO", "SMALL", "MEDIUM", "OTHER BUSINESS ENTERPRISES"].includes(entity)), "TYPE_OF_ENTITY is not an allowed value.");

  if (sanctionDate) {
    add(sanctionDate < "2026-05-08", "SANCTION_DATE cannot be before 08/05/2026.");
    add(sanctionDate > "2027-03-31", "SANCTION_DATE cannot be after 31/03/2027.");
    add(sanctionDate > new Date().toISOString().slice(0, 10), "SANCTION_DATE cannot be in the future.");
  }
  if (applicationId && references.externalApplications) {
    const external = references.externalApplications.get(applicationId);
    if (!external) {
      issues.push("JANSAMARTH_ID was not found in the available Jansamarth status data.");
    } else {
      if (["4", "5"].includes(external.status)) {
        issues.push(external.status === "4"
          ? "Application is rejected on the Jansamarth portal."
          : "Application is on hold on the Jansamarth portal.");
      }
      if (external.sanctionAmount !== null && sanctionAmount !== null && external.sanctionAmount !== sanctionAmount) {
        issues.push(`SANCTION_AMOUNT does not match Jansamarth (${external.sanctionAmount}).`);
      }
      const externalDate = parseDate(external.sanctionDate);
      if (externalDate && sanctionDate && externalDate !== sanctionDate) {
        issues.push(`SANCTION_DATE does not match Jansamarth (${externalDate}).`);
      }
    }
  }
  if (applicationId && references.existingApplications) {
    const existing = references.existingApplications.get(applicationId);
    if (existing && !["REJECTED", "REJECT"].includes(existing.status.toUpperCase())) {
      issues.push(existing.checkerUserId
        ? "JANSAMARTH_ID has already been approved and cannot be re-uploaded."
        : "JANSAMARTH_ID already exists in the system; upload it from the Checker side.");
    }
  }
  if (itpan && references.approvedAmountsByItpan && sanctionAmount !== null) {
    const existingAmount = references.approvedAmountsByItpan.get(itpan) || 0;
    const cap = airline === "Y" ? 15_000_000_000 : 1_000_000_000;
    if (existingAmount + sanctionAmount > cap) {
      issues.push("The sanction amount exceeds the approved PAN cap for this applicant.");
    }
  }

  const udyam = t("UDYAM_REG_NO");
  if (["MICRO", "SMALL", "MEDIUM"].includes(entity)) {
    add(!udyam, "UDYAM_REG_NO is required for Micro, Small, and Medium enterprises.");
    add(["SMALL", "MEDIUM"].includes(entity) && !/^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/.test(udyam), "UDYAM_REG_NO must match UDYAM-XX-00-0000000.");
    add(entity === "MICRO" &&
      !/^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/.test(udyam) &&
      !/^UDYAM-I-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/.test(udyam),
    "UDYAM_REG_NO must match an allowed Micro enterprise format.");
    add(t("AIRLINE_FLAG").toUpperCase() !== "N", "AIRLINE_FLAG must be N for Micro, Small, and Medium enterprises.");
  } else if (entity === "OTHER BUSINESS ENTERPRISES") {
    add(Boolean(udyam), "UDYAM_REG_NO must be blank for Other Business Enterprises.");
    add(!["Y", "N"].includes(airline), "AIRLINE_FLAG is required for Other Business Enterprises.");
  }

  const requiredOther = ["UNIT_NAME", "UNIT_ADDRESS", "CITY", "DISTRICT", "STATE", "PINCODE", "INDUSTRY_NATURE", "INDUSTRY_SECTOR", "TYPE_OF_ENTITY", "BORROWER_TYPE", "PROMOTER_GENDER", "CASE_TYPE", "CASTE_CATEGORY", "CONSTITUTION", "MOBILE"];
  for (const key of requiredOther) add(!t(key), `${key} cannot be blank.`);
  add(t("UNIT_NAME").length > 500, "UNIT_NAME cannot exceed 500 characters.");
  add(Boolean(t("UNIT_ADDRESS") && /[\r\n\t*|]/.test(t("UNIT_ADDRESS"))), "UNIT_ADDRESS cannot contain newlines, tabs, * or |.");
  add(Boolean(t("CITY") && /[^A-Za-z0-9 ]/.test(t("CITY"))), "CITY may contain only letters, numbers, and spaces.");
  add(Boolean(t("PINCODE") && !/^[0-9]{6}$/.test(t("PINCODE"))), "PINCODE must contain exactly six digits.");
  add(n("COLLATERAL_AMT") !== null && n("COLLATERAL_AMT")! < 0, "COLLATERAL_AMT cannot be negative.");
  add(n("NO_OF_EMPLOYEES") === null || n("NO_OF_EMPLOYEES")! <= 0, "NO_OF_EMPLOYEES must be a positive whole number.");
  add(!Number.isInteger(n("NO_OF_EMPLOYEES")), "NO_OF_EMPLOYEES must be a whole number.");
  add(!["M", "F", "T"].includes(t("PROMOTER_GENDER").toUpperCase()), "PROMOTER_GENDER must be M, F, or T.");
  add(!["SC", "ST", "OBC", "GENERAL", "OTHERS"].includes(t("CASTE_CATEGORY").toUpperCase()), "CASTE_CATEGORY must be SC, ST, OBC, General, or Others.");
  add(![
    "PROPRIETARY/INDIVIDUAL", "LIMITED LIABILITY PARTNERSHIP", "PRIVATE COMPANY",
    "PUBLIC COMPANY", "HUF", "TRUST", "SOCIETY/CO OP SOCIETY", "PARTNERSHIP",
  ].includes(t("CONSTITUTION").toUpperCase()), "CONSTITUTION is not an allowed value.");
  add(!["SERVICES", "RETAIL TRADE", "MANUFACTURING"].includes(t("BORROWER_TYPE").toUpperCase()), "BORROWER_TYPE must be Services, Retail Trade, or Manufacturing.");
  add(!["MUDRA", "NON-MUDRA"].includes(t("CASE_TYPE").toUpperCase()), "CASE_TYPE must be Mudra or Non-Mudra.");
  if (t("CASE_TYPE").toUpperCase() === "MUDRA") {
    add(!["SHISHU", "KISHOR", "TARUN"].includes(t("MUDRA_TYPE").toUpperCase()), "MUDRA_TYPE must be Shishu, Kishor, or Tarun for Mudra cases.");
  } else if (t("CASE_TYPE").toUpperCase() === "NON-MUDRA") {
    add(Boolean(t("MUDRA_TYPE")), "MUDRA_TYPE must be blank for Non-Mudra cases.");
  }
  const gstExemption = t("GST_EXEMPTION").toUpperCase();
  add(!["Y", "N"].includes(gstExemption), "GST_EXEMPTION must be Y or N.");
  if (gstExemption === "N") {
    add(!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z][A-Z][0-9A-Z]$/.test(t("GST_NO").toUpperCase()), "GST_NO must be a valid 15-character GSTIN when GST_EXEMPTION is N.");
  }
  add(!/^[0-9]{10}$/.test(t("MOBILE")), "MOBILE must contain exactly ten digits.");
  const turnover = n("TURNOVER");
  add(turnover === null || turnover < 0, "TURNOVER must be a non-negative number.");

  const tenure = number(v("TENURE"));
  if (airline === "Y") {
    add(tenure !== 84, "TENURE must be 84 months for airline cases.");
    add(number(v("MORATORIUM_PERIOD")) !== 24, "MORATORIUM_PERIOD must be 24 months for airline cases.");
    add(number(v("FUND_BASE_AMT")) === null || number(v("FUND_BASE_AMT"))! <= 0, "FUND_BASE_AMT must be greater than zero for airline cases.");
    add(number(v("NON_FUND_BASE_AMT")) !== null && number(v("NON_FUND_BASE_AMT"))! < 0, "NON_FUND_BASE_AMT cannot be negative.");
    add(number(v("INTEREST_RATE")) === null || number(v("INTEREST_RATE"))! <= 0, "INTEREST_RATE must be greater than zero for airline cases.");
    add(number(v("PEAK_OUTSTANDING")) !== null && sanctionAmount !== null && sanctionAmount > number(v("PEAK_OUTSTANDING"))!, "SANCTION_AMOUNT cannot exceed PEAK_OUTSTANDING for airline cases.");
    const fund = number(v("FUND_BASE_AMT")) || 0;
    const nonFund = number(v("NON_FUND_BASE_AMT")) || 0;
    add(sanctionAmount !== null && fund + nonFund !== sanctionAmount, "FUND_BASE_AMT plus NON_FUND_BASE_AMT must equal SANCTION_AMOUNT for airline cases.");
  } else if (airline === "N" || !airline) {
    add(tenure !== 60, "TENURE must be 60 months for non-airline cases.");
    add(number(v("MORATORIUM_PERIOD")) !== 12, "MORATORIUM_PERIOD must be 12 months for non-airline cases.");
    add(Boolean(number(v("FUND_BASE_AMT")),), "FUND_BASE_AMT must be blank or zero for non-airline cases.");
    add(Boolean(number(v("NON_FUND_BASE_AMT")),), "NON_FUND_BASE_AMT must be blank or zero for non-airline cases.");
    const peak = number(v("PEAK_OUTSTANDING"));
    add(airline === "N" && sanctionAmount !== null && peak !== null && sanctionAmount > 0.2 * peak, "SANCTION_AMOUNT cannot exceed 20% of PEAK_OUTSTANDING for non-airline cases.");
  }
  const highestDpd = number(v("HIGHEST_DPD"));
  add(highestDpd === null || !Number.isInteger(highestDpd) || highestDpd < 0 || highestDpd > 60, "HIGHEST_DPD must be a whole number from 0 to 60.");
  const interestRate = number(v("INTEREST_RATE"));
  add(interestRate === null || interestRate < 1 || interestRate > 100, "INTEREST_RATE must be between 1 and 100.");
  if (airline !== "Y" && t("MEM_BNK_ID") && references.mliTypes) {
    const bankType = references.mliTypes.get(t("MEM_BNK_ID"));
    if (bankType) {
      const maxRate = bankType.toUpperCase() === "NBFC" ? 13 : 9;
      add(interestRate === null || interestRate > maxRate, `INTEREST_RATE cannot exceed ${maxRate}% for ${bankType}.`);
    }
  }

  const districtMaster = references.masters?.get("district");
  const stateMaster = references.masters?.get("state");
  const industryMaster = references.masters?.get("industry");
  const sectorMaster = references.masters?.get("sector");
  if (stateMaster?.length) {
    add(!allowedMasterValue(stateMaster, t("STATE")), "STATE must match an active state master value.");
  }
  if (districtMaster?.length) {
    add(!allowedMasterValue(districtMaster, t("DISTRICT"), t("STATE")), "DISTRICT must match an active district for the selected STATE.");
  }
  if (industryMaster?.length) {
    add(!allowedMasterValue(industryMaster, t("INDUSTRY_NATURE")), "INDUSTRY_NATURE must match an active industry master value.");
  }
  if (sectorMaster?.length) {
    const industry = industryMaster?.find((entry) => entry.active &&
      (normalize(entry.code) === normalize(t("INDUSTRY_NATURE")) || normalize(entry.label) === normalize(t("INDUSTRY_NATURE"))));
    add(
      !allowedMasterValue(sectorMaster, t("INDUSTRY_SECTOR"), industry?.code || t("INDUSTRY_NATURE")),
      "INDUSTRY_SECTOR must match an active sector for the selected INDUSTRY_NATURE.",
    );
  }
  return Array.from(new Set(issues));
}

export function validateNewCgBatch(
  scheme: Record<string, unknown>,
  rows: NewCgBatchInputRow[],
  references: NewCgBatchReferences = {},
): NewCgBatchValidation {
  const rowIssues = new Map<string, string[]>();
  const fileIssues: string[] = [];
  const warnings: string[] = [];
  if (normalize(scheme["code"]) !== "ECLGS50") return { rowIssues, fileIssues, warnings };

  const mandatoryMapped = ["JANSAMARTH_ID", "CUSTOMER_ID", "SANCTION_DATE", "SANCTION_AMOUNT", "UNIT_ITPAN"];
  const missingMappings = mandatoryMapped.filter((source) => {
    const key = fieldKeyForSource(scheme, source);
    if (key === source) {
      const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
      return !fields.some((field) => normalize(field["sourceColumn"]) === normalize(source) || normalize(field["key"]) === normalize(source));
    }
    return false;
  });
  if (missingMappings.length) {
    fileIssues.push(`The ECLGS5.0 New CG scheme is missing field mappings for: ${missingMappings.join(", ")}.`);
    return { rowIssues, fileIssues, warnings };
  }

  const byApplicationId = new Map<string, NewCgBatchInputRow[]>();
  for (const row of rows) {
    const applicationId = text(valueFor(scheme, row.values, "JANSAMARTH_ID"));
    if (applicationId) byApplicationId.set(applicationId, [...(byApplicationId.get(applicationId) || []), row]);
    rowIssues.set(row.id, issuesForRow(scheme, row, references));
  }
  const duplicateIds = Array.from(byApplicationId.entries()).filter(([, matches]) => matches.length > 1).map(([id]) => id);
  if (duplicateIds.length) {
    fileIssues.push("Duplicate JANSAMARTH_ID values are present in this workbook; the whole upload is blocked.");
    for (const [id, matches] of byApplicationId) {
      if (matches.length > 1) {
        for (const row of matches) rowIssues.set(row.id, [...(rowIssues.get(row.id) || []), "JANSAMARTH_ID appears more than once in this workbook."]);
      }
    }
  }

  const panGroups = new Map<string, NewCgBatchInputRow[]>();
  for (const row of rows) {
    if (rowIssues.get(row.id)?.length) continue;
    const pan = text(valueFor(scheme, row.values, "UNIT_ITPAN")).toUpperCase();
    const airline = text(valueFor(scheme, row.values, "AIRLINE_FLAG")).toUpperCase();
    if (pan) {
      const groupKey = `${pan}\u0000${airline}`;
      panGroups.set(groupKey, [...(panGroups.get(groupKey) || []), row]);
    }
  }
  for (const [groupKey, matchingRows] of panGroups) {
    const [pan, airline = ""] = groupKey.split("\u0000");
    const amount = matchingRows.reduce((sum, row) => sum + (number(valueFor(scheme, row.values, "SANCTION_AMOUNT")) || 0), 0);
    const existingAmount = references.approvedAmountsByItpan?.get(pan) || 0;
    const cap = airline === "Y" ? 15_000_000_000 : 1_000_000_000;
    if (existingAmount + amount > cap) {
      for (const row of matchingRows) {
        rowIssues.set(row.id, [...(rowIssues.get(row.id) || []), "Combined sanctions exceed the approved PAN cap for this applicant."]);
      }
    }
  }

  if (!references.externalApplications) warnings.push("Jansamarth status and sanction checks were skipped because the mapped status table is not available.");
  if (!references.existingApplications) warnings.push("Already-exists and approved-application checks were skipped because the mapped application table is not available.");
  if (!references.mliTypes) warnings.push("Bank-type interest-rate checks were skipped because the mapped member-info table is not available.");
  if (!references.approvedTotals) warnings.push("Aggregate caps were checked against this upload only because approved historical totals were unavailable.");
  for (const master of ["state", "district", "industry", "sector"]) {
    if (!references.masters?.get(master)?.length) warnings.push(`${master} lookup checks were skipped because its active master data is not available.`);
  }

  return { rowIssues, fileIssues, warnings: Array.from(new Set(warnings)) };
}

function procedureText(value: string): string {
  const hex = Buffer.from(value, "utf8").toString("hex");
  return `CONVERT(0x${hex || "00"} USING utf8mb4)`;
}

function fieldForSource(scheme: Record<string, unknown>, source: string): Record<string, unknown> | undefined {
  const key = fieldKeyForSource(scheme, source);
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
  return fields.find((field) => String(field["key"] || "") === key);
}

function valueColumn(scheme: Record<string, unknown>, source: string): string {
  const field = fieldForSource(scheme, source);
  if (!field) throw new Error(`The scheme does not define a typed field for ${source}.`);
  const schemeCode = String(scheme["code"] || "").toUpperCase();
  const moduleKey = moduleKeyForFlow(String(field["flow"] || "General Submission"));
  return `\`${responseValueColumnName(schemeCode, moduleKey, String(field["key"]), String(field["type"] || "Text"))}\``;
}

function valueTable(scheme: Record<string, unknown>, source: string): string {
  const field = fieldForSource(scheme, source);
  if (!field) throw new Error(`The scheme does not define a typed field for ${source}.`);
  return `\`${responseValueTableName(String(scheme["code"] || ""), moduleKeyForFlow(String(field["flow"] || "General Submission")))}\``;
}

function eclgs5RowProcedureChecks(scheme: Record<string, unknown>): string {
  const value = (source: string) =>
    `NULLIF(TRIM(CAST((SELECT current_value.${valueColumn(scheme, source)}
      FROM ${valueTable(scheme, source)} current_value WHERE current_value.id = v_row_id) AS CHAR)), '')`;
  const amount = value("SANCTION_AMOUNT");
  const fund = value("FUND_BASE_AMT");
  const nonFund = value("NON_FUND_BASE_AMT");
  const rate = value("INTEREST_RATE");
  const tenure = value("TENURE");
  const moratorium = value("MORATORIUM_PERIOD");
  const peak = value("PEAK_OUTSTANDING");
  const airline = `UPPER(COALESCE(${value("AIRLINE_FLAG")}, ''))`;
  const entity = `UPPER(COALESCE(${value("TYPE_OF_ENTITY")}, ''))`;
  const udyam = `UPPER(COALESCE(${value("UDYAM_REG_NO")}, ''))`;
  const sanctionDate = `COALESCE(
    STR_TO_DATE(${value("SANCTION_DATE")}, '%Y-%m-%d'),
    STR_TO_DATE(${value("SANCTION_DATE")}, '%d/%m/%Y')
  )`;
  const checks: Array<[string, string]> = [
    [`${value("JANSAMARTH_ID")} IS NULL`, "JANSAMARTH_ID cannot be blank."],
    [`${value("CUSTOMER_ID")} IS NULL`, "CUSTOMER_ID cannot be blank."],
    [`${value("CUSTOMER_ID")} IS NOT NULL AND ${value("CUSTOMER_ID")} NOT REGEXP '^[A-Za-z0-9]+$'`, "CUSTOMER_ID must be alphanumeric."],
    [`${value("SANCTION_DATE")} IS NULL OR ${sanctionDate} IS NULL`, "SANCTION_DATE must be present and valid."],
    [`${amount} IS NULL OR ${amount} NOT REGEXP '^[0-9]+([.][0-9]+)?$' OR CAST(${amount} AS DECIMAL(20,2)) <= 0`, "SANCTION_AMOUNT must be greater than zero."],
    [`${value("UNIT_ITPAN")} IS NULL OR ${value("UNIT_ITPAN")} NOT REGEXP '^[A-Z]{5}[0-9]{4}[A-Z]$'`, "UNIT_ITPAN must be a valid 10-character PAN."],
    [`${value("UNIT_ITPAN")} IS NOT NULL AND ${value("UNIT_ITPAN")} <> UPPER(${value("UNIT_ITPAN")})`, "UNIT_ITPAN must be uppercase."],
    [`${value("UNIT_ITPAN")} IS NOT NULL AND SUBSTRING(${value("UNIT_ITPAN")}, 4, 1) NOT IN ('P','C','H','F','A','T','B','L','J','G')`, "UNIT_ITPAN has an invalid PAN holder type at its fourth character."],
    [`${value("UNIT_ITPAN")} IS NOT NULL AND SUBSTRING(${value("UNIT_ITPAN")}, 1, 1) = SUBSTRING(${value("UNIT_ITPAN")}, 2, 1) AND SUBSTRING(${value("UNIT_ITPAN")}, 1, 1) = SUBSTRING(${value("UNIT_ITPAN")}, 3, 1) AND SUBSTRING(${value("UNIT_ITPAN")}, 1, 1) = SUBSTRING(${value("UNIT_ITPAN")}, 4, 1) AND SUBSTRING(${value("UNIT_ITPAN")}, 1, 1) = SUBSTRING(${value("UNIT_ITPAN")}, 5, 1) AND SUBSTRING(${value("UNIT_ITPAN")}, 1, 1) = SUBSTRING(${value("UNIT_ITPAN")}, 10, 1)`, "UNIT_ITPAN cannot use the same letter in all PAN letter positions."],
    [`${value("SANCTION_DATE")} IS NOT NULL AND ${sanctionDate} < '2026-05-08'`, "SANCTION_DATE cannot be before 08/05/2026."],
    [`${value("SANCTION_DATE")} IS NOT NULL AND ${sanctionDate} > '2027-03-31'`, "SANCTION_DATE cannot be after 31/03/2027."],
    [`${value("SANCTION_DATE")} IS NOT NULL AND ${sanctionDate} > CURDATE()`, "SANCTION_DATE cannot be in the future."],
    [`${value("AIRLINE_FLAG")} IS NOT NULL AND UPPER(${value("AIRLINE_FLAG")}) NOT IN ('Y','N')`, "AIRLINE_FLAG must be Y or N."],
    [`${value("UNIT_NAME")} IS NULL`, "UNIT_NAME cannot be blank."],
    [`${value("UNIT_NAME")} IS NOT NULL AND CHAR_LENGTH(${value("UNIT_NAME")}) > 500`, "UNIT_NAME cannot exceed 500 characters."],
    [`${value("TYPE_OF_ENTITY")} IS NULL OR ${entity} NOT IN ('MICRO','SMALL','MEDIUM','OTHER BUSINESS ENTERPRISES')`, "TYPE_OF_ENTITY is not an allowed value."],
    [`${entity} IN ('MICRO','SMALL','MEDIUM') AND ${udyam} = ''`, "UDYAM_REG_NO is required for Micro, Small, and Medium enterprises."],
    [`${entity} IN ('SMALL','MEDIUM') AND ${udyam} NOT REGEXP '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$'`, "UDYAM_REG_NO must match UDYAM-XX-00-0000000."],
    [`${entity} = 'MICRO' AND ${udyam} NOT REGEXP '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$' AND ${udyam} NOT REGEXP '^UDYAM-I-[A-Z]{2}-[0-9]{2}-[0-9]{7}$'`, "UDYAM_REG_NO must match an allowed Micro enterprise format."],
    [`${entity} IN ('MICRO','SMALL','MEDIUM') AND ${airline} <> 'N'`, "AIRLINE_FLAG must be N for Micro, Small, and Medium enterprises."],
    [`${entity} = 'OTHER BUSINESS ENTERPRISES' AND ${airline} NOT IN ('Y','N')`, "AIRLINE_FLAG is required for Other Business Enterprises."],
    [`${value("UNIT_ADDRESS")} IS NULL`, "UNIT_ADDRESS cannot be blank."],
    [`${value("UNIT_ADDRESS")} IS NOT NULL AND ${value("UNIT_ADDRESS")} REGEXP '[\\r\\n\\t*|]'`, "UNIT_ADDRESS cannot contain newlines, tabs, * or |."],
    [`${value("CITY")} IS NULL OR ${value("CITY")} REGEXP '[^A-Za-z0-9 ]'`, "CITY may contain only letters, numbers, and spaces."],
    [`${value("PINCODE")} IS NULL OR ${value("PINCODE")} NOT REGEXP '^[0-9]{6}$'`, "PINCODE must contain exactly six digits."],
    [`${value("COLLATERAL_AMT")} IS NOT NULL AND CAST(${value("COLLATERAL_AMT")} AS DECIMAL(20,2)) < 0`, "COLLATERAL_AMT cannot be negative."],
    [`${value("NO_OF_EMPLOYEES")} IS NULL OR ${value("NO_OF_EMPLOYEES")} NOT REGEXP '^[0-9]+$' OR CAST(${value("NO_OF_EMPLOYEES")} AS UNSIGNED) <= 0`, "NO_OF_EMPLOYEES must be a positive whole number."],
    [`${value("PROMOTER_GENDER")} IS NULL OR UPPER(${value("PROMOTER_GENDER")}) NOT IN ('M','F','T')`, "PROMOTER_GENDER must be M, F, or T."],
    [`${value("GST_EXEMPTION")} IS NULL OR UPPER(${value("GST_EXEMPTION")}) NOT IN ('Y','N')`, "GST_EXEMPTION must be Y or N."],
    [`UPPER(COALESCE(${value("GST_EXEMPTION")}, '')) = 'N' AND UPPER(COALESCE(${value("GST_NO")}, '')) NOT REGEXP '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z][A-Z][0-9A-Z]$'`, "GST_NO must be a valid 15-character GSTIN when GST_EXEMPTION is N."],
    [`${value("TURNOVER")} IS NULL OR ${value("TURNOVER")} NOT REGEXP '^[0-9]+([.][0-9]+)?$' OR CAST(${value("TURNOVER")} AS DECIMAL(20,2)) < 0`, "TURNOVER must be a non-negative number."],
    [`${value("MOBILE")} IS NULL OR ${value("MOBILE")} NOT REGEXP '^[0-9]{10}$'`, "MOBILE must contain exactly ten digits."],
    [`UPPER(COALESCE(${value("CASE_TYPE")}, '')) NOT IN ('MUDRA','NON-MUDRA')`, "CASE_TYPE must be Mudra or Non-Mudra."],
    [`UPPER(COALESCE(${value("CASE_TYPE")}, '')) = 'MUDRA' AND UPPER(COALESCE(${value("MUDRA_TYPE")}, '')) NOT IN ('SHISHU','KISHOR','TARUN')`, "MUDRA_TYPE must be Shishu, Kishor, or Tarun for Mudra cases."],
    [`UPPER(COALESCE(${value("CASE_TYPE")}, '')) = 'NON-MUDRA' AND ${value("MUDRA_TYPE")} IS NOT NULL`, "MUDRA_TYPE must be blank for Non-Mudra cases."],
    [`${tenure} IS NULL OR ${tenure} NOT REGEXP '^[0-9]+$' OR (${airline} = 'Y' AND CAST(${tenure} AS UNSIGNED) <> 84) OR (${airline} <> 'Y' AND CAST(${tenure} AS UNSIGNED) <> 60)`, "TENURE must be 84 months for airline cases and 60 months for non-airline cases."],
    [`${moratorium} IS NULL OR ${moratorium} NOT REGEXP '^[0-9]+$' OR (${airline} = 'Y' AND CAST(${moratorium} AS UNSIGNED) <> 24) OR (${airline} <> 'Y' AND CAST(${moratorium} AS UNSIGNED) <> 12)`, "MORATORIUM_PERIOD must be 24 months for airline cases and 12 months for non-airline cases."],
    [`${value("HIGHEST_DPD")} IS NULL OR ${value("HIGHEST_DPD")} NOT REGEXP '^[0-9]+$' OR CAST(${value("HIGHEST_DPD")} AS UNSIGNED) > 60`, "HIGHEST_DPD must be a whole number from 0 to 60."],
    [`${rate} IS NULL OR ${rate} NOT REGEXP '^[0-9]+([.][0-9]+)?$' OR CAST(${rate} AS DECIMAL(20,2)) < 1 OR CAST(${rate} AS DECIMAL(20,2)) > 100`, "INTEREST_RATE must be between 1 and 100."],
    [`${airline} = 'Y' AND (${fund} IS NULL OR ${fund} NOT REGEXP '^[0-9]+([.][0-9]+)?$' OR CAST(${fund} AS DECIMAL(20,2)) <= 0)`, "FUND_BASE_AMT must be greater than zero for airline cases."],
    [`${airline} = 'Y' AND ${nonFund} IS NOT NULL AND CAST(${nonFund} AS DECIMAL(20,2)) < 0`, "NON_FUND_BASE_AMT cannot be negative."],
    [`${airline} = 'Y' AND ${fund} IS NOT NULL AND ${nonFund} IS NOT NULL AND CAST(${fund} AS DECIMAL(20,2)) + CAST(${nonFund} AS DECIMAL(20,2)) <> CAST(${amount} AS DECIMAL(20,2))`, "FUND_BASE_AMT plus NON_FUND_BASE_AMT must equal SANCTION_AMOUNT for airline cases."],
    [`${airline} <> 'Y' AND ${fund} IS NOT NULL AND CAST(${fund} AS DECIMAL(20,2)) <> 0`, "FUND_BASE_AMT must be blank or zero for non-airline cases."],
    [`${airline} <> 'Y' AND ${nonFund} IS NOT NULL AND CAST(${nonFund} AS DECIMAL(20,2)) <> 0`, "NON_FUND_BASE_AMT must be blank or zero for non-airline cases."],
    [`${airline} = 'Y' AND ${rate} IS NOT NULL AND CAST(${rate} AS DECIMAL(20,2)) <= 0`, "INTEREST_RATE must be greater than zero for airline cases."],
    [`${peak} IS NOT NULL AND ${amount} IS NOT NULL AND ${airline} = 'Y' AND CAST(${amount} AS DECIMAL(20,2)) > CAST(${peak} AS DECIMAL(20,2))`, "SANCTION_AMOUNT cannot exceed PEAK_OUTSTANDING for airline cases."],
    [`${peak} IS NOT NULL AND ${amount} IS NOT NULL AND ${airline} <> 'Y' AND CAST(${amount} AS DECIMAL(20,2)) > 0.2 * CAST(${peak} AS DECIMAL(20,2))`, "SANCTION_AMOUNT cannot exceed 20% of PEAK_OUTSTANDING for non-airline cases."],
    [`UPPER(COALESCE(${value("CASTE_CATEGORY")}, '')) NOT IN ('SC','ST','OBC','GENERAL','OTHERS')`, "CASTE_CATEGORY must be SC, ST, OBC, General, or Others."],
    [`UPPER(COALESCE(${value("CONSTITUTION")}, '')) NOT IN ('PROPRIETARY/INDIVIDUAL','LIMITED LIABILITY PARTNERSHIP','PRIVATE COMPANY','PUBLIC COMPANY','HUF','TRUST','SOCIETY/CO OP SOCIETY','PARTNERSHIP')`, "CONSTITUTION is not an allowed value."],
    [`UPPER(COALESCE(${value("BORROWER_TYPE")}, '')) NOT IN ('SERVICES','RETAIL TRADE','MANUFACTURING')`, "BORROWER_TYPE must be Services, Retail Trade, or Manufacturing."],
  ];
  return checks.map(([condition, message]) => `IF (${condition}) AND JSON_CONTAINS(v_row_messages, JSON_QUOTE(${procedureText(message)}), '$') = 0 THEN
      SET v_row_messages = JSON_ARRAY_APPEND(v_row_messages, '$', ${procedureText(message)});
    END IF;`).join("\n    ");
}

export function generateNewCgBatchProcedure(
  schemes: Array<Record<string, unknown>>,
): { name: string; sql: string } | null {
  const branches = schemes.filter((scheme) => {
    const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
    return fields.some((field) => isNewCgFlow(field["flow"]));
  }).map((scheme) => {
    const code = String(scheme["code"] || "").trim().toUpperCase();
    if (normalize(code) !== "ECLGS50") return { code, body: "DO 0;" };
    const requiredFields = ["JANSAMARTH_ID", "SANCTION_AMOUNT", "AIRLINE_FLAG", "TYPE_OF_ENTITY", "UNIT_ITPAN"];
    const missing = requiredFields.filter((source) => {
      const key = fieldKeyForSource(scheme, source);
      if (key !== source) return false;
      const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : [];
      return !fields.some((field) => normalize(field["sourceColumn"]) === normalize(source) || normalize(field["key"]) === normalize(source));
    });
    if (missing.length) return {
      code,
      body: `UPDATE scheme_submission_batches
         SET file_messages = JSON_ARRAY_APPEND(COALESCE(file_messages, JSON_ARRAY()), '$',
           ${procedureText(`This New CG scheme is missing batch rule mappings for: ${missing.join(", ")}.`)})
       WHERE batch_id = p_batch_id;`,
    };

    const idColumn = valueColumn(scheme, "JANSAMARTH_ID");
    const valuesTable = valueTable(scheme, "JANSAMARTH_ID");
    const amount = `NULLIF(TRIM(CAST(value_row.${valueColumn(scheme, "SANCTION_AMOUNT")} AS CHAR)), '')`;
    const airline = `UPPER(COALESCE(NULLIF(TRIM(CAST(value_row.${valueColumn(scheme, "AIRLINE_FLAG")} AS CHAR)), ''), ''))`;
    const entity = `UPPER(COALESCE(NULLIF(TRIM(CAST(value_row.${valueColumn(scheme, "TYPE_OF_ENTITY")} AS CHAR)), ''), ''))`;
    const duplicate = `IF EXISTS (
      SELECT 1 FROM scheme_submission_batch_rows a
      INNER JOIN ${valuesTable} av ON av.id = a.row_id
      INNER JOIN scheme_submission_batch_rows b
        ON a.batch_id = b.batch_id
       AND a.row_id < b.row_id
       INNER JOIN ${valuesTable} bv ON bv.id = b.row_id
       AND NULLIF(TRIM(CAST(av.${idColumn} AS CHAR)), '') =
           NULLIF(TRIM(CAST(bv.${idColumn} AS CHAR)), '')
      WHERE a.batch_id = p_batch_id
        AND NULLIF(TRIM(CAST(av.${idColumn} AS CHAR)), '') IS NOT NULL
    ) THEN
      UPDATE scheme_submission_batches
         SET file_messages = JSON_ARRAY_APPEND(COALESCE(file_messages, JSON_ARRAY()), '$',
           'Duplicate JANSAMARTH_ID values are present in this upload; the file cannot proceed.')
       WHERE batch_id = p_batch_id;
    END IF;`;

    const aggregate = (predicate: string, referenceKey: string, cap: string, message: string) => `SELECT COALESCE(SUM(CAST(${amount} AS DECIMAL(20,2))), 0)
      INTO v_file_total
        FROM scheme_submission_batch_rows r
        INNER JOIN ${valuesTable} value_row ON value_row.id = r.row_id
       WHERE r.batch_id = p_batch_id AND r.validation_status = 'valid'
        AND ${predicate};
    SET v_existing_total = COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(v_reference_totals, ${procedureText(`$.${referenceKey}`)})) AS DECIMAL(20,2)), 0);
    IF v_existing_total + v_file_total >= ${cap} THEN
      SET v_file_messages = JSON_ARRAY_APPEND(v_file_messages, '$', ${procedureText(message)});
    END IF;`;
    return {
      code,
      body: `${duplicate}
      ${aggregate(`${airline} <> 'Y'`, "nonAir", "2500000000000", "The 2,50,000-crore non-airline aggregate cap would be exceeded.")}
      ${aggregate(`${airline} = 'Y'`, "airline", "50000000000", "The 5,000-crore airline aggregate cap would be exceeded.")}
      ${aggregate(`${airline} <> 'Y' AND ${entity} = 'OTHER BUSINESS ENTERPRISES'`, "nonMsme", "500000000000", "The 50,000-crore non-MSME aggregate cap would be exceeded.")}`,
    };
  });

  if (!branches.length) return null;
  const eclgs5Scheme = schemes.find((scheme) =>
    normalize(scheme["code"]) === "ECLGS50" &&
    (Array.isArray(scheme["fields"]) ? scheme["fields"] as Array<Record<string, unknown>> : []).some((field) => isNewCgFlow(field["flow"])),
  );
  const eclgs5Checks = eclgs5Scheme
    ? `IF UPPER(p_scheme_code) = ${procedureText(String(eclgs5Scheme["code"]).trim().toUpperCase())} THEN
      ${eclgs5RowProcedureChecks(eclgs5Scheme)}
    END IF;`
    : "";
  const joinedBranches = branches.map((branch, index) =>
    `${index === 0 ? "IF" : "ELSEIF"} UPPER(p_scheme_code) = ${procedureText(branch.code)} THEN\n      ${branch.body}`,
  ).join("\n    ");
  const body = `CREATE PROCEDURE \`sp_validate_newcg_batch\`(
    IN p_batch_id VARBINARY(64),
    IN p_scheme_code VARBINARY(100),
    IN p_module_id VARBINARY(191)
  )
  BEGIN
    DECLARE v_done TINYINT DEFAULT 0;
    DECLARE v_row_id VARBINARY(191);
    DECLARE v_row_messages JSON;
    DECLARE v_error VARCHAR(512);
    DECLARE v_reference_totals JSON;
    DECLARE v_file_messages JSON;
    DECLARE v_file_total DECIMAL(20,2) DEFAULT 0;
    DECLARE v_existing_total DECIMAL(20,2) DEFAULT 0;
    DECLARE batch_rows CURSOR FOR
      SELECT row_id, validation_messages
        FROM scheme_submission_batch_rows
       WHERE batch_id = p_batch_id
       ORDER BY source_row_number, row_id;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

    SELECT reference_totals, file_messages
      INTO v_reference_totals, v_file_messages
      FROM scheme_submission_batches
     WHERE batch_id = p_batch_id;
    SET v_reference_totals = COALESCE(v_reference_totals, JSON_OBJECT());
    SET v_file_messages = COALESCE(v_file_messages, JSON_ARRAY());

    OPEN batch_rows;
    validate_loop: LOOP
      FETCH batch_rows INTO v_row_id, v_row_messages;
      IF v_done = 1 THEN LEAVE validate_loop; END IF;
      SET v_row_messages = COALESCE(v_row_messages, JSON_ARRAY());
      SET v_error = NULL;
      BEGIN
        DECLARE CONTINUE HANDLER FOR SQLSTATE '45000'
        BEGIN
          GET DIAGNOSTICS CONDITION 1 v_error = MESSAGE_TEXT;
          IF v_error IS NOT NULL AND v_error <> '' THEN
            SET v_row_messages = JSON_ARRAY_APPEND(v_row_messages, '$', v_error);
          END IF;
        END;
        CALL \`sp_validate_newcg\`(p_scheme_code, p_module_id, v_row_id);
      END;
      ${eclgs5Checks}
      UPDATE scheme_submission_batch_rows
         SET validation_messages = v_row_messages,
             validation_status = IF(JSON_LENGTH(v_row_messages) = 0, 'valid', 'invalid')
       WHERE batch_id = p_batch_id AND row_id = v_row_id;
      UPDATE scheme_response_values
         SET status = IF(JSON_LENGTH(v_row_messages) = 0, 'passed', 'failed'),
             validation_remarks = NULLIF(JSON_UNQUOTE(JSON_EXTRACT(v_row_messages, '$')), '[]'),
             updated_at = CURRENT_TIMESTAMP(3)
       WHERE id = v_row_id;
    END LOOP;
    CLOSE batch_rows;

    ${joinedBranches}
    ELSE
      SET v_file_messages = JSON_ARRAY_APPEND(v_file_messages, '$', 'No New CG batch validation branch is configured for this scheme.');
    END IF;

    UPDATE scheme_submission_batches
       SET file_messages = v_file_messages,
           status = IF(JSON_LENGTH(v_file_messages) > 0, 'blocked', 'validated'),
           validated_at = CURRENT_TIMESTAMP(3)
     WHERE batch_id = p_batch_id;
  END`;
  return { name: "sp_validate_newcg_batch", sql: body };
}
