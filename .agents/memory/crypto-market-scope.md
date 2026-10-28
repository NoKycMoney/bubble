---
name: Crypto market scope
description: Product constraints for supported instruments, price data, and the combined final rank range.
---

- Track active Binance USDⓈ-M (USDT-M) perpetual contracts. Sort eligible assets by market capitalization and assign consecutive global ranks within that universe; use Binance Futures for prices and changes.
- The combined final range button reads “500+” while its displayed span reads “400-500+”.
- Market data refreshes every 30 seconds regardless of Telegram delivery state.
- Start/Stop toggles Telegram delivery only; reports remain available in the app while Telegram delivery is stopped.
- Bubble mode is off by default; users enable it from the market screen.
- Production uses a Reserved VM deployment so Telegram polling and market monitoring can run continuously while the Mini App is closed. The target is project-wide, not API-only.

**Why:** The user selected USDT-M Futures, specified global ranks sorted by market capitalization within that eligible universe, clarified the combined-range label and Telegram control behavior, repeated that Bubble should start off, and chose an always-on VM after confirming deployment target scope.

**How to apply:** Filter to active Binance USDT-M perpetuals first, sort by market capitalization descending, then assign consecutive ranks before applying range slices. Preserve the Bubble default, separate app reports from Telegram delivery, and keep the project-wide always-on production target. Do not broaden to Spot contracts without confirmation.
