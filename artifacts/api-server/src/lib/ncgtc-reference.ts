import { randomUUID } from "node:crypto";
import {
  ncgtcReferenceSnapshots,
  type NCGTCReferencePayload,
  type NCGTCReferenceSnapshotRecord,
} from "./memory-store";

const DEFAULT_SOURCE = "Government of India / Department of Financial Services (DFS) reference figures supplied for the NCGTC dashboard";
const DEFAULT_REPORTING_DATE = "20 Aug 2026";
const DEFAULT_EFFECTIVE_FROM = "2026-08-20";
const DEFAULT_NOTES = "Programme-level as-of dates are retained where the supplied figures use different reporting cut-offs. Corpus is reported separately from guarantees issued.";

const DEFAULT_PAYLOAD: NCGTCReferencePayload = {
  figures: {
    trustCount: 20,
    committedCorpusCrore: 97777.5,
    corpusAsOf: "31 Mar 2026",
    eclgsCombinedGuarantees: 12626694,
    eclgsCombinedAmountCrore: 618132,
    educationGuarantees: 1465102,
    educationAmountCrore: 59814.79,
    programs: [
      { code: "ECLGS 1–4", label: "ECLGS 1.0–4.0", guarantees: 11952715, amountCrore: 368108, asOf: "Government update", note: "Guarantees issued" },
      { code: "ECLGS 5", label: "ECLGS 5.0", guarantees: 673979, amountCrore: 250024, asOf: "20 Aug 2026", note: "Guarantees issued" },
      { code: "CGFEL", label: "Education loans", guarantees: 1465102, amountCrore: 59814.79, asOf: "30 Jun 2026", note: "Guarantees issued" },
    ],
  },
  demoOperations: [
    { code: "CGFEL", disbursementCrore: 12500, claimsCrore: 430, recoveryCrore: 118, borrowers: 1465102 },
    { code: "CGSE", disbursementCrore: 8400, claimsCrore: 295, recoveryCrore: 86, borrowers: 812400 },
    { code: "CGFMU", disbursementCrore: 6200, claimsCrore: 220, recoveryCrore: 64, borrowers: 584200 },
    { code: "ECLGS", disbursementCrore: 5200, claimsCrore: 185, recoveryCrore: 51, borrowers: 268900 },
    { code: "ECLGS5", disbursementCrore: 4800, claimsCrore: 160, recoveryCrore: 44, borrowers: 221300 },
    { code: "CGFSD", disbursementCrore: 2900, claimsCrore: 112, recoveryCrore: 32, borrowers: 178600 },
    { code: "CGSS", disbursementCrore: 2400, claimsCrore: 84, recoveryCrore: 21, borrowers: 94200 },
    { code: "CGFF", disbursementCrore: 1800, claimsCrore: 67, recoveryCrore: 19, borrowers: 75300 },
    { code: "CGFSI", disbursementCrore: 1500, claimsCrore: 55, recoveryCrore: 16, borrowers: 68100 },
    { code: "CGSMFI", disbursementCrore: 1300, claimsCrore: 48, recoveryCrore: 14, borrowers: 59400 },
    { code: "CGSMFI2", disbursementCrore: 1150, claimsCrore: 42, recoveryCrore: 12, borrowers: 52100 },
    { code: "GSCD", disbursementCrore: 980, claimsCrore: 36, recoveryCrore: 10, borrowers: 31800 },
    { code: "LGSCAS", disbursementCrore: 760, claimsCrore: 28, recoveryCrore: 8, borrowers: 26500 },
    { code: "LGSCATSS", disbursementCrore: 690, claimsCrore: 24, recoveryCrore: 7, borrowers: 22100 },
    { code: "MCGSMSME", disbursementCrore: 620, claimsCrore: 23, recoveryCrore: 6, borrowers: 18400 },
    { code: "CGSNPF", disbursementCrore: 540, claimsCrore: 18, recoveryCrore: 5, borrowers: 14200 },
    { code: "CRGFSLIH", disbursementCrore: 460, claimsCrore: 16, recoveryCrore: 4, borrowers: 11900 },
    { code: "CRGSS", disbursementCrore: 340, claimsCrore: 12, recoveryCrore: 3, borrowers: 8200 },
    { code: "CAECE", disbursementCrore: 260, claimsCrore: 9, recoveryCrore: 2, borrowers: 6300 },
    { code: "SEOE", disbursementCrore: 180, claimsCrore: 6, recoveryCrore: 1, borrowers: 4100 },
  ],
};

export interface ReferenceSnapshotInput {
  source: string;
  sourceUrl?: string;
  reportingDate: string;
  effectiveFrom: string;
  notes?: string;
  figures: NCGTCReferencePayload["figures"];
  demoOperations: NCGTCReferencePayload["demoOperations"];
  demoOperationsEnabled: boolean;
}

export interface ReferenceSnapshotResponse {
  id: string;
  source: string;
  sourceUrl: string | null;
  reportingDate: string;
  effectiveFrom: string;
  notes: string | null;
  figures: NCGTCReferencePayload["figures"];
  demoOperations: NCGTCReferencePayload["demoOperations"];
  demoOperationsEnabled: boolean;
  importedAt: string;
  importedBy: string;
}

