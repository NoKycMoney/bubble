import { db, pool, alertSettingsTable, telegramChatsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";
import { isTelegramUserBlocked } from "./telegram-blocklist";

const token = process.env.TELEGRAM_BOT_TOKEN;
let username: string | null = null;
let pollingStarted = false;
const TELEGRAM_POLLING_LOCK_NAMESPACE = 0x43525950;
const TELEGRAM_POLLING_LOCK_ID = 1;
type TelegramLanguage = "en" | "ru";

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    text?: string;
    chat: { id: number };
    from?: { id: number; username?: string; language_code?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    from: { id: number };
    message?: { chat: { id: number } };
  };
}

interface TelegramBot {
  username?: string;
}

interface TelegramWebhookInfo {
  url: string;
  pending_update_count: number;
}

const TELEGRAM_COMMANDS = [
  { command: "start", description: "Open the bot and Mini App" },
  { command: "signals", description: "Open price-signal settings" },
  { command: "liquidations", description: "Open liquidation settings" },
  { command: "start_alerts", description: "Enable alert delivery" },
  { command: "stop_alerts", description: "Pause alert delivery" },
  { command: "language", description: "Change language" },
];

export function getTelegramUsername(): string | null {
  return username;
}

export function getMiniAppUrl(): string | null {
  const configuredUrl = process.env.TELEGRAM_MINI_APP_URL;
  const configuredDomain =
    process.env.NODE_ENV === "production"
      ? undefined
      : process.env.REPLIT_DEV_DOMAIN?.trim() ||
        process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
  const rawUrl =
    configuredUrl ??
    (configuredDomain
      ? configuredDomain.startsWith("http")
        ? configuredDomain
        : `https://${configuredDomain}`
      : null);

  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function botApiUrl(method: string): string | null {
  return token ? `https://api.telegram.org/bot${token}/${method}` : null;
}

async function telegramCall<T>(
  method: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T | null> {
  const url = botApiUrl(method);
  if (!url) return null;

  try {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ?? AbortSignal.timeout(15_000),
    });
    const result = (await response.json()) as TelegramResponse<T>;
    if (!response.ok || !result.ok || result.result === undefined) {
      logger.warn(
        { method, status: response.status, description: result.description },
        "Telegram Bot API request failed",
      );
      return null;
    }
    return result.result;
  } catch (error) {
    logger.warn(
      {
        method,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Telegram Bot API request failed",
    );
    return null;
  }
}

export async function sendTelegramText(
  chatId: string,
  text: string,
): Promise<boolean> {
  const result = await telegramCall<{ message_id: number }>("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
  });
  return Boolean(result);
}

