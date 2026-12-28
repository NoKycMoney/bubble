import { and, count, desc, eq, gte, lte, or } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  alertSettingsTable,
  cryptoAlertsTable,
  db,
  liquidationEventsTable,
  liquidationSettingsTable,
  telegramChatsTable,
  type AlertSettings as DbAlertSettings,
  type PriceChangeThresholdsByPeriod,
} from "@workspace/db";
import {
  GetAlertSettingsResponse,
  GetAlertsDashboardResponse,
  GetLiquidationSettingsResponse,
  ListLiquidationsResponse,
  GetMarketCoinHistoryQueryParams,
  GetMarketCoinHistoryResponse,
  GetMarketCoinMovementsQueryParams,
  GetMarketCoinMovementsResponse,
  GetMarketCoinsQueryParams,
  GetMarketCoinsResponse,
  GetTelegramStatusResponse,
  ListAlertsQueryParams,
  ListAlertsResponse,
  UpdateAlertSettingsBody,
  UpdateAlertSettingsResponse,
  UpdateLiquidationSettingsBody,
  UpdateLiquidationSettingsResponse,
} from "@workspace/api-zod";
import {
  getMarketCoinHistory,
  getMarketCoinMovements,
  getMarketCoins,
  MarketHistoryUnavailableError,
} from "../lib/market-data";
import { getCoinLogo, isValidCoinPaprikaId } from "../lib/coin-logo";
import { getTelegramIdentity, getTelegramUserId } from "../lib/telegram-auth";
import { getMiniAppUrl, getTelegramUsername } from "../lib/telegram";
import { PRICE_SIGNAL_HISTORY_RETENTION_MS, scanPriceMovesNow } from "../lib/crypto-monitor";
import {
  buildLiquidationQuery,
  getLiquidationStreamStatus,
} from "../lib/liquidation-monitor";
import {
  resolveDeliveryFilters,
  isWithinLiquidationRange,
  resolveLiquidationSizeRanges,
} from "../lib/liquidation-size";

const router: IRouter = Router();
const CHANGE_PERIODS = ["15m", "1h", "4h", "1d", "1w"] as const;
type ChangePeriod = (typeof CHANGE_PERIODS)[number];
const DEFAULT_THRESHOLDS_BY_PERIOD: PriceChangeThresholdsByPeriod = {
  "15m": { fromPct: 0, toPct: 100, enabled: false },
  "1h": { fromPct: 0, toPct: 100, enabled: false },
  "4h": { fromPct: 0, toPct: 100, enabled: false },
  "1d": { fromPct: 0, toPct: 100, enabled: false },
  "1w": { fromPct: 0, toPct: 100, enabled: false },
};

function isChangePeriod(value: string): value is ChangePeriod {
  return CHANGE_PERIODS.includes(value as ChangePeriod);
}

function normalizeThresholdsByPeriod(
  stored: PriceChangeThresholdsByPeriod | null | undefined,
  selectedPeriod: ChangePeriod,
  legacyFromPct: number,
  legacyToPct: number,
  legacyWatchPrice: boolean,
): PriceChangeThresholdsByPeriod {
  const thresholds = { ...DEFAULT_THRESHOLDS_BY_PERIOD };
  for (const period of CHANGE_PERIODS) {
    const previous = stored?.[period];
    thresholds[period] = {
      fromPct: previous?.fromPct ?? (period === selectedPeriod
        ? legacyFromPct
        : DEFAULT_THRESHOLDS_BY_PERIOD[period].fromPct),
      toPct: previous?.toPct ?? (period === selectedPeriod
        ? legacyToPct
        : DEFAULT_THRESHOLDS_BY_PERIOD[period].toPct),
      enabled: typeof previous?.enabled === "boolean"
        ? previous.enabled
        : period === selectedPeriod && legacyWatchPrice,
    };
  }
  return thresholds;
}