function serialize(snapshot: NCGTCReferenceSnapshotRecord): ReferenceSnapshotResponse {
  return {
    id: snapshot.id,
    source: snapshot.source,
    sourceUrl: snapshot.sourceUrl,
    reportingDate: snapshot.reportingDate,
    effectiveFrom: snapshot.effectiveFrom,
    notes: snapshot.notes,
    figures: snapshot.payload.figures,
    demoOperations: snapshot.payload.demoOperations,
    demoOperationsEnabled: snapshot.demoOperationsEnabled,
    importedAt: snapshot.importedAt.toISOString(),
    importedBy: snapshot.importedBy,
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validateProgram(program: unknown): boolean {
  if (!program || typeof program !== "object") return false;
  const item = program as Record<string, unknown>;
  return isNonEmptyString(item.code) && isNonEmptyString(item.label) && isNonNegativeNumber(item.guarantees)
    && isNonNegativeNumber(item.amountCrore) && isNonEmptyString(item.asOf) && isNonEmptyString(item.note);
}

function validatePayload(payload: unknown): payload is NCGTCReferencePayload {
  if (!payload || typeof payload !== "object") return false;
  const value = payload as Record<string, unknown>;
  const figures = value.figures;
  const demoOperations = value.demoOperations;
  if (!figures || typeof figures !== "object" || !Array.isArray((figures as Record<string, unknown>).programs)) return false;
  const figureValues = figures as Record<string, unknown>;
  if (![figureValues.trustCount, figureValues.committedCorpusCrore, figureValues.eclgsCombinedGuarantees, figureValues.eclgsCombinedAmountCrore, figureValues.educationGuarantees, figureValues.educationAmountCrore].every(isNonNegativeNumber)) return false;
  if (!isNonEmptyString(figureValues.corpusAsOf) || !(figureValues.programs as unknown[]).every(validateProgram)) return false;
  if (!Array.isArray(demoOperations)) return false;
  return demoOperations.every((operation) => {
    if (!operation || typeof operation !== "object") return false;
    const item = operation as Record<string, unknown>;
    return isNonEmptyString(item.code) && [item.disbursementCrore, item.claimsCrore, item.recoveryCrore, item.borrowers].every(isNonNegativeNumber);
  });
}

export function validateReferenceSnapshotInput(input: Partial<ReferenceSnapshotInput>): string | null {
  if (!isNonEmptyString(input.source)) return "A source is required.";
  if (!isNonEmptyString(input.reportingDate)) return "A reporting date is required.";
  if (!isNonEmptyString(input.effectiveFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom) || Number.isNaN(Date.parse(input.effectiveFrom))) return "Effective date must use YYYY-MM-DD format.";
  if (!validatePayload({ figures: input.figures, demoOperations: input.demoOperations })) return "Reference figures and demo operations do not match the required format.";
  if (typeof input.demoOperationsEnabled !== "boolean") return "Choose whether demo operations are enabled.";
  return null;
}

async function seedIfEmpty(ownerKey: string): Promise<NCGTCReferenceSnapshotRecord> {
  const existing = ncgtcReferenceSnapshots
    .filter((snapshot) => snapshot.ownerKey === ownerKey)
    .sort((left, right) =>
      right.effectiveFrom.localeCompare(left.effectiveFrom)
      || right.importedAt.getTime() - left.importedAt.getTime(),
    )[0];
  if (existing) return existing;
  const seeded: NCGTCReferenceSnapshotRecord = {
    id: `reference-${randomUUID()}`,
    ownerKey,
    source: DEFAULT_SOURCE,
    sourceUrl: null,
    reportingDate: DEFAULT_REPORTING_DATE,
    effectiveFrom: DEFAULT_EFFECTIVE_FROM,
    notes: DEFAULT_NOTES,
    payload: DEFAULT_PAYLOAD,
    demoOperationsEnabled: true,
    importedAt: new Date(),
    importedBy: "system-seed",
  };
  ncgtcReferenceSnapshots.push(seeded);
  return seeded;
}

export async function listReferenceSnapshots(ownerKey: string) {
  await seedIfEmpty(ownerKey);
  const snapshots = ncgtcReferenceSnapshots
    .filter((snapshot) => snapshot.ownerKey === ownerKey)
    .sort((left, right) =>
      right.effectiveFrom.localeCompare(left.effectiveFrom)
      || right.importedAt.getTime() - left.importedAt.getTime(),
    );
  return snapshots.map(serialize);
}

export async function createReferenceSnapshot(ownerKey: string, importedBy: string, input: ReferenceSnapshotInput) {
  const snapshot: NCGTCReferenceSnapshotRecord = {
    id: `reference-${randomUUID()}`,
    ownerKey,
    source: input.source.trim(),
    sourceUrl: input.sourceUrl?.trim() || null,
    reportingDate: input.reportingDate.trim(),
    effectiveFrom: input.effectiveFrom,
    notes: input.notes?.trim() || null,
    payload: { figures: input.figures, demoOperations: input.demoOperations },
    demoOperationsEnabled: input.demoOperationsEnabled,
    importedAt: new Date(),
    importedBy: importedBy || "demo-administrator",
  };
  ncgtcReferenceSnapshots.push(snapshot);
  return serialize(snapshot);
}

export async function setDemoOperationsEnabled(ownerKey: string, importedBy: string, enabled: boolean) {
  const current = await seedIfEmpty(ownerKey);
  const snapshot: NCGTCReferenceSnapshotRecord = {
    id: `reference-${randomUUID()}`,
    ownerKey,
    source: current.source,
    sourceUrl: current.sourceUrl,
    reportingDate: current.reportingDate,
    effectiveFrom: current.effectiveFrom,
    notes: current.notes,
    payload: current.payload,
    demoOperationsEnabled: enabled,
    importedAt: new Date(),
    importedBy: importedBy || "demo-administrator",
  };
  ncgtcReferenceSnapshots.push(snapshot);
  return serialize(snapshot);
}