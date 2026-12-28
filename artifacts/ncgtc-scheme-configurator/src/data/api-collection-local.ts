import type {
  ApiCollectionConfig,
  ApiEndpoint,
  ApiModule,
  ApiRequestField,
  ApiResponseStatus,
  OpenApiDocument,
  SchemeApiDefinition,
} from "./api-collection";

const UAT_BASE_URL = "https://uat-api.ncgtc.gov.in";
const STORAGE_KEY_PREFIX = "ncgtc-api-collection:";

type ApiCollectionSaveInput = Partial<
  Pick<ApiCollectionConfig, "modules" | "publicationStatus" | "mliAssignments">
> & { definition?: SchemeApiDefinition };

type SchemeApiProfile = {
  applicationName: string;
  applicationShortName: string;
  applicationDescription: string;
  disbursementName: string;
  disbursementShortName: string;
  disbursementDescription: string;
};

const schemeProfiles: Record<string, Partial<SchemeApiProfile>> = {
  CGFEL: {
    applicationName: "Education guarantee intake",
    applicationShortName: "Education intake",
    applicationDescription: "Education loan application intake, validation and guarantee review.",
    disbursementName: "Education loan disbursement",
    disbursementShortName: "Education disbursement",
    disbursementDescription: "Education loan disbursement capture and reconciliation lifecycle.",
  },
  CGSE: {
    applicationName: "Skill development guarantee intake",
    applicationShortName: "Skill intake",
    applicationDescription: "Skill development loan intake, validation and guarantee review.",
    disbursementName: "Skill development disbursement",
    disbursementShortName: "Skill disbursement",
    disbursementDescription: "Skill development disbursement capture and reconciliation lifecycle.",
  },
  CGFMU: {
    applicationName: "Micro unit guarantee intake",
    applicationShortName: "Micro unit intake",
    applicationDescription: "Micro unit loan intake, validation and guarantee review.",
    disbursementName: "Micro unit disbursement",
    disbursementShortName: "Micro unit disbursement",
    disbursementDescription: "Micro unit disbursement capture and reconciliation lifecycle.",
  },
  ECLGS: {
    applicationName: "ECLGS guarantee intake",
    applicationShortName: "ECLGS intake",
    applicationDescription: "Emergency credit guarantee application intake and validation.",
    disbursementName: "ECLGS disbursement",
    disbursementShortName: "ECLGS disbursement",
    disbursementDescription: "Emergency credit disbursement capture and reconciliation lifecycle.",
  },
  ECLGS5: {
    applicationName: "ECLGS 5.0 guarantee intake",
    applicationShortName: "ECLGS 5.0 intake",
    applicationDescription: "ECLGS 5.0 application intake, validation and guarantee review.",
    disbursementName: "ECLGS 5.0 disbursement",
    disbursementShortName: "ECLGS 5.0 disbursement",
    disbursementDescription: "ECLGS 5.0 disbursement capture and reconciliation lifecycle.",
  },
  CGSS: {
    applicationName: "Startup guarantee intake",
    applicationShortName: "Startup intake",
    applicationDescription: "Startup guarantee application intake, validation and review.",
    disbursementName: "Startup disbursement",
    disbursementShortName: "Startup disbursement",
    disbursementDescription: "Startup disbursement capture and reconciliation lifecycle.",
  },
  CGFF: {
    applicationName: "Factoring guarantee intake",
    applicationShortName: "Factoring intake",
    applicationDescription: "Factoring guarantee application intake, validation and review.",
    disbursementName: "Factoring disbursement",
    disbursementShortName: "Factoring disbursement",
    disbursementDescription: "Factoring disbursement capture and reconciliation lifecycle.",
  },
};

