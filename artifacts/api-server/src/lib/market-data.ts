export interface MarketCoin {
  symbol: string;
  name: string;
  rank: number;
  priceUsd: number;
  change24h: number;
  marketCapUsd: number;
  image: string;
}

export type MarketHistoryPeriod = "15m" | "1h" | "4h" | "1d" | "1w";

export interface MarketHistoryPoint {
  timestamp: string;
  priceUsd: number;
}

export interface MarketCoinHistory {
  rank: number;
  symbol: string;
  name: string;
  period: MarketHistoryPeriod;
  exchange: string;
  quoteAsset: "USDT" | "USDC";
  points: MarketHistoryPoint[];
}

export interface MarketMovementCoin extends MarketCoin {
  changePct: number | null;
}

export interface MarketMovementSnapshot {
  range: number;
  period: MarketHistoryPeriod;
  updatedAt: string;
  coins: MarketMovementCoin[];
}

interface CoinPaprikaTicker {
  id: string;
  symbol: string;
  name: string;
  rank: number;
  quotes?: {
    USD?: {
      price?: number;
      market_cap?: number;
      percent_change_15m?: number | null;
      percent_change_1h?: number | null;
      percent_change_24h?: number | null;
      percent_change_7d?: number | null;
    };
  };
}

interface MarketCache {
  coins: CoinPaprikaTicker[];
  rankCapacity: number;
  fetchedAt: number;
}

let cache: MarketCache | null = null;
let pendingFetch: Promise<MarketCache> | null = null;
const FRESH_FOR_MS = 90_000;
const STALE_FOR_MS = 15 * 60_000;
const HISTORY_CACHE_MS = 30_000;
const MOVEMENT_CACHE_MS = 60_000;
const FOUR_HOUR_CANDLE_LIMIT = 241;
const FOUR_HOUR_REQUEST_CONCURRENCY = 24;

const historyWindows: Record<
  MarketHistoryPeriod,
  { interval: string; limit: number }
> = {
  "15m": { interval: "1m", limit: 15 },
  "1h": { interval: "1m", limit: 60 },
  "4h": { interval: "5m", limit: 48 },
  "1d": { interval: "30m", limit: 48 },
  "1w": { interval: "4h", limit: 42 },
};
const historyCache = new Map<
  string,
  { value: MarketCoinHistory; fetchedAt: number }
>();
const movementCache = new Map<
  string,
  { value: MarketMovementSnapshot; fetchedAt: number }
>();
const movementPending = new Map<string, Promise<MarketMovementSnapshot>>();
const symbolAliases: Record<string, string[]> = {
  BONK: ["1000BONK"],
  FLOKI: ["1000FLOKI"],
  LUNC: ["1000LUNC"],
  PEPE: ["1000PEPE"],
  SHIB: ["1000SHIB"],
};

export class MarketHistoryUnavailableError extends Error {}

async function fetchMarketPages(): Promise<MarketCache> {
  const url = new URL("https://api.coinpaprika.com/v1/tickers");
  url.search = new URLSearchParams({
    quotes: "USD",
    limit: "1000",
  }).toString();
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    throw new Error(`CoinPaprika returned HTTP ${response.status}`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error("CoinPaprika returned an unexpected market response");
  }
  const coins = payload as CoinPaprikaTicker[];
  return {
    coins,
    rankCapacity: 1000,
    fetchedAt: Date.now(),
  };
}

async function getMarketCache(limit: number): Promise<MarketCache> {
  if (
    cache &&
    cache.rankCapacity >= limit &&
    Date.now() - cache.fetchedAt < FRESH_FOR_MS
  ) {
    return cache;
  }
  if (pendingFetch) {
    const inFlight = await pendingFetch;
    if (inFlight.rankCapacity >= limit) return inFlight;
    return getMarketCache(limit);
  }

  pendingFetch = fetchMarketPages()
    .then((next) => {
      cache = next;
      return next;
    })
    .catch((error: unknown) => {
      if (
        cache &&
        cache.rankCapacity >= limit &&
        Date.now() - cache.fetchedAt < STALE_FOR_MS
      ) {
        return cache;
      }
      throw error;
    })
    .finally(() => {
      pendingFetch = null;
    });

  return pendingFetch;
}

