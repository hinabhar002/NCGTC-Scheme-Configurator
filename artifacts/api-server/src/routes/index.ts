import { Router, type IRouter } from "express";
import healthRouter from "./health";
import apiSandboxRouter from "./api-sandbox";
import schemesRouter from "./schemes";
import reportSchedulesRouter from "./report-schedules";
import ncgtcReferenceRouter from "./ncgtc-reference";

const router: IRouter = Router();

router.use(healthRouter);
router.use(apiSandboxRouter);
router.use(schemesRouter);
router.use(reportSchedulesRouter);
router.use(ncgtcReferenceRouter);

export default router;
