import { Router, type IRouter } from "express";
import healthRouter from "./health";
import cryptoAlertsRouter from "./crypto-alerts";

const router: IRouter = Router();

router.use(healthRouter);
router.use(cryptoAlertsRouter);

export default router;
