import { Router, type IRouter } from "express";
import healthRouter from "./health";
import apiSandboxRouter from "./api-sandbox";

const router: IRouter = Router();

router.use(healthRouter);
router.use(apiSandboxRouter);

export default router;