const requestFields = {
  applicationCreate: [
    ["applicationId", "string", true, "Unique application reference from the MLI.", "SBI-EDU-2026-00418"],
    ["borrower.pan", "string", true, "Permanent Account Number of the primary borrower.", "ABCPK4821Q"],
    ["borrower.fullName", "string", true, "Name as recorded in the loan account.", "Riya Sharma"],
    ["loan.sanctionedAmount", "number", true, "Sanctioned loan amount in INR.", "840000"],
    ["loan.sanctionDate", "date", true, "Date on which the loan was sanctioned.", "2026-08-22"],
    ["course.code", "string", false, "Code from the current EL course master.", "ENG-UG"],
  ],
  applicationStatus: [
    ["schemeCode", "string", true, "Published scheme identifier.", "CGFEL"],
    ["applicationId", "string", true, "Application reference supplied during registration.", "SBI-EDU-2026-00418"],
  ],
  applicationSubmit: [
    ["applicationId", "string", true, "Application reference to submit.", "SBI-EDU-2026-00418"],
    ["submissionNote", "string", false, "Optional note for the review desk.", "All supporting documents verified."],
  ],
  disbursementCreate: [
    ["disbursementId", "string", true, "Idempotent disbursement reference from the MLI.", "SBI-DIS-2026-01984"],
    ["guaranteeReference", "string", true, "NCGTC reference returned at application approval.", "GRT-26-008413"],
    ["amount", "number", true, "Amount disbursed in INR.", "420000"],
    ["disbursedOn", "date", true, "Value date of the disbursement.", "2026-08-25"],
    ["installmentNumber", "integer", false, "Installment number in the approved repayment schedule.", "1"],
  ],
  disbursementStatus: [
    ["schemeCode", "string", true, "Published scheme identifier.", "CGFEL"],
    ["disbursementId", "string", true, "Disbursement reference supplied by the MLI.", "SBI-DIS-2026-01984"],
  ],
  disbursementConfirm: [
    ["disbursementId", "string", true, "Disbursement reference to confirm.", "SBI-DIS-2026-01984"],
    ["confirmedBy", "string", true, "Operator or service identity confirming the record.", "sbi-recon-service"],
    ["confirmationNote", "string", false, "Optional reconciliation note.", "Matched with core banking ledger."],
  ],
} as const;

function fields(rows: readonly (readonly [string, string, boolean, string, string])[]): ApiRequestField[] {
  return rows.map(([name, type, required, description, example]) => ({
    name,
    type,
    required,
    description,
    example,
  }));
}

function responseStatuses(primary: string): ApiResponseStatus[] {
  const primaryCode = Number(primary.split(" ")[0]) || 200;
  return [
    { code: primaryCode, label: primary.replace(/^\d+\s*/, ""), description: "Primary response for this endpoint." },
    { code: 400, label: "Bad Request", description: "The request payload or parameters are invalid." },
    { code: 401, label: "Unauthorized", description: "Bearer authorization is missing or invalid." },
    { code: 403, label: "Forbidden", description: "The MLI is not permitted to use this endpoint." },
    { code: 404, label: "Not Found", description: "The requested record or route was not found." },
    { code: 409, label: "Conflict", description: "The request conflicts with an existing record or state." },
    { code: 500, label: "Internal Server Error", description: "The request could not be completed due to a server error." },
  ];
}

function createEndpoint(
  schemeCode: string,
  definition: Omit<ApiEndpoint, "responseStatuses" | "validationErrors">,
): ApiEndpoint {
  const requiredFields = definition.requestFields.filter((field) => field.required).slice(0, 4);
  return {
    ...definition,
    auth: "MLI API key + API secret + bearer token",
    responseStatuses: responseStatuses(definition.responseStatus),
    validationErrors: [
      ...requiredFields.map((field, index) => ({
        httpStatus: 400,
        code: `VAL-${String(index + 1).padStart(3, "0")}`,
        field: field.name,
        message: `${field.name} is required.`,
      })),
      { httpStatus: 400, code: "VAL-INVALID", message: "One or more values do not match the field format or allowed range." },
      { httpStatus: 401, code: "AUTH-001", message: "Bearer authorization is missing or invalid." },
      { httpStatus: 403, code: "ACCESS-001", message: "This API has not been assigned to the requesting MLI." },
      { httpStatus: 409, code: "STATE-001", message: "The request cannot be processed in the current record state." },
    ],
    curlExample: definition.curlExample
      .replaceAll("CGFEL", schemeCode)
      .replace(
        "  --header 'Authorization: Bearer <token>'",
        "  --header 'X-MLI-API-Key: <api-key>' \\\n  --header 'X-MLI-API-Secret: <api-secret>' \\\n  --header 'Authorization: Bearer <token>'",
      ),
    responseExample: definition.responseExample.replaceAll("CGFEL", schemeCode),
  };
}

