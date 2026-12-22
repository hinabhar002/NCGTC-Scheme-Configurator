import { API_BASE_PATH } from "./api-base";

export interface SchemeRegistrySnapshot {
  schemes: unknown[];
  mlis: unknown[];
}

export async function fetchSchemeRegistry(): Promise<SchemeRegistrySnapshot | null> {
  const response = await fetch(`${API_BASE_PATH}/scheme-registry`);
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Loading the MySQL scheme registry failed: ${response.status}`);
  }
  return await response.json() as SchemeRegistrySnapshot | null;
}

export async function saveSchemeRegistry(snapshot: SchemeRegistrySnapshot): Promise<void> {
  const response = await fetch(`${API_BASE_PATH}/scheme-registry`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Saving the MySQL scheme registry failed: ${response.status}`);
  }
}
