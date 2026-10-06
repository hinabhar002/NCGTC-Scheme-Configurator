import { demoSchemeOperations, ncgtcReference, ncgtcReferencePrograms, ncgtcReferenceSource } from '@/data/ncgtc-report-reference';
import { API_BASE_PATH } from "./api-base";

export interface ReferenceFigures {
  trustCount: number;
  committedCorpusCrore: number;
  corpusAsOf: string;
  eclgsCombinedGuarantees: number;
  eclgsCombinedAmountCrore: number;
  educationGuarantees: number;
  educationAmountCrore: number;
  programs: typeof ncgtcReferencePrograms;
}

export interface ReferenceSnapshot {
  id: string;
  source: string;
  sourceUrl: string | null;
  reportingDate: string;
  effectiveFrom: string;
  notes: string | null;
  figures: ReferenceFigures;
  demoOperations: typeof demoSchemeOperations;
  demoOperationsEnabled: boolean;
  importedAt: string;
  importedBy: string;
}

export interface ReferenceSnapshotImport extends Omit<ReferenceSnapshot, 'id' | 'importedAt' | 'importedBy' | 'sourceUrl'> {
  sourceUrl?: string;
}

export const fallbackReferenceSnapshot: ReferenceSnapshot = {
  id: 'frontend-fallback',
  source: ncgtcReferenceSource.source,
  sourceUrl: ncgtcReferenceSource.sourceUrl ?? null,
  reportingDate: ncgtcReferenceSource.reportingDate,
  effectiveFrom: ncgtcReferenceSource.effectiveFrom,
  notes: ncgtcReferenceSource.notes,
  figures: { ...ncgtcReference, programs: ncgtcReferencePrograms },
  demoOperations: demoSchemeOperations,
  demoOperationsEnabled: true,
  importedAt: new Date(0).toISOString(),
  importedBy: 'frontend-fallback',
};

function headers() {
  return { 'Content-Type': 'application/json', 'X-Admin-Id': 'demo-administrator' };
}

async function readError(response: Response) {
  try {
    const body = await response.json() as { error?: string };
    return body.error || `Request failed (${response.status})`;
  } catch {
    return `Request failed (${response.status})`;
  }
}

export async function fetchReferenceSnapshots(): Promise<{ current: ReferenceSnapshot; history: ReferenceSnapshot[] }> {
  const response = await fetch(`${API_BASE_PATH}/ncgtc-reference`, { headers: headers() });
  if (!response.ok) throw new Error(await readError(response));
  return await response.json() as { current: ReferenceSnapshot; history: ReferenceSnapshot[] };
}

export async function importReferenceSnapshot(payload: ReferenceSnapshotImport): Promise<{ current: ReferenceSnapshot; history: ReferenceSnapshot[] }> {
  const response = await fetch(`${API_BASE_PATH}/ncgtc-reference/import`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await readError(response));
  return await response.json() as { current: ReferenceSnapshot; history: ReferenceSnapshot[] };
}

export async function setDemoOperationsEnabled(enabled: boolean): Promise<{ current: ReferenceSnapshot; history: ReferenceSnapshot[] }> {
  const response = await fetch(`${API_BASE_PATH}/ncgtc-reference/demo-operations`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ enabled }),
  });
  if (!response.ok) throw new Error(await readError(response));
  return await response.json() as { current: ReferenceSnapshot; history: ReferenceSnapshot[] };
}