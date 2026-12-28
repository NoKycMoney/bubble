import { sql } from "drizzle-orm";
import {
  index,
  boolean,
  doublePrecision,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type LiquidationDeliveryFilter = "all" | "large" | "small";

export const liquidationSettingsTable = pgTable("crypto_liquidation_settings", {
  telegramUserId: text("telegram_user_id").primaryKey(),
  period: text("period").notNull().default("1d"),
  rankFrom: integer("rank_from").notNull().default(1),
  rankLimit: integer("rank_limit").notNull().default(100),
  minLargeUsd: real("min_large_usd").notNull().default(1_000_000),
  autoThresholdEnabled: boolean("auto_threshold_enabled").notNull().default(true),
  manualRangeEnabled: boolean("manual_range_enabled").notNull().default(false),
  allRangeFromUsd: real("all_range_from_usd").notNull().default(2_000),
  allRangeToUsd: real("all_range_to_usd").notNull().default(10_000_000),
  largeRangeFromUsd: real("large_range_from_usd").notNull().default(10_000),
  largeRangeToUsd: real("large_range_to_usd").notNull().default(10_000_000),
  smallRangeFromUsd: real("small_range_from_usd").notNull().default(2_000),
  smallRangeToUsd: real("small_range_to_usd").notNull().default(10_000),
  watchLiquidations: boolean("watch_liquidations").notNull().default(false),
  deliveryFilters: text("delivery_filters")
    .array()
    .$type<LiquidationDeliveryFilter[]>()
    .notNull()
    .default(sql`ARRAY['large']::text[]`),
  deliveryFilter: text("delivery_filter")
    .$type<LiquidationDeliveryFilter>()
    .notNull()
    .default("large"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const liquidationEventsTable = pgTable(
  "crypto_liquidation_events",
  {
    id: text("id").primaryKey(),
    eventKey: text("event_key").notNull(),
    symbol: text("symbol").notNull(),
    name: text("name").notNull(),
    rank: integer("rank").notNull(),
    side: text("side").$type<"long" | "short">().notNull(),
    quantity: real("quantity").notNull(),
    priceUsd: doublePrecision("price_usd").notNull(),
    priceUsdExact: text("price_usd_exact"),
    notionalUsd: real("notional_usd").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("crypto_liquidation_events_event_key_idx").on(table.eventKey),
    index("crypto_liquidation_events_occurred_at_idx").on(table.occurredAt),
    index("crypto_liquidation_events_rank_idx").on(table.rank),
    index("crypto_liquidation_events_symbol_occurred_idx").on(
      table.symbol,
      table.occurredAt,
    ),
  ],
);

export const insertLiquidationSettingsSchema = createInsertSchema(
  liquidationSettingsTable,
).omit({ updatedAt: true });
export const insertLiquidationEventSchema = createInsertSchema(
  liquidationEventsTable,
);

export type InsertLiquidationSettings = z.infer<
  typeof insertLiquidationSettingsSchema
>;
export type LiquidationSettings = typeof liquidationSettingsTable.$inferSelect;
export type InsertLiquidationEvent = z.infer<
  typeof insertLiquidationEventSchema
>;
export type LiquidationEvent = typeof liquidationEventsTable.$inferSelect;
