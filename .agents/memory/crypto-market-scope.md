---
name: Crypto market scope
description: Product constraints for Binance instruments, price/liquidation signals, ranges, and Telegram routing.
---

- Track active Binance USDⓈ-M (USDT-M) perpetual contracts. Sort eligible assets by market capitalization and assign consecutive global ranks within that universe; use Binance Futures for prices and changes.
- The combined final range button reads “500+” while its displayed span reads “400-500+”.
- Market data refreshes every 30 seconds regardless of Telegram delivery state.
- Start/Stop toggles Telegram delivery only; reports remain available in the app while Telegram delivery is stopped.
- Price-signal filters are All/Growth/Fall; they sort by strongest move and persist the Telegram direction, while opposite-direction alerts remain app-only.
- Send Telegram price alerts as image cards modeled on the user's reference, with the percentage aligned to the right edge.
- Keep the price-signal results area a stable height across period and direction changes so changing signal counts do not shift the settings below.
- Keep each timeframe's From/To range and price-alert enablement independent; resetting the range changes only the selected timeframe to 0–100%.
  **Why:** The user explicitly asked for notifications to be enabled or disabled separately per timeframe.
  **How to apply:** The toggle below the timeframe selector changes only the selected period. When converting legacy settings, preserve the old toggle for its saved period and leave other periods off.
- Bubble mode shares the market range, period, change bounds, and direction filters; stronger absolute changes render above weaker bubbles, with symbol fallbacks for missing logos.
- Collect live Binance USDⓈ-M liquidation events for ranked assets, retain the rolling eight-day window, and let each user choose the period, All or cumulative Top-10/100/200/400/500, large-event threshold, and Telegram delivery size (All/Large/Small). Auto mode uses each coin's rolling seven-day 90th percentile after 20 samples; before that, and in manual mode, use the user's entered threshold.
- In liquidation settings, show the manual threshold input only when per-coin auto mode is off, and provide a “Сохранить правила” button.
- Preserve the exchange-reported liquidation price in Telegram alerts and app history; do not round it to cents. Keep numeric precision for calculations and the source decimal text for display.
  **Why:** The user explicitly corrected the rounded price shown in the liquidation message.
  **How to apply:** Use the original Binance price string for display when available; older history may only contain the previously rounded numeric value.
- Keep CryptoBubbl's visual identity aligned with the user's supplied Binance robot artwork: black surfaces, gold/yellow brand accents, and the robot as the logo.
  **Why:** The user asked to update the Mini App logo and full visual design to match this artwork.
  **How to apply:** Use gold/yellow as the brand accent while retaining green/red only for market direction and liquidation side.
- The logo subtitle shows “BINANCE СИГНАЛЫ” on the Signals tab and “BINANCE ЛИКВИДАЦИИ” on the Liquidations tab; keep the bot username inside the profile, not the header.
- Bubble mode is off by default; users enable it from the market screen.
- Provide a Russian/English header switch; translate the interface and persist the chosen language on the device.
- Telegram's persistent menu offers Start/Stop delivery, language selection, Signals, and Liquidations; bot language is saved per Telegram account and the welcome copy stays English.
- Use a project-wide Reserved VM deployment so Telegram polling and market monitoring can run continuously while the Mini App is closed.

**Why:** The user selected USDT-M Futures, specified global ranks sorted by market capitalization within that eligible universe, clarified the combined-range label and Telegram control behavior, repeated that Bubble should start off, chose an always-on VM, specified that All/Growth/Fall filters determine price-alert Telegram routing, asked for independent price ranges per timeframe, a stable signal-feed layout, Telegram price alerts as image cards, a mode-specific Binance subtitle under the logo, a Russian/English interface that opens in English for new visitors, Telegram menu controls with an English welcome, and a separate liquidation dashboard with All/Large/Small filters, per-user timeframe/rank settings, coin-specific automatic thresholds, and a per-user All/Large/Small Telegram delivery selection.

**How to apply:** Filter to active Binance USDT-M perpetuals first, sort by market capitalization descending, then assign consecutive global ranks before applying range slices. Preserve the Bubble default; keep its filters synchronized with the market screen, layer bubbles by absolute move strength, and show a symbol fallback when a logo fails. Store a separate From/To range for each price timeframe and use it in the table, Bubble, signals, and active Telegram rule; reset only that period to 0–100%. Reserve a fixed scroll area for signal results. Send price alerts as image cards with the percentage at the right edge, and use an opaque image canvas color matching the dark Telegram message background. Translate all user-facing text in the market, Bubble, liquidation, and profile views; default to English on first open, then respect the user's saved language preference. In Telegram, keep a persistent localized keyboard; Start/Stop should toggle delivery, Signals/Liquidations should deep-link to their matching Mini App tabs, and language selection should persist with the Telegram chat. Keep the `/start` welcome in English. For liquidations, use Binance's current USDⓈ-M WebSocket path `/market/ws/!forceOrder@arr`; the legacy `/ws/!forceOrder@arr` accepted connections but delivered no events in testing. Filter the merged stream to `st=1` to keep only USD-M. Retain up to eight days, and do not claim that a 7-day view includes events from before collection started because the stream does not backfill history. Store liquidation timeframe/rank/threshold/toggle/delivery size per Telegram user; rank choices mean All (ranks 1–1000) or cumulative Top-N, not page slices. In auto mode, use the per-symbol 90th percentile of 7-day liquidation notional once at least 20 observations exist; otherwise use the user's manual amount as a fallback. Classify each event using that threshold, then apply the user's Telegram size filter (All/Large/Small) with the same classification used by the app; delivery still requires both liquidation and global Start switches. Do not broaden to Spot contracts without confirmation.

- Keep each user's current alert and filter settings server-side under their verified Telegram identity, and save changes automatically so they persist after closing the Mini App.
- The unique-IP counter stores versioned keyed HMAC fingerprints, never raw IPs; keep the HMAC key stable and bump the version only when resetting the displayed total.
- Price-signal history is enabled by default and limited to a rolling 24-hour window. Turning it off hides new in-app history but does not stop Telegram delivery.

**Why:** The user requested a default-on 24-hour history control beside the signal record count.

**How to apply:** Persist this preference per Telegram user; keep alert deduplication and Telegram sending independent from app-history visibility.

**Why:** The user asked for each guest's settings to stay separate and survive app closure, and requested a unique-IP counter that can be reset without storing raw IP addresses.

**How to apply:** Include every durable alert/filter preference in the per-user settings record. Normalize IP addresses before HMAC and deduplicate with the database primary key. Preserve the visitor HMAC key across deployments; rotate the non-secret generation prefix to reset the displayed total without retaining raw IPs.

- Keep cumulative market TOP-200/300/400/500 filters distinct from page-slice rank filters; both are available in the market table and Bubble.
**Why:** The user requested a separate TOP row while preserving the existing page ranges.
**How to apply:** TOP-N means ranks 1 through N for the visible market/Bubble view. Existing page controls retain their page semantics and saved alert-rule scope unless the user asks to synchronize them.
