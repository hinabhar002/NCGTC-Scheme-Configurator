import { createHash } from "node:crypto";
import { validateModuleValidationQuery, type ValidationQuerySchema } from "./module-validation-query.ts";

interface PlainRule {
  operator: "required" | "min" | "max" | "greaterThan" | "lessThan" | "between";
  value?: number;
  upperValue?: number;
  measure?: "number" | "length";
}

interface SchemeFieldLike extends Record<string, unknown> {
  key?: unknown;
  label?: unknown;
  type?: unknown;
  flow?: unknown;
  customValidation?: unknown;
}

interface SchemeLike extends Record<string, unknown> {
  code?: unknown;
  fields?: unknown;
  moduleValidations?: unknown;
}

interface ModuleValidationConditionLike extends Record<string, unknown> {
  kind?: unknown;
  fieldKey?: unknown;
  operator?: unknown;
  value?: unknown;
  sourceModuleId?: unknown;
  currentMatchFieldKey?: unknown;
  sourceMatchFieldKey?: unknown;
  sourceFieldKey?: unknown;
  sourceOperator?: unknown;
  sourceValue?: unknown;
}

interface ModuleValidationLike extends Record<string, unknown> {
  id?: unknown;
  moduleId?: unknown;
  name?: unknown;
  failureMessage?: unknown;
  conditions?: unknown;
  queryText?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const numericTypes = new Set(["Number", "Decimal", "Currency", "Percentage"]);

export function parseCustomValidation(text: string, fieldType: string): { rules: PlainRule[]; errors: string[] } {
  const rules: PlainRule[] = [];
  const errors: string[] = [];
  const measure: PlainRule["measure"] = numericTypes.has(fieldType) ? "number" : "length";
  for (const clause of text.split(/[;\n]+/).map((item) => item.trim()).filter(Boolean)) {
    const normalized = clause.toLowerCase().replace(/[.!]+$/g, "").trim();
    if (/^(required|must be provided|cannot be blank|must not be blank|cannot be empty|must not be empty)$/.test(normalized)) {
      rules.push({ operator: "required" });
      continue;
    }
    const between = normalized.match(/^(?:must be )?between (-?\d+(?:\.\d+)?) and (-?\d+(?:\.\d+)?)(?: characters?)?$/);
    if (between) {
      const lower = Number(between[1]);
      const upper = Number(between[2]);
      if (lower > upper) errors.push(`“${clause}” has a minimum greater than its maximum.`);
      else rules.push({ operator: "between", value: lower, upperValue: upper, measure });
      continue;
    }
    const atLeastLength = normalized.match(/^(?:must be )?(?:at least|minimum(?: of)?) (\d+) characters?$/);
    if (atLeastLength) {
      rules.push({ operator: "min", value: Number(atLeastLength[1]), measure: "length" });
      continue;
    }
    const atMostLength = normalized.match(/^(?:must be )?(?:at most|no more than|maximum(?: of)?) (\d+) characters?$/);
    if (atMostLength) {
      rules.push({ operator: "max", value: Number(atMostLength[1]), measure: "length" });
      continue;
    }
    const greaterThan = normalized.match(/^(?:must be )?greater than (-?\d+(?:\.\d+)?)$/);
    if (greaterThan) {
      if (measure !== "number") {
        errors.push(`“${clause}” can only be used on a numeric field.`);
        continue;
      }
      rules.push({ operator: "greaterThan", value: Number(greaterThan[1]), measure: "number" });
      continue;
    }
    const lessThan = normalized.match(/^(?:must be )?less than (-?\d+(?:\.\d+)?)$/);
    if (lessThan) {
      if (measure !== "number") {
        errors.push(`“${clause}” can only be used on a numeric field.`);
        continue;
      }
      rules.push({ operator: "lessThan", value: Number(lessThan[1]), measure: "number" });
      continue;
    }
    const minimum = normalized.match(/^(?:must be )?(?:at least|no less than|minimum(?: of)?) (-?\d+(?:\.\d+)?)$/);
    if (minimum) {
      rules.push({ operator: "min", value: Number(minimum[1]), measure });
      continue;
    }
    const maximum = normalized.match(/^(?:must be )?(?:at most|no more than|not exceed|maximum(?: of)?) (-?\d+(?:\.\d+)?)$/);
    if (maximum) {
      rules.push({ operator: "max", value: Number(maximum[1]), measure });
      continue;
    }
    errors.push(`“${clause}” is not a supported validation phrase.`);
  }
  return { rules, errors };
}

function moduleKey(flow: string): string {
  const normalized = flow.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normalized.includes("newcg") || normalized.includes("newguarantee")) return "newcg";
  if (normalized.includes("npa")) return "npa";
  const slug = flow.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "general";
  return slug;
}

