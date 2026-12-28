---
name: Crypto market scope
description: Product constraints for Binance instruments, price/liquidation signals, ranges, and Telegram routing.
---

- Track active Binance USDⓈ-M (USDT-M) perpetual contracts. Sort eligible assets by market capitalization and assign consecutive global ranks within that universe; use Binance Futures for prices and changes.
- The combined final range button reads “500+” while its displayed span reads “400-500+”.
- Market data refreshes every 30 seconds regardless of Telegram delivery state.
- Start/Stop toggles Telegram delivery only; reports remain available in the app while Telegram delivery is stopped.
- Price-signal filters are All/Growth/Fall; they sort by strongest move and persist the Telegram direction, while opposite-direction alerts remain app-only.
- Send Telegram price alerts with the base ticker prominent, futures pair smaller and gray, and the same shared palette as liquidation cards.
  **Why:** The user specified the compact ticker/pair layout and matching Mini App colors for signal cards.
  **How to apply:** Show “BASE FUTURESPAIR” without a name in parentheses; price cards are 1200×270, with background-colored outer borders and shared green/pink accents.
- Send Telegram liquidation alerts as image cards matching the user's reference, using the Mini App's green/red palette.
  **Why:** The user asked for liquidation notifications in this visual format, specified Mini App colors, and requested a taller liquidation-only card.
  **How to apply:** Use 1200×450 dimensions; omit the Binance USDT-M Futures header; put the amount under its label, show the futures pair in gray, and keep event side, exact price, UTC time, turnover rank, and the original inner border. Keep “Ликвидация лонга/шорта” without a size adjective.
- Keep the price-signal results area a stable height across period and direction changes so changing signal counts do not shift the settings below.
- Keep each timeframe's From/To range and price-alert enablement independent; resetting the range changes only the selected timeframe to 0–100%.
  **Why:** The user explicitly asked for notifications to be enabled or disabled separately per timeframe.
  **How to apply:** The toggle below the timeframe selector changes only the selected period. When converting legacy settings, preserve the old toggle for its saved period and leave other periods off.
- Bubble mode shares the market range, period, change bounds, and direction filters; stronger absolute changes render above weaker bubbles, with symbol fallbacks for missing logos.
- Collect live Binance USDⓈ-M liquidation events for ranked assets and retain the rolling eight-day window. Default ranges are All $2,000–$10,000,000, Large $10,000–$10,000,000, Small $2,000–$10,000; manual ranges may start at any nonnegative amount.
- **Why:** The user requested arbitrary manual liquidation amounts, replacing the previous $2,000 minimum only for manual ranges.
- **How to apply:** Keep default/automatic thresholds unchanged; honor the exact per-user manual ranges for All, Large, and Small in the app and Telegram, including values below $2,000.
- Keep the separate All/Large/Small threshold tabs above their inputs; Telegram delivery types are independently multi-selectable with checkmarks, and manual fields show only when enabled.
- Preserve the exchange-reported liquidation price in Telegram alerts and app history; do not round it to cents. Keep numeric precision for calculations and the source decimal text for display.
  **Why:** The user explicitly corrected the rounded price shown in the liquidation message.
  **How to apply:** Use the original Binance price string for display when available; older history may only contain the previously rounded numeric value.
- The logo subtitle shows “BINANCE СИГНАЛЫ” on the Signals tab and “BINANCE ЛИКВИДАЦИИ” on the Liquidations tab; keep the bot username inside the profile, not the header.
- Bubble mode is off by default; users enable it from the market screen.
- Provide a Russian/English header switch; translate the interface and persist the chosen language on the device.
- Telegram's persistent menu offers Start/Stop delivery, language selection, Signals, and Liquidations; bot language is saved per Telegram account and the welcome copy stays English.
- Configure the production Mini App URL explicitly; never derive its production link from `REPLIT_DOMAINS`.
  **Why:** Workspace domains can refer to a development host, while Telegram needs a public HTTPS URL.
  **How to apply:** Use the verified deployment URL as `TELEGRAM_MINI_APP_URL` in production; use the development domain only outside production.
- Use a project-wide Reserved VM deployment so Telegram polling and market monitoring can run continuously while the Mini App is closed.
- Use an external PostgreSQL connection through `EXTERNAL_DATABASE_URL` when this app is configured for the user's external database; do not overwrite Replit's managed `DATABASE_URL`.
  **Why:** The user chose an external PostgreSQL database for the app's signals and liquidation data.
  **How to apply:** Test connectivity before querying app tables. Do not push or alter an external schema until its target is verified and the user confirms the schema change.