function defaultProfile(schemeCode: string): SchemeApiProfile {
  return {
    applicationName: `${schemeCode} guarantee intake`,
    applicationShortName: "Guarantee intake",
    applicationDescription: `Application intake, validation and guarantee review for ${schemeCode}.`,
    disbursementName: `${schemeCode} disbursement`,
    disbursementShortName: "Disbursement",
    disbursementDescription: `Disbursement capture and reconciliation lifecycle for ${schemeCode}.`,
    ...schemeProfiles[schemeCode],
  };
}

function createDefaultModules(schemeCode: string): ApiModule[] {
  const profile = defaultProfile(schemeCode);
  const application = [
    createEndpoint(schemeCode, {
      id: "new-cg-create",
      name: "Create application",
      summary: "Register a new education loan application for guarantee assessment.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/applications",
      auth: "MLI service credential",
      requestFields: fields(requestFields.applicationCreate),
      responseStatus: "201 Created",
      responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "schemeCode": "CGFEL",
  "guaranteeReference": "GRT-26-008413",
  "status": "submitted",
  "receivedAt": "2026-08-22T14:12:09Z"
}`,
      curlExample: `curl --request POST \\
  --url ${UAT_BASE_URL}/v1/schemes/CGFEL/applications \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{"applicationId":"SBI-EDU-2026-00418","borrower":{"pan":"ABCPK4821Q","fullName":"Riya Sharma"},"loan":{"sanctionedAmount":840000,"sanctionDate":"2026-08-22"}}`,
      status: "published",
    }),
    createEndpoint(schemeCode, {
      id: "new-cg-status",
      name: "Get application status",
      summary: "Read the latest processing state and guarantee reference for an application.",
      method: "GET",
      path: "/v1/schemes/{schemeCode}/applications/{applicationId}",
      auth: "MLI service credential",
      requestFields: fields(requestFields.applicationStatus),
      responseStatus: "200 OK",
      responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "guaranteeReference": "GRT-26-008413",
  "status": "approved",
  "coveragePercentage": 75,
  "lastUpdated": "2026-08-24T09:41:30Z"
}`,
      curlExample: `curl --request GET \\
  --url ${UAT_BASE_URL}/v1/schemes/CGFEL/applications/SBI-EDU-2026-00418 \\
  --header 'Authorization: Bearer <token>'`,
      status: "published",
    }),
    createEndpoint(schemeCode, {
      id: "new-cg-submit",
      name: "Submit for review",
      summary: "Move a validated application from draft intake to NCGTC review.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/applications/{applicationId}/submit",
      auth: "MLI service credential",
      requestFields: fields(requestFields.applicationSubmit),
      responseStatus: "202 Accepted",
      responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "status": "under_review",
  "submittedAt": "2026-08-24T10:03:11Z"
}`,
      curlExample: `curl --request POST \\
  --url ${UAT_BASE_URL}/v1/schemes/CGFEL/applications/SBI-EDU-2026-00418/submit \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{"submissionNote":"All supporting documents verified."}'`,
      status: "published",
    }),
  ];
  const disbursement = [
    createEndpoint(schemeCode, {
      id: "disbursement-create",
      name: "Record disbursement",
      summary: "Send a disbursement event against an approved guarantee account.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/disbursements",
      auth: "MLI service credential",
      requestFields: fields(requestFields.disbursementCreate),
      responseStatus: "201 Created",
      responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "guaranteeReference": "GRT-26-008413",
  "amount": 420000,
  "status": "received",
  "receivedAt": "2026-08-25T16:20:44Z"
}`,
      curlExample: `curl --request POST \\
  --url ${UAT_BASE_URL}/v1/schemes/CGFEL/disbursements \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{"disbursementId":"SBI-DIS-2026-01984","guaranteeReference":"GRT-26-008413","amount":420000,"disbursedOn":"2026-08-25"}'`,
      status: "published",
    }),
    createEndpoint(schemeCode, {
      id: "disbursement-status",
      name: "Get disbursement status",
      summary: "Retrieve the receipt and reconciliation state of a disbursement.",
      method: "GET",
      path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}",
      auth: "MLI service credential",
      requestFields: fields(requestFields.disbursementStatus),
      responseStatus: "200 OK",
      responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "amount": 420000,
  "status": "verified",
  "verifiedAt": "2026-08-26T11:18:06Z",
  "exceptions": []
}`,
      curlExample: `curl --request GET \\
  --url ${UAT_BASE_URL}/v1/schemes/CGFEL/disbursements/SBI-DIS-2026-01984 \\
  --header 'Authorization: Bearer <token>'`,
      status: "published",
    }),
    createEndpoint(schemeCode, {
      id: "disbursement-confirm",
      name: "Confirm reconciliation",
      summary: "Confirm that the lender has reconciled the received disbursement.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}/confirm",
      auth: "MLI service credential",
      requestFields: fields(requestFields.disbursementConfirm),
      responseStatus: "200 OK",
      responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "status": "verified",
  "confirmedAt": "2026-08-26T11:18:06Z"
}`,
      curlExample: `curl --request POST \\
  --url ${UAT_BASE_URL}/v1/schemes/CGFEL/disbursements/SBI-DIS-2026-01984/confirm \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{"confirmedBy":"sbi-recon-service"}'`,
      status: "published",
    }),
  ];

  return [
    {
      id: "el-new-cg",
      name: profile.applicationName,
      shortName: profile.applicationShortName,
      description: profile.applicationDescription,
      version: "v1.4",
      status: "published",
      endpoints: application,
    },
    {
      id: "el-disbursement",
      name: profile.disbursementName,
      shortName: profile.disbursementShortName,
      description: profile.disbursementDescription,
      version: "v1.2",
      status: "published",
      endpoints: disbursement,
    },
  ];
}