function procedureName(key: string): string {
  if (key === "newcg" || key === "npa") return `sp_validate_${key}`;
  const safeKey = key.replace(/[^a-z0-9_]/g, "_");
  const suffix = createHash("sha1").update(key).digest("hex").slice(0, 8);
  return `sp_validate_${safeKey.slice(0, 42)}_${suffix}`;
}

function sqlText(value: string): string {
  const hex = Buffer.from(value, "utf8").toString("hex");
  return `CONVERT(0x${hex || "00"} USING utf8mb4)`;
}

function jsonValueExpression(key: string, payloadExpression = "p_payload"): string {
  const path = `$.${JSON.stringify(key)}`;
  return `JSON_UNQUOTE(JSON_EXTRACT(${payloadExpression}, ${sqlText(path)}))`;
}

function signalStatement(message: string): string {
  return `SET v_message = ${sqlText(message.slice(0, 128))}; SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_message;`;
}

const moduleOperators = new Set(["equals", "notEquals", "contains", "greaterThan", "lessThan", "isEmpty", "isNotEmpty"]);

function compareExpression(
  expression: string,
  operatorValue: unknown,
  expectedValue: unknown,
  fieldType: string,
  context: string,
): string {
  const operator = String(operatorValue || "equals");
  const value = String(expectedValue ?? "");
  if (!moduleOperators.has(operator)) throw new Error(`${context} uses an unsupported comparison.`);
  if (operator === "isEmpty") return `(${expression} IS NULL OR TRIM(${expression}) = '')`;
  if (operator === "isNotEmpty") return `(${expression} IS NOT NULL AND TRIM(${expression}) <> '')`;
  if (!value.trim()) throw new Error(`${context} needs a comparison value.`);
  if (operator === "contains") return `LOCATE(${sqlText(value)}, COALESCE(${expression}, '')) > 0`;
  if (operator === "greaterThan" || operator === "lessThan") {
    if (!numericTypes.has(fieldType)) throw new Error(`${context} can use greater-than or less-than only with a numeric field.`);
    const numericExpression = `CAST(NULLIF(${expression}, '') AS DECIMAL(30,8))`;
    const numericValue = `CAST(${sqlText(value)} AS DECIMAL(30,8))`;
    return `${numericExpression} ${operator === "greaterThan" ? ">" : "<"} ${numericValue}`;
  }
  return `COALESCE(${expression}, '') ${operator === "equals" ? "=" : "<>"} ${sqlText(value)}`;
}

function fieldsForFlow(fields: SchemeFieldLike[], flow: string): SchemeFieldLike[] {
  const normalized = flow.trim().toLowerCase();
  return fields.filter((field) => String(field["flow"] || "General Submission").trim().toLowerCase() === normalized);
}

function isCgpanField(field: SchemeFieldLike): boolean {
  return [field["key"], field["label"], field["sourceColumn"]]
    .some((value) => String(value || "").trim().toLowerCase().includes("cgpan"));
}

