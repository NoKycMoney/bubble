import { count, gte, sql } from "drizzle-orm";
import { db, liquidationEventsTable } from "@workspace/db";
import { logger } from "./logger";

const LOOKBACK_MS = 7 * 24 * 60 * 60_000;
const CACHE_TTL_MS = 60_000;
const MINIMUM_AUTO_SAMPLES = 20;

export type AutoThresholdStats = {
  sampleCount: number;
  thresholdUsd: number | null;
};

export type ResolvedLiquidationThreshold = {
  thresholdUsd: number;
  source: "auto" | "manual" | "manual-fallback";
  sampleCount: number;
};

let cachedStats = new Map<string, AutoThresholdStats>();
let lastRefreshAt = 0;
let refreshInFlight: Promise<void> | null = null;

export async function refreshAutoLiquidationThresholds(): Promise<void> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const cutoff = new Date(Date.now() - LOOKBACK_MS);
      const rows = await db
        .select({
          symbol: liquidationEventsTable.symbol,
          sampleCount: count(),
          thresholdUsd: sql<number>`
            percentile_cont(0.9)
            within group (order by ${liquidationEventsTable.notionalUsd})
          `,
        })
        .from(liquidationEventsTable)
        .where(gte(liquidationEventsTable.occurredAt, cutoff))
        .groupBy(liquidationEventsTable.symbol);

      cachedStats = new Map(
        rows.map((row) => [
          row.symbol,
          {
            sampleCount: Number(row.sampleCount),
            thresholdUsd: Number.isFinite(Number(row.thresholdUsd))
              ? Number(row.thresholdUsd)
              : null,
          },
        ]),
      );
    } catch (error) {
      logger.warn({ err: error }, "Could not refresh automatic liquidation thresholds");
    } finally {
      lastRefreshAt = Date.now();
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function getAutoLiquidationThresholds(
  symbols: readonly string[],
): Promise<Map<string, AutoThresholdStats>> {
  if (Date.now() - lastRefreshAt >= CACHE_TTL_MS) {
    await refreshAutoLiquidationThresholds();
  }
  return new Map(
    [...new Set(symbols)].map((symbol) => [
      symbol,
      cachedStats.get(symbol) ?? { sampleCount: 0, thresholdUsd: null },
    ]),
  );
}

export function resolveLiquidationThreshold(
  autoEnabled: boolean,
  manualThresholdUsd: number,
  stats: AutoThresholdStats | undefined,
): ResolvedLiquidationThreshold {
  if (!autoEnabled) {
    return {
      thresholdUsd: manualThresholdUsd,
      source: "manual",
      sampleCount: stats?.sampleCount ?? 0,
    };
  }

  if (
    stats
    && stats.sampleCount >= MINIMUM_AUTO_SAMPLES
    && stats.thresholdUsd !== null
    && stats.thresholdUsd > 0
  ) {
    return {
      thresholdUsd: stats.thresholdUsd,
      source: "auto",
      sampleCount: stats.sampleCount,
    };
  }

  return {
    thresholdUsd: manualThresholdUsd,
    source: "manual-fallback",
    sampleCount: stats?.sampleCount ?? 0,
  };
}
