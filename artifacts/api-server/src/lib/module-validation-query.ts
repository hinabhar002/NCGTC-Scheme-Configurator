import sqlParserPackage from "node-sql-parser";

const parser = new sqlParserPackage.Parser();
const allowedFunctions = new Set([
  "ABS",
  "CEIL",
  "CHAR_LENGTH",
  "COALESCE",
  "CONVERT",
  "CURDATE",
  "CURRENT_DATE",
  "FLOOR",
  "IFNULL",
  "JSON_EXTRACT",
  "JSON_UNQUOTE",
  "LENGTH",
  "LOWER",
  "NULLIF",
  "ROUND",
  "TRIM",
  "UPPER",
]);
const procedureParameters = new Set(["p_payload", "p_scheme_code", "p_module_id"]);

export type ValidationQuerySchema = Record<string, string[]>;

type SqlNode = Record<string, unknown> & { type?: string };

function asNode(value: unknown): SqlNode | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as SqlNode : null;
}

// The parser returns backtick-quoted qualifiers as { type, value } objects instead of strings.
function identifierName(value: unknown): string {
  return String(asNode(value)?.["value"] ?? value ?? "").toLowerCase();
}

function functionName(node: SqlNode): string {
  const name = asNode(node["name"]);
  const parts = Array.isArray(name?.["name"]) ? name["name"] as Array<Record<string, unknown>> : [];
  return parts.map((part) => String(part["value"] || "")).join(".").toUpperCase();
}

function visit(node: unknown, callback: (value: SqlNode) => void, seen = new Set<object>()): void {
  if (Array.isArray(node)) {
    for (const item of node) visit(item, callback, seen);
    return;
  }
  const object = asNode(node);
  if (!object || seen.has(object)) return;
  seen.add(object);
  callback(object);
  for (const value of Object.values(object)) visit(value, callback, seen);
}

function tableReferences(root: SqlNode, schema: ValidationQuerySchema): Map<string, Set<string>> {
  const from = Array.isArray(root["from"]) ? root["from"] as Array<Record<string, unknown>> : [];
  if (!from.length) throw new Error("The validation query must read at least one application table.");
  const aliases = new Map<string, Set<string>>();
  for (const source of from) {
    if (typeof source["table"] !== "string" || source["db"]) {
      throw new Error("Use tables from the current application database only; subqueries and other schemas are not allowed.");
    }
    const tableName = source["table"].toLowerCase();
    const columns = schema[tableName];
    if (!columns) throw new Error(`The validation query references a table that is not available in this application database: ${source["table"]}.`);
    const alias = String(source["as"] || source["table"]).toLowerCase();
    if (aliases.has(alias)) throw new Error(`The validation query uses the table alias ${alias} more than once.`);
    const joinType = String(source["join"] || "").toUpperCase();
    if (joinType && !["INNER JOIN", "LEFT JOIN", "RIGHT JOIN"].includes(joinType)) {
      throw new Error("Use INNER, LEFT, or RIGHT joins in module validation queries.");
    }
    aliases.set(alias, new Set(columns.map((column) => column.toLowerCase())));
  }
  return aliases;
}

function validateTree(root: SqlNode, aliases: Map<string, Set<string>>): void {
  const rootFrom = root["from"] as Array<Record<string, unknown>>;
  const joinedAliases = new Set(aliases.keys());
  visit(root, (node) => {
    const type = String(node["type"] || "").toLowerCase();
    if (type === "select" && node !== root) {
      throw new Error("Nested SELECT statements are not allowed in module validations.");
    }
    if (type === "function") {
      const name = functionName(node);
      if (!allowedFunctions.has(name)) throw new Error(`The SQL function ${name || "(unknown)"} is not allowed in module validations.`);
      if (node["over"]) throw new Error("Window functions are not allowed in module validations.");
    }
    if (type === "column_ref") {
      const column = identifierName(node["column"]);
      const qualifier = identifierName(node["table"]);
      if (!qualifier && procedureParameters.has(column)) return;
      if (column === "*" || node["db"]) throw new Error("Use explicit application fields in module validation queries.");
      if (qualifier) {
        const columns = aliases.get(qualifier);
        if (!columns) throw new Error(`The validation query references an unknown table alias: ${qualifier}.`);
        if (!columns.has(column)) throw new Error(`The validation query references an unknown field: ${qualifier}.${column}.`);
        return;
      }
      if (procedureParameters.has(column)) return;
      const matches = Array.from(aliases.values()).filter((columns) => columns.has(column));
      if (!matches.length) throw new Error(`The validation query references a field that is not present in its application tables: ${column}.`);
      if (matches.length > 1 && rootFrom.length > 1) {
        throw new Error(`Qualify ${column} with its table alias because more than one joined table has that field.`);
      }
    }
    if (["var", "user_variable", "system_variable", "into", "outfile", "dumpfile", "load_file", "assignment"].includes(type)) {
      throw new Error("Variables, file access, and data-changing expressions are not allowed in module validations.");
    }
  });

  for (const source of rootFrom) {
    if (source["join"] && !source["on"] && !source["using"]) {
      throw new Error("Every joined table must have an ON or USING condition.");
    }
    if (Array.isArray(source["using"])) {
      const currentAlias = String(source["as"] || source["table"]).toLowerCase();
      const currentColumns = aliases.get(currentAlias) || new Set<string>();
      const joinedColumns = Array.from(aliases.entries())
        .filter(([alias]) => alias !== currentAlias)
        .map(([, columns]) => columns);
      for (const usingField of source["using"] as unknown[]) {
        const column = String(asNode(usingField)?.["value"] || "").toLowerCase();
        if (!column || !currentColumns.has(column) || !joinedColumns.some((columns) => columns.has(column))) {
          throw new Error(`The USING field ${column || "(unknown)"} must exist in both joined application tables.`);
        }
      }
    }
  }
}

