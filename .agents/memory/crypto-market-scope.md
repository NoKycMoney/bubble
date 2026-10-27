---
name: Crypto market scope
description: Product constraints for supported instruments, price data, and the combined final rank range.
---

- Track only active Binance USDⓈ-M (USDT-M) perpetual contracts. Use CoinPaprika rank and market capitalization to organize eligible assets; use Binance Futures for prices and changes.
- The combined final range button reads “500+” while its displayed span reads “400-500+”.
- Market data refreshes every 30 seconds regardless of Telegram delivery state.
- Start/Stop toggles Telegram delivery only; reports remain available in the app while Telegram delivery is stopped.
- Bubble mode is off by default; users enable it from the market screen.
- Production uses a Reserved VM deployment so Telegram polling and market monitoring can run continuously while the Mini App is closed. The target is project-wide, not API-only.

**Why:** The user selected USDT-M Futures, clarified the combined-range label and Telegram control behavior, repeated that Bubble should start off, and chose an always-on VM after confirming deployment target scope.

**How to apply:** Preserve the Binance-only universe, the Bubble default, the separation between app reports and Telegram delivery, and the project-wide always-on production target. Do not broaden to Spot contracts without confirmation.
