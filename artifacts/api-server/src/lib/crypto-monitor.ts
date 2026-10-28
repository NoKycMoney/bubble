import { randomUUID } from "node:crypto";
import { and, eq, gte } from "drizzle-orm";
import {
  alertSettingsTable,
  cryptoAlertsTable,
  db,
  telegramChatsTable,
} from "@workspace/db";
import type { MarketCoin, MarketHistoryPeriod } from "./market-data";
import { getMarketCoinMovements, getMarketCoins } from "./market-data";
import { logger } from "./logger";
import { sendTelegramText } from "./telegram";

interface LiquidationOrder {
  s?: string;
  S?: "BUY" | "SELL";
  q?: string;
  p?: string;
  ap?: string;
  T?: number;
}

interface BinanceForceOrder {
  o?: LiquidationOrder;
  data?: { o?: LiquidationOrder };
}

let started = false;
let scanInProgress = false;
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

const periodLabels: Record<MarketHistoryPeriod, string> = {
  "15m": "15 мин",
  "1h": "1 час",
  "4h": "4 часа",
  "1d": "1 день",
  "1w": "7 дней",
};

function getRankBounds(rankLimit: number): { start: number; end: number } {
  if (rankLimit <= 100) return { start: 1, end: 100 };
  if (rankLimit <= 200) return { start: 101, end: 200 };
  if (rankLimit <= 300) return { start: 201, end: 300 };
  if (rankLimit <= 400) return { start: 301, end: 400 };
  return { start: 401, end: 1000 };
}

function reportText(alert: {
  kind: "price" | "liquidation";
  symbol: string;
  name: string;
  rank: number | null;
  priceUsd: number | null;
  changePct: number | null;
  changePeriod: MarketHistoryPeriod | null;
  notionalUsd: number | null;
  direction: string | null;
}): string {
  const rankLine = alert.rank === null ? "" : `Ранг: #${alert.rank}\n`;
  if (alert.kind === "price") {
    const change = alert.changePct ?? 0;
    const signedChange = `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
    const price =
      alert.priceUsd === null
        ? ""
        : `Цена: $${alert.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 8 })}\n`;
    const period = periodLabels[alert.changePeriod ?? "1d"];
    return `Движение цены\n${alert.name} (${alert.symbol}) · ${signedChange} за ${period}\n${rankLine}${price}Crypto Alerts`;
  }

  const amount =
    alert.notionalUsd === null
      ? "—"
      : `$${alert.notionalUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  return `Крупная ликвидация\n${alert.name} (${alert.symbol})\n${rankLine}Сумма: ${amount}\n${alert.direction ?? "Фьючерсный рынок"}\nCrypto Alerts`;
}

async function saveAlert(input: {
  telegramUserId: string;
  dedupeKey: string;
  kind: "price" | "liquidation";
  coin: MarketCoin;
  changePct?: number;
  changePeriod?: MarketHistoryPeriod;
  sendTelegram: boolean;
  notionalUsd?: number;
  direction?: string;
  occurredAt: Date;
}): Promise<void> {
  const [created] = await db
    .insert(cryptoAlertsTable)
    .values({
      id: randomUUID(),
      telegramUserId: input.telegramUserId,
      dedupeKey: input.dedupeKey,
      kind: input.kind,
      symbol: input.coin.symbol,
      name: input.coin.name,
      rank: input.coin.rank,
      priceUsd: input.coin.priceUsd,
      changePct: input.changePct ?? null,
      changePeriod: input.changePeriod ?? null,
      notionalUsd: input.notionalUsd ?? null,
      direction: input.direction ?? null,
      occurredAt: input.occurredAt,
    })
    .onConflictDoNothing()
    .returning();

  if (!created) return;
  if (!input.sendTelegram) return;

  const [chat] = await db
    .select({ chatId: telegramChatsTable.chatId })
    .from(telegramChatsTable)
    .where(eq(telegramChatsTable.telegramUserId, input.telegramUserId))
    .limit(1);

  if (!chat) return;
  const sent = await sendTelegramText(
    chat.chatId,
    reportText({
      kind: input.kind,
      symbol: input.coin.symbol,
      name: input.coin.name,
      rank: input.coin.rank,
      priceUsd: input.coin.priceUsd,
      changePct: input.changePct ?? null,
      changePeriod: input.changePeriod ?? null,
      notionalUsd: input.notionalUsd ?? null,
      direction: input.direction ?? null,
    }),
  );
  if (sent) {
    await db
      .update(cryptoAlertsTable)
      .set({ telegramSent: true })
      .where(eq(cryptoAlertsTable.id, created.id));
  }
}