function parseValidatedModuleValidationQuery(
  input: string,
  schema: ValidationQuerySchema,
): SqlNode {
  const sql = input.trim().replace(/;\s*$/, "").trim();
  if (!sql) throw new Error("Enter a read-only SELECT query for this module validation.");
  if (sql.length > 12000) throw new Error("Module validation queries must be 12,000 characters or fewer.");
  if (sql.includes(";") || /--|\/\*|\*\/|(^|\s)#/.test(sql)) {
    throw new Error("Use one SQL query without comments or statement separators.");
  }
  let parsed: unknown;
  try {
    parsed = parser.astify(sql, { database: "MySQL" });
  } catch {
    throw new Error("The module validation query is not valid MySQL SELECT syntax.");
  }
  if (Array.isArray(parsed)) throw new Error("Only one read-only SELECT query is allowed.");
  const root = asNode(parsed);
  if (!root || String(root["type"] || "").toLowerCase() !== "select") {
    throw new Error("Module validations accept SELECT queries only.");
  }
  const projection = Array.isArray(root["columns"]) ? root["columns"] as Array<Record<string, unknown>> : [];
  const expression = asNode(projection[0]?.["expr"]);
  if (
    projection.length !== 1 ||
    expression?.["type"] !== "number" ||
    String(expression["value"]) !== "1" ||
    root["with"] ||
    root["distinct"] ||
    root["groupby"] ||
    root["having"] ||
    root["orderby"] ||
    root["limit"] ||
    root["locking_read"] ||
    root["window"] ||
    root["_next"] ||
    root["set_op"] ||
    Object.keys(asNode(root["into"]) || {}).some((key) => key !== "position")
  ) {
    throw new Error("Write the query as SELECT 1 FROM ... WHERE ...; one matching row will block the submission.");
  }
  const aliases = tableReferences(root, schema);
  validateTree(root, aliases);
  return root;
}

function sqlForTree(root: SqlNode): string {
  return parser.sqlify(root as unknown as Parameters<typeof parser.sqlify>[0], { database: "MySQL" }).replace(/;\s*$/, "");
}

export function validateModuleValidationQuery(
  input: string,
  schema: ValidationQuerySchema,
): string {
  return sqlForTree(parseValidatedModuleValidationQuery(input, schema));
}

export function prepareModuleValidationTestQuery(
  input: string,
  schema: ValidationQuerySchema,
  values: { payload: Record<string, unknown>; schemeCode: string; moduleId: string },
): { querySql: string; parameters: string[] } {
  const root = parseValidatedModuleValidationQuery(input, schema);
  const parameters: string[] = [];
  const parameterValues: Record<string, string> = {
    p_payload: JSON.stringify(values.payload),
    p_scheme_code: values.schemeCode,
    p_module_id: values.moduleId,
  };

  function replaceParameters(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(replaceParameters);
    const current = asNode(node);
    if (!current) return node;
    if (
      String(current["type"] || "").toLowerCase() === "column_ref" &&
      !current["table"] &&
      !current["db"]
    ) {
      const name = String(current["column"] || "").toLowerCase();
      if (procedureParameters.has(name)) {
        parameters.push(parameterValues[name]);
        if (name === "p_payload") {
          return {
            type: "cast",
            keyword: "cast",
            expr: { type: "origin", value: "?" },
            symbol: "as",
            target: [{ dataType: "JSON" }],
          };
        }
        return { type: "origin", value: "?" };
      }
    }
    for (const [key, value] of Object.entries(current)) {
      current[key] = replaceParameters(value);
    }
    return current;
  }

  const parameterized = replaceParameters(root) as SqlNode;
  return { querySql: sqlForTree(parameterized), parameters };
}

export function previewModuleValidationBranch(
  queryText: string,
  failureMessage: string,
  schemeCode: string,
  schema: ValidationQuerySchema,
): { querySql: string; branchSql: string } {
  const querySql = validateModuleValidationQuery(queryText, schema);
  const normalizedCode = schemeCode.trim().toUpperCase();
  const message = failureMessage.trim();
  if (!normalizedCode) throw new Error("A scheme code is required to preview this module validation.");
  if (!message) throw new Error("A block message is required to preview this module validation.");
  const encode = (value: string) => {
    const hex = Buffer.from(value.slice(0, 128), "utf8").toString("hex");
    return `CONVERT(0x${hex || "00"} USING utf8mb4)`;
  };
  return {
    querySql,
    branchSql: [
      `IF p_scheme_code = ${encode(normalizedCode)} THEN`,
      `  IF EXISTS (${querySql}) THEN`,
      `    SET v_message = ${encode(message)};`,
      "    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_message;",
      "  END IF;",
      "END IF;",
    ].join("\n"),
  };
}