function normalizeSchemeCode(schemeCode: string): string {
  const normalized = schemeCode.trim().toUpperCase();
  if (!normalized) throw new Error("Scheme code is required.");
  return normalized;
}

function getStorage(): Storage {
  if (typeof window === "undefined" || !window.localStorage) {
    throw new Error("Browser storage is unavailable; this contract cannot be loaded or saved.");
  }
  return window.localStorage;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function defaultContract(schemeCode: string): ApiCollectionConfig {
  return {
    schemeCode,
    baseUrl: UAT_BASE_URL,
    apiVersion: "2026.08",
    publishedAt: "2026-08-26T13:10:00Z",
    publicationStatus: "published",
    source: "local-browser",
    openApiUrl: "",
    contractCheckUrl: "",
    modules: createDefaultModules(schemeCode),
  };
}

function storedContract(schemeCode: string): ApiCollectionConfig | null {
  const serialized = getStorage().getItem(`${STORAGE_KEY_PREFIX}${encodeURIComponent(schemeCode)}`);
  if (!serialized) return null;
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error(`The saved ${schemeCode} API contract is not valid JSON. Clear its browser storage to restore defaults.`);
  }
  if (
    !value ||
    typeof value !== "object" ||
    !Array.isArray((value as ApiCollectionConfig).modules) ||
    (value as ApiCollectionConfig).schemeCode !== schemeCode
  ) {
    throw new Error(`The saved ${schemeCode} API contract has an invalid structure.`);
  }
  return { ...(value as ApiCollectionConfig), source: "local-browser" };
}

export function getLocalApiCollectionConfig(schemeCode: string): ApiCollectionConfig {
  const normalizedCode = normalizeSchemeCode(schemeCode);
  return clone(storedContract(normalizedCode) ?? defaultContract(normalizedCode));
}

