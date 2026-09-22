export type ApiHttpMethod = "GET" | "POST" | "PATCH";
export type ApiEndpointStatus = "published" | "draft" | "unavailable";
export type ApiPublicationStatus = "published" | "draft" | "unavailable";

export interface ApiResponseStatus {
  code: number;
  label: string;
  description?: string;
}

export interface ApiValidationError {
  httpStatus: number;
  code: string;
  field?: string;
  message: string;
}

export interface ApiRequestField {
  name: string;
  type: string;
  required: boolean;
  description: string;
  example: string;
}

export interface ApiEndpoint {
  id: string;
  name: string;
  summary: string;
  method: ApiHttpMethod;
  path: string;
  auth: string;
  requestFields: ApiRequestField[];
  responseStatus: string;
  responseStatuses?: ApiResponseStatus[];
  validationErrors?: ApiValidationError[];
  responseExample: string;
  curlExample: string;
  status: ApiEndpointStatus;
  statusReason?: string;
}

export interface ApiModule {
  id: string;
  name: string;
  shortName: string;
  description: string;
  version: string;
  status: ApiEndpointStatus;
  statusReason?: string;
  endpoints: ApiEndpoint[];
}

export interface SchemeApiDefinition {
  schemeCode: string;
  workflows?: string[];
  fields?: Array<{
    key: string;
    label: string;
    type: string;
    requirement: string;
    description?: string;
    flow?: string;
  }>;
  inputChannels?: Array<{
    label: string;
    type: string;
    enabled: boolean;
    workflows?: string;
  }>;
}
export interface ApiCollectionConfig {
  schemeCode: string;
  baseUrl: string;
  apiVersion: string;
  publishedAt: string;
  publicationStatus: ApiPublicationStatus;
  source: "api-server";
  openApiUrl: string;
  contractCheckUrl: string;
  modules: ApiModule[];
  mliAssignments?: Record<string, string[]>;
}

interface JsonSchema {
  type: string;
  format?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
}

export interface OpenApiDocument {
  openapi: "3.0.3";
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  tags: Array<{ name: string; description: string }>;
  paths: Record<string, Record<string, unknown>>;
  components: {
    securitySchemes: {
      bearerAuth: { type: "http"; scheme: "bearer" };
      mliApiKey: { type: "apiKey"; in: "header"; name: "X-MLI-API-Key" };
      mliApiSecret: { type: "apiKey"; in: "header"; name: "X-MLI-API-Secret" };
    };
  };
}

const UAT_BASE_URL = "https://uat-api.ncgtc.gov.in";

interface SchemeApiProfile {
  applicationName: string;
  applicationShortName: string;
  applicationDescription: string;
  disbursementName: string;
  disbursementShortName: string;
  disbursementDescription: string;
}

const defaultSchemeApiProfile = (schemeCode: string): SchemeApiProfile => ({
  applicationName: `${schemeCode} guarantee intake`,
  applicationShortName: "Guarantee intake",
  applicationDescription: `Application intake, validation and guarantee review for ${schemeCode}.`,
  disbursementName: `${schemeCode} disbursement`,
  disbursementShortName: "Disbursement",
  disbursementDescription: `Disbursement capture and reconciliation lifecycle for ${schemeCode}.`,
});

