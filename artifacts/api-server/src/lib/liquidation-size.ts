export const MIN_VISIBLE_LIQUIDATION_USD = 2_000;
export const SMALL_LIQUIDATION_MAX_USD = 10_000;
export const LARGE_LIQUIDATION_THRESHOLD_USD = SMALL_LIQUIDATION_MAX_USD;

export type LiquidationSizeCategory = "hidden" | "small" | "large";
export type LiquidationSizeFilter = "all" | "small" | "large";

export function classifyLiquidationSize(notionalUsd: number): LiquidationSizeCategory {
  if (!Number.isFinite(notionalUsd) || notionalUsd < MIN_VISIBLE_LIQUIDATION_USD) {
    return "hidden";
  }
  return notionalUsd <= SMALL_LIQUIDATION_MAX_USD ? "small" : "large";
}

export function matchesLiquidationSizeFilter(
  size: LiquidationSizeCategory,
  filter: LiquidationSizeFilter,
): boolean {
  if (size === "hidden") return false;
  return filter === "all" || size === filter;
}
