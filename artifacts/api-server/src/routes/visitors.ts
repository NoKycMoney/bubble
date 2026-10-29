import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { count } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { db, uniqueVisitorIpsTable } from "@workspace/db";
import { GetUniqueIpCountResponse } from "@workspace/api-zod";

const router: IRouter = Router();

async function getUniqueIpCount(): Promise<number> {
  const [result] = await db
    .select({ value: count() })
    .from(uniqueVisitorIpsTable);
  return Number(result?.value ?? 0);
}

router.get("/visitors/count", async (_req, res): Promise<void> => {
  const uniqueIpCount = await getUniqueIpCount();
  res.json(GetUniqueIpCountResponse.parse({ uniqueIpCount }));
});

router.post("/visitors/track", async (req, res): Promise<void> => {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    req.log.error("SESSION_SECRET is required for the privacy-preserving visitor counter");
    res.status(503).json({ error: "Счётчик посетителей пока недоступен." });
    return;
  }

  const forwardedIp = req.ip?.trim().toLowerCase();
  const normalizedIp = forwardedIp?.replace(/^::ffff:/, "");
  if (!normalizedIp || !isIP(normalizedIp)) {
    req.log.warn("Could not determine a valid client IP for the visitor counter");
    res.status(503).json({ error: "Не удалось определить IP посетителя." });
    return;
  }

  const ipHash = createHmac("sha256", secret).update(normalizedIp).digest("hex");
  await db
    .insert(uniqueVisitorIpsTable)
    .values({ ipHash })
    .onConflictDoNothing({ target: uniqueVisitorIpsTable.ipHash });

  const uniqueIpCount = await getUniqueIpCount();
  res.json(GetUniqueIpCountResponse.parse({ uniqueIpCount }));
});

export default router;
