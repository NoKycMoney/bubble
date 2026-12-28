# Крипторадар / Crypto Alerts

Telegram Mini App for tracking ranked cryptocurrency price movements and large liquidations, with reports in Telegram and an in-app feed.

## Brand

- Telegram bot handle: `@binance_bubble_bot`.
- Use the user-provided Crypto Bubbl logo and its black, emerald-glow visual identity throughout the Mini App.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Database: Replit-managed Postgres uses `DATABASE_URL`; for an external Postgres connection, set the `EXTERNAL_DATABASE_URL` secret (takes precedence).

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/crypto-alerts` — Russian-language responsive Telegram Mini App.
- `artifacts/api-server/src/routes/crypto-alerts.ts` — settings, market, report-feed, and Telegram status API.
- `artifacts/api-server/src/lib/crypto-monitor.ts` — price-change scans and Binance liquidation stream processing.
- `artifacts/api-server/src/lib/telegram.ts` — Telegram Bot API polling and report delivery.
- `lib/api-spec/openapi.yaml` — source of truth for the shared API contract.
- `lib/db/src/schema/crypto-alerts.ts` — persisted per-Telegram-user rules, chat links, and reports.

## Architecture decisions

- CoinPaprika market-cap rank defines the monitored top-100, 200, 300, 500, or 1000 asset universe.
- Price alerts compare absolute 24-hour change against the user's threshold; scans run every two minutes and are deduplicated per asset per UTC day.
- Large liquidations come from Binance USD-M Futures force-order events and are filtered by rank range and minimum notional.
- Production API requests require valid Telegram Mini App `initData`; development preview uses a local demo user.
- Telegram `/start` links a private chat to the matching Telegram user ID. The long-polling bot must run in only one active API process at a time.

## Product

- Select a market-cap rank range, set a 24-hour price-change threshold, and set a minimum liquidation size.
- View ranked market prices and recent price/liquidation reports in the Mini App.
- Send matching reports to the user's linked Telegram chat.
- Reports are informational only; the app does not place trades or provide financial advice.

## User preferences

- Keep the interface in Russian and optimized for Telegram on mobile.
- Use the supplied dark crypto-market bubble view as a visual reference.
- Use the supplied Crypto Bubbl logo and black/emerald palette; show `@binance_bubble_bot` in brand and connection areas.

## Gotchas

- Store `TELEGRAM_BOT_TOKEN` only in Replit Secrets; never add it to source or logs.
- Start the bot with `/start` in Telegram so its chat can receive reports. Set the production Mini App URL explicitly with `TELEGRAM_MINI_APP_URL`; development may use `REPLIT_DEV_DOMAIN` or `REPLIT_DOMAINS`. Telegram may require the deployed domain to be authorized in BotFather.
- Do not run multiple active long-polling API processes with the same bot token.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