function moduleRuleConditions(
  rule: ModuleValidationLike,
  targetFields: SchemeFieldLike[],
  allFields: SchemeFieldLike[],
  schemeCode: string,
  payloadExpression = "p_payload",
): string[] {
  const conditions = Array.isArray(rule["conditions"]) ? rule["conditions"] as ModuleValidationConditionLike[] : [];
  if (!conditions.length) throw new Error(`Module validation ${String(rule["name"] || rule["id"] || "")} needs at least one condition.`);
  const targetFieldMap = new Map(targetFields.map((field) => [String(field["key"] || ""), field]));
  const allFlows = Array.from(new Set(allFields.map((field) => String(field["flow"] || "General Submission").trim() || "General Submission")));
  return conditions.map((condition) => {
    if (condition["kind"] === "currentField") {
      const fieldKey = String(condition["fieldKey"] || "");
      const field = targetFieldMap.get(fieldKey);
      if (!field) throw new Error(`Module validation ${String(rule["name"] || "")} references a current field outside its target module.`);
      const expression = jsonValueExpression(fieldKey, payloadExpression);
      return compareExpression(expression, condition["operator"], condition["value"], String(field["type"] || "Text"), `Module validation ${String(rule["name"] || "")}`);
    }
    if (condition["kind"] === "priorApproval") {
      const sourceModuleId = String(condition["sourceModuleId"] || "");
      const sourceFlow = allFlows.find((flow) => moduleIdPatterns(flow).includes(sourceModuleId));
      const targetModuleId = String(rule["moduleId"] || "");
      const targetFlow = allFlows.find((flow) => moduleIdPatterns(flow).includes(targetModuleId));
      if (!sourceFlow || !sourceFlow.toLowerCase().includes("claim")) {
        throw new Error(`Module validation ${String(rule["name"] || "")} must reference a claim module.`);
      }
      const sourceFields = fieldsForFlow(allFields, sourceFlow);
      if (!sourceFields.some(isCgpanField)) {
        throw new Error(`Module validation ${String(rule["name"] || "")} requires a CGPAN field in the earlier claim module.`);
      }
      const currentMatchKey = String(condition["currentMatchFieldKey"] || "");
      const currentMatchField = targetFieldMap.get(currentMatchKey);
      if (!currentMatchField || !isCgpanField(currentMatchField)) {
        throw new Error(`Module validation ${String(rule["name"] || "")} must match the current CGPAN field.`);
      }
      if (targetFlow && sourceFlow === targetFlow) {
        throw new Error(`Module validation ${String(rule["name"] || "")} cannot use its target module as an earlier claim module.`);
      }
      const currentExpression = jsonValueExpression(currentMatchKey, payloadExpression);
      const predicates = [
        `prior_response.scheme_code = ${sqlText(schemeCode)}`,
        `prior_response.module_id IN (${moduleIdPatterns(sourceFlow).map(sqlText).join(", ")})`,
        `prior_response.approval_decision = 'approved'`,
        `prior_response.cgpan = ${currentExpression}`,
        `${currentExpression} IS NOT NULL`,
        `TRIM(${currentExpression}) <> ''`,
      ];
      return `EXISTS (SELECT 1 FROM scheme_responses prior_response WHERE ${predicates.join(" AND ")} LIMIT 1)`;
    }
    if (condition["kind"] !== "priorResponse") {
      throw new Error(`Module validation ${String(rule["name"] || "")} has an unsupported condition type.`);
    }
    const sourceModuleId = String(condition["sourceModuleId"] || "");
    const sourceFlow = allFlows.find((flow) => moduleIdPatterns(flow).includes(sourceModuleId));
    if (!sourceFlow) throw new Error(`Module validation ${String(rule["name"] || "")} references an unknown earlier module.`);
    const targetModuleId = String(rule["moduleId"] || "");
    const targetFlow = allFlows.find((flow) => moduleIdPatterns(flow).includes(targetModuleId));
    const currentMatchKey = String(condition["currentMatchFieldKey"] || "");
    const sourceMatchKey = String(condition["sourceMatchFieldKey"] || "");
    const currentMatchField = targetFieldMap.get(currentMatchKey);
    const sourceFields = fieldsForFlow(allFields, sourceFlow);
    const sourceFieldMap = new Map(sourceFields.map((field) => [String(field["key"] || ""), field]));
    const sourceMatchField = sourceFieldMap.get(sourceMatchKey);
    if (!currentMatchField || !sourceMatchField) {
      throw new Error(`Module validation ${String(rule["name"] || "")} must match valid fields from both modules.`);
    }
    if (targetFlow && sourceFlow === targetFlow) {
      throw new Error(`Module validation ${String(rule["name"] || "")} cannot use its target module as an earlier module.`);
    }
    const currentExpression = jsonValueExpression(currentMatchKey, payloadExpression);
    const sourceExpression = `JSON_UNQUOTE(JSON_EXTRACT(prior_response.payload, ${sqlText(`$.${JSON.stringify(sourceMatchKey)}`)}))`;
    const predicates = [
      `prior_response.scheme_code = ${sqlText(schemeCode)}`,
      `prior_response.module_id IN (${moduleIdPatterns(sourceFlow).map(sqlText).join(", ")})`,
      `${currentExpression} IS NOT NULL`,
      `TRIM(${currentExpression}) <> ''`,
      `${sourceExpression} = ${currentExpression}`,
    ];
    const sourceFieldKey = String(condition["sourceFieldKey"] || "");
    if (sourceFieldKey) {
      const sourceField = sourceFieldMap.get(sourceFieldKey);
      if (!sourceField) throw new Error(`Module validation ${String(rule["name"] || "")} references an unknown field in its earlier module.`);
      const earlierExpression = `JSON_UNQUOTE(JSON_EXTRACT(prior_response.payload, ${sqlText(`$.${JSON.stringify(sourceFieldKey)}`)}))`;
      predicates.push(compareExpression(
        earlierExpression,
        condition["sourceOperator"],
        condition["sourceValue"],
        String(sourceField["type"] || "Text"),
        `Module validation ${String(rule["name"] || "")}`,
      ));
    }
    return `EXISTS (SELECT 1 FROM scheme_responses prior_response WHERE ${predicates.join(" AND ")} LIMIT 1)`;
  });
}

