import { createInsertSchema } from "drizzle-zod";
import { jsonb, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const schemeSubmissionsTable = pgTable("scheme_submissions", {
  id: text("id").primaryKey(),
  schemeCode: text("scheme_code").notNull(),
  moduleId: text("module_id").notNull(),
  mliId: text("mli_id"),
  channelType: text("channel_type").notNull(),
  sourceName: text("source_name"),
  rowNumber: integer("row_number"),
  values: jsonb("values").$type<Record<string, unknown>>().notNull(),
  validationMessages: text("validation_messages").array().notNull().default([]),
  status: text("status").notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertSchemeSubmissionSchema = createInsertSchema(schemeSubmissionsTable).omit({
  createdAt: true,
});

export type InsertSchemeSubmission = typeof schemeSubmissionsTable.$inferInsert;
export type SchemeSubmissionRecord = typeof schemeSubmissionsTable.$inferSelect;