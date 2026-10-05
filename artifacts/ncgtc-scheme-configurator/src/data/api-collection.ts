import { readBrowserValue, writeBrowserValue } from './browser-store';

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
  source: "api-server" | "local-browser";
  openApiUrl: string;
  contractCheckUrl: string;
  modules: ApiModule[];
  mliAssignments?: Record<string, string[]>;
}

export interface MliApiCredentialSummary {
  mliId: string;
  apiKey: string;
  createdAt: string;
  rotatedAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  active: boolean;
}

export interface IssuedMliApiCredentials extends MliApiCredentialSummary {
  secret: string;
  token: string;
}

export interface StoredSchemeSubmission {
  id: string;
  schemeCode: string;
  moduleId: string;
  mliId?: string | null;
  channelType: "form" | "bulkExcel";
  sourceName?: string | null;
  rowNumber?: number | null;
  values: Record<string, unknown>;
  validationMessages: string[];
  status: "submitted" | "needs_review";
  submittedAt: string;
  createdAt?: string;
}

export interface OpenApiDocument {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string; description?: string }>;
  paths: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

const API_BASE_PATH = "/api";
const CONTRACTS_KEY = "ncgtc-api-collection-contracts";
const CREDENTIALS_KEY = "ncgtc-mli-api-credentials";
const SUBMISSIONS_KEY = "ncgtc-scheme-submissions";

function defaultEndpoint(
  schemeCode: string,
  input: Pick<ApiEndpoint, "id" | "name" | "summary" | "method" | "path" | "requestFields" | "responseStatus" | "responseExample">,
): ApiEndpoint {
  return {
    ...input,
    auth: "MLI service credential",
    responseStatuses: [{ code: Number(input.responseStatus.split(" ")[0]) || 200, label: input.responseStatus.replace(/^\d+\s*/, "") || "Response" }],
    curlExample: `curl --request ${input.method} \\\n  --url /api/sandbox${input.path.replace("{schemeCode}", schemeCode)} \\\n  --header 'Content-Type: application/json'`,
    status: "published",
  };
}

function defaultApiCollection(schemeCode: string): ApiCollectionConfig {
  const code = schemeCode.trim().toUpperCase();
  const required = (name: string, type = "string", example = name): ApiRequestField => ({
    name, type, required: true, description: name, example,
  });
  const appEndpoints = [
    defaultEndpoint(code, {
      id: "new-cg-create", name: "Submit application", summary: "Register a new guarantee application.",
      method: "POST", path: "/v1/schemes/{schemeCode}/applications",
      requestFields: [
        required("applicationId", "string", "SBI-EDU-2026-00418"),
        required("borrower.pan", "string", "ABCPK4821Q"),
        required("borrower.fullName", "string", "Demo Borrower"),
        required("loan.sanctionedAmount", "number", "840000"),
        required("loan.sanctionDate", "date", "2026-08-22"),
      ],
      responseStatus: "201 Created",
      responseExample: JSON.stringify({ applicationId: "DEMO-APP-001", schemeCode: code, guaranteeReference: "GRT-26-008413", status: "submitted", receivedAt: "2026-08-26T13:10:00Z" }, null, 2),
    }),
    defaultEndpoint(code, {
      id: "new-cg-status", name: "Get application status", summary: "Read the current status of an application.",
      method: "GET", path: "/v1/schemes/{schemeCode}/applications/{applicationId}",
      requestFields: [required("applicationId", "string", "SBI-EDU-2026-00418")], responseStatus: "200 OK",
      responseExample: JSON.stringify({ applicationId: "DEMO-APP-001", guaranteeReference: "GRT-26-008413", status: "under_review", coveragePercentage: 75, lastUpdated: "2026-08-26T13:10:00Z" }, null, 2),
    }),
    defaultEndpoint(code, {
      id: "new-cg-submit", name: "Submit for review", summary: "Move an application to review.",
      method: "POST", path: "/v1/schemes/{schemeCode}/applications/{applicationId}/submit",
      requestFields: [required("applicationId", "string", "SBI-EDU-2026-00418"), required("submissionNote", "string", "All supporting documents verified.")], responseStatus: "202 Accepted",
      responseExample: JSON.stringify({ applicationId: "DEMO-APP-001", status: "under_review", submittedAt: "2026-08-26T13:10:00Z" }, null, 2),
    }),
  ];
  const disbursementEndpoints = [
    defaultEndpoint(code, {
      id: "disbursement-create", name: "Submit disbursement", summary: "Register a disbursement for a guarantee.",
      method: "POST", path: "/v1/schemes/{schemeCode}/disbursements",
      requestFields: [
        required("disbursementId", "string", "SBI-DIS-2026-01984"),
        required("guaranteeReference", "string", "GRT-26-008413"),
        required("amount", "number", "420000"),
        required("disbursedOn", "date", "2026-08-25"),
      ],
      responseStatus: "201 Created",
      responseExample: JSON.stringify({ disbursementId: "DEMO-DIS-001", guaranteeReference: "GRT-26-008413", amount: 420000, status: "received", receivedAt: "2026-08-26T13:10:00Z" }, null, 2),
    }),
    defaultEndpoint(code, {
      id: "disbursement-status", name: "Get disbursement status", summary: "Read the current status of a disbursement.",
      method: "GET", path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}",
      requestFields: [required("disbursementId", "string", "SBI-DIS-2026-01984")], responseStatus: "200 OK",
      responseExample: JSON.stringify({ disbursementId: "DEMO-DIS-001", amount: 420000, status: "verified", exceptions: [] }, null, 2),
    }),
    defaultEndpoint(code, {
      id: "disbursement-confirm", name: "Confirm disbursement", summary: "Confirm that a disbursement has been reconciled.",
      method: "POST", path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}/confirm",
      requestFields: [required("disbursementId", "string", "SBI-DIS-2026-01984"), required("confirmedBy", "string", "sbi-recon-service")], responseStatus: "200 OK",
      responseExample: JSON.stringify({ disbursementId: "DEMO-DIS-001", status: "verified", confirmedAt: "2026-08-26T13:10:00Z" }, null, 2),
    }),
  ];
  const modules: ApiModule[] = [
    { id: "el-new-cg", name: `${code} Applications`, shortName: "Applications", description: `Application intake for ${code}.`, version: "v1.4", status: "published", endpoints: appEndpoints },
    { id: "el-disbursement", name: `${code} Disbursements`, shortName: "Disbursements", description: `Disbursement reporting for ${code}.`, version: "v1.2", status: "published", endpoints: disbursementEndpoints },
  ];
  return {
    schemeCode: code, baseUrl: "https://uat-api.ncgtc.gov.in", apiVersion: "2026.08", publishedAt: "2026-08-26T13:10:00Z",
    publicationStatus: "published", source: "local-browser",
    openApiUrl: `${API_BASE_PATH}/schemes/${encodeURIComponent(code)}/openapi`,
    contractCheckUrl: `${API_BASE_PATH}/schemes/${encodeURIComponent(code)}/contract-check`,
    modules,
  };
}

