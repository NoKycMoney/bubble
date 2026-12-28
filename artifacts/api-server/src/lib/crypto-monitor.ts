import { randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import {
  alertSettingsTable,
  cryptoAlertsTable,
  db,
  telegramChatsTable,
} from "@workspace/db";
import type { MarketCoin, MarketHistoryPeriod } from "./market-data";
import { getMarketCoinMovements, getRankedFuturesMarkets } from "./market-data";
import { logger } from "./logger";
import {
  getPricePeriodRule,
  matchesAbsolutePercentRange,
  matchesPriceDirection,
} from "./price-signal-rules";
import { sendTelegramPhoto } from "./telegram";
import { renderTelegramSignalImage } from "./telegram-signal-image";
import { isTelegramUserBlocked } from "./telegram-blocklist";

let started = false;
let scanInProgress = false;
let historyPruneInProgress = false;
export const PRICE_SIGNAL_HISTORY_RETENTION_MS = 24 * 60 * 60_000;

function getRankBounds(rankFrom: number, rankTo: number): { start: number; end: number } {
  return {
    start: Math.max(1, Math.trunc(rankFrom)),
    end: Math.max(Math.trunc(rankFrom), Math.trunc(rankTo)),
  };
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
      changeThresholdFromPct: alertSettingsTable.changeThresholdFromPct,
      changeThresholdToPct: alertSettingsTable.changeThresholdToPct,
      changeThresholdsByPeriod: alertSettingsTable.changeThresholdsByPeriod,
      telegramDirection: alertSettingsTable.telegramDirection,
    })
    .from(alertSettingsTable)
    .where(eq(alertSettingsTable.telegramUserId, telegramUserId))
    .limit(1);

  if (!settings?.telegramAlertsEnabled) return false;
  const periodRule = getPricePeriodRule(settings, period);
  if (!periodRule.enabled || !matchesAbsolutePercentRange(changePct, periodRule.range)) {
    return false;
  }
  return matchesPriceDirection(changePct, settings.telegramDirection as "both" | "growth" | "fall");
}

async function saveAlert(input: {
  telegramUserId: string;
  dedupeKey: string;
  coin: MarketCoin;
  futuresSymbol: string;
  changePct?: number;
  changePeriod?: MarketHistoryPeriod;
  sendTelegram: boolean;
  saveHistory: boolean;
  occurredAt: Date;
}): Promise<void> {
  if (isTelegramUserBlocked(input.telegramUserId)) return;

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
      historyVisible: input.saveHistory || input.sendTelegram,
    })
    .onConflictDoNothing()
    .returning();

  const [alert] = created
    ? [created]
    : await db
        .select({
          id: cryptoAlertsTable.id,
          telegramSent: cryptoAlertsTable.telegramSent,
          historyVisible: cryptoAlertsTable.historyVisible,
        })
        .from(cryptoAlertsTable)
        .where(
          and(
            eq(cryptoAlertsTable.telegramUserId, input.telegramUserId),
            eq(cryptoAlertsTable.dedupeKey, input.dedupeKey),
          ),
        )
        .limit(1);
  if (!alert) return;

  if ((input.saveHistory || input.sendTelegram || alert.telegramSent) && !alert.historyVisible) {
    await db
      .update(cryptoAlertsTable)
      .set({ historyVisible: true })
      .where(eq(cryptoAlertsTable.id, alert.id));
  }
  if (!input.sendTelegram || alert.telegramSent) return;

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
      futuresSymbol: input.futuresSymbol,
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
      .set({ telegramSent: true, historyVisible: true })
      .where(eq(cryptoAlertsTable.id, alert.id));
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
    const loadedSettings = telegramUserId
      ? await settingsQuery.where(eq(alertSettingsTable.telegramUserId, telegramUserId))
      : await settingsQuery;
    const settings = loadedSettings.filter(
      (item) => !isTelegramUserBlocked(item.telegramUserId),
    );
    if (settings.length === 0) return;

    const allPeriods: MarketHistoryPeriod[] = ["15m", "1h", "4h", "1d", "1w"];
    const priceRules = settings.flatMap((item) => allPeriods.flatMap((period) => {
      return getPricePeriodRule(item, period).enabled ? [{ rule: item, period }] : [];
    }));
    if (priceRules.length === 0) return;

    const maxRank = Math.max(...priceRules.map(({ rule }) => getRankBounds(rule.rankFrom, rule.rankLimit).end));
    const periods = [...new Set(priceRules.map(({ period }) => period))];
    const futuresSymbolByRank = new Map(
      (await getRankedFuturesMarkets(maxRank)).map((asset) => [asset.rank, asset.futuresSymbol]),
    );
    const snapshots = new Map<MarketHistoryPeriod, Awaited<ReturnType<typeof getMarketCoinMovements>>>();
    for (const period of periods) {
      try {
        snapshots.set(period, await getMarketCoinMovements(maxRank, period));
      } catch (error) {
        logger.error({ err: error, period }, "Price alert period scan failed");
      }
    }
    const dayKey = new Date().toISOString().slice(0, 10);

    for (const { rule, period } of priceRules) {
      const snapshot = snapshots.get(period);
      if (!snapshot) continue;
      const { range: threshold } = getPricePeriodRule(rule, period);
      const rankBounds = getRankBounds(rule.rankFrom, rule.rankLimit);
      for (const coin of snapshot.coins) {
        if (
          coin.rank < rankBounds.start ||
          coin.rank > rankBounds.end ||
          !matchesAbsolutePercentRange(coin.changePct, threshold)
        ) {
          continue;
        }
        const matchesTelegramDirection = matchesPriceDirection(
          coin.changePct,
          rule.telegramDirection as "both" | "growth" | "fall",
        );
        if (!matchesTelegramDirection) continue;
        try {
          await saveAlert({
            telegramUserId: rule.telegramUserId,
            dedupeKey: `price:${period}:${coin.symbol}:${dayKey}`,
            coin,
            futuresSymbol: futuresSymbolByRank.get(coin.rank) ?? `${coin.symbol}USDT`,
            changePct: coin.changePct,
            changePeriod: period,
            sendTelegram: rule.telegramAlertsEnabled && matchesTelegramDirection,
            saveHistory: rule.savePriceHistory,
            occurredAt: new Date(),
          });
        } catch (error) {
          logger.error(
            { err: error, period, symbol: coin.symbol },
            "Failed to save or deliver price alert",
          );
        }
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
