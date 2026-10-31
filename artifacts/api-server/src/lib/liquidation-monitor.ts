import { randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import {
  alertSettingsTable,
  cryptoAlertsTable,
  db,
  liquidationEventsTable,
  liquidationSettingsTable,
  telegramChatsTable,
} from "@workspace/db";
import { getRankedFuturesMarkets } from "./market-data";
import { logger } from "./logger";
import {
  classifyLiquidationSize,
  matchesLiquidationSizeFilter,
  resolveDeliveryFilters,
  type LiquidationSizeCategory,
  type LiquidationSizeRanges,
  MIN_VISIBLE_LIQUIDATION_USD,
  resolveLiquidationSizeRanges,
} from "./liquidation-size";
import { sendTelegramText } from "./telegram";

const STREAM_URL = "wss://fstream.binance.com/market/ws/!forceOrder@arr";
const EVENT_RETENTION_MS = 8 * 24 * 60 * 60_000;
const RANK_REFRESH_MS = 90_000;

type RankedAsset = Awaited<ReturnType<typeof getRankedFuturesMarkets>>[number];
type ForceOrder = {
  s: string;
  S: "BUY" | "SELL";
  i?: number | string;
  T?: number;
  q: string;
  z?: string;
  ap?: string;
  p?: string;
  X: string;
};
async function liquidationTelegramDeliveryStillEnabled(
  telegramUserId: string,
): Promise<boolean> {
  const [settings] = await db
    .select({
      watchLiquidations: liquidationSettingsTable.watchLiquidations,
      telegramAlertsEnabled: alertSettingsTable.telegramAlertsEnabled,
    })
    .from(liquidationSettingsTable)
    .innerJoin(
      alertSettingsTable,
      eq(alertSettingsTable.telegramUserId, liquidationSettingsTable.telegramUserId),
    )
    .where(eq(liquidationSettingsTable.telegramUserId, telegramUserId))
    .limit(1);

  return Boolean(settings?.watchLiquidations && settings.telegramAlertsEnabled);
}

type ForceOrderMessage = {
  e?: string;
  E?: number;
  st?: number;
  o?: ForceOrder;
};

let monitorStarted = false;
let streamConnected = false;
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelayMs = 5_000;
let rankedAssets = new Map<string, RankedAsset>();

const periodMilliseconds: Record<string, number> = {
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
  "1w": 7 * 24 * 60 * 60_000,
};

function getRankBounds(rankLimit: number): { start: number; end: number } {
  if (rankLimit === 2000) return { start: 1, end: 1000 };
  return { start: 1, end: rankLimit };
}

async function refreshRankedAssets(): Promise<void> {
  try {
    const assets = await getRankedFuturesMarkets(1000);
    rankedAssets = new Map(assets.map((asset) => [asset.futuresSymbol, asset]));
    logger.info({ assets: rankedAssets.size }, "Refreshed ranked Binance Futures assets for liquidation monitoring");
  } catch (error) {
    logger.warn({ err: error }, "Could not refresh ranked assets for liquidation monitoring");
  }
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatPriceUsd(value: number, exactValue?: string | null): string {
  const source = exactValue && Number.isFinite(Number(exactValue)) && Number(exactValue) > 0
    ? exactValue
    : Math.abs(value).toString();
  const [coefficient, exponentValue] = source.toLowerCase().split("e");
  const fractionLength = coefficient.split(".")[1]?.length ?? 0;
  const fractionDigits = Math.max(
    0,
    Math.min(20, fractionLength - Number(exponentValue ?? 0)),
  );
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

function formatTelegramLiquidation(event: {
  symbol: string;
  name: string;
  rank: number;
  side: "long" | "short";
  priceUsd: number;
  priceUsdExact: string;
  notionalUsd: number;
  occurredAt: Date;
  sizeCategory: LiquidationSizeCategory;
  sizeRanges: LiquidationSizeRanges;
}): string {
  const sideLabel = event.side === "long" ? "Лонги" : "Шорты";
  const sizeLabel = event.sizeCategory === "large"
    ? "Крупная"
    : event.sizeCategory === "small"
      ? "Небольшая"
      : "Ликвидация";
  const activeRange = event.sizeRanges[event.sizeCategory];
  const sizeRange = activeRange.toUsd === null
    ? `от ${formatUsd(activeRange.fromUsd)} без верхнего порога`
    : `${formatUsd(activeRange.fromUsd)}–${formatUsd(activeRange.toUsd)}`;
  const time = new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(event.occurredAt);
  return [
    `${sizeLabel} ликвидация · ${event.symbol}`,
    `${event.name} · ранг #${event.rank}`,
    `Ликвидация: ${sideLabel}`,
    `Объём: ${formatUsd(event.notionalUsd)}`,
    `Размер: ${sizeRange}`,
    `Цена: ${formatPriceUsd(event.priceUsd, event.priceUsdExact)}`,
    `Время UTC: ${time}`,
  ].join("\n");
}

async function sendLiquidationAlerts(event: {
  eventKey: string;
  symbol: string;
  name: string;
  rank: number;
  side: "long" | "short";
  quantity: number;
  priceUsd: number;
  priceUsdExact: string;
  notionalUsd: number;
  occurredAt: Date;
}): Promise<void> {
  if (event.notionalUsd < MIN_VISIBLE_LIQUIDATION_USD) return;

  const recipients = await db
    .select({
      telegramUserId: liquidationSettingsTable.telegramUserId,
      rankLimit: liquidationSettingsTable.rankLimit,
      manualRangeEnabled: liquidationSettingsTable.manualRangeEnabled,
      allRangeFromUsd: liquidationSettingsTable.allRangeFromUsd,
      allRangeToUsd: liquidationSettingsTable.allRangeToUsd,
      largeRangeFromUsd: liquidationSettingsTable.largeRangeFromUsd,
      largeRangeToUsd: liquidationSettingsTable.largeRangeToUsd,
      smallRangeFromUsd: liquidationSettingsTable.smallRangeFromUsd,
      smallRangeToUsd: liquidationSettingsTable.smallRangeToUsd,
      deliveryFilters: liquidationSettingsTable.deliveryFilters,
      deliveryFilter: liquidationSettingsTable.deliveryFilter,
      chatId: telegramChatsTable.chatId,
    })
    .from(liquidationSettingsTable)
    .innerJoin(
      alertSettingsTable,
      eq(alertSettingsTable.telegramUserId, liquidationSettingsTable.telegramUserId),
    )
    .innerJoin(
      telegramChatsTable,
      eq(telegramChatsTable.telegramUserId, liquidationSettingsTable.telegramUserId),
    )
    .where(
      and(
        eq(liquidationSettingsTable.watchLiquidations, true),
        eq(alertSettingsTable.telegramAlertsEnabled, true),
      ),
    );

  for (const recipient of recipients) {
    const bounds = getRankBounds(recipient.rankLimit);
    const sizeRanges = resolveLiquidationSizeRanges(recipient);
    const deliveryFilters = resolveDeliveryFilters(
      recipient.deliveryFilters,
      recipient.deliveryFilter,
    );
    const classifiedCategory = classifyLiquidationSize(event.notionalUsd, sizeRanges);
    const matchingDeliveryFilter = deliveryFilters.find((filter) =>
      matchesLiquidationSizeFilter(event.notionalUsd, filter, sizeRanges),
    );
    if (
      event.rank < bounds.start ||
      event.rank > bounds.end ||
      !matchingDeliveryFilter
    ) {
      continue;
    }
    const sizeCategory =
      classifiedCategory && deliveryFilters.includes(classifiedCategory)
        ? classifiedCategory
        : matchingDeliveryFilter;

    const alertId = randomUUID();
    const [created] = await db
      .insert(cryptoAlertsTable)
      .values({
        id: alertId,
        telegramUserId: recipient.telegramUserId,
        dedupeKey: `liquidation:${event.eventKey}`,
        kind: "liquidation",
        symbol: event.symbol,
        name: event.name,
        rank: event.rank,
        priceUsd: event.priceUsd,
        changePct: null,
        changePeriod: null,
        notionalUsd: event.notionalUsd,
        direction: event.side,
        occurredAt: event.occurredAt,
      })
      .onConflictDoNothing()
      .returning({ id: cryptoAlertsTable.id });

    if (!created) continue;
    if (!await liquidationTelegramDeliveryStillEnabled(recipient.telegramUserId)) continue;
    try {
      const sent = await sendTelegramText(
        recipient.chatId,
        formatTelegramLiquidation({
          ...event,
          sizeCategory,
          sizeRanges,
        }),
      );
      if (sent) {
        await db
          .update(cryptoAlertsTable)
          .set({ telegramSent: true })
          .where(eq(cryptoAlertsTable.id, alertId));
      }
    } catch (error) {
      logger.warn(
        { err: error, symbol: event.symbol, telegramUserId: recipient.telegramUserId },
        "Failed to send Binance liquidation alert to Telegram",
      );
    }
  }
}

async function handleForceOrder(messageText: string): Promise<void> {
  let payload: ForceOrderMessage;
  try {
    payload = JSON.parse(messageText) as ForceOrderMessage;
  } catch {
    logger.warn("Received an invalid Binance liquidation stream message");
    return;
  }

  const order = payload.o;
  if (
    payload.e !== "forceOrder" ||
    !order ||
    order.X !== "FILLED" ||
    (payload.st !== undefined && payload.st !== 1)
  ) return;
  const asset = rankedAssets.get(order.s);
  if (!asset) return;

  const averagePrice = Number(order.ap);
  const priceUsdExact = averagePrice > 0 ? order.ap : order.p;
  const priceUsd = averagePrice > 0 ? averagePrice : Number(order.p);
  const filledQuantity = Number(order.z);
  const quantity = filledQuantity > 0 ? filledQuantity : Number(order.q);
  const notionalUsd = priceUsd * quantity;
  const occurredAtMs = Number(order.T || payload.E);
  if (
    !Number.isFinite(priceUsd) ||
    priceUsd <= 0 ||
    !priceUsdExact ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isFinite(notionalUsd) ||
    !Number.isFinite(occurredAtMs)
  ) {
    return;
  }

  const occurredAt = new Date(occurredAtMs);
  const eventKey = `${order.s}:${order.i ?? `${occurredAtMs}:${order.S}:${order.q}:${order.ap ?? order.p}`}`;
  const event = {
    id: randomUUID(),
    eventKey,
    symbol: asset.symbol,
    name: asset.name,
    rank: asset.rank,
    side: order.S === "SELL" ? "long" as const : "short" as const,
    quantity,
    priceUsd,
    priceUsdExact,
    notionalUsd,
    occurredAt,
  };

  try {
    const [created] = await db
      .insert(liquidationEventsTable)
      .values(event)
      .onConflictDoNothing()
      .returning({ id: liquidationEventsTable.id });
    if (!created) return;
    await sendLiquidationAlerts({ ...event, occurredAt });
  } catch (error) {
    logger.error(
      { err: error, symbol: asset.symbol, rank: asset.rank },
      "Failed to store Binance liquidation event",
    );
  }
}

function scheduleReconnect(): void {
  if (!monitorStarted || reconnectTimer) return;
  const delay = reconnectDelayMs;
  reconnectDelayMs = Math.min(reconnectDelayMs * 2, 120_000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectStream();
  }, delay);
}

function connectStream(): void {
  if (!monitorStarted) return;
  try {
    const currentSocket = new WebSocket(STREAM_URL);
    socket = currentSocket;
    currentSocket.addEventListener("open", () => {
      if (socket !== currentSocket) return;
      streamConnected = true;
      reconnectDelayMs = 5_000;
      logger.info("Connected to Binance Futures liquidation stream");
    });
    currentSocket.addEventListener("message", (event) => {
      if (typeof event.data === "string") void handleForceOrder(event.data);
    });
    currentSocket.addEventListener("error", () => {
      logger.warn("Binance Futures liquidation stream reported a connection error");
      currentSocket.close();
    });
    currentSocket.addEventListener("close", () => {
      if (socket === currentSocket) socket = null;
      streamConnected = false;
      logger.warn("Binance Futures liquidation stream disconnected");
      scheduleReconnect();
    });
  } catch (error) {
    logger.warn({ err: error }, "Could not connect to Binance Futures liquidation stream");
    scheduleReconnect();
  }
}

async function pruneExpiredEvents(): Promise<void> {
  const cutoff = new Date(Date.now() - EVENT_RETENTION_MS);
  await db
    .delete(liquidationEventsTable)
    .where(lt(liquidationEventsTable.occurredAt, cutoff));
}

export function getLiquidationStreamStatus(): { streamConnected: boolean } {
  return { streamConnected };
}

export function startLiquidationMonitor(): void {
  if (monitorStarted) return;
  monitorStarted = true;
  void refreshRankedAssets();
  setInterval(() => void refreshRankedAssets(), RANK_REFRESH_MS);
  void pruneExpiredEvents().catch((error) => {
    logger.warn({ err: error }, "Could not prune old Binance liquidation events");
  });
  setInterval(() => {
    void pruneExpiredEvents().catch((error) => {
      logger.warn({ err: error }, "Could not prune old Binance liquidation events");
    });
  }, 60 * 60_000);
  connectStream();
  logger.info("Binance Futures liquidation monitor started");
}

export function buildLiquidationQuery(period: string, rankLimit: number) {
  const periodMs = periodMilliseconds[period] ?? periodMilliseconds["1d"]!;
  const bounds = getRankBounds(rankLimit);
  return {
    since: new Date(Date.now() - periodMs),
    startRank: bounds.start,
    endRank: bounds.end,
  };
}
