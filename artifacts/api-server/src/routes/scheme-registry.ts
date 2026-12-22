import { Router, type IRouter } from "express";
import {
  readSchemeRegistry,
  writeSchemeRegistry,
  type SchemeRegistrySnapshot,
} from "../lib/mysql-store";

const router: IRouter = Router();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseSnapshot(value: unknown): SchemeRegistrySnapshot | null {
  if (!isRecord(value) || !Array.isArray(value["schemes"]) || !Array.isArray(value["mlis"])) return null;
  if (!value["schemes"].every(isRecord) || !value["mlis"].every(isRecord)) return null;
  return {
    schemes: value["schemes"] as Array<Record<string, unknown>>,
    mlis: value["mlis"] as Array<Record<string, unknown>>,
  };
}

router.get("/scheme-registry", async (_req, res): Promise<void> => {
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(404).json({ error: "The persistent scheme registry is available in local MySQL mode only." });
    return;
  }
  try {
    res.json(await readSchemeRegistry());
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Reading the scheme registry failed." });
  }
});

router.put("/scheme-registry", async (req, res): Promise<void> => {
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(404).json({ error: "The persistent scheme registry is available in local MySQL mode only." });
    return;
  }
  const snapshot = parseSnapshot(req.body);
  if (!snapshot) {
    res.status(400).json({ error: "schemes and mlis must be arrays of objects." });
    return;
  }
  try {
    await writeSchemeRegistry(snapshot);
    res.json({ saved: true });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Saving the scheme registry failed." });
  }
});

export default router;