const schemeApiProfiles: Record<string, SchemeApiProfile> = {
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

const applicationCreateFields: ApiRequestField[] = [
  {
    name: "applicationId",
    type: "string",
    required: true,
    description: "Unique application reference from the MLI.",
    example: "SBI-EDU-2026-00418",
  },
  {
    name: "borrower.pan",
    type: "string",
    required: true,
    description: "Permanent Account Number of the primary borrower.",
    example: "ABCPK4821Q",
  },
  {
    name: "borrower.fullName",
    type: "string",
    required: true,
    description: "Name as recorded in the loan account.",
    example: "Riya Sharma",
  },
  {
    name: "loan.sanctionedAmount",
    type: "number",
    required: true,
    description: "Sanctioned loan amount in INR.",
    example: "840000",
  },
  {
    name: "loan.sanctionDate",
    type: "date",
    required: true,
    description: "Date on which the loan was sanctioned.",
    example: "2026-08-22",
  },
  {
    name: "course.code",
    type: "string",
    required: false,
    description: "Code from the current EL course master.",
    example: "ENG-UG",
  },
];

const applicationStatusFields: ApiRequestField[] = [
  {
    name: "schemeCode",
    type: "string",
    required: true,
    description: "Published scheme identifier.",
    example: "CGFEL",
  },
  {
    name: "applicationId",
    type: "string",
    required: true,
    description: "Application reference supplied during registration.",
    example: "SBI-EDU-2026-00418",
  },
];

const applicationSubmitFields: ApiRequestField[] = [
  {
    name: "applicationId",
    type: "string",
    required: true,
    description: "Application reference to submit.",
    example: "SBI-EDU-2026-00418",
  },
  {
    name: "submissionNote",
    type: "string",
    required: false,
    description: "Optional note for the review desk.",
    example: "All supporting documents verified.",
  },
];

const disbursementCreateFields: ApiRequestField[] = [
  {
    name: "disbursementId",
    type: "string",
    required: true,
    description: "Idempotent disbursement reference from the MLI.",
    example: "SBI-DIS-2026-01984",
  },
  {
    name: "guaranteeReference",
    type: "string",
    required: true,
    description: "NCGTC reference returned at application approval.",
    example: "GRT-26-008413",
  },
  {
    name: "amount",
    type: "number",
    required: true,
    description: "Amount disbursed in INR.",
    example: "420000",
  },
  {
    name: "disbursedOn",
    type: "date",
    required: true,
    description: "Value date of the disbursement.",
    example: "2026-08-25",
  },
  {
    name: "installmentNumber",
    type: "integer",
    required: false,
    description: "Installment number in the approved repayment schedule.",
    example: "1",
  },
];

const disbursementStatusFields: ApiRequestField[] = [
  {
    name: "schemeCode",
    type: "string",
    required: true,
    description: "Published scheme identifier.",
    example: "CGFEL",
  },
  {
    name: "disbursementId",
    type: "string",
    required: true,
    description: "Disbursement reference supplied by the MLI.",
    example: "SBI-DIS-2026-01984",
  },
];

const disbursementConfirmFields: ApiRequestField[] = [
  {
    name: "disbursementId",
    type: "string",
    required: true,
    description: "Disbursement reference to confirm.",
    example: "SBI-DIS-2026-01984",
  },
  {
    name: "confirmedBy",
    type: "string",
    required: true,
    description: "Operator or service identity confirming the record.",
    example: "sbi-recon-service",
  },
  {
    name: "confirmationNote",
    type: "string",
    required: false,
    description: "Optional reconciliation note.",
    example: "Matched with core banking ledger.",
  },
];

function endpoint(
  schemeCode: string,
  definition: Omit<ApiEndpoint, "curlExample" | "responseExample"> & {
    curlExample: string;
    responseExample: string;
  },
): ApiEndpoint {
  const primaryCode = Number(definition.responseStatus.split(" ")[0]) || 200;
  const defaultResponses: ApiResponseStatus[] = [
    { code: primaryCode, label: definition.responseStatus.replace(/^\d+\s*/, "") || "Success", description: "Primary response for this endpoint." },
    { code: 400, label: "Bad Request", description: "The request payload or parameters are invalid." },
    { code: 401, label: "Unauthorized", description: "Bearer authorization is missing or invalid." },
    { code: 403, label: "Forbidden", description: "The MLI is not permitted to use this endpoint." },
    { code: 404, label: "Not Found", description: "The requested record or route was not found." },
    { code: 409, label: "Conflict", description: "The request conflicts with an existing record or state." },
    { code: 500, label: "Internal Server Error", description: "The request could not be completed due to a server error." },
  ];
  const requiredFields = definition.requestFields.filter((field) => field.required).slice(0, 4);
  const defaultValidationErrors: ApiValidationError[] = [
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
  ];
  return {
    ...definition,
    auth: definition.auth === "MLI service credential"
      ? "MLI API key + API secret + bearer token"
      : definition.auth,
    responseStatuses: definition.responseStatuses?.length ? definition.responseStatuses : defaultResponses,
    validationErrors: definition.validationErrors?.length ? definition.validationErrors : defaultValidationErrors,
    curlExample: definition.curlExample
      .replaceAll("CGFEL", schemeCode)
      .replace(
        "  --header 'Authorization: Bearer <token>'",
        "  --header 'X-MLI-API-Key: <api-key>' \\\n  --header 'X-MLI-API-Secret: <api-secret>' \\\n  --header 'Authorization: Bearer <token>'",
      ),
    responseExample: definition.responseExample.replaceAll("CGFEL", schemeCode),
  };
}

function createNewCgEndpoints(schemeCode: string, status: ApiEndpointStatus): ApiEndpoint[] {
  const statusReason =
    status === "published"
      ? undefined
      : status === "draft"
        ? "This module is still in contract review for this scheme."
        : "This module has not been published for this scheme.";
  return [
    endpoint(schemeCode, {
      id: "new-cg-create",
      name: "Create application",
      summary: "Register a new education loan application for guarantee assessment.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/applications",
      auth: "MLI service credential",
      requestFields: applicationCreateFields,
      responseStatus: "201 Created",
      responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "schemeCode": "CGFEL",
  "guaranteeReference": "GRT-26-008413",
  "status": "submitted",
  "receivedAt": "2026-08-22T14:12:09Z"
}`,
      curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/applications \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{
    "applicationId": "SBI-EDU-2026-00418",
    "borrower": { "pan": "ABCPK4821Q", "fullName": "Riya Sharma" },
    "loan": { "sanctionedAmount": 840000, "sanctionDate": "2026-08-22" }
  }'`,
      status,
      statusReason,
    }),
    endpoint(schemeCode, {
      id: "new-cg-status",
      name: "Get application status",
      summary: "Read the latest processing state and guarantee reference for an application.",
      method: "GET",
      path: "/v1/schemes/{schemeCode}/applications/{applicationId}",
      auth: "MLI service credential",
      requestFields: applicationStatusFields,
      responseStatus: "200 OK",
      responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "guaranteeReference": "GRT-26-008413",
  "status": "approved",
  "coveragePercentage": 75,
  "lastUpdated": "2026-08-24T09:41:30Z"
}`,
      curlExample: `curl --request GET \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/applications/SBI-EDU-2026-00418 \\
  --header 'Authorization: Bearer <token>'`,
      status,
      statusReason,
    }),
    endpoint(schemeCode, {
      id: "new-cg-submit",
      name: "Submit for review",
      summary: "Move a validated application from draft intake to NCGTC review.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/applications/{applicationId}/submit",
      auth: "MLI service credential",
      requestFields: applicationSubmitFields,
      responseStatus: "202 Accepted",
      responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "status": "under_review",
  "submittedAt": "2026-08-24T10:03:11Z"
}`,
      curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/applications/SBI-EDU-2026-00418/submit \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{ "submissionNote": "All supporting documents verified." }'`,
      status,
      statusReason,
    }),
  ];
}

