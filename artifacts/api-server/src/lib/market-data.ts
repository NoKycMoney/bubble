import { logger } from "./logger";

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
    };
  };
}

interface BinanceExchangeSymbol {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  contractType: string;
  status: string;
}

interface BinanceDailyTicker {
  symbol: string;
  priceChangePercent: string;
  lastPrice: string;
  quoteVolume?: string;
}

interface BinanceDailyMarketData {
  priceUsd: number;
  change24h: number;
  quoteVolumeUsd: number | null;
}

interface MarketCache {
  coins: CoinPaprikaTicker[];
  rankCapacity: number;
  fetchedAt: number;
}

interface RankedFuturesAsset {
  coin: MarketCoin;
  futuresSymbol: string;
  turnoverRank24h: number | null;
}

let cache: MarketCache | null = null;
let pendingFetch: Promise<MarketCache> | null = null;
let binanceFuturesSymbolsCache: { value: Set<string>; fetchedAt: number } | null = null;
let binanceFuturesSymbolsPending: Promise<Set<string>> | null = null;
let binance24hCache: {
  value: Map<string, BinanceDailyMarketData>;
  fetchedAt: number;
} | null = null;
let binance24hPending: Promise<Map<string, BinanceDailyMarketData>> | null = null;
const FRESH_FOR_MS = 90_000;
const STALE_FOR_MS = 15 * 60_000;
const HISTORY_CACHE_MS = 30_000;
const MOVEMENT_CACHE_MS = 60_000;
const PARTIAL_MOVEMENT_CACHE_MS = 15_000;
const BINANCE_FUTURES_SYMBOLS_CACHE_MS = 30 * 60_000;
const BINANCE_24H_CACHE_MS = 60_000;
const MOVEMENT_REQUEST_CONCURRENCY = 8;
const BINANCE_FUTURES_QUOTE_ASSET = "USDT";
let binanceCooldownUntil = 0;
let activeMovementRequests = 0;
const movementRequestWaiters: Array<() => void> = [];

function retryAfterMs(response: Response): number | null {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : null;
}

async function fetchBinance(
  input: string | URL,
  timeoutMs = 25_000,
): Promise<Response> {
  const waitMs = binanceCooldownUntil - Date.now();
  if (waitMs > 0) {
    throw new Error(`Binance Futures rate-limit cooldown (${Math.ceil(waitMs / 1000)}s remaining)`);
  }
  const response = await fetch(input, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status === 418 || response.status === 429) {
    const minimumDelay = response.status === 418 ? 5 * 60_000 : 60_000;
    const delay = Math.max(minimumDelay, retryAfterMs(response) ?? 0);
    binanceCooldownUntil = Math.max(binanceCooldownUntil, Date.now() + delay);
  } else if (response.ok && binanceCooldownUntil <= Date.now()) {
    binanceCooldownUntil = 0;
  }
  return response;
}

const historyWindows: Record<
  MarketHistoryPeriod,
  { interval: string; limit: number }
> = {
  "15m": { interval: "1m", limit: 16 },
  "1h": { interval: "1m", limit: 61 },
  "4h": { interval: "1m", limit: 241 },
  "1d": { interval: "5m", limit: 289 },
  "1w": { interval: "1h", limit: 169 },
};
const movementWindows: Record<
  Exclude<MarketHistoryPeriod, "1d">,
  { interval: string; limit: number; windowMs: number }
> = {
  "15m": { interval: "1m", limit: 16, windowMs: 15 * 60_000 },
  "1h": { interval: "1m", limit: 61, windowMs: 60 * 60_000 },
  "4h": { interval: "1m", limit: 241, windowMs: 4 * 60 * 60_000 },
  "1w": { interval: "1h", limit: 169, windowMs: 7 * 24 * 60 * 60_000 },
};
const historyCache = new Map<
  string,
  { value: MarketCoinHistory; fetchedAt: number }
>();
const movementCache = new Map<
  string,
  { value: MarketMovementSnapshot; fetchedAt: number; cacheMs: number }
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