export function hasSavedLocalApiCollectionConfig(schemeCode: string): boolean {
  return storedContract(normalizeSchemeCode(schemeCode)) !== null;
}

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function generatedDefinitionModules(definition: SchemeApiDefinition): ApiModule[] {
  const schemeCode = normalizeSchemeCode(definition.schemeCode);
  const typeMap: Record<string, string> = {
    Text: "string", "Long Text": "string", Alphanumeric: "string", Email: "string", Phone: "string",
    Number: "number", Decimal: "number", Currency: "number", Percentage: "number",
    Date: "date", DateTime: "date-time", List: "string", Boolean: "boolean", File: "string",
  };
  const fields = (definition.fields ?? []).filter((field) => field.key.trim()).map((field) => ({
    name: field.key,
    type: typeMap[field.type] ?? "string",
    required: field.requirement === "Mandatory",
    description: field.description?.trim() || `${field.label} for this scheme.`,
    example: typeMap[field.type] === "number" ? "0" : typeMap[field.type] === "boolean" ? "true" : field.type === "Date" ? "2026-08-26" : field.label,
  }));
  const workflows = [
    ...(definition.workflows ?? []),
    ...(definition.inputChannels ?? []).flatMap((channel) => channel.enabled ? (channel.workflows ?? "").split(",") : []),
  ].map((workflow) => workflow.trim()).filter(Boolean);
  const uniqueWorkflows = [...new Set(workflows)];
  return (uniqueWorkflows.length ? uniqueWorkflows : ["Application intake", "Disbursement"]).map((workflow, index) => {
    const workflowSlug = slug(workflow) || `workflow-${index + 1}`;
    const workflowFields = fields.filter((field) => {
      const source = (definition.fields ?? []).find((candidate) => candidate.key === field.name);
      return !source?.flow || source.flow.toLowerCase().includes(workflow.toLowerCase()) || workflow.toLowerCase().includes(source.flow.toLowerCase());
    });
    const selectedFields = workflowFields.length > 0 ? workflowFields : fields;
    const id = `workflow-${workflowSlug}`;
    const endpoint: ApiEndpoint = {
      id,
      name: `Submit ${workflow}`,
      summary: `Submit a ${workflow.toLowerCase()} request for ${schemeCode}.`,
      method: "POST",
      path: `/v1/schemes/{schemeCode}/${workflowSlug}`,
      auth: "MLI service credential",
      requestFields: selectedFields,
      responseStatus: "202 Accepted",
      responseExample: JSON.stringify({ schemeCode, workflow, status: "received", receivedAt: "2026-08-26T13:10:00Z" }, null, 2),
      curlExample: `curl --request POST \\\n  --url ${UAT_BASE_URL}/v1/schemes/${schemeCode}/${workflowSlug} \\\n  --header 'Authorization: Bearer <token>' \\\n  --header 'Content-Type: application/json' \\\n  --data '{}'`,
      status: "draft",
      statusReason: "This generated module is awaiting administrator contract review.",
    };
    return {
      id,
      name: workflow,
      shortName: workflow,
      description: `Generated from the ${workflow} workflow definition and enabled input channels.`,
      version: "v1.0",
      status: "draft" as const,
      statusReason: `The ${workflow} contract is not published for ${schemeCode} yet.`,
      endpoints: [endpoint],
    };
  });
}

export function appendGeneratedWorkflowModules(
  schemeCode: string,
  definition: SchemeApiDefinition,
): ApiCollectionConfig {
  const normalizedCode = normalizeSchemeCode(schemeCode);
  const current = getLocalApiCollectionConfig(normalizedCode);
  const fields = definition.fields ?? [];
  const workflowsWithFields = (definition.workflows ?? []).filter((workflow) => {
    const workflowName = workflow.trim().toLowerCase();
    return fields.some((field) => {
      const fieldFlow = field.flow?.trim().toLowerCase();
      return Boolean(fieldFlow && (
        fieldFlow === workflowName ||
        fieldFlow.includes(workflowName) ||
        workflowName.includes(fieldFlow)
      ));
    });
  });
  if (!workflowsWithFields.length) return current;

  const generated = generatedDefinitionModules({
    ...definition,
    schemeCode: normalizedCode,
    workflows: workflowsWithFields,
    inputChannels: [],
  });
  const existingIds = new Set(current.modules.map((module) => module.id));
  const existingNames = new Set(current.modules.map((module) => slug(module.shortName || module.name)));
  const additions = generated.filter((module) =>
    !existingIds.has(module.id) && !existingNames.has(slug(module.shortName || module.name)),
  );
  if (!additions.length) return current;

  return saveLocalApiCollectionConfig(normalizedCode, {
    modules: [...current.modules, ...additions],
    publicationStatus: current.publicationStatus,
  });
}