function createDisbursementEndpoints(schemeCode: string, status: ApiEndpointStatus): ApiEndpoint[] {
  const statusReason =
    status === "published"
      ? undefined
      : status === "draft"
        ? "This module is still in contract review for this scheme."
        : "This module has not been published for this scheme.";
  return [
    endpoint(schemeCode, {
      id: "disbursement-create",
      name: "Record disbursement",
      summary: "Send a disbursement event against an approved guarantee account.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/disbursements",
      auth: "MLI service credential",
      requestFields: disbursementCreateFields,
      responseStatus: "201 Created",
      responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "guaranteeReference": "GRT-26-008413",
  "amount": 420000,
  "status": "received",
  "receivedAt": "2026-08-25T16:20:44Z"
}`,
      curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/disbursements \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{
    "disbursementId": "SBI-DIS-2026-01984",
    "guaranteeReference": "GRT-26-008413",
    "amount": 420000,
    "disbursedOn": "2026-08-25"
  }'`,
      status,
      statusReason,
    }),
    endpoint(schemeCode, {
      id: "disbursement-status",
      name: "Get disbursement status",
      summary: "Retrieve the receipt and reconciliation state of a disbursement.",
      method: "GET",
      path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}",
      auth: "MLI service credential",
      requestFields: disbursementStatusFields,
      responseStatus: "200 OK",
      responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "amount": 420000,
  "status": "verified",
  "verifiedAt": "2026-08-26T11:18:06Z",
  "exceptions": []
}`,
      curlExample: `curl --request GET \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/disbursements/SBI-DIS-2026-01984 \\
  --header 'Authorization: Bearer <token>'`,
      status,
      statusReason,
    }),
    endpoint(schemeCode, {
      id: "disbursement-confirm",
      name: "Confirm reconciliation",
      summary: "Confirm that the lender has reconciled the received disbursement.",
      method: "POST",
      path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}/confirm",
      auth: "MLI service credential",
      requestFields: disbursementConfirmFields,
      responseStatus: "200 OK",
      responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "status": "verified",
  "confirmedAt": "2026-08-26T11:18:06Z"
}`,
      curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/disbursements/SBI-DIS-2026-01984/confirm \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{ "confirmedBy": "sbi-recon-service" }'`,
      status,
      statusReason,
    }),
  ];
}

