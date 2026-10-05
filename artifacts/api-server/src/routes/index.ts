import { Router, type IRouter } from "express";
import healthRouter from "./health";
import apiSandboxRouter from "./api-sandbox";
import schemesRouter from "./schemes";
import reportSchedulesRouter from "./report-schedules";
import ncgtcReferenceRouter from "./ncgtc-reference";
import submissionsRouter from "./submissions";
import mliCredentialsRouter from "./mli-credentials";
import helpdeskRouter from "./helpdesk";

const router: IRouter = Router();

router.use(healthRouter);
router.use(apiSandboxRouter);
router.use(schemesRouter);
router.use(reportSchedulesRouter);
router.use(ncgtcReferenceRouter);
router.use(submissionsRouter);
router.use(mliCredentialsRouter);
router.use(helpdeskRouter);

export default router;
