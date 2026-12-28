export interface PercentRange {
  fromPct: number;
  toPct: number;
}

export type PriceDirection = "both" | "growth" | "fall";
export type PricePeriod = "15m" | "1h" | "4h" | "1d" | "1w";

export interface PeriodThreshold extends PercentRange {
  enabled?: boolean;
}

export interface PerPeriodPriceSettings {
  changePeriod: string;
  changeThresholdFromPct: number;
  changeThresholdToPct: number;
  changeThresholdsByPeriod?: Partial<Record<PricePeriod, PeriodThreshold>> | null;
  watchPrice: boolean;
}

export function getPricePeriodRule(
  settings: PerPeriodPriceSettings,
  period: PricePeriod,
): { enabled: boolean; range: PercentRange } {
  const periodThreshold = settings.changeThresholdsByPeriod?.[period];
  return {
    enabled: periodThreshold?.enabled ?? (settings.changePeriod === period && settings.watchPrice),
    range: periodThreshold ?? {
      fromPct: settings.changePeriod === period ? settings.changeThresholdFromPct : 0,
      toPct: settings.changePeriod === period ? settings.changeThresholdToPct : 100,
    },
  };
}

export function matchesAbsolutePercentRange(
  changePct: number | null | undefined,
  range: PercentRange,
): changePct is number {
  if (
    typeof changePct !== "number" ||
    !Number.isFinite(changePct) ||
    !Number.isFinite(range.fromPct) ||
    !Number.isFinite(range.toPct) ||
    range.fromPct < 0 ||
    range.toPct < 0.1 ||
    range.toPct > 100 ||
    range.fromPct > range.toPct
  ) {
    return false;
  }

  const absoluteChangePct = Math.abs(changePct);
  return absoluteChangePct >= range.fromPct && absoluteChangePct <= range.toPct;
}

export function matchesPriceDirection(
  changePct: number | null | undefined,
  direction: PriceDirection,
): boolean {
  if (typeof changePct !== "number" || !Number.isFinite(changePct)) return false;

  if (direction === "growth") return changePct > 0;
  if (direction === "fall") return changePct < 0;
  return direction === "both" && changePct !== 0;
}