function statusForScheme(schemeCode: string): ApiEndpointStatus {
  return schemeCode.trim() ? "published" : "unavailable";
}

function profileForScheme(schemeCode: string): SchemeApiProfile {
  return schemeApiProfiles[schemeCode] ?? defaultSchemeApiProfile(schemeCode);
}

function moduleFor(
  schemeCode: string,
  id: string,
  name: string,
  shortName: string,
  description: string,
  version: string,
  endpoints: ApiEndpoint[],
): ApiModule {
  const status = endpoints.some((item) => item.status === "published")
    ? "published"
    : endpoints.some((item) => item.status === "draft")
      ? "draft"
      : "unavailable";
  return {
    id,
    name,
    shortName,
    description,
    version,
    status,
    statusReason:
      status === "published"
        ? undefined
        : status === "draft"
          ? `The ${name} contract is not published for ${schemeCode} yet.`
          : `The ${name} contract is unavailable for ${schemeCode}.`,
    endpoints,
  };
}

const schemeApiOverrides = new Map<string, ApiCollectionConfig>();
export function getSchemeApiContract(schemeCode: string): ApiCollectionConfig {
  const normalizedCode = schemeCode.trim().toUpperCase();
  const override = schemeApiOverrides.get(normalizedCode);
  if (override) return cloneContract(override);
  const endpointStatus = statusForScheme(normalizedCode);
  const profile = profileForScheme(normalizedCode);
  const modules = [
    moduleFor(
      normalizedCode,
      "el-new-cg",
      profile.applicationName,
      profile.applicationShortName,
      profile.applicationDescription,
      "v1.4",
      createNewCgEndpoints(normalizedCode, endpointStatus),
    ),
    moduleFor(
      normalizedCode,
      "el-disbursement",
      profile.disbursementName,
      profile.disbursementShortName,
      profile.disbursementDescription,
      "v1.2",
      createDisbursementEndpoints(normalizedCode, endpointStatus),
    ),
  ];
  const publicationStatus: ApiPublicationStatus =
    endpointStatus === "published"
      ? "published"
      : endpointStatus === "draft"
        ? "draft"
        : "unavailable";
  return {
    schemeCode: normalizedCode,
    baseUrl: UAT_BASE_URL,
    apiVersion: "2026.08",
    publishedAt: "2026-08-26T13:10:00Z",
    publicationStatus,
    source: "api-server",
    openApiUrl: `/api/schemes/${encodeURIComponent(normalizedCode)}/openapi`,
    contractCheckUrl: `/api/schemes/${encodeURIComponent(normalizedCode)}/contract-check`,
    modules,
    mliAssignments: undefined,
  };
}

