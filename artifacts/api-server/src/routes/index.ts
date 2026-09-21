import { Router, type IRouter } from "express";
import healthRouter from "./health";
import apiSandboxRouter from "./api-sandbox";
import schemesRouter from "./schemes";
import reportSchedulesRouter from "./report-schedules";

const router: IRouter = Router();

router.use(healthRouter);
router.use(apiSandboxRouter);
router.use(schemesRouter);
router.use(reportSchedulesRouter);

export default router;
