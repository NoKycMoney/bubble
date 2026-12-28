import { pgTable, text, integer, real, boolean, timestamp, uniqueIndex, index, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type PriceChangeThreshold = { fromPct: number; toPct: number; enabled: boolean };
export type PriceChangeThresholdsByPeriod = Record<
  "15m" | "1h" | "4h" | "1d" | "1w",
  PriceChangeThreshold
>;

export const alertSettingsTable = pgTable("crypto_alert_settings", {
  telegramUserId: text("telegram_user_id").primaryKey(),
  rankFrom: integer("rank_from").notNull().default(1),
  rankLimit: integer("rank_limit").notNull().default(100),
  changePeriod: text("change_period").notNull().default("1d"),
  changeSortMode: text("change_sort_mode"),
  changeThresholdFromPct: real("change_threshold_pct").notNull().default(10),
  changeThresholdToPct: real("change_threshold_to_pct").notNull().default(100),
  changeThresholdsByPeriod: jsonb("change_thresholds_by_period").$type<PriceChangeThresholdsByPeriod>(),
  minLiquidationUsd: real("min_liquidation_usd").notNull().default(1_000_000),
  watchPrice: boolean("watch_price").notNull().default(true),
  savePriceHistory: boolean("save_price_history").notNull().default(true),
  watchLiquidations: boolean("watch_liquidations").notNull().default(true),
  telegramAlertsEnabled: boolean("telegram_alerts_enabled").notNull().default(false),
  telegramDirection: text("telegram_direction").notNull().default("both"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const telegramChatsTable = pgTable("crypto_telegram_chats", {
  telegramUserId: text("telegram_user_id").primaryKey(),
  chatId: text("chat_id").notNull(),
  username: text("username"),
  language: text("language").notNull().default("ru"),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cryptoAlertsTable = pgTable(
  "crypto_alerts",
  {
    id: text("id").primaryKey(),
    telegramUserId: text("telegram_user_id").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    kind: text("kind").notNull(),
    symbol: text("symbol").notNull(),
    name: text("name").notNull(),
    rank: integer("rank"),
    priceUsd: real("price_usd"),
    changePct: real("change_pct"),
    changePeriod: text("change_period"),
    notionalUsd: real("notional_usd"),
    direction: text("direction"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    telegramSent: boolean("telegram_sent").notNull().default(false),
    historyVisible: boolean("history_visible").notNull().default(true),
  },
  (table) => [
    uniqueIndex("crypto_alerts_user_dedupe_idx").on(table.telegramUserId, table.dedupeKey),
    index("crypto_alerts_history_idx").on(table.telegramUserId, table.kind, table.historyVisible, table.occurredAt),
  ],
);

export const insertAlertSettingsSchema = createInsertSchema(alertSettingsTable).omit({
  updatedAt: true,
});
export const insertTelegramChatSchema = createInsertSchema(telegramChatsTable).omit({
  connectedAt: true,
});
export const insertCryptoAlertSchema = createInsertSchema(cryptoAlertsTable);

export type InsertAlertSettings = z.infer<typeof insertAlertSettingsSchema>;
export type AlertSettings = typeof alertSettingsTable.$inferSelect;
export type TelegramChat = typeof telegramChatsTable.$inferSelect;
export type CryptoAlert = typeof cryptoAlertsTable.$inferSelect;