async function withMovementRequestLimit<T>(task: () => Promise<T>): Promise<T> {
  if (activeMovementRequests >= MOVEMENT_REQUEST_CONCURRENCY) {
    await new Promise<void>((resolve) => movementRequestWaiters.push(resolve));
  } else {
    activeMovementRequests += 1;
  }
  try {
    return await task();
  } finally {
    const next = movementRequestWaiters.shift();
    if (next) {
      next();
    } else {
      activeMovementRequests -= 1;
    }
  }
}

async function fetchMarketPages(): Promise<MarketCache> {
  const url = new URL("https://api.coinpaprika.com/v1/tickers");
  url.search = new URLSearchParams({
    quotes: "USD",
    limit: "2000",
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
    rankCapacity: 2000,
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

async function getBinanceFuturesSymbols(): Promise<Set<string>> {
  if (
    binanceFuturesSymbolsCache &&
    Date.now() - binanceFuturesSymbolsCache.fetchedAt < BINANCE_FUTURES_SYMBOLS_CACHE_MS
  ) {
    return binanceFuturesSymbolsCache.value;
  }
  if (binanceFuturesSymbolsPending) return binanceFuturesSymbolsPending;

  binanceFuturesSymbolsPending = (async () => {
    const response = await fetchBinance("https://fapi.binance.com/fapi/v1/exchangeInfo");
    if (!response.ok) {
      throw new Error(`Binance Futures exchangeInfo returned HTTP ${response.status}`);
    }
    const payload: unknown = await response.json();
    if (
      !payload ||
      typeof payload !== "object" ||
      !("symbols" in payload) ||
      !Array.isArray(payload.symbols)
    ) {
      throw new Error("Binance Futures returned an unexpected exchangeInfo response");
    }
    const symbols = new Set(
      (payload.symbols as BinanceExchangeSymbol[])
        .filter(
          (item) =>
            item.status === "TRADING" &&
            item.contractType === "PERPETUAL" &&
            item.quoteAsset === BINANCE_FUTURES_QUOTE_ASSET,
        )
        .map((item) => item.symbol),
    );
    binanceFuturesSymbolsCache = { value: symbols, fetchedAt: Date.now() };
    return symbols;
  })().finally(() => {
    binanceFuturesSymbolsPending = null;
  });
  return binanceFuturesSymbolsPending;
}

async function getBinance24hChanges(): Promise<Map<string, BinanceDailyMarketData>> {
  if (binance24hCache && Date.now() - binance24hCache.fetchedAt < BINANCE_24H_CACHE_MS) {
    return binance24hCache.value;
  }
  if (binance24hPending) return binance24hPending;

  binance24hPending = (async () => {
    const response = await fetchBinance("https://fapi.binance.com/fapi/v1/ticker/24hr");
    if (!response.ok) {
      throw new Error(`Binance Futures 24-hour ticker returned HTTP ${response.status}`);
    }
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) {
      throw new Error("Binance Futures returned an unexpected 24-hour ticker response");
    }
    const marketData = new Map<string, BinanceDailyMarketData>();
    for (const item of payload as BinanceDailyTicker[]) {
      const change = Number(item.priceChangePercent);
      const price = Number(item.lastPrice);
      const quoteVolume = Number(item.quoteVolume);
      if (
        typeof item.symbol === "string" &&
        Number.isFinite(change) &&
        Number.isFinite(price) &&
        price > 0
      ) {
        marketData.set(item.symbol, {
          priceUsd: price,
          change24h: change,
          quoteVolumeUsd: Number.isFinite(quoteVolume) && quoteVolume >= 0
            ? quoteVolume
            : null,
        });
      }
    }
    binance24hCache = { value: marketData, fetchedAt: Date.now() };
    return marketData;
  })().finally(() => {
    binance24hPending = null;
  });
  return binance24hPending;
}

function getBinanceFuturesSymbol(
  ticker: CoinPaprikaTicker,
  availableSymbols: ReadonlySet<string>,
): string | null {
  const base = ticker.symbol.toUpperCase();
  const multiplierAliases = ["1000", "10000", "100000", "1000000"]
    .map((multiplier) => `${multiplier}${base}`);
  const candidates = [base, ...(symbolAliases[base] ?? []), ...multiplierAliases];
  for (const candidate of candidates) {
    const symbol = `${candidate}${BINANCE_FUTURES_QUOTE_ASSET}`;
    if (availableSymbols.has(symbol)) return symbol;
  }
  return null;
}

export async function getMarketCoins(limit: number): Promise<{
  range: number;
  totalPairs: number;
  updatedAt: string;
  coins: MarketCoin[];
}> {
  const rankedAssets = await getRankedFuturesAssets();
  return {
    range: limit,
    totalPairs: rankedAssets.length,
    updatedAt: new Date().toISOString(),
    coins: rankedAssets
      .filter((asset) => asset.coin.rank <= limit)
      .map((asset) => asset.coin),
  };
}

async function getRankedFuturesAssets(): Promise<RankedFuturesAsset[]> {
  const [snapshot, futuresSymbols, dailyChanges] = await Promise.all([
    getMarketCache(2000),
    getBinanceFuturesSymbols(),
    getBinance24hChanges(),
  ]);
  const turnoverRankBySymbol = new Map<string, number>();
  [...futuresSymbols]
    .filter((symbol) => {
      const quoteVolumeUsd = dailyChanges.get(symbol)?.quoteVolumeUsd;
      return quoteVolumeUsd !== null && quoteVolumeUsd !== undefined;
    })
    .sort((a, b) => {
      const volumeA = dailyChanges.get(a)?.quoteVolumeUsd ?? 0;
      const volumeB = dailyChanges.get(b)?.quoteVolumeUsd ?? 0;
      return volumeB - volumeA || a.localeCompare(b);
    })
    .forEach((symbol, index) => turnoverRankBySymbol.set(symbol, index + 1));
  const tickersByFuturesSymbol = new Map<string, CoinPaprikaTicker>();
  for (const ticker of snapshot.coins) {
    if (!Number.isFinite(ticker.quotes?.USD?.market_cap)) continue;
    const futuresSymbol = getBinanceFuturesSymbol(ticker, futuresSymbols);
    if (!futuresSymbol) continue;
    const existing = tickersByFuturesSymbol.get(futuresSymbol);
    if (
      !existing ||
      (ticker.quotes?.USD?.market_cap ?? 0) >
        (existing.quotes?.USD?.market_cap ?? 0)
    ) {
      tickersByFuturesSymbol.set(futuresSymbol, ticker);
    }
  }

  return [...futuresSymbols]
    .flatMap((futuresSymbol) => {
      const futuresMarketData = dailyChanges.get(futuresSymbol);
      if (!futuresMarketData) return [];
      const ticker = tickersByFuturesSymbol.get(futuresSymbol) ?? null;
      const baseAsset = futuresSymbol.slice(0, -BINANCE_FUTURES_QUOTE_ASSET.length);
      const coin: MarketCoin = {
        symbol: ticker?.symbol.toUpperCase() ?? baseAsset,
        name: ticker?.name ?? baseAsset,
        rank: 0,
        priceUsd: futuresMarketData.priceUsd,
        change24h: futuresMarketData.change24h,
        marketCapUsd: ticker?.quotes?.USD?.market_cap ?? 0,
        image: ticker
          ? `/api/market/coin-logo?coinId=${encodeURIComponent(ticker.id)}`
          : "",
      };
      return [{
        coin,
        futuresSymbol,
        turnoverRank24h: turnoverRankBySymbol.get(futuresSymbol) ?? null,
      }];
    })
    .sort(
      (a, b) =>
        b.coin.marketCapUsd - a.coin.marketCapUsd ||
        a.coin.symbol.localeCompare(b.coin.symbol) ||
        a.futuresSymbol.localeCompare(b.futuresSymbol),
    )
    .map((asset, index) => ({
      ...asset,
      coin: { ...asset.coin, rank: index + 1 },
    }));
}

export async function getRankedFuturesMarkets(
  limit: number,
): Promise<Array<MarketCoin & { futuresSymbol: string; turnoverRank24h: number | null }>> {
  const assets = await getRankedFuturesAssets();
  return assets
    .filter((asset) => asset.coin.rank <= limit)
    .map((asset) => ({
      ...asset.coin,
      futuresSymbol: asset.futuresSymbol,
      turnoverRank24h: asset.turnoverRank24h,
    }));
}

async function fetchBinanceCandles(
  futuresSymbol: string,
  interval: string,
  limit: number,
  timeoutMs = 15_000,
): Promise<{ quoteAsset: "USDT"; points: MarketHistoryPoint[] } | null> {
  const url = new URL("https://fapi.binance.com/fapi/v1/klines");
  url.search = new URLSearchParams({
    symbol: futuresSymbol,
    interval,
    limit: String(limit),
  }).toString();
  const response = await fetchBinance(url, timeoutMs);

  if (response.status === 400) return null;
  if (!response.ok) {
    throw new Error(`Binance Futures returned HTTP ${response.status}`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error("Binance Futures returned an unexpected candle response");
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
  return points.length > 0 ? { quoteAsset: "USDT", points } : null;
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
  if (cached && Date.now() - cached.fetchedAt < cached.cacheMs) {
    return cached.value;
  }
  const inFlight = movementPending.get(cacheKey);
  if (inFlight) return inFlight;

  let failedRequestCount = 0;
  const pending = (async () => {
    const rankedAssets = (await getRankedFuturesAssets())
      .filter((asset) => asset.coin.rank <= range);

    const periodChanges = period === "1d"
      ? rankedAssets.map(({ coin }) => coin.change24h)
      : await mapWithConcurrency(
          rankedAssets,
          MOVEMENT_REQUEST_CONCURRENCY,
          async ({ futuresSymbol }) => {
            try {
              return await withMovementRequestLimit(async () => {
                const window = movementWindows[period];
                const candles = await fetchBinanceCandles(
                  futuresSymbol,
                  window.interval,
                  window.limit,
                  8_000,
                );
                if (!candles || candles.points.length < window.limit) return null;
                const points = candles.points.slice(-window.limit);
                const first = points[0];
                const last = points[points.length - 1];
                const elapsed = Date.parse(last.timestamp) - Date.parse(first.timestamp);
                if (
                  !Number.isFinite(elapsed) ||
                  elapsed < window.windowMs ||
                  first.priceUsd <= 0
                ) {
                  return null;
                }
                const changePct = ((last.priceUsd / first.priceUsd) - 1) * 100;
                return Number.isFinite(changePct) ? changePct : null;
              });
            } catch {
              failedRequestCount += 1;
              return null;
            }
          },
        );

    if (failedRequestCount > 0) {
      logger.warn(
        { period, failedRequests: failedRequestCount, totalAssets: rankedAssets.length },
        "Some Binance Futures candle requests failed; skipping unavailable assets",
      );
    }
    const coins = rankedAssets.map(({ coin }, index) => ({
      ...coin,
      changePct: periodChanges[index],
    }));
    return {
      range,
      period,
      updatedAt: new Date().toISOString(),
      coins,
    };
  })();

  movementPending.set(cacheKey, pending);
  try {
    const value = await pending;
    const hasUsableChanges = value.coins.some((coin) => coin.changePct !== null);
    if (hasUsableChanges) {
      movementCache.set(cacheKey, {
        value,
        fetchedAt: Date.now(),
        cacheMs: failedRequestCount > 0 ? PARTIAL_MOVEMENT_CACHE_MS : MOVEMENT_CACHE_MS,
      });
    }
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
  const asset = (await getRankedFuturesAssets()).find(
    (candidate) => candidate.coin.rank === rank,
  );
  if (!asset) {
    throw new MarketHistoryUnavailableError(
      "Для этой монеты нет доступных рыночных данных.",
    );
  }
  const cacheKey = `${asset.futuresSymbol}:${period}`;
  const cached = historyCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < HISTORY_CACHE_MS) {
    return {
      ...cached.value,
      rank,
      symbol: asset.coin.symbol,
      name: asset.coin.name,
    };
  }

  const { interval, limit } = historyWindows[period];
  const candleData = await fetchBinanceCandles(asset.futuresSymbol, interval, limit);
  if (!candleData) {
    throw new MarketHistoryUnavailableError(
      "Для этой монеты не найден активный USDT-M perpetual-контракт Binance.",
    );
  }

  const value: MarketCoinHistory = {
    rank,
    symbol: asset.coin.symbol,
    name: asset.coin.name,
    period,
    exchange: "Binance USDⓈ-M Futures",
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
  binanceFuturesSymbolsCache = null;
  binanceFuturesSymbolsPending = null;
  binance24hCache = null;
  binance24hPending = null;
  historyCache.clear();
  movementCache.clear();
  movementPending.clear();
}
