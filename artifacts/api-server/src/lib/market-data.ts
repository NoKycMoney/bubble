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
}

interface BinanceDailyMarketData {
  priceUsd: number;
  change24h: number;
}

interface MarketCache {
  coins: CoinPaprikaTicker[];
  rankCapacity: number;
  fetchedAt: number;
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
const BINANCE_FUTURES_SYMBOLS_CACHE_MS = 30 * 60_000;
const BINANCE_24H_CACHE_MS = 60_000;
const MOVEMENT_REQUEST_CONCURRENCY = 12;
const BINANCE_FUTURES_QUOTE_ASSET = "USDT";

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

async function getBinanceFuturesSymbols(): Promise<Set<string>> {
  if (
    binanceFuturesSymbolsCache &&
    Date.now() - binanceFuturesSymbolsCache.fetchedAt < BINANCE_FUTURES_SYMBOLS_CACHE_MS
  ) {
    return binanceFuturesSymbolsCache.value;
  }
  if (binanceFuturesSymbolsPending) return binanceFuturesSymbolsPending;

  binanceFuturesSymbolsPending = (async () => {
    const response = await fetch("https://fapi.binance.com/fapi/v1/exchangeInfo", {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(25_000),
    });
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
    const response = await fetch("https://fapi.binance.com/fapi/v1/ticker/24hr", {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(25_000),
    });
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
      if (
        typeof item.symbol === "string" &&
        Number.isFinite(change) &&
        Number.isFinite(price) &&
        price > 0
      ) {
        marketData.set(item.symbol, { priceUsd: price, change24h: change });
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
  const candidates = [base, ...(symbolAliases[base] ?? [])];
  for (const candidate of candidates) {
    const symbol = `${candidate}${BINANCE_FUTURES_QUOTE_ASSET}`;
    if (availableSymbols.has(symbol)) return symbol;
  }
  return null;
}

export async function getMarketCoins(limit: number): Promise<{
  range: number;
  updatedAt: string;
  coins: MarketCoin[];
}> {
  const [snapshot, futuresSymbols, dailyChanges] = await Promise.all([
    getMarketCache(limit),
    getBinanceFuturesSymbols(),
    getBinance24hChanges(),
  ]);
  const coins = snapshot.coins.flatMap((coin) => {
    if (
      !Number.isInteger(coin.rank) ||
      coin.rank <= 0 ||
      coin.rank > limit ||
      !Number.isFinite(coin.quotes?.USD?.price) ||
      !Number.isFinite(coin.quotes?.USD?.market_cap)
    ) {
      return [];
    }
    const futuresSymbol = getBinanceFuturesSymbol(coin, futuresSymbols);
    const futuresMarketData = futuresSymbol ? dailyChanges.get(futuresSymbol) : undefined;
    if (!futuresMarketData) return [];
    return [
      mapTickerToMarketCoin(
        coin,
        futuresMarketData.change24h,
        futuresMarketData.priceUsd,
      ),
    ];
  }).sort((a, b) => a.rank - b.rank);

  return {
    range: limit,
    updatedAt: new Date().toISOString(),
    coins,
  };
}

function mapTickerToMarketCoin(
  coin: CoinPaprikaTicker,
  change24h: number,
  priceUsd = coin.quotes?.USD?.price ?? 0,
): MarketCoin {
  const quote = coin.quotes?.USD;
  return {
    symbol: coin.symbol.toUpperCase(),
    name: coin.name,
    rank: coin.rank,
    priceUsd,
    change24h,
    marketCapUsd: quote?.market_cap ?? 0,
    image: `https://static.coinpaprika.com/coin/${encodeURIComponent(coin.id)}/logo.png`,
  };
}

async function fetchBinanceCandles(
  ticker: CoinPaprikaTicker,
  interval: string,
  limit: number,
  availableSymbols: ReadonlySet<string>,
  timeoutMs = 15_000,
): Promise<{ quoteAsset: "USDT"; points: MarketHistoryPoint[] } | null> {
  const symbol = getBinanceFuturesSymbol(ticker, availableSymbols);
  if (!symbol) return null;

  const url = new URL("https://fapi.binance.com/fapi/v1/klines");
  url.search = new URLSearchParams({
    symbol,
    interval,
    limit: String(limit),
  }).toString();
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });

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
  if (cached && Date.now() - cached.fetchedAt < MOVEMENT_CACHE_MS) {
    return cached.value;
  }
  const inFlight = movementPending.get(cacheKey);
  if (inFlight) return inFlight;

  const pending = (async () => {
    const [snapshot, futuresSymbols, dailyChanges] = await Promise.all([
      getMarketCache(range),
      getBinanceFuturesSymbols(),
      getBinance24hChanges(),
    ]);
    const tickers = snapshot.coins.flatMap((ticker) => {
      if (
        !Number.isInteger(ticker.rank) ||
        ticker.rank <= 0 ||
        ticker.rank > range ||
        !Number.isFinite(ticker.quotes?.USD?.price) ||
        !Number.isFinite(ticker.quotes?.USD?.market_cap)
      ) {
        return [];
      }
      const futuresSymbol = getBinanceFuturesSymbol(ticker, futuresSymbols);
      const futuresMarketData = futuresSymbol ? dailyChanges.get(futuresSymbol) : undefined;
      return futuresMarketData
        ? [{ ticker, marketData: futuresMarketData }]
        : [];
    }).sort((a, b) => a.ticker.rank - b.ticker.rank);

    const periodChanges = period === "1d"
      ? tickers.map(({ marketData }) => marketData.change24h)
      : await mapWithConcurrency(
          tickers,
          MOVEMENT_REQUEST_CONCURRENCY,
          async ({ ticker }) => {
            const window = movementWindows[period];
            const candles = await fetchBinanceCandles(
              ticker,
              window.interval,
              window.limit,
              futuresSymbols,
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
            return ((last.priceUsd / first.priceUsd) - 1) * 100;
          },
        );

    const coins = tickers.map(({ ticker, marketData }, index) => ({
      ...mapTickerToMarketCoin(ticker, marketData.change24h, marketData.priceUsd),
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

  const [snapshot, futuresSymbols] = await Promise.all([
    getMarketCache(1000),
    getBinanceFuturesSymbols(),
  ]);
  const ticker = snapshot.coins.find((coin) => coin.rank === rank);
  const quote = ticker?.quotes?.USD;
  if (
    !ticker ||
    !getBinanceFuturesSymbol(ticker, futuresSymbols) ||
    !Number.isFinite(quote?.price) ||
    !Number.isFinite(quote?.market_cap)
  ) {
    throw new MarketHistoryUnavailableError(
      "Для этой монеты нет доступных рыночных данных.",
    );
  }

  const { interval, limit } = historyWindows[period];
  const candleData = await fetchBinanceCandles(ticker, interval, limit, futuresSymbols);
  if (!candleData) {
    throw new MarketHistoryUnavailableError(
      "Для этой монеты не найден активный USDT-M perpetual-контракт Binance.",
    );
  }

  const value: MarketCoinHistory = {
    rank,
    symbol: ticker.symbol.toUpperCase(),
    name: ticker.name,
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