export function saveSchemeApiContract(
  schemeCode: string,
  input: { modules?: ApiModule[]; publicationStatus?: ApiPublicationStatus; mliAssignments?: Record<string, string[]>; definition?: SchemeApiDefinition },
): ApiCollectionConfig {
  const normalizedCode = schemeCode.trim().toUpperCase();
  if (!normalizedCode) throw new Error("Scheme code is required");
  const current = getSchemeApiContract(normalizedCode);
  const sourceModules = input.modules?.length ? input.modules : input.definition ? generatedDefinitionModules({ ...input.definition, schemeCode: normalizedCode }) : current.modules;
  if (!sourceModules.length) throw new Error("At least one API module is required");

  const modules = sourceModules.map((module) => {
    if (!module.id.trim() || !module.name.trim() || !module.endpoints.length) {
      throw new Error("Each API module needs an id, name and endpoint");
    }
    const endpoints = module.endpoints.map((endpointItem) => {
      if (!endpointItem.id.trim() || !endpointItem.name.trim() || !endpointItem.path.startsWith("/")) {
        throw new Error("Each API endpoint needs an id, name and absolute path");
      }
      return {
        ...endpointItem,
        id: endpointItem.id.trim(),
        name: endpointItem.name.trim(),
        path: endpointItem.path.trim(),
        requestFields: endpointItem.requestFields.map((field) => ({
          ...field,
          name: field.name.trim(),
          description: field.description?.trim() || field.name,
          example: field.example ?? "",
        })),
        responseStatuses: endpointItem.responseStatuses?.filter((status) => Number.isInteger(status.code) && status.code >= 100 && status.code <= 599).map((status) => ({
          code: status.code,
          label: status.label?.trim() || "Response",
          description: status.description?.trim(),
        })),
        validationErrors: endpointItem.validationErrors?.filter((error) => error.code?.trim() && error.message?.trim()).map((error) => ({
          httpStatus: Number.isInteger(error.httpStatus) && error.httpStatus >= 400 && error.httpStatus <= 599 ? error.httpStatus : 400,
          code: error.code.trim(),
          field: error.field?.trim() || undefined,
          message: error.message.trim(),
        })),
      };
    });
    const status: ApiEndpointStatus = module.status === "unavailable"
      ? "unavailable"
      : endpoints.some((item) => item.status === "published")
        ? "published"
        : "draft";
    const normalizedEndpoints = status === "unavailable"
      ? endpoints.map((endpointItem) => ({ ...endpointItem, status: "unavailable" as const, statusReason: "This module has been disabled for this scheme." }))
      : endpoints;
    return { ...module, id: module.id.trim(), name: module.name.trim(), shortName: module.shortName?.trim() || module.name.trim(), description: module.description?.trim() || module.name.trim(), endpoints: normalizedEndpoints, status };
  });
  const saved: ApiCollectionConfig = {
    ...current,
    publicationStatus: input.publicationStatus ?? (modules.some((module) => module.status === "published") ? "published" : "draft"),
    publishedAt: new Date().toISOString(),
    modules,
    mliAssignments: input.mliAssignments
      ? Object.fromEntries(Object.entries(input.mliAssignments).map(([mliId, endpointIds]) => [mliId, [...new Set(endpointIds.filter((endpointId) => typeof endpointId === "string" && endpointId.trim()))]]))
      : current.mliAssignments,
  };
  schemeApiOverrides.set(normalizedCode, saved);
  return cloneContract(saved);
}
export function getEndpoint(
  schemeCode: string,
  endpointId: string,
): ApiEndpoint | undefined {
  return getSchemeApiContract(schemeCode).modules
    .flatMap((module) => module.endpoints)
    .find((endpointItem) => endpointItem.id === endpointId);
}

