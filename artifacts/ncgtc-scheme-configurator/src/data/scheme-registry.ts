import { API_BASE_PATH } from "./api-base";
import type { SchemeMasterDefinition } from "@/store/schema";

export interface SchemeRegistrySnapshot {
  schemes: unknown[];
  mlis: unknown[];
  sharedMasters?: SchemeMasterDefinition[];
  auditHistory?: SchemeAuditEvent[];
}

export interface SchemeAuditEvent {
  id: number | string;
  schemeCode: string;
  schemeName: string;
  action: string;
  actor: string;
  details: string;
  timestamp: string;
}

export interface ModuleValidationPreview {
  querySql: string;
  branchSql: string;
}

export interface ModuleValidationTable {
  name: string;
  columns: string[];
}

export async function fetchModuleValidationTables(): Promise<ModuleValidationTable[]> {
  const response = await fetch(`${API_BASE_PATH}/scheme-registry/module-validation-tables`);
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Loading MySQL validation tables failed: ${response.status}`);
  }
  const result = await response.json() as { tables?: ModuleValidationTable[] };
  return result.tables || [];
}

export async function previewModuleValidation(
  scheme: object,
  queryText: string,
  failureMessage: string,
  moduleId: string,
): Promise<ModuleValidationPreview> {
  const response = await fetch(`${API_BASE_PATH}/scheme-registry/module-validation-preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scheme, queryText, failureMessage, moduleId }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Validating the module query failed: ${response.status}`);
  }
  return await response.json() as ModuleValidationPreview;
}

export async function fetchSchemeRegistry(): Promise<SchemeRegistrySnapshot | null> {
  const response = await fetch(`${API_BASE_PATH}/scheme-registry`);
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Loading the MySQL scheme registry failed: ${response.status}`);
  }
  return await response.json() as SchemeRegistrySnapshot | null;
}

export async function saveSchemeRegistry(snapshot: SchemeRegistrySnapshot, actor: string): Promise<SchemeAuditEvent[]> {
  const response = await fetch(`${API_BASE_PATH}/scheme-registry`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...snapshot, actor }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Saving the MySQL scheme registry failed: ${response.status}`);
  }
  const result = await response.json() as { auditHistory?: SchemeAuditEvent[] };
  return result.auditHistory || [];
}
