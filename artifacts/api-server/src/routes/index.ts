import { Router, type IRouter } from "express";
import healthRouter from "./health";
import cryptoAlertsRouter from "./crypto-alerts";
import visitorsRouter from "./visitors";

const router: IRouter = Router();

router.use(healthRouter);
router.use(cryptoAlertsRouter);
router.use(visitorsRouter);

export default router;
