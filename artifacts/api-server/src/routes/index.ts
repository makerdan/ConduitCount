import { Router, type IRouter } from "express";
import healthRouter from "./health";
import pipeyardRouter from "./pipeyard";
import storageRouter from "./storage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(pipeyardRouter);
router.use(storageRouter);

export default router;