function normalizeAlertSettings(settings: DbAlertSettings) {
  const changePeriod = isChangePeriod(settings.changePeriod) ? settings.changePeriod : "1d";
  const changeThresholdsByPeriod = normalizeThresholdsByPeriod(
    settings.changeThresholdsByPeriod,
    changePeriod,
    settings.changeThresholdFromPct,
    settings.changeThresholdToPct,
    settings.watchPrice,
  );
  const activeThreshold = changeThresholdsByPeriod[changePeriod];
  const hasCustomPriceFilter = changePeriod !== "1d"
    || activeThreshold.fromPct !== 10
    || activeThreshold.toPct !== 100;
  const changeSortMode = settings.changeSortMode === "gainToLoss"
    || settings.changeSortMode === "lossToGain"
    || settings.changeSortMode === "marketCap"
    ? settings.changeSortMode
    : hasCustomPriceFilter
      ? "gainToLoss"
      : "marketCap";
  return {
    ...settings,
    changePeriod,
    changeSortMode,
    changeThresholdsByPeriod,
    watchPrice: activeThreshold.enabled,
    changeThresholdFromPct: activeThreshold.fromPct,
    changeThresholdToPct: activeThreshold.toPct,
  };
}

router.get("/session", (req, res): void => {
  const identity = getTelegramIdentity(req, res);
  if (!identity) return;
  res.json({ mode: identity.profile ? "telegram" : "guest" });
});

async function ensureSettings(userId: string) {
  await db
    .insert(alertSettingsTable)
    .values({ telegramUserId: userId, watchLiquidations: false })
    .onConflictDoNothing();
  const [settings] = await db
    .select()
    .from(alertSettingsTable)
    .where(eq(alertSettingsTable.telegramUserId, userId))
    .limit(1);
  return settings;
}

async function ensureLiquidationSettings(userId: string) {
  await db
    .insert(liquidationSettingsTable)
    .values({ telegramUserId: userId })
    .onConflictDoNothing();
  const [settings] = await db
    .select()
    .from(liquidationSettingsTable)
    .where(eq(liquidationSettingsTable.telegramUserId, userId))
    .limit(1);
  return settings;
}

