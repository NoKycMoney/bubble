import { defineConfig } from "drizzle-kit";
import path from "path";

const connectionString =
  process.env.DATABASE_URL ?? process.env.EXTERNAL_DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "Set DATABASE_URL or EXTERNAL_DATABASE_URL to a PostgreSQL database.",
  );
}

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  // Keep Drizzle pushes scoped to this app's tables; shared databases may
  // contain tables owned by other services.
  tablesFilter: [
    "crypto_alert_settings",
    "crypto_telegram_chats",
    "crypto_alerts",
    "crypto_liquidation_settings",
    "crypto_liquidation_events",
    "crypto_telegram_start_counter_state",
    "crypto_unique_visitor_ips",
  ],
  dialect: "postgresql",
  dbCredentials: {
    url: connectionString,
  },
});