export async function sendTelegramPhoto(
  chatId: string,
  photo: Buffer,
): Promise<boolean> {
  const url = botApiUrl("sendPhoto");
  if (!url) return false;

  try {
    const form = new FormData();
    form.set("chat_id", chatId);
    form.set(
      "photo",
      new Blob([Uint8Array.from(photo)], { type: "image/png" }),
      "price-signal.png",
    );
    const response = await fetch(url, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const result = (await response.json()) as TelegramResponse<{ message_id: number }>;
    if (!response.ok || !result.ok || result.result === undefined) {
      logger.warn(
        { method: "sendPhoto", status: response.status, description: result.description },
        "Telegram Bot API request failed",
      );
      return false;
    }
    return true;
  } catch (error) {
    logger.warn(
      {
        method: "sendPhoto",
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Telegram Bot API request failed",
    );
    return false;
  }
}

const BOT_LABELS: Record<
  TelegramLanguage,
  { start: string; stop: string; language: string; signals: string; liquidations: string }
> = {
  en: {
    start: "▶️ Start",
    stop: "⏹ Stop",
    language: "🌐 Language",
    signals: "📈 Signals",
    liquidations: "💥 Liquidations",
  },
  ru: {
    start: "▶️ Старт",
    stop: "⏹ Стоп",
    language: "🌐 Язык",
    signals: "📈 Сигналы",
    liquidations: "💥 Ликвидации",
  },
};

const WELCOME_MESSAGE = [
  "<b>CRYPTOBUBBL — YOUR BINANCE MARKET RADAR</b>",
  "",
  "Stay on top of the market with personal, real-time alerts.",
  "",
  "📊 <b>Price signals</b> — follow strong moves across ranked USDT-M Futures assets, with your own timeframe, percentage range, and growth or fall filters.",
  "",
  "💥 <b>Liquidation alerts</b> — track events from $2,000 by default, set separate ranges for All, Large, and Small, and choose which types are sent to Telegram.",
  "",
  "🫧 <b>Bubble market map</b> — spot the strongest movers at a glance.",
  "",
  "Your rules are saved to your Telegram account. Tap <b>Start</b> to enable delivery, or choose <b>Signals</b> or <b>Liquidations</b> to open their settings.",
].join("\n");

function normalizeBotLanguage(value?: string | null): TelegramLanguage {
  return value?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

function botReplyKeyboard(language: TelegramLanguage, deliveryEnabled: boolean) {
  const labels = BOT_LABELS[language];
  return {
    keyboard: [
      [deliveryEnabled ? labels.stop : labels.start, labels.language],
      [labels.signals, labels.liquidations],
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: language === "ru" ? "Выберите действие" : "Choose an action",
  };
}

function miniAppLaunchUrl(tab: "signals" | "liquidations", language: TelegramLanguage): string | null {
  const appUrl = getMiniAppUrl();
  if (!appUrl) return null;
  const url = new URL(appUrl);
  url.searchParams.set("tab", tab);
  url.searchParams.set("lang", language);
  return url.toString();
}

async function sendBotMenuMessage(
  chatId: string,
  text: string,
  language: TelegramLanguage,
  deliveryEnabled: boolean,
  parseMode?: "HTML",
): Promise<void> {
  await telegramCall("sendMessage", {
    chat_id: chatId,
    text,
    ...(parseMode ? { parse_mode: parseMode } : {}),
    disable_web_page_preview: true,
    reply_markup: botReplyKeyboard(language, deliveryEnabled),
  });
}

async function telegramDeliveryEnabled(userId: string): Promise<boolean> {
  const [settings] = await db
    .select({ enabled: alertSettingsTable.telegramAlertsEnabled })
    .from(alertSettingsTable)
    .where(eq(alertSettingsTable.telegramUserId, userId))
    .limit(1);
  return Boolean(settings?.enabled);
}

async function sendMiniAppSection(
  chatId: string,
  tab: "signals" | "liquidations",
  language: TelegramLanguage,
): Promise<void> {
  const appUrl = miniAppLaunchUrl(tab, language);
  if (!appUrl) {
    await sendTelegramText(
      chatId,
      language === "ru"
        ? "Ссылка на мини-приложение пока не настроена."
        : "The Mini App link is not configured yet.",
    );
    return;
  }

  const isSignals = tab === "signals";
  await telegramCall("sendMessage", {
    chat_id: chatId,
    text: language === "ru"
      ? isSignals
        ? "Настройте фильтры сигналов цены и направление отправки."
        : "Настройте период, диапазон активов и пороги ликвидаций."
      : isSignals
        ? "Set your price-signal filters, timeframes, and Telegram delivery direction."
        : "Choose liquidation periods, tracked assets, and an optional manual small-event range.",
    reply_markup: {
      inline_keyboard: [[{
        text: language === "ru"
          ? isSignals ? "Открыть сигналы" : "Открыть ликвидации"
          : isSignals ? "Open signals" : "Open liquidations",
        web_app: { url: appUrl },
      }]],
    },
    disable_web_page_preview: true,
  });
}

async function sendMiniAppLaunchOptions(
  chatId: string,
  language: TelegramLanguage,
): Promise<void> {
  const signalsUrl = miniAppLaunchUrl("signals", language);
  const liquidationsUrl = miniAppLaunchUrl("liquidations", language);
  if (!signalsUrl || !liquidationsUrl) {
    await sendTelegramText(
      chatId,
      language === "ru"
        ? "Ссылка на мини-приложение пока не настроена."
        : "The Mini App link is not configured yet.",
    );
    return;
  }

  const menuButton = await telegramCall<boolean>("setChatMenuButton", {
    chat_id: chatId,
    menu_button: {
      type: "web_app",
      text: language === "ru" ? "Открыть" : "Open",
      web_app: { url: signalsUrl },
    },
  });
  if (!menuButton) {
    logger.warn({ chatId }, "Failed to configure Telegram Mini App menu button");
  }

  await telegramCall("sendMessage", {
    chat_id: chatId,
    text: language === "ru"
      ? "Откройте мини-приложение:"
      : "Open the Mini App:",
    reply_markup: {
      inline_keyboard: [
        [{
          text: language === "ru" ? "📈 Сигналы" : "📈 Signals",
          web_app: { url: signalsUrl },
        }],
        [{
          text: language === "ru" ? "💥 Ликвидации" : "💥 Liquidations",
          web_app: { url: liquidationsUrl },
        }],
      ],
    },
    disable_web_page_preview: true,
  });
}

async function answerBotCallback(
  callbackQueryId: string,
  text: string,
): Promise<void> {
  await telegramCall("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text,
  });
}

async function handleLanguageCallback(update: NonNullable<TelegramUpdate["callback_query"]>): Promise<void> {
  const match = update.data?.match(/^set-language:(en|ru)$/);
  const language = match?.[1] as TelegramLanguage | undefined;
  if (!language) {
    await answerBotCallback(update.id, "Choose English or Russian.");
    return;
  }

  const userId = String(update.from.id);
  if (isTelegramUserBlocked(userId)) {
    await answerBotCallback(update.id, "Доступ к приложению закрыт.");
    return;
  }

  await db
    .update(telegramChatsTable)
    .set({ language })
    .where(eq(telegramChatsTable.telegramUserId, userId));

  const chatId = update.message?.chat.id;
  await answerBotCallback(
    update.id,
    language === "ru" ? "Язык изменён на русский." : "Language set to English.",
  );
  if (chatId !== undefined) {
    const deliveryEnabled = await telegramDeliveryEnabled(userId);
    await sendBotMenuMessage(
      String(chatId),
      language === "ru" ? "Язык меню обновлён." : "Your bot language has been updated.",
      language,
      deliveryEnabled,
    );
  }
}

async function handleBotMessage(message: NonNullable<TelegramUpdate["message"]>): Promise<void> {
  const text = message.text?.trim();
  const telegramUserId = message.from?.id;
  if (!text || telegramUserId === undefined) return;

  const userId = String(telegramUserId);
  const chatId = String(message.chat.id);
  if (isTelegramUserBlocked(userId)) {
    await sendTelegramText(chatId, "Доступ к приложению закрыт.");
    return;
  }

  const startsBot = /^\/start(?:@\w+)?(?:\s|$)/i.test(text);

  if (startsBot) {
    const [existingChat] = await db
      .select({ language: telegramChatsTable.language })
      .from(telegramChatsTable)
      .where(eq(telegramChatsTable.telegramUserId, userId))
      .limit(1);
    const language = existingChat
      ? normalizeBotLanguage(existingChat.language)
      : normalizeBotLanguage(message.from?.language_code);

    await db
      .insert(telegramChatsTable)
      .values({
        telegramUserId: userId,
        chatId,
        username: message.from?.username ?? null,
        language,
      })
      .onConflictDoUpdate({
        target: telegramChatsTable.telegramUserId,
        set: {
          chatId,
          username: message.from?.username ?? null,
          connectedAt: new Date(),
        },
      });
    await db
      .insert(alertSettingsTable)
      .values({ telegramUserId: userId })
      .onConflictDoNothing();

    await sendBotMenuMessage(
      chatId,
      WELCOME_MESSAGE,
      language,
      await telegramDeliveryEnabled(userId),
      "HTML",
    );
    await sendMiniAppLaunchOptions(chatId, language);
    return;
  }

  const [chat] = await db
    .select({ language: telegramChatsTable.language })
    .from(telegramChatsTable)
    .where(eq(telegramChatsTable.telegramUserId, userId))
    .limit(1);
  if (!chat) {
    await sendTelegramText(chatId, "Send /start to connect your Telegram account first.");
    return;
  }

  const language = normalizeBotLanguage(chat.language);
  const labels = BOT_LABELS[language];
  const deliveryEnabled = await telegramDeliveryEnabled(userId);
  const labelSets = Object.values(BOT_LABELS);

  if (text === labels.start || text === "/start_alerts") {
    await db
      .insert(alertSettingsTable)
      .values({ telegramUserId: userId, telegramAlertsEnabled: true })
      .onConflictDoUpdate({
        target: alertSettingsTable.telegramUserId,
        set: { telegramAlertsEnabled: true, updatedAt: new Date() },
      });
    await sendBotMenuMessage(
      chatId,
      language === "ru"
        ? "✅ Отправка сигналов в Telegram включена. Используются ваши сохранённые настройки."
        : "✅ Telegram alert delivery is on. Your saved rules are now active.",
      language,
      true,
    );
    return;
  }

  if (text === labels.stop || text === "/stop_alerts") {
    await db
      .insert(alertSettingsTable)
      .values({ telegramUserId: userId, telegramAlertsEnabled: false })
      .onConflictDoUpdate({
        target: alertSettingsTable.telegramUserId,
        set: { telegramAlertsEnabled: false, updatedAt: new Date() },
      });
    await sendBotMenuMessage(
      chatId,
      language === "ru"
        ? "⏸ Отправка сигналов остановлена. Настройки сохранены."
        : "⏸ Telegram alert delivery is paused. Your saved rules are unchanged.",
      language,
      false,
    );
    return;
  }

  if (
    text === labels.language ||
    text === "/language" ||
    text === "/lang" ||
    labelSets.some((set) => text === set.language)
  ) {
    await telegramCall("sendMessage", {
      chat_id: chatId,
      text: "Choose your language / Выберите язык:",
      reply_markup: {
        inline_keyboard: [[
          { text: "English", callback_data: "set-language:en" },
          { text: "Русский", callback_data: "set-language:ru" },
        ]],
      },
    });
    return;
  }

  if (
    text === labels.signals ||
    text === "/signals" ||
    labelSets.some((set) => text === set.signals)
  ) {
    await sendMiniAppSection(chatId, "signals", language);
    return;
  }

  if (
    text === labels.liquidations ||
    text === "/liquidations" ||
    labelSets.some((set) => text === set.liquidations)
  ) {
    await sendMiniAppSection(chatId, "liquidations", language);
  }
}

async function acquireTelegramPollingLock() {
  while (true) {
    try {
      const client = await pool.connect();
      try {
        const result = await client.query<{ locked: boolean }>(
          "SELECT pg_try_advisory_lock($1, $2) AS locked",
          [TELEGRAM_POLLING_LOCK_NAMESPACE, TELEGRAM_POLLING_LOCK_ID],
        );
        if (result.rows[0]?.locked) return client;

        client.release();
        logger.info("Telegram updates are already being polled by another API instance");
      } catch (error) {
        client.release(error instanceof Error ? error : new Error("Polling lock failed"));
        logger.warn({ err: error }, "Failed to acquire Telegram polling lock");
      }
    } catch (error) {
      logger.warn({ err: error }, "Could not connect for Telegram polling lock");
    }

    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
}

async function pollTelegramUpdates(
  lockClient: Awaited<ReturnType<typeof acquireTelegramPollingLock>>,
): Promise<void> {
  let offset: number | undefined;
  while (true) {
    try {
      await lockClient.query("SELECT 1");
    } catch (error) {
      throw new Error("Telegram polling lock connection was lost", { cause: error });
    }

    const updates = await telegramCall<TelegramUpdate[]>(
      "getUpdates",
      {
        timeout: 25,
        allowed_updates: ["message", "callback_query"],
        ...(offset === undefined ? {} : { offset }),
      },
      AbortSignal.timeout(35_000),
    );

    if (updates === null) {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      continue;
    }

    for (const update of updates) {
      offset = update.update_id + 1;
      try {
        if (update.callback_query) {
          await handleLanguageCallback(update.callback_query);
          continue;
        }
        if (update.message) await handleBotMessage(update.message);
      } catch (error) {
        logger.warn(
          { err: error, updateId: update.update_id },
          "Failed to process Telegram bot update",
        );
      }
    }
  }
}

export async function startTelegramPolling(): Promise<void> {
  if (!token || pollingStarted) return;
  pollingStarted = true;

  let bot: TelegramBot | null = null;
  let retryDelayMs = 2_000;
  while (!bot) {
    bot = await telegramCall<TelegramBot>("getMe");
    if (bot) break;
    logger.warn(
      { retryDelayMs },
      "Telegram bot authentication failed; retrying before polling",
    );
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    retryDelayMs = Math.min(retryDelayMs * 2, 60_000);
  }
  if (!bot) {
    logger.error("Telegram bot authentication failed; polling was not started");
    return;
  }
  username = bot?.username ?? null;
  const commands = await telegramCall<boolean>("setMyCommands", {
    commands: TELEGRAM_COMMANDS,
  });
  if (!commands) {
    logger.warn({ botUsername: username }, "Failed to register Telegram bot commands");
  }
  if (process.env.NODE_ENV !== "production") {
    logger.info(
      { botUsername: username, nodeEnv: process.env.NODE_ENV },
      "Skipping Telegram Mini App menu update outside production",
    );
  } else {
    const signalsUrl = miniAppLaunchUrl("signals", "en");
    if (!signalsUrl) {
      logger.error("Telegram Mini App URL is not configured; menu button was not updated");
      return;
    }
    const defaultMenuButton = await telegramCall<boolean>("setChatMenuButton", {
      menu_button: {
        type: "web_app",
        text: "Open",
        web_app: { url: signalsUrl },
      },
    });
    if (!defaultMenuButton) {
      logger.warn({ botUsername: username }, "Failed to update default Telegram Mini App menu button");
    } else {
      logger.info({ botUsername: username }, "Updated default Telegram Mini App menu button");
    }
  }
  const webhook = await telegramCall<TelegramWebhookInfo>("getWebhookInfo");
  if (webhook?.url) {
    logger.error(
      { pendingUpdateCount: webhook.pending_update_count },
      "Telegram webhook is configured; long polling cannot receive /start updates",
    );
    return;
  }
  if (process.env.NODE_ENV !== "production") {
    logger.info(
      { botUsername: username, nodeEnv: process.env.NODE_ENV },
      "Telegram update polling is disabled outside production",
    );
    return;
  }

  while (true) {
    const lockClient = await acquireTelegramPollingLock();
    logger.info({ botUsername: username }, "Telegram bot polling started");
    let failure: Error | undefined;
    try {
      await pollTelegramUpdates(lockClient);
    } catch (error) {
      failure = error instanceof Error ? error : new Error("Telegram polling stopped");
      logger.warn({ err: error }, "Telegram polling stopped; releasing polling lock");
    } finally {
      if (!failure) {
        try {
          await lockClient.query(
            "SELECT pg_advisory_unlock($1, $2)",
            [TELEGRAM_POLLING_LOCK_NAMESPACE, TELEGRAM_POLLING_LOCK_ID],
          );
        } catch (error) {
          failure = error instanceof Error ? error : new Error("Polling unlock failed");
        }
      }
      lockClient.release(failure);
    }

    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
}
