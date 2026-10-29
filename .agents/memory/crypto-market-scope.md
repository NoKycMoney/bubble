---
name: Crypto market scope
description: Product constraints for Binance instruments, price signals, ranges, and disabled liquidation monitoring.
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
- Do not collect, display, or send liquidation events. Preserve any existing liquidation rows in storage, but exclude them from active reports and counts.
- Bubble mode is off by default; users enable it from the market screen.
- Production uses a Reserved VM deployment so Telegram polling and market monitoring can run continuously while the Mini App is closed. The target is project-wide, not API-only.

**Why:** The user selected USDT-M Futures, specified global ranks sorted by market capitalization within that eligible universe, clarified the combined-range label and Telegram control behavior, repeated that Bubble should start off, chose an always-on VM, asked to remove liquidation functionality, specified that All/Growth/Fall filters determine Telegram routing, asked for independent price ranges per timeframe, a stable signal-feed layout, and Telegram price alerts as image cards, and asked Bubble to share filters and prioritize stronger moves visually.

**How to apply:** Filter to active Binance USDT-M perpetuals first, sort by market capitalization descending, then assign consecutive ranks before applying range slices. Preserve the Bubble default; keep its filters synchronized with the market screen, layer bubbles by absolute move strength, and show a symbol fallback when a logo fails. Store a separate From/To range for each timeframe and use the selected timeframe's pair in the table, Bubble, signals, and active Telegram rule; reset only that period to 0–100% while preserving other periods and unrelated settings. Reserve a fixed scroll area for signal results, including empty and loading states. Send new Telegram price alerts as generated image cards, placing the percentage at the right edge; keep bot connection/onboarding messages as text. Leave existing liquidation history untouched. Do not broaden to Spot contracts without confirmation.

- Keep each user's current alert and filter settings server-side under their verified Telegram identity, and save changes automatically so they persist after closing the Mini App.
- The lifetime visitor counter stores keyed HMAC fingerprints, never raw IP addresses; the HMAC key must remain stable to avoid counting known addresses again.

**Why:** The user asked for each guest's settings to stay separate and survive app closure, and requested a lifetime unique-IP counter.

**How to apply:** Include every durable alert/filter preference in the per-user settings record. Preserve the visitor HMAC key across deployments; rotating it means previous visitors cannot be recognized without retaining raw IPs.