router.get("/market/coins", async (req, res): Promise<void> => {
  const rawRange = req.query.range;
  const rangeValue = Array.isArray(rawRange) ? rawRange[0] : rawRange;
  const params = GetMarketCoinsQueryParams.safeParse({
    ...req.query,
    range: Number(rangeValue),
  });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const snapshot = await getMarketCoins(params.data.range);
    res.json(
      GetMarketCoinsResponse.parse({
        ...snapshot,
        updatedAt: new Date(snapshot.updatedAt),
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Could not load cryptocurrency market data");
    res.status(502).json({ error: "Не удалось получить котировки рынка." });
  }
});

router.get("/market/coin-logo", async (req, res): Promise<void> => {
  const rawCoinId = Array.isArray(req.query.coinId)
    ? req.query.coinId[0]
    : req.query.coinId;
  if (!isValidCoinPaprikaId(rawCoinId)) {
    res.status(400).end();
    return;
  }

  const logo = await getCoinLogo(rawCoinId);
  if (!logo) {
    req.log.warn({ coinId: rawCoinId }, "Could not load coin logo");
    res.status(404).end();
    return;
  }

  res
    .set({
      "Content-Type": logo.contentType,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
    })
    .send(logo.data);
});

router.get("/market/coins/movements", async (req, res): Promise<void> => {
  const rawRange = Array.isArray(req.query.range)
    ? req.query.range[0]
    : req.query.range;
  const rawPeriod = Array.isArray(req.query.period)
    ? req.query.period[0]
    : req.query.period;
  const query = GetMarketCoinMovementsQueryParams.safeParse({
    ...req.query,
    range: Number(rawRange),
    period: rawPeriod,
  });
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  try {
    const movements = await getMarketCoinMovements(
      query.data.range,
      query.data.period,
    );
    res.json(
      GetMarketCoinMovementsResponse.parse({
        ...movements,
        updatedAt: new Date(movements.updatedAt),
      }),
    );
  } catch (error) {
    req.log.error(
      { err: error, range: query.data.range, period: query.data.period },
      "Could not load ranked cryptocurrency movements",
    );
    res.status(502).json({ error: "Не удалось рассчитать движение рынка." });
  }
});

router.get("/market/coins/history", async (req, res): Promise<void> => {
  const rawRank = Array.isArray(req.query.rank)
    ? req.query.rank[0]
    : req.query.rank;
  const query = GetMarketCoinHistoryQueryParams.safeParse({
    ...req.query,
    rank: Number(rawRank),
  });
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  try {
    const history = await getMarketCoinHistory(
      query.data.rank,
      query.data.period,
    );
    res.json(GetMarketCoinHistoryResponse.parse(history));
  } catch (error) {
    if (error instanceof MarketHistoryUnavailableError) {
      res.status(404).json({ error: error.message });
      return;
    }
    req.log.error(
      { err: error, rank: query.data.rank, period: query.data.period },
      "Could not load cryptocurrency candle history",
    );
    res.status(502).json({ error: "Не удалось получить график монеты." });
  }
});

router.get("/settings", async (req, res): Promise<void> => {
  const userId = getTelegramUserId(req, res);
  if (!userId) return;
  const settings = await ensureSettings(userId);
  if (!settings) {
    res.status(500).json({ error: "Не удалось загрузить настройки." });
    return;
  }
  res.json(GetAlertSettingsResponse.parse(normalizeAlertSettings(settings)));
});

router.put("/settings", async (req, res): Promise<void> => {
  const userId = getTelegramUserId(req, res);
  if (!userId) return;
  const input = UpdateAlertSettingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const changeThresholdsByPeriod = normalizeThresholdsByPeriod(
    input.data.changeThresholdsByPeriod,
    input.data.changePeriod,
    input.data.changeThresholdFromPct,
    input.data.changeThresholdToPct,
    input.data.watchPrice,
  );
  const invalidPeriod = CHANGE_PERIODS.find(period =>
    !Number.isFinite(changeThresholdsByPeriod[period].fromPct)
    || !Number.isFinite(changeThresholdsByPeriod[period].toPct)
    || changeThresholdsByPeriod[period].fromPct < 0
    || changeThresholdsByPeriod[period].fromPct > 100
    || changeThresholdsByPeriod[period].toPct < 0.1
    || changeThresholdsByPeriod[period].toPct > 100
    || changeThresholdsByPeriod[period].fromPct > changeThresholdsByPeriod[period].toPct,
  );
  if (invalidPeriod) {
    res.status(400).json({ error: `Для периода ${invalidPeriod} значение «От» не может быть больше значения «До».` });
    return;
  }
  if (input.data.rankFrom > input.data.rankLimit) {
    res.status(400).json({ error: "Ранг «От» не может быть выше ранга «До»." });
    return;
  }

  const previousSettings = await ensureSettings(userId);
  const selectedThreshold = changeThresholdsByPeriod[input.data.changePeriod];
  const settingsInput = {
    ...input.data,
    changeSortMode: input.data.changeSortMode,
    changeThresholdFromPct: selectedThreshold.fromPct,
    changeThresholdToPct: selectedThreshold.toPct,
    changeThresholdsByPeriod,
    watchPrice: selectedThreshold.enabled,
    watchLiquidations: false,
  };
  const [settings] = await db
    .insert(alertSettingsTable)
    .values({ telegramUserId: userId, ...settingsInput })
    .onConflictDoUpdate({
      target: alertSettingsTable.telegramUserId,
      set: { ...settingsInput, updatedAt: new Date() },
    })
    .returning();

  const alertRulesChanged = !previousSettings
    || previousSettings.rankFrom !== settings.rankFrom
    || previousSettings.rankLimit !== settings.rankLimit
    || previousSettings.changePeriod !== settings.changePeriod
    || previousSettings.watchPrice !== settings.watchPrice
    || previousSettings.telegramAlertsEnabled !== settings.telegramAlertsEnabled
    || previousSettings.telegramDirection !== settings.telegramDirection
    || JSON.stringify(normalizeThresholdsByPeriod(
      previousSettings.changeThresholdsByPeriod,
      previousSettings.changePeriod as ChangePeriod,
      previousSettings.changeThresholdFromPct,
      previousSettings.changeThresholdToPct,
      previousSettings.watchPrice,
    )) !== JSON.stringify(changeThresholdsByPeriod);
  if (
    settings.telegramAlertsEnabled
    && Object.values(changeThresholdsByPeriod).some((threshold) => threshold.enabled)
    && alertRulesChanged
  ) {
    void scanPriceMovesNow(userId);
  }

  res.json(UpdateAlertSettingsResponse.parse(normalizeAlertSettings(settings)));
});

router.get("/alerts", async (req, res): Promise<void> => {
  const userId = getTelegramUserId(req, res);
  if (!userId) return;
  const params = ListAlertsQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const alerts = await db
    .select()
    .from(cryptoAlertsTable)
    .where(
      and(
        eq(cryptoAlertsTable.telegramUserId, userId),
        eq(cryptoAlertsTable.kind, "price"),
        or(
          eq(cryptoAlertsTable.historyVisible, true),
          eq(cryptoAlertsTable.telegramSent, true),
        ),
        gte(cryptoAlertsTable.occurredAt, new Date(Date.now() - PRICE_SIGNAL_HISTORY_RETENTION_MS)),
      ),
    )
    .orderBy(desc(cryptoAlertsTable.occurredAt))
    .limit(params.data.limit ?? 50);
  res.json(ListAlertsResponse.parse(alerts));
});

router.get("/liquidations", async (req, res): Promise<void> => {
  const userId = getTelegramUserId(req, res);
  if (!userId) return;
  const settings = await ensureLiquidationSettings(userId);
  if (!settings) {
    res.status(500).json({ error: "Не удалось загрузить настройки ликвидаций." });
    return;
  }
  const { since, startRank, endRank } = buildLiquidationQuery(
    settings.period,
    settings.rankFrom,
    settings.rankLimit,
  );
  const sizeRanges = resolveLiquidationSizeRanges(settings);
  const rangeConditions = Object.values(sizeRanges).map((range) =>
    range.toUsd === null
      ? gte(liquidationEventsTable.notionalUsd, range.fromUsd)
      : and(
          gte(liquidationEventsTable.notionalUsd, range.fromUsd),
          lte(liquidationEventsTable.notionalUsd, range.toUsd),
        ),
  );
  const events = await db
    .select()
    .from(liquidationEventsTable)
    .where(
      and(
        gte(liquidationEventsTable.occurredAt, since),
        gte(liquidationEventsTable.rank, startRank),
        lte(liquidationEventsTable.rank, endRank),
        or(...rangeConditions),
      ),
    )
    .orderBy(desc(liquidationEventsTable.occurredAt))
    .limit(100);
  res.json(
    ListLiquidationsResponse.parse({
      ...getLiquidationStreamStatus(),
      events: events.map((event) => {
        return {
          ...event,
          isAllRange: isWithinLiquidationRange(event.notionalUsd, sizeRanges.all),
          isLarge: isWithinLiquidationRange(event.notionalUsd, sizeRanges.large),
          isSmall: isWithinLiquidationRange(event.notionalUsd, sizeRanges.small),
          occurredAt: new Date(event.occurredAt),
        };
      }),
    }),
  );
});

router.get("/liquidations/settings", async (req, res): Promise<void> => {
  const userId = getTelegramUserId(req, res);
  if (!userId) return;
  const settings = await ensureLiquidationSettings(userId);
  if (!settings) {
    res.status(500).json({ error: "Не удалось загрузить настройки ликвидаций." });
    return;
  }
  res.json(
    GetLiquidationSettingsResponse.parse({
      ...settings,
      deliveryFilters: resolveDeliveryFilters(
        settings.deliveryFilters,
        settings.deliveryFilter,
      ),
    }),
  );
});

router.put("/liquidations/settings", async (req, res): Promise<void> => {
  const userId = getTelegramUserId(req, res);
  if (!userId) return;
  const input = UpdateLiquidationSettingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  if (
    input.data.manualRangeEnabled &&
    [
      {
        from: input.data.allRangeFromUsd,
        to: input.data.allRangeToUsd,
      },
      {
        from: input.data.largeRangeFromUsd,
        to: input.data.largeRangeToUsd,
      },
      {
        from: input.data.smallRangeFromUsd,
        to: input.data.smallRangeToUsd,
      },
    ].some((range) => range.from < 0 || range.to <= range.from)
  ) {
    res.status(400).json({
      error: "Для каждого ручного диапазона укажите неотрицательное значение «От» и «До» выше «От».",
    });
    return;
  }
  if (input.data.rankFrom > input.data.rankLimit) {
    res.status(400).json({ error: "Ранг «От» не может быть выше ранга «До»." });
    return;
  }
  const legacyDeliveryFilter = input.data.deliveryFilters[0] ?? "large";
  const [settings] = await db
    .insert(liquidationSettingsTable)
    .values({
      telegramUserId: userId,
      ...input.data,
      deliveryFilter: legacyDeliveryFilter,
    })
    .onConflictDoUpdate({
      target: liquidationSettingsTable.telegramUserId,
      set: {
        ...input.data,
        deliveryFilter: legacyDeliveryFilter,
        updatedAt: new Date(),
      },
    })
    .returning();
  res.json(
    UpdateLiquidationSettingsResponse.parse({
      ...settings,
      deliveryFilters: resolveDeliveryFilters(
        settings.deliveryFilters,
        settings.deliveryFilter,
      ),
    }),
  );
});

router.get("/alerts/dashboard", async (req, res): Promise<void> => {
  const userId = getTelegramUserId(req, res);
  if (!userId) return;
  const settings = await ensureSettings(userId);
  if (!settings) {
    res.status(500).json({ error: "Не удалось загрузить настройки." });
    return;
  }

  const snapshot = await getMarketCoins(100);
  const midnightUtc = new Date();
  midnightUtc.setUTCHours(0, 0, 0, 0);
  const [todayCount] = await db
    .select({ value: count() })
    .from(cryptoAlertsTable)
    .where(
      and(
        eq(cryptoAlertsTable.telegramUserId, userId),
        eq(cryptoAlertsTable.kind, "price"),
        gte(cryptoAlertsTable.occurredAt, midnightUtc),
      ),
    );
  const [chat] = await db
    .select({ telegramUserId: telegramChatsTable.telegramUserId })
    .from(telegramChatsTable)
    .where(eq(telegramChatsTable.telegramUserId, userId))
    .limit(1);
  const bitcoin = snapshot.coins.find((coin) => coin.symbol === "BTC");
  const activePriceRules = Object.values(normalizeAlertSettings(settings).changeThresholdsByPeriod)
    .filter((threshold) => threshold.enabled).length;

  res.json(
    GetAlertsDashboardResponse.parse({
      marketCoins: snapshot.coins.length,
      activeRules: activePriceRules,
      alertsToday: todayCount?.value ?? 0,
      telegramConnected: Boolean(chat),
      bitcoinChangePct: bitcoin?.change24h ?? 0,
      totalMarketCapUsd: snapshot.coins.reduce(
        (sum, coin) => sum + coin.marketCapUsd,
        0,
      ),
    }),
  );
});

router.get("/telegram/status", async (req, res): Promise<void> => {
  const identity = getTelegramIdentity(req, res);
  if (!identity) return;
  const [chat] = await db
    .select({ telegramUserId: telegramChatsTable.telegramUserId })
    .from(telegramChatsTable)
    .where(eq(telegramChatsTable.telegramUserId, identity.userId))
    .limit(1);
  res.json(
    GetTelegramStatusResponse.parse({
      connected: Boolean(chat),
      botUsername: getTelegramUsername(),
      miniAppConfigured: Boolean(getMiniAppUrl()),
      userProfile: identity.profile,
    }),
  );
});

export default router;