function fieldSchema(type: string): JsonSchema {
  switch (type) {
    case "number":
      return { type: "number" };
    case "integer":
      return { type: "integer" };
    case "date":
      return { type: "string", format: "date" };
    default:
      return { type: "string" };
  }
}

function schemaFromEndpoint(endpointItem: ApiEndpoint): JsonSchema {
  if (endpointItem.id === "new-cg-create") {
    return {
      type: "object",
      required: ["applicationId", "borrower", "loan"],
      properties: {
        applicationId: { type: "string" },
        borrower: {
          type: "object",
          required: ["pan", "fullName"],
          properties: {
            pan: { type: "string" },
            fullName: { type: "string" },
          },
        },
        loan: {
          type: "object",
          required: ["sanctionedAmount", "sanctionDate"],
          properties: {
            sanctionedAmount: { type: "number" },
            sanctionDate: { type: "string", format: "date" },
          },
        },
        course: {
          type: "object",
          properties: { code: { type: "string" } },
        },
      },
    };
  }
  return {
    type: "object",
    properties: Object.fromEntries(
      endpointItem.requestFields
        .filter((field) => !endpointItem.path.includes(`{${field.name}}`))
        .map((field) => [field.name, fieldSchema(field.type)]),
    ),
    required: endpointItem.requestFields
      .filter(
        (field) =>
          field.required && !endpointItem.path.includes(`{${field.name}}`),
      )
      .map((field) => field.name),
  };
}

function responseSchema(example: string): JsonSchema {
  const value = JSON.parse(example) as Record<string, unknown>;
  const properties: Record<string, JsonSchema> = {};
  for (const [key, item] of Object.entries(value)) {
    if (Array.isArray(item)) {
      properties[key] = { type: "array", items: { type: "string" } };
    } else if (typeof item === "number") {
      properties[key] = { type: "number" };
    } else if (typeof item === "boolean") {
      properties[key] = { type: "boolean" };
    } else {
      properties[key] = { type: "string" };
    }
  }
  return { type: "object", properties };
}

