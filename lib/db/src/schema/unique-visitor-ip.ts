import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const uniqueVisitorIpsTable = pgTable("crypto_unique_visitor_ips", {
  ipHash: text("ip_hash").primaryKey(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertUniqueVisitorIpSchema = createInsertSchema(
  uniqueVisitorIpsTable,
).omit({ firstSeenAt: true });

export type InsertUniqueVisitorIp = z.infer<typeof insertUniqueVisitorIpSchema>;
export type UniqueVisitorIp = typeof uniqueVisitorIpsTable.$inferSelect;
