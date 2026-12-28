import { count, gt, eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  db,
  telegramChatsTable,
  telegramStartCounterStateTable,
} from "@workspace/db";
import { GetUniqueIpCountResponse } from "@workspace/api-zod";

const router: IRouter = Router();

let counterResetAtPromise: Promise<Date> | undefined;

async function getCounterResetAt(): Promise<Date> {
  if (!counterResetAtPromise) {
    counterResetAtPromise = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS crypto_telegram_start_counter_state (
          id integer PRIMARY KEY,
          reset_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await db
        .insert(telegramStartCounterStateTable)
        .values({ id: 1 })
        .onConflictDoNothing();

      const [state] = await db
        .select({ resetAt: telegramStartCounterStateTable.resetAt })
        .from(telegramStartCounterStateTable)
        .where(eq(telegramStartCounterStateTable.id, 1))
        .limit(1);

      if (!state) throw new Error("Telegram Start counter state was not initialized");
      return state.resetAt;
    })().catch((error: unknown) => {
      counterResetAtPromise = undefined;
      throw error;
    });
  }

  return counterResetAtPromise;
}

async function getTelegramStartCount(): Promise<number> {
  const resetAt = await getCounterResetAt();
  const [result] = await db
    .select({ value: count() })
    .from(telegramChatsTable)
    .where(gt(telegramChatsTable.connectedAt, resetAt));
  return Number(result?.value ?? 0);
}

router.get("/visitors/count", async (_req, res): Promise<void> => {
  const uniqueIpCount = await getTelegramStartCount();
  res.json(GetUniqueIpCountResponse.parse({ uniqueIpCount }));
});

router.post("/visitors/track", async (_req, res): Promise<void> => {
  const uniqueIpCount = await getTelegramStartCount();
  res.json(GetUniqueIpCountResponse.parse({ uniqueIpCount }));
});

export default router;
