import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  alertSettingsTable,
  cryptoAlertsTable,
  db,
  telegramChatsTable,
} from "@workspace/db";
import type { MarketCoin, MarketHistoryPeriod } from "./market-data";
import { getMarketCoinMovements } from "./market-data";
import { logger } from "./logger";
import { sendTelegramText } from "./telegram";

let started = false;
let scanInProgress = false;

const periodLabels: Record<MarketHistoryPeriod, string> = {
  "15m": "15 мин",
  "1h": "1 час",
  "4h": "4 часа",
  "1d": "1 день",
  "1w": "7 дней",
};

function getRankBounds(rankLimit: number): { start: number; end: number } {
  if (rankLimit >= 2000) return { start: 1, end: 1000 };
  if (rankLimit <= 100) return { start: 1, end: 100 };
  if (rankLimit <= 200) return { start: 101, end: 200 };
  if (rankLimit <= 300) return { start: 201, end: 300 };
  if (rankLimit <= 400) return { start: 301, end: 400 };
  return { start: 401, end: 1000 };
}

function reportText(alert: {
  symbol: string;
  name: string;
  rank: number | null;
  priceUsd: number | null;
  changePct: number | null;
  changePeriod: MarketHistoryPeriod | null;
}): string {
  const rankLine = alert.rank === null ? "" : `Ранг: #${alert.rank}\n`;
  const change = alert.changePct ?? 0;
  const signedChange = `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
  const price =
    alert.priceUsd === null
      ? ""
      : `Цена: $${alert.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 8 })}\n`;
  const period = periodLabels[alert.changePeriod ?? "1d"];
  return `Движение цены\n${alert.name} (${alert.symbol}) · ${signedChange} за ${period}\n${rankLine}${price}Crypto Alerts`;
}

async function saveAlert(input: {
  telegramUserId: string;
  dedupeKey: string;
  coin: MarketCoin;
  changePct?: number;
  changePeriod?: MarketHistoryPeriod;
  sendTelegram: boolean;
  occurredAt: Date;
}): Promise<void> {
  const [created] = await db
    .insert(cryptoAlertsTable)
    .values({
      id: randomUUID(),
      telegramUserId: input.telegramUserId,
      dedupeKey: input.dedupeKey,
      kind: "price",
      symbol: input.coin.symbol,
      name: input.coin.name,
      rank: input.coin.rank,
      priceUsd: input.coin.priceUsd,
      changePct: input.changePct ?? null,
      changePeriod: input.changePeriod ?? null,
      notionalUsd: null,
      direction: null,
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
      symbol: input.coin.symbol,
      name: input.coin.name,
      rank: input.coin.rank,
      priceUsd: input.coin.priceUsd,
      changePct: input.changePct ?? null,
      changePeriod: input.changePeriod ?? null,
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
      const threshold = rule.changeThresholdsByPeriod?.[period] ?? {
        fromPct: rule.changeThresholdFromPct,
        toPct: rule.changeThresholdToPct,
      };
      const rankBounds = getRankBounds(rule.rankLimit);
      for (const coin of snapshot.coins) {
        if (
          coin.rank < rankBounds.start ||
          coin.rank > rankBounds.end ||
          coin.changePct === null ||
          Math.abs(coin.changePct) < threshold.fromPct ||
          Math.abs(coin.changePct) > threshold.toPct
        ) {
          continue;
        }
        const matchesTelegramDirection =
          rule.telegramDirection === "both" ||
          (rule.telegramDirection === "growth" && coin.changePct > 0) ||
          (rule.telegramDirection === "fall" && coin.changePct < 0);
        await saveAlert({
          telegramUserId: rule.telegramUserId,
          dedupeKey: `price:${period}:${coin.symbol}:${dayKey}`,
          coin,
          changePct: coin.changePct,
          changePeriod: period,
          sendTelegram: rule.telegramAlertsEnabled && matchesTelegramDirection,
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

export function startCryptoMonitor(): void {
  if (started) return;
  started = true;
  void scanPriceMoves();
  setInterval(() => void scanPriceMoves(), 30_000);
  logger.info("Crypto alert monitor started");
}