export function saveLocalApiCollectionConfig(
  schemeCode: string,
  input: ApiCollectionSaveInput,
): ApiCollectionConfig {
  const normalizedCode = normalizeSchemeCode(schemeCode);
  const current = getLocalApiCollectionConfig(normalizedCode);
  const sourceModules = input.modules?.length
    ? input.modules
    : input.definition
      ? generatedDefinitionModules({ ...input.definition, schemeCode: normalizedCode })
      : current.modules;
  if (!sourceModules.length) throw new Error("At least one API module is required.");
  const modules = sourceModules.map((module) => {
    if (!module.id.trim() || !module.name.trim() || !module.endpoints.length) {
      throw new Error("Each API module needs an id, name and endpoint.");
    }
    const endpoints = module.endpoints.map((endpoint) => {
      if (!endpoint.id.trim() || !endpoint.name.trim() || !endpoint.path.startsWith("/")) {
        throw new Error("Each API endpoint needs an id, name and absolute path.");
      }
      return {
        ...endpoint,
        id: endpoint.id.trim(),
        name: endpoint.name.trim(),
        path: endpoint.path.trim(),
        requestFields: endpoint.requestFields.map((field) => ({
          ...field,
          name: field.name.trim(),
          description: field.description?.trim() || field.name,
          example: field.example ?? "",
        })),
        responseStatuses: endpoint.responseStatuses?.filter((status) => Number.isInteger(status.code) && status.code >= 100 && status.code <= 599),
      };
    });
    const status: ApiModule["status"] = module.status === "unavailable"
      ? "unavailable"
      : endpoints.some((endpoint) => endpoint.status === "published")
        ? "published"
        : "draft";
    const normalizedEndpoints = status === "unavailable"
      ? endpoints.map((endpoint) => ({ ...endpoint, status: "unavailable" as const, statusReason: "This module has been disabled for this scheme." }))
      : endpoints;
    return {
      ...module,
      id: module.id.trim(),
      name: module.name.trim(),
      shortName: module.shortName?.trim() || module.name.trim(),
      description: module.description?.trim() || module.name.trim(),
      endpoints: normalizedEndpoints,
      status,
    };
  });
  const nextConfig: ApiCollectionConfig = {
    ...current,
    source: "local-browser",
    publicationStatus: input.publicationStatus ?? (modules.some((module) => module.status === "published") ? "published" : "draft"),
    publishedAt: new Date().toISOString(),
    modules,
    mliAssignments: input.mliAssignments
      ? Object.fromEntries(Object.entries(input.mliAssignments).map(([mliId, endpointIds]) => [
        mliId,
        [...new Set(endpointIds.filter((endpointId) => typeof endpointId === "string" && endpointId.trim()))],
      ]))
      : current.mliAssignments,
  };
  getStorage().setItem(`${STORAGE_KEY_PREFIX}${encodeURIComponent(normalizedCode)}`, JSON.stringify(nextConfig));
  return clone(nextConfig);
}

function fieldSchema(type: string): Record<string, unknown> {
  if (type === "number") return { type: "number" };
  if (type === "integer") return { type: "integer" };
  if (type === "date") return { type: "string", format: "date" };
  if (type === "date-time") return { type: "string", format: "date-time" };
  if (type === "boolean") return { type: "boolean" };
  return { type: "string" };
}

