import { Router, type IRouter } from "express";
import healthRouter from "./health";
import pipeyardRouter from "./pipeyard";
import pipeyardAdminAnalyticsRouter from "./pipeyardAdminAnalytics";
import storageRouter from "./storage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(pipeyardAdminAnalyticsRouter);
router.use(pipeyardRouter);
router.use(storageRouter);

export default router;
