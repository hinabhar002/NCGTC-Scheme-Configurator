import { createInsertSchema } from "drizzle-zod";
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export interface HelpdeskComment {
  id: string;
  authorName: string;
  authorRole: string;
  message: string;
  attachments?: HelpdeskAttachment[];
  createdAt: string;
}

export interface HelpdeskAttachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
  objectPath: string;
  createdAt: string;
}

export const helpdeskTicketsTable = pgTable("helpdesk_tickets", {
  id: text("id").primaryKey(),
  ticketNumber: text("ticket_number").notNull().unique(),
  subject: text("subject").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  priority: text("priority").notNull(),
  status: text("status").notNull(),
  schemeCode: text("scheme_code").notNull(),
  requesterName: text("requester_name").notNull(),
  requesterEmail: text("requester_email").notNull(),
  assigneeId: text("assignee_id"),
  assigneeName: text("assignee_name"),
  slaDueAt: timestamp("sla_due_at", { withTimezone: true }),
  attachments: jsonb("attachments").$type<HelpdeskAttachment[]>().notNull().default([]),
  comments: jsonb("comments").$type<HelpdeskComment[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertHelpdeskTicketSchema = createInsertSchema(helpdeskTicketsTable).omit({
  id: true,
  ticketNumber: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertHelpdeskTicket = typeof helpdeskTicketsTable.$inferInsert;
export type HelpdeskTicket = typeof helpdeskTicketsTable.$inferSelect;