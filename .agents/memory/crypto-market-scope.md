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
- Each timeframe keeps its own From/To price range; reset changes only the selected timeframe to 0–100% and preserves the other ranges.
- Bubble mode shares the market range, period, change bounds, and direction filters; stronger absolute changes render above weaker bubbles, with symbol fallbacks for missing logos.
- Collect live Binance USDⓈ-M liquidation events for ranked assets, retain the rolling eight-day window, and let each user choose the period, rank slice, and large-event threshold. Only send large events to Telegram when both the user's liquidation toggle and global Start are active.
- Bubble mode is off by default; users enable it from the market screen.
- Production uses a Reserved VM deployment so Telegram polling and market monitoring can run continuously while the Mini App is closed. The target is project-wide, not API-only.

**Why:** The user selected USDT-M Futures, specified global ranks sorted by market capitalization within that eligible universe, clarified the combined-range label and Telegram control behavior, repeated that Bubble should start off, chose an always-on VM, specified that All/Growth/Fall filters determine price-alert Telegram routing, asked for independent price ranges per timeframe, a stable signal-feed layout, and Telegram price alerts as image cards, then requested a separate liquidation dashboard with All/Large/Small filters and per-user timeframe/rank settings.

**How to apply:** Filter to active Binance USDT-M perpetuals first, sort by market capitalization descending, then assign consecutive global ranks before applying range slices. Preserve the Bubble default; keep its filters synchronized with the market screen, layer bubbles by absolute move strength, and show a symbol fallback when a logo fails. Store a separate From/To range for each price timeframe and use it in the table, Bubble, signals, and active Telegram rule; reset only that period to 0–100%. Reserve a fixed scroll area for signal results. Send price alerts as image cards with the percentage at the right edge. For liquidations, use Binance's live force-order stream, retain up to eight days, and do not claim that a 7-day view includes events from before collection started because the stream does not backfill history. Store liquidation timeframe/rank/threshold/toggle per Telegram user; display All/Large/Small in the app and send only events above that user's threshold when their liquidation toggle and global Start are both active. Do not broaden to Spot contracts without confirmation.

- Keep each user's current alert and filter settings server-side under their verified Telegram identity, and save changes automatically so they persist after closing the Mini App.
- The lifetime visitor counter stores keyed HMAC fingerprints, never raw IP addresses; the HMAC key must remain stable to avoid counting known addresses again.

**Why:** The user asked for each guest's settings to stay separate and survive app closure, and requested a lifetime unique-IP counter.

**How to apply:** Include every durable alert/filter preference in the per-user settings record. Preserve the visitor HMAC key across deployments; rotating it means previous visitors cannot be recognized without retaining raw IPs.
