---
name: Crypto market scope
description: Product constraints for supported instruments, price data, and the combined final rank range.
---

- Track only active Binance USDⓈ-M (USDT-M) perpetual contracts. Use CoinPaprika rank and market capitalization to organize eligible assets; use Binance Futures for prices and changes.
- The combined final range button reads “500+” while its displayed span reads “400-500+”.
- Market data refreshes every 30 seconds regardless of Telegram delivery state.
- Start/Stop toggles Telegram delivery only; reports remain available in the app while Telegram delivery is stopped.
- Bubble mode is off by default; users enable it from the market screen.

**Why:** The user selected USDT-M Futures, clarified the combined-range label and Telegram control behavior, and repeated that Bubble should start off.

**How to apply:** Preserve the Binance-only universe, the compact button/span distinction, the Bubble default, and the separation between market refresh, in-app reports, and Telegram delivery. Do not broaden to Spot contracts without confirmation.
