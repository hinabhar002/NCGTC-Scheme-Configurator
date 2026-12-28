import { Router, type IRouter } from "express";
import { requireNcgctStaff } from "../middlewares/staff-auth";
import {
  listMliApiCredentials,
  revokeMliApiCredentials,
  rotateMliApiCredentials,
} from "../lib/mli-credentials";

const router: IRouter = Router();

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

router.get("/mli-credentials", requireNcgctStaff, async (req, res): Promise<void> => {
  try {
    res.json(await listMliApiCredentials());
  } catch (error) {
    req.log.error({ err: error }, "Unable to read MLI API credentials");
    res.status(500).json({ error: "Unable to read MLI API credentials" });
  }
});

router.post("/mli-credentials/:mliId/rotate", requireNcgctStaff, async (req, res): Promise<void> => {
  try {
    res.status(201).json(await rotateMliApiCredentials(param(req.params.mliId)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to rotate MLI API credentials");
    res.status(400).json({ error: error instanceof Error ? error.message : "Unable to rotate MLI API credentials" });
  }
});

router.post("/mli-credentials/:mliId/revoke", requireNcgctStaff, async (req, res): Promise<void> => {
  try {
    const credential = await revokeMliApiCredentials(param(req.params.mliId));
    if (!credential) {
      res.status(404).json({ error: "MLI API credentials not found" });
      return;
    }
    res.json(credential);
  } catch (error) {
    req.log.error({ err: error }, "Unable to revoke MLI API credentials");
    res.status(400).json({ error: error instanceof Error ? error.message : "Unable to revoke MLI API credentials" });
  }
});

export default router;