export async function getMarketCoins(limit: number): Promise<{
  range: number;
  updatedAt: string;
  coins: MarketCoin[];
}> {
  const snapshot = await getMarketCache(limit);
  const coins = snapshot.coins
    .filter(
      (coin) =>
        Number.isInteger(coin.rank) &&
        coin.rank > 0 &&
        coin.rank <= limit &&
        Number.isFinite(coin.quotes?.USD?.price) &&
        Number.isFinite(coin.quotes?.USD?.market_cap),
    )
    .sort((a, b) => a.rank - b.rank)
    .map((coin) => ({
      symbol: coin.symbol.toUpperCase(),
      name: coin.name,
      rank: coin.rank,
      priceUsd: coin.quotes!.USD!.price!,
      change24h: coin.quotes!.USD!.percent_change_24h ?? 0,
      marketCapUsd: coin.quotes!.USD!.market_cap!,
      image: `https://static.coinpaprika.com/coin/${encodeURIComponent(coin.id)}/logo.png`,
    }));

  return {
    range: limit,
    updatedAt: new Date(snapshot.fetchedAt).toISOString(),
    coins,
  };
}

function mapTickerToMarketCoin(coin: CoinPaprikaTicker): MarketCoin {
  const quote = coin.quotes?.USD;
  return {
    symbol: coin.symbol.toUpperCase(),
    name: coin.name,
    rank: coin.rank,
    priceUsd: quote?.price ?? 0,
    change24h: quote?.percent_change_24h ?? 0,
    marketCapUsd: quote?.market_cap ?? 0,
    image: `https://static.coinpaprika.com/coin/${encodeURIComponent(coin.id)}/logo.png`,
  };
}

async function fetchBinanceCandles(
  ticker: CoinPaprikaTicker,
  interval: string,
  limit: number,
  timeoutMs = 15_000,
): Promise<{ quoteAsset: "USDT" | "USDC"; points: MarketHistoryPoint[] } | null> {
  const symbol = ticker.symbol.toUpperCase();
  const bases = [symbol, ...(symbolAliases[symbol] ?? [])];

  for (const base of bases) {
    for (const quoteAsset of ["USDT", "USDC"] as const) {
      const url = new URL("https://api.binance.com/api/v3/klines");
      url.search = new URLSearchParams({
        symbol: `${base}${quoteAsset}`,
        interval,
        limit: String(limit),
      }).toString();
      const response = await fetch(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status === 400) continue;
      if (!response.ok) {
        throw new Error(`Binance returned HTTP ${response.status}`);
      }

      const payload: unknown = await response.json();
      if (!Array.isArray(payload)) {
        throw new Error("Binance returned an unexpected candle response");
      }
      const points = payload.flatMap((row: unknown) => {
        if (!Array.isArray(row) || row.length < 5) return [];
        const timestamp = Number(row[0]);
        const priceUsd = Number(row[4]);
        if (!Number.isFinite(timestamp) || !Number.isFinite(priceUsd)) {
          return [];
        }
        return [{ timestamp: new Date(timestamp).toISOString(), priceUsd }];
      });
      if (points.length > 0) return { quoteAsset, points };
    }
  }

  return null;
}

function changeForTickerPeriod(
  ticker: CoinPaprikaTicker,
  period: MarketHistoryPeriod,
): number | null {
  const quote = ticker.quotes?.USD;
  const change = period === "15m"
    ? quote?.percent_change_15m
    : period === "1h"
      ? quote?.percent_change_1h
      : period === "1d"
        ? quote?.percent_change_24h
        : period === "1w"
          ? quote?.percent_change_7d
          : null;
  return Number.isFinite(change) ? change! : null;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (true) {
        const index = nextIndex++;
        if (index >= items.length) return;
        results[index] = await task(items[index]);
      }
    }),
  );
  return results;
}