function openApiOperation(endpointItem: ApiEndpoint, module: ApiModule): Record<string, unknown> {
  const responseStatuses = endpointItem.responseStatuses?.length
    ? endpointItem.responseStatuses
    : [{ code: Number(endpointItem.responseStatus.split(" ")[0]) || 200, label: endpointItem.responseStatus.replace(/^\d+\s*/, "") || "Response", description: endpointItem.responseStatus }];
  const operation: Record<string, unknown> = {
    operationId: endpointItem.id,
    tags: [module.name],
    summary: endpointItem.summary,
    security: [{ bearerAuth: [], mliApiKey: [], mliApiSecret: [] }],
    responses: Object.fromEntries(responseStatuses.map((responseStatus) => [
      String(responseStatus.code),
      {
        description: `${responseStatus.code} ${responseStatus.label}`,
        ...(responseStatus.code < 400 ? {
          content: {
            "application/json": {
              schema: responseSchema(endpointItem.responseExample),
              example: JSON.parse(endpointItem.responseExample),
            },
          },
        } : {}),
      },
    ])),
    "x-ncgtc-validation-errors": endpointItem.validationErrors || [],
  };
  const pathFields = endpointItem.requestFields.filter((field) =>
    endpointItem.path.includes(`{${field.name}}`),
  );
  if (endpointItem.method === "GET") {
    operation.parameters = pathFields.map((field) => ({
      name: field.name,
      in: "path",
      required: true,
      description: field.description,
      schema: fieldSchema(field.type),
      example: field.example,
    }));
  } else {
    operation.requestBody = {
      required: endpointItem.requestFields.some(
        (field) =>
          field.required && !endpointItem.path.includes(`{${field.name}}`),
      ),
      content: {
        "application/json": {
          schema: schemaFromEndpoint(endpointItem),
          example: JSON.parse(
            endpointItem.id === "new-cg-create"
              ? `{
  "applicationId": "SBI-EDU-2026-00418",
  "borrower": { "pan": "ABCPK4821Q", "fullName": "Riya Sharma" },
  "loan": { "sanctionedAmount": 840000, "sanctionDate": "2026-08-22" }
}`
              : endpointItem.id === "disbursement-create"
                ? `{
  "disbursementId": "SBI-DIS-2026-01984",
  "guaranteeReference": "GRT-26-008413",
  "amount": 420000,
  "disbursedOn": "2026-08-25"
}`
                : endpointItem.id === "new-cg-submit"
                  ? `{ "submissionNote": "All supporting documents verified." }`
                  : `{ "confirmedBy": "sbi-recon-service" }`,
          ),
        },
      },
    };
    operation.parameters = pathFields.map((field) => ({
      name: field.name,
      in: "path",
      required: true,
      description: field.description,
      schema: fieldSchema(field.type),
      example: field.example,
    }));
  }
  return operation;
}