export function moduleValidationTestStatement(
  scheme: Record<string, unknown>,
  moduleId: string,
  rule: Record<string, unknown>,
): { kind: "query"; queryText: string } | { kind: "conditions"; queryText: string } {
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as SchemeFieldLike[] : [];
  const schemeCode = String(scheme["code"] || "").trim().toUpperCase();
  if (!schemeCode) throw new Error("Enter the scheme code before testing a module validation.");
  if (String(rule["moduleId"] || "") !== moduleId) {
    throw new Error("The test module must match the module selected for this validation.");
  }
  const flows = Array.from(new Set(fields.map((field) => String(field["flow"] || "General Submission").trim() || "General Submission")));
  const targetFlow = flows.find((flow) => moduleIdPatterns(flow).includes(moduleId));
  if (!targetFlow) throw new Error("The selected module does not have any configured fields in this scheme draft.");
  if (!String(rule["name"] || "").trim()) throw new Error("Enter a name for this module validation before testing it.");
  if (!String(rule["failureMessage"] || "").trim()) throw new Error("Enter a block message before testing this validation.");

  if (typeof rule["queryText"] === "string") {
    return { kind: "query", queryText: rule["queryText"].trim() };
  }

  const conditions = moduleRuleConditions(
    rule as ModuleValidationLike,
    fieldsForFlow(fields, targetFlow),
    fields,
    schemeCode,
    "CAST(? AS JSON)",
  );
  if (!conditions.length) throw new Error(`Module validation ${String(rule["name"] || "")} needs at least one condition.`);
  return {
    kind: "conditions",
    queryText: `SELECT 1 FROM DUAL WHERE NOT (${conditions.join(" AND ")})`,
  };
}

function moduleRuleStatement(
  rule: ModuleValidationLike,
  targetFields: SchemeFieldLike[],
  allFields: SchemeFieldLike[],
  schemeCode: string,
  querySchema?: ValidationQuerySchema,
): string {
  const message = String(rule["failureMessage"] || "").trim();
  if (!message) throw new Error(`Module validation ${String(rule["name"] || rule["id"] || "")} needs a block message.`);
  const queryText = String(rule["queryText"] || "").trim();
  if (queryText) {
    if (!querySchema) throw new Error("A current MySQL application schema is required to compile module validation queries.");
    const query = validateModuleValidationQuery(queryText, querySchema);
    return `IF EXISTS (${query}) THEN ${signalStatement(message)} END IF;`;
  }
  const conditions = moduleRuleConditions(rule, targetFields, allFields, schemeCode);
  return `IF NOT (${conditions.join(" AND ")}) THEN ${signalStatement(message)} END IF;`;
}