export async function getMarketCoinMovements(
  range: number,
  period: MarketHistoryPeriod,
): Promise<MarketMovementSnapshot> {
  const cacheKey = `${range}:${period}`;
  const cached = movementCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < MOVEMENT_CACHE_MS) {
    return cached.value;
  }
  const inFlight = movementPending.get(cacheKey);
  if (inFlight) return inFlight;

  const pending = (async () => {
    const snapshot = await getMarketCache(range);
    const tickers = snapshot.coins
      .filter(
        (coin) =>
          Number.isInteger(coin.rank) &&
          coin.rank > 0 &&
          coin.rank <= range &&
          Number.isFinite(coin.quotes?.USD?.price) &&
          Number.isFinite(coin.quotes?.USD?.market_cap),
      )
      .sort((a, b) => a.rank - b.rank);

    const fourHourChanges = period === "4h"
      ? await mapWithConcurrency(
          tickers,
          FOUR_HOUR_REQUEST_CONCURRENCY,
          async (ticker) => {
            const candles = await fetchBinanceCandles(
              ticker,
              "1m",
              FOUR_HOUR_CANDLE_LIMIT,
              8_000,
            );
            if (!candles || candles.points.length < FOUR_HOUR_CANDLE_LIMIT) {
              return null;
            }
            const first = candles.points[0];
            const last = candles.points[candles.points.length - 1];
            const elapsed = Date.parse(last.timestamp) - Date.parse(first.timestamp);
            if (
              !Number.isFinite(elapsed) ||
              elapsed < 4 * 60 * 60 * 1000 ||
              first.priceUsd <= 0
            ) {
              return null;
            }
            return ((last.priceUsd / first.priceUsd) - 1) * 100;
          },
        )
      : [];

    const coins = tickers.map((ticker, index) => ({
      ...mapTickerToMarketCoin(ticker),
      changePct: period === "4h"
        ? fourHourChanges[index]
        : changeForTickerPeriod(ticker, period),
    }));
    return {
      range,
      period,
      updatedAt: new Date(snapshot.fetchedAt).toISOString(),
      coins,
    };
  })();

  movementPending.set(cacheKey, pending);
  try {
    const value = await pending;
    movementCache.set(cacheKey, { value, fetchedAt: Date.now() });
    if (movementCache.size > 30) {
      const oldestKey = movementCache.keys().next().value;
      if (oldestKey) movementCache.delete(oldestKey);
    }
    return value;
  } finally {
    movementPending.delete(cacheKey);
  }
}

export async function getMarketCoinHistory(
  rank: number,
  period: MarketHistoryPeriod,
): Promise<MarketCoinHistory> {
  const cacheKey = `${rank}:${period}`;
  const cached = historyCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < HISTORY_CACHE_MS) {
    return cached.value;
  }

  const snapshot = await getMarketCache(1000);
  const ticker = snapshot.coins.find((coin) => coin.rank === rank);
  const quote = ticker?.quotes?.USD;
  if (
    !ticker ||
    !Number.isFinite(quote?.price) ||
    !Number.isFinite(quote?.market_cap)
  ) {
    throw new MarketHistoryUnavailableError(
      "Для этой монеты нет доступных рыночных данных.",
    );
  }

  const { interval, limit } = historyWindows[period];
  const candleData = await fetchBinanceCandles(ticker, interval, limit);
  if (!candleData) {
    throw new MarketHistoryUnavailableError(
      "Для этой монеты не найдена поддерживаемая пара Binance Spot.",
    );
  }

  const value: MarketCoinHistory = {
    rank,
    symbol: ticker.symbol.toUpperCase(),
    name: ticker.name,
    period,
    exchange: "Binance Spot",
    quoteAsset: candleData.quoteAsset,
    points: candleData.points,
  };
  historyCache.set(cacheKey, { value, fetchedAt: Date.now() });
  if (historyCache.size > 250) {
    const oldestKey = historyCache.keys().next().value;
    if (oldestKey) historyCache.delete(oldestKey);
  }
  return value;
}

export function clearMarketCacheForTests(): void {
  cache = null;
  pendingFetch = null;
  historyCache.clear();
  movementCache.clear();
  movementPending.clear();
}