function contractKey(schemeCode: string) {
  return schemeCode.trim().toUpperCase();
}

export async function fetchApiCollectionConfig(
  schemeCode: string,
): Promise<ApiCollectionConfig> {
  const code = contractKey(schemeCode);
  const saved = readBrowserValue<Record<string, ApiCollectionConfig>>(CONTRACTS_KEY, {});
  if (saved[code]) return saved[code];
  const initial = defaultApiCollection(code);
  writeBrowserValue(CONTRACTS_KEY, { ...saved, [code]: initial });
  return initial;
}

export async function fetchMliApiCredentials(): Promise<MliApiCredentialSummary[]> {
  return readBrowserValue<MliApiCredentialSummary[]>(CREDENTIALS_KEY, []);
}

export async function rotateMliApiCredentials(mliId: string): Promise<IssuedMliApiCredentials> {
  if (!mliId.trim()) throw new Error("MLI ID is required");
  const now = new Date().toISOString();
  const randomCredential = (prefix: string) => {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${prefix}_${token}`;
  };
  const records = readBrowserValue<MliApiCredentialSummary[]>(CREDENTIALS_KEY, []);
  const issued: IssuedMliApiCredentials = {
    mliId: mliId.trim(),
    apiKey: randomCredential("ncgtc_key"),
    secret: randomCredential("ncgtc_secret"),
    token: randomCredential("ncgtc_token"),
    createdAt: records.find((record) => record.mliId === mliId)?.createdAt ?? now,
    rotatedAt: now,
    revokedAt: null,
    lastUsedAt: null,
    active: true,
  };
  writeBrowserValue(CREDENTIALS_KEY, [...records.filter((record) => record.mliId !== issued.mliId), issued]);
  return issued;
}

export async function revokeMliApiCredentials(mliId: string): Promise<MliApiCredentialSummary> {
  const records = readBrowserValue<MliApiCredentialSummary[]>(CREDENTIALS_KEY, []);
  const existing = records.find((record) => record.mliId === mliId);
  if (!existing) throw new Error("MLI API credentials were not found");
  const revoked = { ...existing, revokedAt: new Date().toISOString(), active: false };
  writeBrowserValue(CREDENTIALS_KEY, records.map((record) => record.mliId === mliId ? revoked : record));
  return revoked;
}

export async function fetchOpenApiDocument(
  schemeCode: string,
): Promise<OpenApiDocument> {
  const config = await fetchApiCollectionConfig(schemeCode);
  const paths: Record<string, Record<string, unknown>> = {};
  for (const module of config.modules) {
    for (const endpoint of module.endpoints) {
      if (endpoint.status !== "published") continue;
      const path = endpoint.path.replaceAll("{schemeCode}", config.schemeCode);
      const responseExample = JSON.parse(endpoint.responseExample || "{}") as Record<string, unknown>;
      const responseProperties = Object.fromEntries(Object.entries(responseExample).map(([key, value]) => [
        key, Array.isArray(value)
          ? { type: "array", items: { type: "string" } }
          : { type: typeof value === "number" || typeof value === "boolean" ? typeof value : "string" },
      ]));
      const pathFields = endpoint.requestFields.filter((field) => endpoint.path.includes(`{${field.name}}`));
      const bodyFields = endpoint.requestFields.filter((field) => !endpoint.path.includes(`{${field.name}}`));
      const requestSchema: Record<string, unknown> = { type: "object", properties: {}, required: [] };
      const requestExample: Record<string, unknown> = {};
      for (const field of bodyFields) {
        const parts = field.name.split(".");
        let schema = requestSchema;
        let example = requestExample;
        parts.forEach((part, index) => {
          const isLeaf = index === parts.length - 1;
          const properties = schema.properties as Record<string, Record<string, unknown>>;
          if (isLeaf) {
            properties[part] = field.type === "number" || field.type === "integer"
              ? { type: field.type }
              : field.type === "date" ? { type: "string", format: "date" }
                : field.type === "boolean" ? { type: "boolean" } : { type: "string" };
            if (field.required) (schema.required as string[]).push(part);
            const numeric = field.type === "number" || field.type === "integer";
            example[part] = numeric ? Number(field.example) : field.type === "boolean" ? field.example === "true" : field.example;
          } else {
            properties[part] ??= { type: "object", properties: {}, required: [] };
            if (!example[part] || typeof example[part] !== "object") example[part] = {};
            schema = properties[part];
            example = example[part] as Record<string, unknown>;
          }
        });
      }
      const responseCode = endpoint.responseStatuses?.[0]?.code ?? Number(endpoint.responseStatus.split(" ")[0]) ?? 200;
      const operation: Record<string, unknown> = {
        operationId: endpoint.id,
        tags: [module.name],
        summary: endpoint.summary,
        security: [{ bearerAuth: [], mliApiKey: [], mliApiSecret: [] }],
        responses: Object.fromEntries((endpoint.responseStatuses?.length ? endpoint.responseStatuses : [{ code: responseCode, label: endpoint.responseStatus }]).map((status) => [
          String(status.code),
          { description: `${status.code} ${status.label}`, ...(status.code < 400 ? { content: { "application/json": { schema: { type: "object", properties: responseProperties }, example: responseExample } } } : {}) },
        ])),
      };
      if (pathFields.length) operation.parameters = pathFields.map((field) => ({
        name: field.name, in: "path", required: true, description: field.description,
        schema: { type: field.type === "number" || field.type === "integer" ? field.type : "string" },
        example: field.example,
      }));
      if (endpoint.method !== "GET") {
        operation.requestBody = {
          required: bodyFields.some((field) => field.required),
          content: { "application/json": { schema: requestSchema, example: requestExample } },
        };
      }
      paths[path] ??= {};
      paths[path][endpoint.method.toLowerCase()] = operation;
    }
  }
  return {
    openapi: "3.0.3",
    info: { title: `${config.schemeCode} scheme API`, version: config.apiVersion, description: "OpenAPI contract generated from this browser's saved API configuration." },
    servers: [{ url: config.baseUrl, description: "Configured API base URL" }],
    tags: config.modules.map(({ name, description }) => ({ name, description })),
    components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" }, mliApiKey: { type: "apiKey", in: "header", name: "X-MLI-API-Key" }, mliApiSecret: { type: "apiKey", in: "header", name: "X-MLI-API-Secret" } } },
    paths,
  };
}

export async function saveApiCollectionConfig(
  schemeCode: string,
  config: Partial<Pick<ApiCollectionConfig, 'modules' | 'publicationStatus' | 'mliAssignments'>> & { definition?: SchemeApiDefinition },
): Promise<ApiCollectionConfig> {
  const code = contractKey(schemeCode);
  if (!code) throw new Error("Scheme code is required");
  const existing = await fetchApiCollectionConfig(code);
  let modules = config.modules?.length ? config.modules : existing.modules;
  if (config.definition) {
    const definition = config.definition;
    const workflows = [...new Set([
      ...(definition.workflows ?? []),
      ...(definition.inputChannels ?? []).flatMap((channel) => channel.enabled ? (channel.workflows ?? "").split(",") : []),
    ].map((workflow) => workflow.trim()).filter(Boolean))];
    if (!config.modules?.length && workflows.length) {
      modules = workflows.map((workflow, index) => {
        const slug = workflow.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `workflow-${index + 1}`;
        const fields = (definition.fields ?? []).filter((field) => !field.flow || field.flow.toLowerCase().includes(workflow.toLowerCase()) || workflow.toLowerCase().includes(field.flow.toLowerCase())).map((field) => ({
          name: field.key, type: field.type === "Number" || field.type === "Decimal" || field.type === "Currency" || field.type === "Percentage" ? "number" : field.type === "Date" ? "date" : field.type === "Boolean" ? "boolean" : "string",
          required: field.requirement === "Mandatory", description: field.description || `${field.label} for this scheme.`, example: field.label,
        }));
        const endpoint = defaultEndpoint(code, {
          id: `workflow-${slug}`, name: `Submit ${workflow}`, summary: `Submit a ${workflow.toLowerCase()} request for ${code}.`,
          method: "POST", path: `/v1/schemes/{schemeCode}/${slug}`, requestFields: fields,
          responseStatus: "202 Accepted",
          responseExample: JSON.stringify({ schemeCode: code, workflow, status: "received", receivedAt: new Date().toISOString() }, null, 2),
        });
        endpoint.status = "draft";
        endpoint.statusReason = "This generated module is awaiting administrator contract review.";
        return { id: endpoint.id, name: workflow, shortName: workflow, description: `Generated from the ${workflow} workflow definition and enabled input channels.`, version: "v1.0", status: "draft" as const, endpoints: [endpoint] };
      });
    }
  }
  if (!modules.length) throw new Error("At least one API module is required");
  const saved: ApiCollectionConfig = {
    ...existing,
    publicationStatus: config.publicationStatus ?? (modules.some((module) => module.status === "published") ? "published" : "draft"),
    publishedAt: new Date().toISOString(),
    modules,
    mliAssignments: config.mliAssignments
      ? Object.fromEntries(Object.entries(config.mliAssignments).map(([mliId, ids]) => [mliId, [...new Set(ids.filter(Boolean))]]))
      : existing.mliAssignments,
  };
  const contracts = readBrowserValue<Record<string, ApiCollectionConfig>>(CONTRACTS_KEY, {});
  writeBrowserValue(CONTRACTS_KEY, { ...contracts, [code]: saved });
  return saved;
}

export function isEndpointAssignedToMli(config: ApiCollectionConfig, mliId: string, endpointId: string): boolean {
  const assignments = config.mliAssignments?.[mliId];
  return !assignments || assignments.includes(endpointId);
}

export function assignedPublishedEndpointIds(config: ApiCollectionConfig, mliId: string): Set<string> {
  return new Set(
    config.modules.flatMap((module) =>
      module.status === 'published'
        ? module.endpoints.filter((endpoint) => endpoint.status === 'published' && isEndpointAssignedToMli(config, mliId, endpoint.id)).map((endpoint) => endpoint.id)
        : [],
    ),
  );
}

export function validationErrorsFor(endpoint: ApiEndpoint): ApiValidationError[] {
  return endpoint.validationErrors || [];
}

export async function saveSchemeSubmission(
  submission: Omit<StoredSchemeSubmission, "createdAt">,
): Promise<StoredSchemeSubmission> {
  const records = readBrowserValue<StoredSchemeSubmission[]>(SUBMISSIONS_KEY, []);
  const record = { ...submission, createdAt: new Date().toISOString() };
  writeBrowserValue(SUBMISSIONS_KEY, [record, ...records.filter((item) => item.id !== record.id)]);
  return record;
}

export async function saveSchemeSubmissions(
  submissions: Array<Omit<StoredSchemeSubmission, "createdAt">>,
): Promise<StoredSchemeSubmission[]> {
  if (!submissions.length) return [];
  const existing = readBrowserValue<StoredSchemeSubmission[]>(SUBMISSIONS_KEY, []);
  const now = new Date().toISOString();
  const saved = submissions.map((submission) => ({ ...submission, createdAt: now }));
  const merged = new Map([...saved, ...existing].map((record) => [record.id, record]));
  const records = Array.from(merged.values()).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  writeBrowserValue(SUBMISSIONS_KEY, records);
  return saved;
}

export async function fetchSchemeSubmissions(filters?: { schemeCode?: string; mliId?: string }): Promise<StoredSchemeSubmission[]> {
  return readBrowserValue<StoredSchemeSubmission[]>(SUBMISSIONS_KEY, []).filter((record) =>
    (!filters?.schemeCode || record.schemeCode.toUpperCase() === filters.schemeCode.toUpperCase()) &&
    (!filters?.mliId || record.mliId === filters.mliId),
  );
}
