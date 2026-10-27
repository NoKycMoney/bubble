import { db, alertSettingsTable, telegramChatsTable } from "@workspace/db";
import { logger } from "./logger";

const token = process.env.TELEGRAM_BOT_TOKEN;
let username: string | null = null;
let pollingStarted = false;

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

export async function startTelegramPolling(): Promise<void> {
  if (!token || pollingStarted) return;
  pollingStarted = true;

  const bot = await telegramCall<TelegramBot>("getMe");
  username = bot?.username ?? null;
  logger.info({ botUsername: username }, "Telegram bot polling started");

  let offset: number | undefined;
  while (true) {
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