export function moduleIdPatterns(flow: string): string[] {
  const key = moduleKey(flow);
  const slug = flow.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "general";
  const aliases = new Set([`scheme-workflow-${slug}`, slug]);
  if (key === "newcg") ["el-new-cg", "new-cg", "newcg"].forEach((value) => aliases.add(value));
  if (key === "npa" && slug.includes("marking")) aliases.add("npa-marking");
  if (key === "npa" && slug.includes("standard")) aliases.add("npa-standardization");
  return Array.from(aliases);
}

function validationStatements(field: SchemeFieldLike): string[] {
  const key = String(field["key"] || "");
  if (!key) return [];
  const label = String(field["label"] || key);
  const expression = jsonValueExpression(key);
  const custom = typeof field["customValidation"] === "string" ? field["customValidation"] : "";
  const parsed = parseCustomValidation(custom, String(field["type"] || "Text"));
  if (parsed.errors.length) throw new Error(`Validation for ${label}: ${parsed.errors.join(" ")}`);
  const statements: string[] = [];
  for (const rule of parsed.rules) {
    const message = `Custom validation failed for ${label}: ${rule.operator}.`;
    if (rule.operator === "required") {
      statements.push(`IF ${expression} IS NULL OR TRIM(${expression}) = '' THEN ${signalStatement(message)} END IF;`);
      continue;
    }
    if (rule.measure === "length") {
      const length = `CHAR_LENGTH(COALESCE(${expression}, ''))`;
      if (rule.operator === "min") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${length} < ${rule.value} THEN ${signalStatement(message)} END IF;`);
      if (rule.operator === "max") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${length} > ${rule.value} THEN ${signalStatement(message)} END IF;`);
      if (rule.operator === "between") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND (${length} < ${rule.value} OR ${length} > ${rule.upperValue}) THEN ${signalStatement(message)} END IF;`);
      continue;
    }
    const number = `CAST(${expression} AS DECIMAL(30,8))`;
    if (rule.operator === "min") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} < ${rule.value} THEN ${signalStatement(message)} END IF;`);
    if (rule.operator === "max") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} > ${rule.value} THEN ${signalStatement(message)} END IF;`);
    if (rule.operator === "greaterThan") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} <= ${rule.value} THEN ${signalStatement(message)} END IF;`);
    if (rule.operator === "lessThan") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} >= ${rule.value} THEN ${signalStatement(message)} END IF;`);
    if (rule.operator === "between") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND (${number} < ${rule.value} OR ${number} > ${rule.upperValue}) THEN ${signalStatement(message)} END IF;`);
  }
  return statements;
}

export function validationProcedureForSubmission(moduleId: string, scheme: SchemeLike): string | null {
  const normalizedModuleId = moduleId.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normalizedModuleId.includes("newcg") || normalizedModuleId.includes("newguarantee")) return "sp_validate_newcg";
  if (normalizedModuleId.includes("npa")) return "sp_validate_npa";
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as SchemeFieldLike[] : [];
  for (const field of fields) {
    const flow = String(field["flow"] || "General Submission");
    const slug = flow.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (slug && normalizedModuleId.includes(slug)) return procedureName(moduleKey(flow));
  }
  return null;
}

export function validationProcedureHasBranch(moduleId: string, scheme: SchemeLike): boolean {
  const procedure = validationProcedureForSubmission(moduleId, scheme);
  if (!procedure) return false;
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as SchemeFieldLike[] : [];
  if (procedure === "sp_validate_newcg") {
    return fields.some((field) => moduleKey(String(field["flow"] || "General Submission")) === "newcg");
  }
  if (procedure === "sp_validate_npa") {
    return fields.some((field) => moduleKey(String(field["flow"] || "General Submission")) === "npa");
  }
  return fields.some((field) => procedureName(moduleKey(String(field["flow"] || "General Submission"))) === procedure);
}

