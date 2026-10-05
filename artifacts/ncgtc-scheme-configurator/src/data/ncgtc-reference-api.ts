import { demoSchemeOperations, ncgtcReference, ncgtcReferencePrograms, ncgtcReferenceSource } from '@/data/ncgtc-report-reference';
import { createLocalId, readBrowserValue, writeBrowserValue } from '@/data/browser-store';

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

const STORAGE_KEY = 'ncgtc-reference-snapshots';

function getLocalSnapshots() {
  const saved = readBrowserValue<{ current: ReferenceSnapshot; history: ReferenceSnapshot[] } | null>(STORAGE_KEY, null);
  if (saved?.current && Array.isArray(saved.history)) return saved;
  const seeded = {
    ...fallbackReferenceSnapshot,
    id: 'local-reference-seed',
    importedAt: new Date().toISOString(),
    importedBy: 'Local sample data',
  };
  const initial = { current: seeded, history: [seeded] };
  writeBrowserValue(STORAGE_KEY, initial);
  return initial;
}

function storeSnapshot(current: ReferenceSnapshot, history: ReferenceSnapshot[]) {
  const result = { current, history };
  writeBrowserValue(STORAGE_KEY, result);
  return result;
}

export async function fetchReferenceSnapshots(): Promise<{ current: ReferenceSnapshot; history: ReferenceSnapshot[] }> {
  return getLocalSnapshots();
}

export async function importReferenceSnapshot(payload: ReferenceSnapshotImport): Promise<{ current: ReferenceSnapshot; history: ReferenceSnapshot[] }> {
  if (!payload.source.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(payload.reportingDate) || !/^\d{4}-\d{2}-\d{2}$/.test(payload.effectiveFrom)) {
    throw new Error('Source, reporting date and effective date are required.');
  }
  if (!payload.figures || typeof payload.figures !== 'object' || !Array.isArray(payload.demoOperations)) {
    throw new Error('The snapshot must include reference figures and demo operations.');
  }
  const now = new Date().toISOString();
  const snapshot: ReferenceSnapshot = {
    ...payload,
    id: createLocalId('reference'),
    source: payload.source.trim(),
    sourceUrl: payload.sourceUrl?.trim() || null,
    notes: payload.notes?.trim() || null,
    importedAt: now,
    importedBy: 'Local browser user',
  };
  const saved = getLocalSnapshots();
  return storeSnapshot(snapshot, [snapshot, ...saved.history.filter((item) => item.id !== snapshot.id)]);
}

export async function setDemoOperationsEnabled(enabled: boolean): Promise<{ current: ReferenceSnapshot; history: ReferenceSnapshot[] }> {
  const saved = getLocalSnapshots();
  const current = { ...saved.current, demoOperationsEnabled: enabled };
  return storeSnapshot(current, saved.history.map((item) => item.id === current.id ? current : item));
}