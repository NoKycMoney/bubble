import { integer, pgTable, timestamp } from "drizzle-orm/pg-core";

export const telegramStartCounterStateTable = pgTable(
  "crypto_telegram_start_counter_state",
  {
    id: integer("id").primaryKey(),
    resetAt: timestamp("reset_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);
