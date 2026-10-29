import { db, pool, alertSettingsTable, telegramChatsTable } from "@workspace/db";
import { logger } from "./logger";

const token = process.env.TELEGRAM_BOT_TOKEN;
let username: string | null = null;
let pollingStarted = false;
const TELEGRAM_POLLING_LOCK_NAMESPACE = 0x43525950;
const TELEGRAM_POLLING_LOCK_ID = 1;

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
    from?: { id: number; username?: string };
  };
}

interface TelegramBot {
  username?: string;
}

export function getTelegramUsername(): string | null {
  return username;
}

export function getMiniAppUrl(): string | null {
  const configuredUrl = process.env.TELEGRAM_MINI_APP_URL;
  const configuredDomain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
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
        allowed_updates: ["message"],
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
      const message = update.message;
      const telegramUserId = message?.from?.id;
      const chatId = message?.chat.id;
      if (
        !message?.text?.trim().startsWith("/start") ||
        telegramUserId === undefined ||
        chatId === undefined
      ) {
        continue;
      }

      const userId = String(telegramUserId);
      await db
        .insert(telegramChatsTable)
        .values({
          telegramUserId: userId,
          chatId: String(chatId),
          username: message.from?.username ?? null,
        })
        .onConflictDoUpdate({
          target: telegramChatsTable.telegramUserId,
          set: {
            chatId: String(chatId),
            username: message.from?.username ?? null,
            connectedAt: new Date(),
          },
        });
      await db
        .insert(alertSettingsTable)
        .values({ telegramUserId: userId })
        .onConflictDoNothing();

      const appUrl = getMiniAppUrl();
      if (appUrl) {
        await telegramCall("sendMessage", {
          chat_id: String(chatId),
          text: "Crypto Alerts подключён. Настройте диапазон рынка и параметры отчётов в мини-приложении.",
          reply_markup: {
            inline_keyboard: [
              [{ text: "Открыть мини-приложение", web_app: { url: appUrl } }],
            ],
          },
          disable_web_page_preview: true,
        });
      } else {
        await sendTelegramText(
          String(chatId),
          "Бот подключён. Адрес мини-приложения пока не настроен.",
        );
      }
    }
  }
}

export async function startTelegramPolling(): Promise<void> {
  if (!token || pollingStarted) return;
  pollingStarted = true;

  const bot = await telegramCall<TelegramBot>("getMe");
  username = bot?.username ?? null;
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
