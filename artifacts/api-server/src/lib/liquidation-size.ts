export const MIN_VISIBLE_LIQUIDATION_USD = 2_000;
export const SMALL_LIQUIDATION_MAX_USD = 10_000;
export const LARGE_LIQUIDATION_MIN_USD = 10_000;

export type LiquidationSizeCategory = "all" | "small" | "large";
export type LiquidationSizeFilter = "all" | "small" | "large";
export type LiquidationRange = {
  fromUsd: number;
  toUsd: number;
};
export type LiquidationSizeRanges = {
  all: LiquidationRange;
  large: LiquidationRange;
  small: LiquidationRange;
};
export type LiquidationRangeSettings = {
  manualRangeEnabled: boolean;
  allRangeFromUsd: number;
  allRangeToUsd: number;
  largeRangeFromUsd: number;
  largeRangeToUsd: number;
  smallRangeFromUsd: number;
  smallRangeToUsd: number;
};

const DEFAULT_RANGES: LiquidationSizeRanges = {
  all: { fromUsd: MIN_VISIBLE_LIQUIDATION_USD, toUsd: 10_000_000 },
  large: { fromUsd: LARGE_LIQUIDATION_MIN_USD, toUsd: 10_000_000 },
  small: { fromUsd: MIN_VISIBLE_LIQUIDATION_USD, toUsd: SMALL_LIQUIDATION_MAX_USD },
};

export function resolveLiquidationSizeRanges(
  settings: LiquidationRangeSettings,
): LiquidationSizeRanges {
  if (!settings.manualRangeEnabled) return DEFAULT_RANGES;

  const safeRange = (fromUsd: number, toUsd: number): LiquidationRange => ({
    fromUsd: Math.max(MIN_VISIBLE_LIQUIDATION_USD, fromUsd),
    toUsd,
  });

  return {
    all: safeRange(settings.allRangeFromUsd, settings.allRangeToUsd),
    large: safeRange(settings.largeRangeFromUsd, settings.largeRangeToUsd),
    small: safeRange(settings.smallRangeFromUsd, settings.smallRangeToUsd),
  };
}

export function isWithinLiquidationRange(
  notionalUsd: number,
  range: LiquidationRange,
): boolean {
  return Number.isFinite(notionalUsd) &&
    notionalUsd >= Math.max(MIN_VISIBLE_LIQUIDATION_USD, range.fromUsd) &&
    notionalUsd <= range.toUsd;
}

export function matchesLiquidationSizeFilter(
  notionalUsd: number,
  filter: LiquidationSizeFilter,
  ranges: LiquidationSizeRanges,
): boolean {
  return isWithinLiquidationRange(notionalUsd, ranges[filter]);
}

export function resolveDeliveryFilters(
  deliveryFilters: LiquidationSizeFilter[],
  legacyDeliveryFilter: LiquidationSizeFilter,
): LiquidationSizeFilter[] {
  const normalized = [...new Set(deliveryFilters)];
  if (normalized.length === 0) return [legacyDeliveryFilter];
  if (normalized.length === 1 && normalized[0] === "large" && legacyDeliveryFilter !== "large") {
    return [legacyDeliveryFilter];
  }
  return normalized;
}

export function classifyLiquidationSize(
  notionalUsd: number,
  ranges: LiquidationSizeRanges,
): LiquidationSizeCategory | null {
  if (isWithinLiquidationRange(notionalUsd, ranges.large)) return "large";
  if (isWithinLiquidationRange(notionalUsd, ranges.small)) return "small";
  if (isWithinLiquidationRange(notionalUsd, ranges.all)) return "all";
  return null;
}
