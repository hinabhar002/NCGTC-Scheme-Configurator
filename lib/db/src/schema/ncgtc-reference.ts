import { createInsertSchema } from "drizzle-zod";
import { boolean, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export interface NCGTCReferenceProgram {
  code: string;
  label: string;
  guarantees: number;
  amountCrore: number;
  asOf: string;
  note: string;
}

export interface NCGTCReferenceFigures {
  trustCount: number;
  committedCorpusCrore: number;
  corpusAsOf: string;
  eclgsCombinedGuarantees: number;
  eclgsCombinedAmountCrore: number;
  educationGuarantees: number;
  educationAmountCrore: number;
  programs: NCGTCReferenceProgram[];
}

export interface NCGTCDemoOperation {
  code: string;
  disbursementCrore: number;
  claimsCrore: number;
  recoveryCrore: number;
  borrowers: number;
}

export interface NCGTCReferencePayload {
  figures: NCGTCReferenceFigures;
  demoOperations: NCGTCDemoOperation[];
}

export const ncgtcReferenceSnapshotsTable = pgTable("ncgtc_reference_snapshots", {
  id: text("id").primaryKey(),
  ownerKey: text("owner_key").notNull(),
  source: text("source").notNull(),
  sourceUrl: text("source_url"),
  reportingDate: text("reporting_date").notNull(),
  effectiveFrom: text("effective_from").notNull(),
  notes: text("notes"),
  payload: jsonb("payload").$type<NCGTCReferencePayload>().notNull(),
  demoOperationsEnabled: boolean("demo_operations_enabled").notNull().default(true),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull(),
  importedBy: text("imported_by").notNull(),
});

export const insertNCGTCReferenceSnapshotSchema = createInsertSchema(ncgtcReferenceSnapshotsTable).omit({
  importedAt: true,
});

export type InsertNCGTCReferenceSnapshot = typeof ncgtcReferenceSnapshotsTable.$inferInsert;
export type NCGTCReferenceSnapshot = typeof ncgtcReferenceSnapshotsTable.$inferSelect;