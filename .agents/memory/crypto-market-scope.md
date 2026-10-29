---
name: Crypto market scope
description: Product constraints for Binance instruments, price signals, ranges, and disabled liquidation monitoring.
---

- Track active Binance USDⓈ-M (USDT-M) perpetual contracts. Sort eligible assets by market capitalization and assign consecutive global ranks within that universe; use Binance Futures for prices and changes.
- The combined final range button reads “500+” while its displayed span reads “400-500+”.
- Market data refreshes every 30 seconds regardless of Telegram delivery state.
- Start/Stop toggles Telegram delivery only; reports remain available in the app while Telegram delivery is stopped.
- Price-signal filters are All/Growth/Fall; they sort by strongest move and persist the Telegram direction, while opposite-direction alerts remain app-only.
- Resetting price change alters only the From/To percentages; period, rank, Bubble mode, and Telegram direction remain unchanged.
- Do not collect, display, or send liquidation events. Preserve any existing liquidation rows in storage, but exclude them from active reports and counts.
- Bubble mode is off by default; users enable it from the market screen.
- Production uses a Reserved VM deployment so Telegram polling and market monitoring can run continuously while the Mini App is closed. The target is project-wide, not API-only.

**Why:** The user selected USDT-M Futures, specified global ranks sorted by market capitalization within that eligible universe, clarified the combined-range label and Telegram control behavior, repeated that Bubble should start off, chose an always-on VM, asked to remove liquidation functionality, specified that All/Growth/Fall filters determine Telegram routing, and clarified that reset affects only the percentage fields.

**How to apply:** Filter to active Binance USDT-M perpetuals first, sort by market capitalization descending, then assign consecutive ranks before applying range slices. Preserve the Bubble default; use the persisted signal direction for Telegram delivery while saving threshold-matching alerts in the app regardless of direction; reset only the From/To percentages and preserve the selected period and unrelated settings; leave existing liquidation history untouched. Do not broaden to Spot contracts without confirmation.