- The header counter counts unique Telegram accounts that pressed `/start` since the last reset; opening the Mini App alone never increments it.
  **Why:** The user asked to count bot Start users and reset the prior app-visit counter.
  **How to apply:** Derive the count from Telegram `/start` records after the reset time; resetting the counter must not delete Telegram links or user settings.

**Why:** The user selected USDT-M Futures, specified global ranks sorted by market capitalization within that eligible universe, clarified the combined-range label and Telegram control behavior, repeated that Bubble should start off, chose an always-on VM, specified that All/Growth/Fall filters determine price-alert Telegram routing, asked for independent price ranges per timeframe, a stable signal-feed layout, Telegram price alerts as image cards, a mode-specific Binance subtitle under the logo, a Russian/English interface that opens in English for new visitors, Telegram menu controls with an English welcome, and separate liquidation ranges with multi-select Telegram delivery.

**How to apply:** Filter to active Binance USDT-M perpetuals first, sort by market capitalization descending, then assign consecutive global ranks before applying range slices. Preserve the Bubble default; keep its filters synchronized with the market screen, layer bubbles by absolute move strength, and show a symbol fallback when a logo fails. Store a separate From/To range for each price timeframe and use it in the table, Bubble, signals, and active Telegram rule; reset only that period to 0–100%. Reserve a fixed scroll area for signal results. Send price alerts as image cards with the percentage at the right edge, and use an opaque image canvas color matching the dark Telegram message background. Translate all user-facing text in the market, Bubble, liquidation, and profile views; default to English on first open, then respect the user's saved language preference. In Telegram, keep a persistent localized keyboard; Start/Stop should toggle delivery, Signals/Liquidations should deep-link to their matching Mini App tabs, and language selection should persist with the Telegram chat. Keep the `/start` welcome in English. For liquidations, use Binance's current USDⓈ-M WebSocket path `/market/ws/!forceOrder@arr`; the legacy `/ws/!forceOrder@arr` accepted connections but delivered no events in testing. Filter the merged stream to `st=1` to keep only USD-M. Retain up to eight days, and do not claim that a 7-day view includes events from before collection started because the stream does not backfill history. Store liquidation timeframe/rank/threshold/toggle/delivery size per Telegram user; rank choices mean All (ranks 1–1000) or cumulative Top-N, not page slices. In auto mode, use the per-symbol 90th percentile of 7-day liquidation notional once at least 20 observations exist; otherwise use the user's manual amount as a fallback. Classify each event using that threshold, then apply the user's Telegram size filter (All/Large/Small) with the same classification used by the app; delivery still requires both liquidation and global Start switches. Do not broaden to Spot contracts without confirmation.

- Keep each user's current alert and filter settings server-side under their verified Telegram identity, and save changes automatically so they persist after closing the Mini App.
- The unique-IP counter stores versioned keyed HMAC fingerprints, never raw IPs; keep the HMAC key stable and bump the version only when resetting the displayed total.
- Price-signal history is enabled by default and limited to a rolling 24-hour window. Signals routed to Telegram must remain visible in the app's recent-events feed even when history saving is off.

**Why:** The user explicitly requires Telegram-delivered signals to appear in recent events.

**How to apply:** Persist this preference per Telegram user; expose records when history is enabled or Telegram delivery succeeded/was selected. Keep Telegram delivery independent from the history switch.

**Why:** The user asked for each guest's settings to stay separate and survive app closure, and requested a unique-IP counter that can be reset without storing raw IP addresses.

**How to apply:** Include every durable alert/filter preference in the per-user settings record. Normalize IP addresses before HMAC and deduplicate with the database primary key. Preserve the visitor HMAC key across deployments; rotate the non-secret generation prefix to reset the displayed total without retaining raw IPs.

- Keep cumulative market TOP-200/300/400/500 filters distinct from page-slice rank filters; both are available in the market table and Bubble.
**Why:** The user requested a separate TOP row while preserving the existing page ranges.
**How to apply:** TOP-N means ranks 1 through N for the visible market/Bubble view. Existing page controls retain their page semantics and saved alert-rule scope unless the user asks to synchronize them.