function endpointRequestSchema(endpoint: ApiEndpoint): Record<string, unknown> {
  if (endpoint.id === "new-cg-create") {
    return {
      type: "object",
      required: ["applicationId", "borrower", "loan"],
      properties: {
        applicationId: { type: "string" },
        borrower: { type: "object", required: ["pan", "fullName"], properties: { pan: { type: "string" }, fullName: { type: "string" } } },
        loan: { type: "object", required: ["sanctionedAmount", "sanctionDate"], properties: { sanctionedAmount: { type: "number" }, sanctionDate: { type: "string", format: "date" } } },
        course: { type: "object", properties: { code: { type: "string" } } },
      },
    };
  }
  const bodyFields = endpoint.requestFields.filter((field) => !endpoint.path.includes(`{${field.name}}`));
  return {
    type: "object",
    properties: Object.fromEntries(bodyFields.map((field) => [field.name, fieldSchema(field.type)])),
    required: bodyFields.filter((field) => field.required).map((field) => field.name),
  };
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function responseSchema(example: unknown): Record<string, unknown> {
  if (!example || typeof example !== "object" || Array.isArray(example)) return { type: "object" };
  const properties = Object.fromEntries(Object.entries(example).map(([key, value]) => [
    key,
    Array.isArray(value)
      ? { type: "array", items: { type: "string" } }
      : { type: typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string" },
  ]));
  return { type: "object", properties };
}

function openApiOperation(endpoint: ApiEndpoint, module: ApiModule): Record<string, unknown> {
  const statuses = endpoint.responseStatuses?.length
    ? endpoint.responseStatuses
    : [{ code: Number(endpoint.responseStatus.split(" ")[0]) || 200, label: endpoint.responseStatus.replace(/^\d+\s*/, "") || "Response" }];
  const operation: Record<string, unknown> = {
    operationId: endpoint.id,
    tags: [module.name],
    summary: endpoint.summary,
    security: [{ bearerAuth: [], mliApiKey: [], mliApiSecret: [] }],
    responses: Object.fromEntries(statuses.map((status) => {
      const body = safeJson(endpoint.responseExample);
      return [
        String(status.code),
        {
          description: `${status.code} ${status.label}`,
          ...(status.code < 400 && body !== undefined
            ? { content: { "application/json": { schema: responseSchema(body), example: body } } }
            : {}),
        },
      ];
    })),
  };
  const pathFields = endpoint.requestFields.filter((field) => endpoint.path.includes(`{${field.name}}`));
  const parameters = pathFields.map((field) => ({
    name: field.name,
    in: "path",
    required: true,
    description: field.description,
    schema: fieldSchema(field.type),
    example: field.example,
  }));
  if (endpoint.method !== "GET") {
    const body = safeJson(endpoint.responseExample);
    const example = endpoint.id === "new-cg-create"
      ? { applicationId: "SBI-EDU-2026-00418", borrower: { pan: "ABCPK4821Q", fullName: "Riya Sharma" }, loan: { sanctionedAmount: 840000, sanctionDate: "2026-08-22" } }
      : endpoint.id === "disbursement-create"
        ? { disbursementId: "SBI-DIS-2026-01984", guaranteeReference: "GRT-26-008413", amount: 420000, disbursedOn: "2026-08-25" }
        : endpoint.id === "new-cg-submit"
          ? { submissionNote: "All supporting documents verified." }
          : endpoint.id === "disbursement-confirm"
            ? { confirmedBy: "sbi-recon-service" }
            : body && typeof body === "object" && !Array.isArray(body) ? body : {};
    operation.requestBody = {
      required: endpoint.requestFields.some((field) => field.required && !endpoint.path.includes(`{${field.name}}`)),
      content: { "application/json": { schema: endpointRequestSchema(endpoint), example } },
    };
  }
  operation.parameters = parameters;
  return operation;
}

export function buildLocalOpenApiDocument(config: ApiCollectionConfig): OpenApiDocument {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const module of config.modules) {
    for (const endpoint of module.endpoints) {
      if (endpoint.status !== "published") continue;
      const path = endpoint.path.replaceAll("{schemeCode}", config.schemeCode);
      paths[path] ??= {};
      paths[path][endpoint.method.toLowerCase()] = openApiOperation(endpoint, module);
    }
  }
  return {
    openapi: "3.0.3",
    info: {
      title: `${config.schemeCode} scheme API`,
      version: config.apiVersion,
      description: "Locally generated OpenAPI contract from the hardcoded scheme definition and browser-saved edits. Only published endpoints are included.",
    },
    servers: [{ url: config.baseUrl, description: "NCGTC UAT gateway" }],
    tags: config.modules.map((module) => ({ name: module.name, description: module.description })),
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer" },
        mliApiKey: { type: "apiKey", in: "header", name: "X-MLI-API-Key" },
        mliApiSecret: { type: "apiKey", in: "header", name: "X-MLI-API-Secret" },
      },
    },
    paths,
  };
}