export function buildOpenApiDocument(
  contract: ApiCollectionConfig,
  moduleId?: string,
): OpenApiDocument {
  const modules = moduleId
    ? contract.modules.filter((module) => module.id === moduleId)
    : contract.modules;
  const paths: Record<string, Record<string, unknown>> = {};
  for (const module of modules) {
    for (const endpointItem of module.endpoints) {
      if (endpointItem.status !== "published") continue;
      const path = endpointItem.path.replaceAll(
        "{schemeCode}",
        contract.schemeCode,
      );
      paths[path] ??= {};
      paths[path][endpointItem.method.toLowerCase()] = openApiOperation(
        endpointItem,
        module,
      );
    }
  }
  return {
    openapi: "3.0.3",
    info: {
      title: `${contract.schemeCode} scheme API`,
      version: contract.apiVersion,
      description:
        "Live OpenAPI contract served by the NCGTC API server. Only published endpoints are included in paths.",
    },
    servers: [
      { url: contract.baseUrl, description: "NCGTC UAT gateway" },
    ],
    tags: modules.map((module) => ({
      name: module.name,
      description: module.description,
    })),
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

export function validatePublishedContracts(): string[] {
  const errors: string[] = [];
  for (const schemeCode of ["CGFEL", "CGFMU", "CGSE", "ECLGS", "ECLGS5", "NEWSCHEME"]) {
    const contract = getSchemeApiContract(schemeCode);
    const openApi = buildOpenApiDocument(contract);
    for (const module of contract.modules) {
      for (const endpointItem of module.endpoints) {
        try {
          JSON.parse(endpointItem.responseExample);
        } catch {
          errors.push(`${endpointItem.id}: response example is not valid JSON`);
        }
        if (endpointItem.status !== "published") continue;
        const concretePath = endpointItem.path.replaceAll(
          "{schemeCode}",
          schemeCode,
        );
        const operation =
          openApi.paths[concretePath]?.[endpointItem.method.toLowerCase()];
        if (!operation) {
          errors.push(`${endpointItem.id}: missing from generated OpenAPI paths`);
          continue;
        }
        if ((operation as { operationId?: string }).operationId !== endpointItem.id) {
          errors.push(`${endpointItem.id}: operationId does not match registry`);
        }
      }
    }
  }
  return errors;
}

function cloneContract(contract: ApiCollectionConfig): ApiCollectionConfig {
  return {
    ...contract,
    mliAssignments: contract.mliAssignments
      ? Object.fromEntries(Object.entries(contract.mliAssignments).map(([mliId, endpointIds]) => [mliId, [...endpointIds]]))
      : undefined,
    modules: contract.modules.map((module) => ({
      ...module,
      endpoints: module.endpoints.map((endpointItem) => ({
        ...endpointItem,
        requestFields: endpointItem.requestFields.map((field) => ({ ...field })),
        responseStatuses: endpointItem.responseStatuses?.map((status) => ({ ...status })),
        validationErrors: endpointItem.validationErrors?.map((error) => ({ ...error })),
      })),
    })),
  };
}

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function generatedDefinitionModules(definition: SchemeApiDefinition): ApiModule[] {
  const schemeCode = definition.schemeCode.trim().toUpperCase();
  const fields = (definition.fields ?? []).filter((field) => field.key.trim()).map(requestFieldFromDefinition);
  const workflows = [
    ...(definition.workflows ?? []),
    ...(definition.inputChannels ?? []).flatMap((channel) => channel.enabled ? (channel.workflows ?? "").split(",") : []),
  ].map((workflow) => workflow.trim()).filter(Boolean);
  const uniqueWorkflows = [...new Set(workflows)];
  const moduleSeeds = uniqueWorkflows.length
    ? uniqueWorkflows
    : ["Application intake", "Disbursement"];
  return moduleSeeds.map((workflow, index) => {
    const workflowSlug = slug(workflow) || `workflow-${index + 1}`;
    const workflowFields = fields.filter((field) => {
      const source = (definition.fields ?? []).find((candidate) => candidate.key === field.name);
      return !source?.flow || source.flow.toLowerCase().includes(workflow.toLowerCase()) || workflow.toLowerCase().includes(source.flow.toLowerCase());
    });
    const requestFields = workflowFields.length > 0 ? workflowFields : fields;
    const endpointId = `workflow-${workflowSlug}`;
    const endpointPath = `/v1/schemes/{schemeCode}/${workflowSlug}`;
    const endpointItem = endpoint(schemeCode, {
      id: endpointId,
      name: `Submit ${workflow}`,
      summary: `Submit a ${workflow.toLowerCase()} request for ${schemeCode}.`,
      method: "POST",
      path: endpointPath,
      auth: "MLI service credential",
      requestFields,
      responseStatus: "202 Accepted",
      responseExample: `{
  "schemeCode": "${schemeCode}",
  "workflow": "${workflow}",
  "status": "received",
  "receivedAt": "2026-08-26T13:10:00Z"
}`,
      curlExample: `curl --request POST \\
  --url ${UAT_BASE_URL}/v1/schemes/${schemeCode}/${workflowSlug} \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{}'`,
      status: "draft",
      statusReason: "This generated module is awaiting administrator contract review.",
    });
    return moduleFor(
      schemeCode,
      endpointId,
      workflow,
      workflow,
      `Generated from the ${workflow} workflow definition and enabled input channels.`,
      "v1.0",
      [endpointItem],
    );
  });
}

function requestFieldFromDefinition(field: NonNullable<SchemeApiDefinition["fields"]>[number]): ApiRequestField {
  const typeMap: Record<string, string> = {
    Text: "string",
    "Long Text": "string",
    Alphanumeric: "string",
    Email: "string",
    Phone: "string",
    Number: "number",
    Decimal: "number",
    Currency: "number",
    Percentage: "number",
    Date: "date",
    DateTime: "date-time",
    List: "string",
    Boolean: "boolean",
    File: "string",
  };
  return {
    name: field.key,
    type: typeMap[field.type] ?? "string",
    required: field.requirement === "Mandatory",
    description: field.description?.trim() || `${field.label} for this scheme.`,
    example: typeMap[field.type] === "number" ? "0" : typeMap[field.type] === "boolean" ? "true" : field.type === "Date" ? "2026-08-26" : field.label,
  };
}
