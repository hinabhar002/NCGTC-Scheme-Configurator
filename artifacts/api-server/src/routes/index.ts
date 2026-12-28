import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import staffAuthRouter from "./staff-auth";
import apiSandboxRouter from "./api-sandbox";
import schemesRouter from "./schemes";
import reportSchedulesRouter from "./report-schedules";
import ncgtcReferenceRouter from "./ncgtc-reference";
import submissionsRouter from "./submissions";
import mliCredentialsRouter from "./mli-credentials";
import helpdeskRouter from "./helpdesk";
import schemeRegistryRouter from "./scheme-registry";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(staffAuthRouter);
router.use(schemeRegistryRouter);
router.use(apiSandboxRouter);
router.use(schemesRouter);
router.use(reportSchedulesRouter);
router.use(ncgtcReferenceRouter);
router.use(submissionsRouter);
router.use(mliCredentialsRouter);
router.use(helpdeskRouter);

export default router;
