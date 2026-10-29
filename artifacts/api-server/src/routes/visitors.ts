import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { count, like } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { db, uniqueVisitorIpsTable } from "@workspace/db";
import { GetUniqueIpCountResponse } from "@workspace/api-zod";

const router: IRouter = Router();
const VISITOR_COUNTER_GENERATION = "v2";
const VISITOR_HASH_PREFIX = `${VISITOR_COUNTER_GENERATION}:`;

async function getUniqueIpCount(): Promise<number> {
  const [result] = await db
    .select({ value: count() })
    .from(uniqueVisitorIpsTable)
    .where(like(uniqueVisitorIpsTable.ipHash, `${VISITOR_HASH_PREFIX}%`));
  return Number(result?.value ?? 0);
}

function normalizeIpAddress(value: string | undefined): string | null {
  const normalized = value?.trim().toLowerCase().replace(/^::ffff:/, "");
  if (!normalized) return null;

  const ipVersion = isIP(normalized);
  if (ipVersion === 4) return normalized;
  if (ipVersion !== 6) return null;

  try {
    return new URL(`http://[${normalized}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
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

  const normalizedIp = normalizeIpAddress(req.ip);
  if (!normalizedIp) {
    req.log.warn("Could not determine a valid client IP for the visitor counter");
    res.status(503).json({ error: "Не удалось определить IP посетителя." });
    return;
  }

  const ipHash = `${VISITOR_HASH_PREFIX}${createHmac("sha256", secret).update(normalizedIp).digest("hex")}`;
  await db
    .insert(uniqueVisitorIpsTable)
    .values({ ipHash })
    .onConflictDoNothing({ target: uniqueVisitorIpsTable.ipHash });

  const uniqueIpCount = await getUniqueIpCount();
  res.json(GetUniqueIpCountResponse.parse({ uniqueIpCount }));
});

export default router;
