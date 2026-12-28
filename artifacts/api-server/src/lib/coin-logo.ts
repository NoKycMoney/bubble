export interface CoinLogo {
  data: Buffer;
  contentType: string;
}

interface CachedCoinLogo extends CoinLogo {
  expiresAt: number;
}

const COINPAPRIKA_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
const COIN_LOGO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const COIN_LOGO_CACHE_LIMIT = 256;
const MAX_COIN_LOGO_BYTES = 256 * 1024;
const coinLogoCache = new Map<string, CachedCoinLogo>();
const pendingCoinLogoRequests = new Map<string, Promise<CoinLogo | null>>();

export function isValidCoinPaprikaId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 120 &&
    COINPAPRIKA_ID_PATTERN.test(value)
  );
}

function cacheCoinLogo(coinId: string, logo: CoinLogo): void {
  if (coinLogoCache.size >= COIN_LOGO_CACHE_LIMIT) {
    const oldestId = coinLogoCache.keys().next().value;
    if (oldestId !== undefined) coinLogoCache.delete(oldestId);
  }

  coinLogoCache.set(coinId, {
    ...logo,
    expiresAt: Date.now() + COIN_LOGO_CACHE_TTL_MS,
  });
}

async function fetchCoinLogo(coinId: string): Promise<CoinLogo | null> {
  try {
    const response = await fetch(
      `https://static.coinpaprika.com/coin/${encodeURIComponent(coinId)}/logo.png`,
      {
        headers: { accept: "image/png,image/jpeg,image/webp" },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!response.ok) return null;

    const contentType = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    if (
      contentType !== "image/png" &&
      contentType !== "image/jpeg" &&
      contentType !== "image/webp"
    ) {
      return null;
    }

    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_COIN_LOGO_BYTES) return null;

    const data = Buffer.from(await response.arrayBuffer());
    if (data.byteLength === 0 || data.byteLength > MAX_COIN_LOGO_BYTES) return null;

    return { data, contentType };
  } catch {
    return null;
  }
}

export async function getCoinLogo(coinId: string): Promise<CoinLogo | null> {
  if (!isValidCoinPaprikaId(coinId)) return null;

  const cached = coinLogoCache.get(coinId);
  if (cached && cached.expiresAt > Date.now()) {
    coinLogoCache.delete(coinId);
    coinLogoCache.set(coinId, cached);
    return { data: cached.data, contentType: cached.contentType };
  }
  if (cached) coinLogoCache.delete(coinId);

  const pending = pendingCoinLogoRequests.get(coinId);
  if (pending) return pending;

  const request = fetchCoinLogo(coinId).then((logo) => {
    if (logo) cacheCoinLogo(coinId, logo);
    return logo;
  });
  pendingCoinLogoRequests.set(coinId, request);
  try {
    return await request;
  } finally {
    if (pendingCoinLogoRequests.get(coinId) === request) {
      pendingCoinLogoRequests.delete(coinId);
    }
  }
}