export function generateValidationProcedures(
  schemes: SchemeLike[],
  querySchema?: ValidationQuerySchema,
): Array<{ name: string; sql: string }> {
  const grouped = new Map<string, Array<{
    schemeCode: string;
    moduleIds: string[];
    fields: SchemeFieldLike[];
    allFields: SchemeFieldLike[];
    moduleValidations: ModuleValidationLike[];
  }>>();
  for (const scheme of schemes) {
    const schemeCode = String(scheme["code"] || "").toUpperCase();
    const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as SchemeFieldLike[] : [];
    const moduleValidations = Array.isArray(scheme["moduleValidations"])
      ? scheme["moduleValidations"] as ModuleValidationLike[]
      : [];
    const byFlow = new Map<string, SchemeFieldLike[]>();
    for (const field of fields) {
      const flow = String(field["flow"] || "General Submission").trim() || "General Submission";
      byFlow.set(flow, [...(byFlow.get(flow) || []), field]);
    }
    for (const rule of moduleValidations) {
      const targetModuleId = String(rule["moduleId"] || "");
      if (!targetModuleId || !Array.from(byFlow.keys()).some((flow) => moduleIdPatterns(flow).includes(targetModuleId))) {
        throw new Error(`Module validation ${String(rule["name"] || rule["id"] || "")} references an unknown target module.`);
      }
      if (!String(rule["name"] || "").trim()) throw new Error("Every module validation requires a name.");
      if (!String(rule["failureMessage"] || "").trim()) {
        throw new Error(`Module validation ${String(rule["name"] || "")} needs a block message.`);
      }
    }
    const npaFlowCount = Array.from(byFlow.keys()).filter((flow) => moduleKey(flow) === "npa").length;
    const byModule = new Map<string, { flows: string[]; fields: SchemeFieldLike[] }>();
    for (const [flow, flowFields] of byFlow) {
      const key = moduleKey(flow);
      const groupKey = key === "newcg" ? key : flow;
      const prior = byModule.get(groupKey) || { flows: [], fields: [] };
      prior.flows.push(flow);
      prior.fields.push(...flowFields);
      byModule.set(groupKey, prior);
    }
    for (const [groupKey, module] of byModule) {
      const flow = module.flows[0] || groupKey;
      const key = moduleKey(flow);
      const name = procedureName(key);
      const aliases = new Set(module.flows.flatMap(moduleIdPatterns));
      if (key === "npa" && npaFlowCount > 1) aliases.delete("npa");
      const moduleAliases = Array.from(aliases);
      const group = grouped.get(name) || [];
      group.push({
        schemeCode,
        moduleIds: moduleAliases,
        fields: module.fields,
        allFields: fields,
        moduleValidations: moduleValidations.filter((rule) => moduleAliases.includes(String(rule["moduleId"] || ""))),
      });
      grouped.set(name, group);
    }
    if (npaFlowCount > 1) {
      const npaFields = Array.from(byFlow.entries())
        .filter(([flow]) => moduleKey(flow) === "npa")
        .flatMap(([, flowFields]) => flowFields);
      const name = procedureName("npa");
      const group = grouped.get(name) || [];
      group.push({
        schemeCode,
        moduleIds: ["npa"],
        fields: npaFields,
        allFields: fields,
        moduleValidations: moduleValidations.filter((rule) => String(rule["moduleId"] || "") === "npa"),
      });
      grouped.set(name, group);
    }
  }

  return Array.from(grouped.entries()).map(([name, branches]) => {
    const branchSql = branches.map((branch, index) => {
      const tests = [
        ...branch.fields.flatMap(validationStatements),
        ...branch.moduleValidations.map((rule) => moduleRuleStatement(
          rule,
          branch.fields,
          branch.allFields,
          branch.schemeCode,
          querySchema,
        )),
      ];
      const statements = tests.length ? tests.join("\n    ") : "DO 0;";
      const keyword = index === 0 ? "IF" : "ELSEIF";
      const aliases = branch.moduleIds.map(sqlText).join(", ");
      return `${keyword} p_scheme_code = ${sqlText(branch.schemeCode)} AND p_module_id IN (${aliases}) THEN\n    ${statements}`;
    }).join("\n  ");
    const fallback = signalStatement("No scheme validation branch is configured for this module.");
    const sql = `CREATE PROCEDURE \`${name}\`(IN p_scheme_code VARCHAR(100), IN p_module_id VARCHAR(191), IN p_payload JSON)\nBEGIN\n  DECLARE v_message VARCHAR(128);\n  ${branchSql}\n  ELSE\n    ${fallback}\n  END IF;\nEND`;
    return { name, sql };
  });
}

