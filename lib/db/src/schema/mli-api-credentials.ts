import { createInsertSchema } from "drizzle-zod";
import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const mliApiCredentialsTable = pgTable("mli_api_credentials", {
  id: serial("id").primaryKey(),
  mliId: text("mli_id").notNull().unique(),
  apiKey: text("api_key").notNull().unique(),
  secretHash: text("secret_hash").notNull(),
  tokenHash: text("token_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
});

export const insertMliApiCredentialsSchema = createInsertSchema(mliApiCredentialsTable).omit({
  id: true,
  createdAt: true,
  rotatedAt: true,
});

export type InsertMliApiCredentials = typeof mliApiCredentialsTable.$inferInsert;
export type MliApiCredentials = typeof mliApiCredentialsTable.$inferSelect;