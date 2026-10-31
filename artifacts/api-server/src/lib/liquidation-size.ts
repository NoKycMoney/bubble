export const MIN_VISIBLE_LIQUIDATION_USD = 2_000;
export const SMALL_LIQUIDATION_MAX_USD = 10_000;
export const LARGE_LIQUIDATION_THRESHOLD_USD = SMALL_LIQUIDATION_MAX_USD;

export type LiquidationSizeCategory = "hidden" | "small" | "large";
export type LiquidationSizeFilter = "all" | "small" | "large";
export type LiquidationSizeBounds = {
  minVisibleUsd: number;
  smallMaxUsd: number;
};

export function resolveLiquidationSizeBounds(
  manualRangeEnabled: boolean,
  smallRangeFromUsd: number,
  smallRangeToUsd: number,
): LiquidationSizeBounds {
  if (!manualRangeEnabled) {
    return {
      minVisibleUsd: MIN_VISIBLE_LIQUIDATION_USD,
      smallMaxUsd: SMALL_LIQUIDATION_MAX_USD,
    };
  }

  const minVisibleUsd = Math.max(MIN_VISIBLE_LIQUIDATION_USD, smallRangeFromUsd);
  return {
    minVisibleUsd,
    smallMaxUsd: Math.max(minVisibleUsd, smallRangeToUsd),
  };
}

export function classifyLiquidationSize(
  notionalUsd: number,
  bounds: LiquidationSizeBounds = {
    minVisibleUsd: MIN_VISIBLE_LIQUIDATION_USD,
    smallMaxUsd: SMALL_LIQUIDATION_MAX_USD,
  },
): LiquidationSizeCategory {
  if (!Number.isFinite(notionalUsd) || notionalUsd < bounds.minVisibleUsd) {
    return "hidden";
  }
  return notionalUsd <= bounds.smallMaxUsd ? "small" : "large";
}

export function matchesLiquidationSizeFilter(
  size: LiquidationSizeCategory,
  filter: LiquidationSizeFilter,
): boolean {
  if (size === "hidden") return false;
  return filter === "all" || size === filter;
}
