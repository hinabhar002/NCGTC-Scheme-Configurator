import { API_BASE_PATH } from "./api-base";
import {
  listSchemeSubmissions,
  type GetSubmissionTotalsParams,
  type ListSchemeSubmissionsParams,
  type SubmissionSummaryRow,
} from "@workspace/api-client-react";
import {
  appendGeneratedWorkflowModules as appendLocalGeneratedWorkflowModules,
  buildLocalOpenApiDocument,
  getLocalApiCollectionConfig,
  saveLocalApiCollectionConfig,
} from "./api-collection-local";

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
  cgpan?: string | null;
  schemeCode: string;
  moduleId: string;
  mliId?: string | null;
  channelType: "form" | "bulkExcel";
  sourceName?: string | null;
  rowNumber?: number | null;
  values: Record<string, unknown>;
  validationMessages: string[];
  status: "submitted" | "needs_review" | "failed";
  approvalDecision?: "approved" | "rejected" | null;
  approvalDecidedAt?: string | null;
  approvalDecidedBy?: string | null;
  submittedAt: string;
  createdAt?: string;
}

export interface SchemeSubmissionBatchValidation {
  batchId: string;
  schemeCode: string;
  moduleId: string;
  status: "validated" | "blocked";
  fileIssues: string[];
  warnings: string[];
  validRowCount: number;
  invalidRowCount: number;
  rows: Array<{
    rowId: string;
    rowNumber: number | null;
    status: "valid" | "invalid";
    issues: string[];
  }>;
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

export async function fetchApiCollectionConfig(
  schemeCode: string,
): Promise<ApiCollectionConfig> {
  return getLocalApiCollectionConfig(schemeCode);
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
  return buildLocalOpenApiDocument(getLocalApiCollectionConfig(schemeCode));
}

export async function saveApiCollectionConfig(
  schemeCode: string,
  config: Partial<Pick<ApiCollectionConfig, 'modules' | 'publicationStatus' | 'mliAssignments'>> & { definition?: SchemeApiDefinition },
): Promise<ApiCollectionConfig> {
  return saveLocalApiCollectionConfig(schemeCode, config);
}

export function appendGeneratedWorkflowModules(
  schemeCode: string,
  definition: SchemeApiDefinition,
): ApiCollectionConfig {
  return appendLocalGeneratedWorkflowModules(schemeCode, definition);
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

export async function validateSchemeSubmissionBatch(
  submissions: Array<Omit<StoredSchemeSubmission, "createdAt">>,
): Promise<SchemeSubmissionBatchValidation> {
  const response = await fetch(`${API_BASE_PATH}/submissions/batches/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ records: submissions }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Validating the New CG upload failed: ${response.status}`);
  }
  return (await response.json()) as SchemeSubmissionBatchValidation;
}

export async function commitSchemeSubmissionBatch(
  batchId: string,
  mliId: string,
): Promise<{ batchId: string; saved: StoredSchemeSubmission[]; skippedRowCount: number }> {
  const response = await fetch(`${API_BASE_PATH}/submissions/batches/${encodeURIComponent(batchId)}/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mliId }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Submitting the validated batch failed: ${response.status}`);
  }
  return (await response.json()) as { batchId: string; saved: StoredSchemeSubmission[]; skippedRowCount: number };
}

export async function cancelSchemeSubmissionBatch(batchId: string, mliId: string): Promise<void> {
  const response = await fetch(`${API_BASE_PATH}/submissions/batches/${encodeURIComponent(batchId)}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mliId }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Cancelling the staged batch failed: ${response.status}`);
  }
}

export async function fetchSchemeSubmissions(filters?: {
  schemeCode?: string;
  mliId?: string;
  moduleId?: string;
  status?: string;
  mliOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<StoredSchemeSubmission[]> {
  const params: ListSchemeSubmissionsParams = {
    ...filters,
    mliOnly: filters?.mliOnly === undefined ? undefined : String(filters.mliOnly) as "true" | "false",
  };
  return await listSchemeSubmissions(params) as StoredSchemeSubmission[];
}

export async function fetchAllMliSchemeSubmissions(schemeCode: string): Promise<StoredSchemeSubmission[]> {
  const pageSize = 1000;
  const records: StoredSchemeSubmission[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await fetchSchemeSubmissions({ schemeCode, mliOnly: true, limit: pageSize, offset });
    records.push(...page);
    if (page.length < pageSize) return records;
  }
}

export async function fetchSubmissionTotals(
  filters: GetSubmissionTotalsParams,
): Promise<SubmissionSummaryRow[]> {
  const query = new URLSearchParams();
  if (filters.schemeCode) query.set("schemeCode", filters.schemeCode);
  if (filters.moduleId) query.set("moduleId", filters.moduleId);
  if (filters.startDate) query.set("startDate", filters.startDate);
  if (filters.endDate) query.set("endDate", filters.endDate);
  if (filters.channelType) query.set("channelType", filters.channelType);
  const response = await fetch(`${API_BASE_PATH}/submissions/summary${query.size ? `?${query.toString()}` : ""}`);
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Reading submission totals failed: ${response.status}`);
  }
  return (await response.json()) as SubmissionSummaryRow[];
}

export async function decideSchemeSubmission(
  id: string,
  decision: "approved" | "rejected",
): Promise<StoredSchemeSubmission> {
  const response = await fetch(`${API_BASE_PATH}/submissions/${encodeURIComponent(id)}/decision`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Admin-Id": "demo-administrator" },
    body: JSON.stringify({ decision }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Saving claim decision failed: ${response.status}`);
  }
  return (await response.json()) as StoredSchemeSubmission;
}
