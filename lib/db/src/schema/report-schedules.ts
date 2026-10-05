import { createInsertSchema } from "drizzle-zod";
import { jsonb, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const reportSchedulesTable = pgTable("report_schedules", {
  id: text("id").primaryKey(),
  ownerKey: text("owner_key").notNull(),
  name: text("name").notNull(),
  recipientEmails: text("recipient_emails").array().notNull(),
  frequency: text("frequency").notNull(),
  time: text("time").notNull(),
  timezone: text("timezone").notNull(),
  dayOfWeek: integer("day_of_week"),
  dayOfMonth: integer("day_of_month"),
  schemeCode: text("scheme_code").notNull(),
  reportKey: text("report_key").notNull(),
  reportName: text("report_name").notNull(),
  reportSnapshot: jsonb("report_snapshot").$type<ReportSnapshot>().notNull(),
  status: text("status").notNull(),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastRunStatus: text("last_run_status"),
  lastError: text("last_error"),
});

export const reportDeliveriesTable = pgTable("report_deliveries", {
  id: text("id").primaryKey(),
  scheduleId: text("schedule_id").notNull(),
  recipientEmail: text("recipient_email").notNull(),
  status: text("status").notNull(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
});

export interface ReportSnapshot {
  schemeName?: string;
  generatedAt?: string;
  disbursements: Array<Record<string, unknown>>;
  npaRecords: Array<Record<string, unknown>>;
  claims: Array<Record<string, unknown>>;
  recoveries: Array<Record<string, unknown>>;
  submissions: Array<Record<string, unknown>>;
}

export const insertReportScheduleSchema = createInsertSchema(reportSchedulesTable).omit({
  createdAt: true,
  updatedAt: true,
  lastRunAt: true,
  lastRunStatus: true,
  lastError: true,
});

export type InsertReportSchedule = typeof reportSchedulesTable.$inferInsert;
export type ReportSchedule = typeof reportSchedulesTable.$inferSelect;
export type ReportDelivery = typeof reportDeliveriesTable.$inferSelect;