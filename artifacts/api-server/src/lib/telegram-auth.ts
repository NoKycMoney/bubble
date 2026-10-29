import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";

interface TelegramWebAppUser {
  id: number;
  first_name?: unknown;
  last_name?: unknown;
  username?: unknown;
  photo_url?: unknown;
}

export interface TelegramUserProfile {
  firstName: string;
  lastName: string | null;
  username: string | null;
  photoUrl: string | null;
}

export interface TelegramIdentity {
  userId: string;
  profile: TelegramUserProfile | null;
}

export function getTelegramIdentity(
  req: Request,
  res: Response,
): TelegramIdentity | null {
  const authorization = req.get("authorization");
  const initData = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!initData) {
    if (process.env.NODE_ENV !== "production") {
      return { userId: "demo", profile: null };
    }
    res.status(401).json({ error: "Откройте приложение через Telegram." });
    return null;
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    res.status(503).json({ error: "Telegram-бот ещё не настроен." });
    return null;
  }

  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get("hash");
    const authDate = Number(params.get("auth_date"));
    const userValue = params.get("user");

    if (
      !receivedHash ||
      !/^[a-f0-9]{64}$/i.test(receivedHash) ||
      !Number.isFinite(authDate) ||
      !userValue
    ) {
      res.status(401).json({ error: "Данные Telegram не прошли проверку." });
      return null;
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (authDate > nowSeconds + 30 || nowSeconds - authDate > 86_400) {
      res.status(401).json({ error: "Срок действия данных Telegram истёк." });
      return null;
    }

    const dataCheckString = [...params.entries()]
      .filter(([key]) => key !== "hash")
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");
    const secretKey = createHmac("sha256", "WebAppData")
      .update(botToken)
      .digest();
    const expectedHash = createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest();
    const providedHash = Buffer.from(receivedHash, "hex");

    if (
      expectedHash.length !== providedHash.length ||
      !timingSafeEqual(expectedHash, providedHash)
    ) {
      res.status(401).json({ error: "Данные Telegram не прошли проверку." });
      return null;
    }

    const user = JSON.parse(userValue) as TelegramWebAppUser;
    if (
      !Number.isSafeInteger(user.id) ||
      user.id <= 0 ||
      typeof user.first_name !== "string" ||
      !user.first_name.trim()
    ) {
      res.status(401).json({ error: "Не удалось определить пользователя Telegram." });
      return null;
    }

    const profile: TelegramUserProfile = {
      firstName: user.first_name.trim(),
      lastName:
        typeof user.last_name === "string" && user.last_name.trim()
          ? user.last_name.trim()
          : null,
      username:
        typeof user.username === "string" && user.username.trim()
          ? user.username.trim()
          : null,
      photoUrl:
        typeof user.photo_url === "string" &&
        user.photo_url.startsWith("https://")
          ? user.photo_url
          : null,
    };
    return { userId: String(user.id), profile };
  } catch {
    res.status(401).json({ error: "Не удалось проверить данные Telegram." });
    return null;
  }
}

export function getTelegramUserId(req: Request, res: Response): string | null {
  return getTelegramIdentity(req, res)?.userId ?? null;
}
