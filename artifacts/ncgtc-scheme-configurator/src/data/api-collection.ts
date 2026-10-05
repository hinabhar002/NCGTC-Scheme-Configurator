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

export async function fetchApiCollectionConfig(
  schemeCode: string,
): Promise<ApiCollectionConfig> {
  const response = await fetch(
    `${API_BASE_PATH}/schemes/${encodeURIComponent(schemeCode)}/api-collection`,
  );
  if (!response.ok) {
    throw new Error(`Live API contract request failed: ${response.status}`);
  }
  return (await response.json()) as ApiCollectionConfig;
}

export async function fetchMliApiCredentials(): Promise<MliApiCredentialSummary[]> {
  const response = await fetch(`${API_BASE_PATH}/mli-credentials`);
  if (!response.ok) throw new Error(`Reading MLI credentials failed: ${response.status}`);
  return (await response.json()) as MliApiCredentialSummary[];
}

export async function rotateMliApiCredentials(mliId: string): Promise<IssuedMliApiCredentials> {
  const response = await fetch(`${API_BASE_PATH}/mli-credentials/${encodeURIComponent(mliId)}/rotate`, { method: 'POST' });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Generating MLI credentials failed: ${response.status}`);
  }
  return (await response.json()) as IssuedMliApiCredentials;
}

export async function revokeMliApiCredentials(mliId: string): Promise<MliApiCredentialSummary> {
  const response = await fetch(`${API_BASE_PATH}/mli-credentials/${encodeURIComponent(mliId)}/revoke`, { method: 'POST' });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Revoking MLI credentials failed: ${response.status}`);
  }
  return (await response.json()) as MliApiCredentialSummary;
}

export async function fetchOpenApiDocument(
  schemeCode: string,
): Promise<OpenApiDocument> {
  const response = await fetch(
    `${API_BASE_PATH}/schemes/${encodeURIComponent(schemeCode)}/openapi`,
  );
  if (!response.ok) {
    throw new Error(`Live OpenAPI request failed: ${response.status}`);
  }
  return (await response.json()) as OpenApiDocument;
}

export async function saveApiCollectionConfig(
  schemeCode: string,
  config: Partial<Pick<ApiCollectionConfig, 'modules' | 'publicationStatus' | 'mliAssignments'>> & { definition?: SchemeApiDefinition },
): Promise<ApiCollectionConfig> {
  const response = await fetch(
    `${API_BASE_PATH}/schemes/${encodeURIComponent(schemeCode)}/api-collection`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Saving API contract failed: ${response.status}`);
  }
  return (await response.json()) as ApiCollectionConfig;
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
  const response = await fetch(`${API_BASE_PATH}/submissions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(submission),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Saving submission failed: ${response.status}`);
  }
  return (await response.json()) as StoredSchemeSubmission;
}

export async function saveSchemeSubmissions(
  submissions: Array<Omit<StoredSchemeSubmission, "createdAt">>,
): Promise<StoredSchemeSubmission[]> {
  const response = await fetch(`${API_BASE_PATH}/submissions/bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ records: submissions }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Saving bulk submissions failed: ${response.status}`);
  }
  return (await response.json()) as StoredSchemeSubmission[];
}

export async function fetchSchemeSubmissions(filters?: { schemeCode?: string; mliId?: string }): Promise<StoredSchemeSubmission[]> {
  const query = new URLSearchParams();
  if (filters?.schemeCode) query.set("schemeCode", filters.schemeCode);
  if (filters?.mliId) query.set("mliId", filters.mliId);
  const response = await fetch(`${API_BASE_PATH}/submissions${query.toString() ? `?${query.toString()}` : ""}`);
  if (!response.ok) throw new Error(`Reading submissions failed: ${response.status}`);
  return (await response.json()) as StoredSchemeSubmission[];
}
