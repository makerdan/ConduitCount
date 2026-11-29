import { Router, type IRouter } from "express";
import healthRouter from "./health";
import pipeyardRouter from "./pipeyard";
import pipeyardAdminAnalyticsRouter from "./pipeyardAdminAnalytics";
import storageRouter from "./storage";
import { accountStatusRouter, accountModerationRouter } from "./accountLifecycle";
import { createAccountAccess } from "../middlewares/accountAccess";

const router: IRouter = Router();

router.use(healthRouter);
router.use(accountStatusRouter);
router.use(createAccountAccess());
router.use(accountModerationRouter);
router.use(pipeyardAdminAnalyticsRouter);
router.use(pipeyardRouter);
router.use(storageRouter);

export default router;
