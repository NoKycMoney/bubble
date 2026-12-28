import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getTelegramIdentity } from "./lib/telegram-auth";
import { isTelegramUserBlocked } from "./lib/telegram-blocklist";

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use("/api", (req, res, next) => {
  const authorization = req.get("authorization");
  if (!authorization) {
    next();
    return;
  }

  if (!/^Bearer\s+\S+/i.test(authorization)) {
    res.status(401).json({ error: "Данные Telegram не прошли проверку." });
    return;
  }

  const identity = getTelegramIdentity(req, res);
  if (!identity) return;

  if (identity.profile && isTelegramUserBlocked(identity.userId)) {
    req.log.warn({ path: req.path }, "Blocked Telegram user attempted API access");
    res.status(403).json({
      code: "TELEGRAM_USER_BLOCKED",
      error: "Доступ к приложению закрыт.",
    });
    return;
  }

  next();
});
app.use("/api", router);

export default app;