function postgresText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function postgresValidationStatements(field: SchemeFieldLike): string[] {
  const key = String(field["key"] || "");
  if (!key) return [];
  const label = String(field["label"] || key);
  const expression = `(p_payload ->> ${postgresText(key)})`;
  const custom = typeof field["customValidation"] === "string" ? field["customValidation"] : "";
  const parsed = parseCustomValidation(custom, String(field["type"] || "Text"));
  if (parsed.errors.length) throw new Error(`Validation for ${label}: ${parsed.errors.join(" ")}`);
  const statements: string[] = [];
  for (const rule of parsed.rules) {
    const message = postgresText(`Custom validation failed for ${label}: ${rule.operator}.`.slice(0, 128));
    const raise = `RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = ${message};`;
    if (rule.operator === "required") {
      statements.push(`IF ${expression} IS NULL OR BTRIM(${expression}) = '' THEN ${raise} END IF;`);
      continue;
    }
    if (rule.measure === "length") {
      const length = `CHAR_LENGTH(COALESCE(${expression}, ''))`;
      if (rule.operator === "min") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${length} < ${rule.value} THEN ${raise} END IF;`);
      if (rule.operator === "max") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${length} > ${rule.value} THEN ${raise} END IF;`);
      if (rule.operator === "between") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND (${length} < ${rule.value} OR ${length} > ${rule.upperValue}) THEN ${raise} END IF;`);
      continue;
    }
    const number = `NULLIF(${expression}, '')::numeric`;
    if (rule.operator === "min") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} < ${rule.value} THEN ${raise} END IF;`);
    if (rule.operator === "max") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} > ${rule.value} THEN ${raise} END IF;`);
    if (rule.operator === "greaterThan") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} <= ${rule.value} THEN ${raise} END IF;`);
    if (rule.operator === "lessThan") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND ${number} >= ${rule.value} THEN ${raise} END IF;`);
    if (rule.operator === "between") statements.push(`IF ${expression} IS NOT NULL AND ${expression} <> '' AND (${number} < ${rule.value} OR ${number} > ${rule.upperValue}) THEN ${raise} END IF;`);
  }
  return statements;
}

export function generatePostgresValidationProcedures(schemes: SchemeLike[]): Array<{ name: string; sql: string }> {
  const grouped = new Map<string, Array<{ schemeCode: string; moduleIds: string[]; fields: SchemeFieldLike[] }>>();
  for (const scheme of schemes) {
    const schemeCode = String(scheme["code"] || "").toUpperCase();
    const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as SchemeFieldLike[] : [];
    const byFlow = new Map<string, SchemeFieldLike[]>();
    for (const field of fields) {
      const flow = String(field["flow"] || "General Submission").trim() || "General Submission";
      byFlow.set(flow, [...(byFlow.get(flow) || []), field]);
    }
    const npaFlowCount = Array.from(byFlow.keys()).filter((flow) => moduleKey(flow) === "npa").length;
    const byModule = new Map<string, { flows: string[]; fields: SchemeFieldLike[] }>();
    for (const [flow, flowFields] of byFlow) {
      const key = moduleKey(flow);
      const groupKey = key === "newcg" ? key : flow;
      const prior = byModule.get(groupKey) || { flows: [], fields: [] };
      prior.flows.push(flow);
      prior.fields.push(...flowFields);
      byModule.set(groupKey, prior);
    }
    for (const [groupKey, module] of byModule) {
      const flow = module.flows[0] || groupKey;
      const key = moduleKey(flow);
      const name = procedureName(key);
      const aliases = new Set(module.flows.flatMap(moduleIdPatterns));
      if (key === "npa" && npaFlowCount > 1) aliases.delete("npa");
      const branches = grouped.get(name) || [];
      branches.push({ schemeCode, moduleIds: Array.from(aliases), fields: module.fields });
      grouped.set(name, branches);
    }
    if (npaFlowCount > 1) {
      const npaFields = Array.from(byFlow.entries())
        .filter(([flow]) => moduleKey(flow) === "npa")
        .flatMap(([, flowFields]) => flowFields);
      const name = procedureName("npa");
      const branches = grouped.get(name) || [];
      branches.push({ schemeCode, moduleIds: ["npa"], fields: npaFields });
      grouped.set(name, branches);
    }
  }

  return Array.from(grouped.entries()).map(([name, branches]) => {
    const branchSql = branches.map((branch, index) => {
      const tests = branch.fields.flatMap(postgresValidationStatements);
      const statements = tests.length ? tests.join("\n    ") : "NULL;";
      const keyword = index === 0 ? "IF" : "ELSIF";
      const aliases = branch.moduleIds.map(postgresText).join(", ");
      return `${keyword} p_scheme_code = ${postgresText(branch.schemeCode)} AND p_module_id = ANY (ARRAY[${aliases}]::text[]) THEN\n    ${statements}`;
    }).join("\n  ");
    const fallback = "RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No scheme validation branch is configured for this module.';";
    const sql = `CREATE OR REPLACE PROCEDURE "${name}"(IN p_scheme_code text, IN p_module_id text, IN p_payload jsonb)\nLANGUAGE plpgsql\nAS $procedure$\nBEGIN\n  ${branchSql}\n  ELSE\n    ${fallback}\n  END IF;\nEND;\n$procedure$;`;
    return { name, sql };
  });
}

export function validationFieldsForModule(scheme: SchemeLike, moduleId: string): SchemeFieldLike[] {
  const fields = Array.isArray(scheme["fields"]) ? scheme["fields"] as SchemeFieldLike[] : [];
  const normalizedModuleId = moduleId.toLowerCase().replace(/[^a-z0-9]/g, "");
  const matching = fields.filter((field) => {
    const flow = String(field["flow"] || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return flow && (normalizedModuleId.includes(flow) || flow.includes(normalizedModuleId.replace(/^schemeworkflow/, "")));
  });
  return matching.length ? matching : fields;
}

export function customValidationIssues(field: SchemeFieldLike, value: unknown): string[] {
  const text = typeof field["customValidation"] === "string" ? field["customValidation"] : "";
  const parsed = parseCustomValidation(text, String(field["type"] || "Text"));
  const label = String(field["label"] || field["key"] || "Field");
  if (parsed.errors.length) return parsed.errors.map((error) => `${label}: ${error}`);
  const valueText = value === null || value === undefined ? "" : String(value).trim();
  const blank = valueText === "";
  const numericValue = Number(valueText.replace(/,/g, ""));
  const issues: string[] = [];
  for (const rule of parsed.rules) {
    if (rule.operator === "required" && blank) {
      issues.push(`${label} is required by its custom rule.`);
      continue;
    }
    if (blank || rule.operator === "required") continue;
    const actual = rule.measure === "length" ? valueText.length : numericValue;
    if (rule.measure === "number" && !Number.isFinite(numericValue)) continue;
    if (rule.operator === "min" && actual < Number(rule.value)) issues.push(`${label} must be at least ${rule.value}${rule.measure === "length" ? " characters" : ""}.`);
    if (rule.operator === "max" && actual > Number(rule.value)) issues.push(`${label} must be at most ${rule.value}${rule.measure === "length" ? " characters" : ""}.`);
    if (rule.operator === "greaterThan" && actual <= Number(rule.value)) issues.push(`${label} must be greater than ${rule.value}.`);
    if (rule.operator === "lessThan" && actual >= Number(rule.value)) issues.push(`${label} must be less than ${rule.value}.`);
    if (rule.operator === "between" && (actual < Number(rule.value) || actual > Number(rule.upperValue))) issues.push(`${label} must be between ${rule.value} and ${rule.upperValue}${rule.measure === "length" ? " characters" : ""}.`);
  }
  return issues;
}
