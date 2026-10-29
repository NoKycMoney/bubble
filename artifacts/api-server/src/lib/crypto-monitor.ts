import { randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import {
  alertSettingsTable,
  cryptoAlertsTable,
  db,
  telegramChatsTable,
} from "@workspace/db";
import type { MarketCoin, MarketHistoryPeriod } from "./market-data";
import { getMarketCoinMovements } from "./market-data";
import { logger } from "./logger";
import { sendTelegramPhoto } from "./telegram";
import { renderTelegramSignalImage } from "./telegram-signal-image";

let started = false;
let scanInProgress = false;
let historyPruneInProgress = false;
export const PRICE_SIGNAL_HISTORY_RETENTION_MS = 24 * 60 * 60_000;

function getRankBounds(rankLimit: number): { start: number; end: number } {
  if (rankLimit >= 2000) return { start: 1, end: 1000 };
  if (rankLimit <= 100) return { start: 1, end: 100 };
  if (rankLimit <= 200) return { start: 101, end: 200 };
  if (rankLimit <= 300) return { start: 201, end: 300 };
  if (rankLimit <= 400) return { start: 301, end: 400 };
  return { start: 401, end: 1000 };
}

async function priceTelegramDeliveryStillEnabled(
  telegramUserId: string,
  period: MarketHistoryPeriod,
  changePct: number,
): Promise<boolean> {
  const [settings] = await db
    .select({
      telegramAlertsEnabled: alertSettingsTable.telegramAlertsEnabled,
      watchPrice: alertSettingsTable.watchPrice,
      changePeriod: alertSettingsTable.changePeriod,
      changeThresholdsByPeriod: alertSettingsTable.changeThresholdsByPeriod,
      telegramDirection: alertSettingsTable.telegramDirection,
    })
    .from(alertSettingsTable)
    .where(eq(alertSettingsTable.telegramUserId, telegramUserId))
    .limit(1);

  if (!settings?.telegramAlertsEnabled) return false;
  const periodEnabled = settings.changeThresholdsByPeriod?.[period]?.enabled
    ?? (settings.changePeriod === period && settings.watchPrice);
  if (!periodEnabled) return false;
  return settings.telegramDirection === "both" ||
    (settings.telegramDirection === "growth" && changePct > 0) ||
    (settings.telegramDirection === "fall" && changePct < 0);
}

async function saveAlert(input: {
  telegramUserId: string;
  dedupeKey: string;
  coin: MarketCoin;
  changePct?: number;
  changePeriod?: MarketHistoryPeriod;
  sendTelegram: boolean;
  saveHistory: boolean;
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
      historyVisible: input.saveHistory,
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
  let sent = false;
  try {
    const photo = await renderTelegramSignalImage({
      symbol: input.coin.symbol,
      name: input.coin.name,
      rank: input.coin.rank,
      priceUsd: input.coin.priceUsd,
      changePct: input.changePct ?? 0,
      changePeriod: input.changePeriod ?? "1d",
      occurredAt: input.occurredAt,
    });
    if (!await priceTelegramDeliveryStillEnabled(
      input.telegramUserId,
      input.changePeriod ?? "1d",
      input.changePct ?? 0,
    )) return;
    sent = await sendTelegramPhoto(chat.chatId, photo);
  } catch (error) {
    logger.error(
      { err: error, symbol: input.coin.symbol },
      "Failed to deliver Telegram price alert",
    );
  }
  if (sent) {
    await db
      .update(cryptoAlertsTable)
      .set({ telegramSent: true })
      .where(eq(cryptoAlertsTable.id, created.id));
  }
}

async function pruneExpiredPriceAlerts(): Promise<void> {
  if (historyPruneInProgress) return;
  historyPruneInProgress = true;
  try {
    const cutoff = new Date(Date.now() - PRICE_SIGNAL_HISTORY_RETENTION_MS);
    await db
      .delete(cryptoAlertsTable)
      .where(and(eq(cryptoAlertsTable.kind, "price"), lt(cryptoAlertsTable.occurredAt, cutoff)));
  } catch (error) {
    logger.warn({ err: error }, "Could not prune expired price signal history");
  } finally {
    historyPruneInProgress = false;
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

    const allPeriods: MarketHistoryPeriod[] = ["15m", "1h", "4h", "1d", "1w"];
    const priceRules = settings.flatMap((item) => allPeriods.flatMap((period) => {
      const periodEnabled = item.changeThresholdsByPeriod?.[period]?.enabled
        ?? (item.changePeriod === period && item.watchPrice);
      return periodEnabled ? [{ rule: item, period }] : [];
    }));
    if (priceRules.length === 0) return;

    const maxRank = Math.max(...priceRules.map(({ rule }) => getRankBounds(rule.rankLimit).end));
    const periods = [...new Set(priceRules.map(({ period }) => period))];
    const snapshots = new Map<MarketHistoryPeriod, Awaited<ReturnType<typeof getMarketCoinMovements>>>();
    await Promise.all(
      periods.map(async (period) => {
        snapshots.set(period, await getMarketCoinMovements(maxRank, period));
      }),
    );
    const dayKey = new Date().toISOString().slice(0, 10);

    for (const { rule, period } of priceRules) {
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
          saveHistory: rule.savePriceHistory,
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
  void pruneExpiredPriceAlerts();
  setInterval(() => void pruneExpiredPriceAlerts(), 60 * 60_000);
  void scanPriceMoves();
  setInterval(() => void scanPriceMoves(), 30_000);
  logger.info("Crypto alert monitor started");
}