async function scanPriceMoves(telegramUserId?: string): Promise<void> {
  if (scanInProgress) return;
  scanInProgress = true;
  try {
    const settingsQuery = db.select().from(alertSettingsTable);
    const settings = telegramUserId
      ? await settingsQuery.where(eq(alertSettingsTable.telegramUserId, telegramUserId))
      : await settingsQuery;
    if (settings.length === 0) return;

    const priceRules = settings.filter((item) => item.watchPrice);
    if (priceRules.length === 0) return;

    const maxRank = Math.max(...priceRules.map((item) => getRankBounds(item.rankLimit).end));
    const periods = [...new Set(priceRules.map((item) => item.changePeriod as MarketHistoryPeriod))];
    const snapshots = new Map<MarketHistoryPeriod, Awaited<ReturnType<typeof getMarketCoinMovements>>>();
    await Promise.all(
      periods.map(async (period) => {
        snapshots.set(period, await getMarketCoinMovements(maxRank, period));
      }),
    );
    const dayKey = new Date().toISOString().slice(0, 10);

    for (const rule of priceRules) {
      if (!rule.watchPrice) continue;
      const period = rule.changePeriod as MarketHistoryPeriod;
      const snapshot = snapshots.get(period);
      if (!snapshot) continue;
      const rankBounds = getRankBounds(rule.rankLimit);
      for (const coin of snapshot.coins) {
        if (
          coin.rank < rankBounds.start ||
          coin.rank > rankBounds.end ||
          coin.changePct === null ||
          Math.abs(coin.changePct) < rule.changeThresholdFromPct ||
          Math.abs(coin.changePct) > rule.changeThresholdToPct
        ) {
          continue;
        }
        await saveAlert({
          telegramUserId: rule.telegramUserId,
          dedupeKey: `price:${period}:${coin.symbol}:${dayKey}`,
          kind: "price",
          coin,
          changePct: coin.changePct,
          changePeriod: period,
          sendTelegram: rule.telegramAlertsEnabled,
          occurredAt: new Date(),
        });
      }
    }
  } catch (error) {
    logger.error({ err: error }, "Price alert scan failed");
  } finally {
    scanInProgress = false;
  }
}

export async function scanPriceMovesNow(telegramUserId: string): Promise<void> {
  while (scanInProgress) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  await scanPriceMoves(telegramUserId);
}

function marketCoinForBinanceSymbol(
  symbol: string,
  coins: MarketCoin[],
): MarketCoin | undefined {
  const baseAsset = symbol.replace(/(USDT|USDC|BUSD|FDUSD|TUSD)$/, "");
  const candidates = [baseAsset, baseAsset.replace(/^1000/, "")];
  return coins.find((coin) => candidates.includes(coin.symbol));
}

async function handleLiquidation(order: LiquidationOrder): Promise<void> {
  const symbol = order.s;
  const side = order.S;
  const quantity = Number(order.q);
  const averagePrice = Number(order.ap || order.p);
  const occurredAt = new Date(Number(order.T));
  if (
    !symbol ||
    (side !== "BUY" && side !== "SELL") ||
    !Number.isFinite(quantity) ||
    !Number.isFinite(averagePrice) ||
    !Number.isFinite(occurredAt.getTime())
  ) {
    return;
  }

  const settings = await db
    .select()
    .from(alertSettingsTable)
    .where(eq(alertSettingsTable.watchLiquidations, true));
  if (settings.length === 0) return;

  const maxRank = Math.max(...settings.map((item) => getRankBounds(item.rankLimit).end));
  const snapshot = await getMarketCoins(maxRank);
  const coin = marketCoinForBinanceSymbol(symbol, snapshot.coins);
  if (!coin) return;

  const notionalUsd = quantity * averagePrice;
  const direction = side === "SELL" ? "Ликвидация лонгов" : "Ликвидация шортов";
  for (const rule of settings) {
    const rankBounds = getRankBounds(rule.rankLimit);
    if (
      coin.rank < rankBounds.start ||
      coin.rank > rankBounds.end ||
      notionalUsd < rule.minLiquidationUsd
    ) continue;
    await saveAlert({
      telegramUserId: rule.telegramUserId,
      dedupeKey: `liquidation:${symbol}:${side}:${Math.floor(occurredAt.getTime() / 60_000)}`,
      kind: "liquidation",
      coin,
      notionalUsd,
      direction,
      sendTelegram: rule.telegramAlertsEnabled,
      occurredAt,
    });
  }
}

function scheduleReconnect(): void {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectLiquidationStream();
  }, 5_000);
}

function connectLiquidationStream(): void {
  try {
    socket = new WebSocket("wss://fstream.binance.com/ws/!forceOrder@arr");
    socket.addEventListener("open", () => {
      logger.info("Connected to Binance liquidation stream");
    });
    socket.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(String(event.data)) as BinanceForceOrder;
        const order = message.data?.o ?? message.o;
        if (order) {
          void handleLiquidation(order).catch((error: unknown) => {
            logger.error({ err: error }, "Liquidation alert processing failed");
          });
        }
      } catch (error) {
        logger.warn({ err: error }, "Ignoring malformed Binance stream message");
      }
    });
    socket.addEventListener("error", () => {
      logger.warn("Binance liquidation stream error");
    });
    socket.addEventListener("close", () => {
      logger.warn("Binance liquidation stream closed; reconnecting");
      socket = null;
      scheduleReconnect();
    });
  } catch (error) {
    logger.error({ err: error }, "Could not connect to Binance liquidation stream");
    scheduleReconnect();
  }
}

export function startCryptoMonitor(): void {
  if (started) return;
  started = true;
  void scanPriceMoves();
  setInterval(() => void scanPriceMoves(), 30_000);
  connectLiquidationStream();
  logger.info("Crypto alert monitor started");
}
