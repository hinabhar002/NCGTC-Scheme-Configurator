import { Router, type IRouter } from "express";
import { TestSchemeModuleValidationBody, TestSchemeModuleValidationResponse } from "@workspace/api-zod";
import {
  readSchemeRegistry,
  readSchemeAuditHistory,
  readMysqlModuleValidationTables,
  previewMysqlModuleValidation,
  testMysqlModuleValidation,
  writeSchemeRegistry,
  type SchemeRegistrySnapshot,
} from "../lib/mysql-store";
import { moduleValidationTestUnavailableReason } from "../lib/module-validation-test-runner.ts";

const router: IRouter = Router();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseSnapshot(value: unknown): SchemeRegistrySnapshot | null {
  if (!isRecord(value) || !Array.isArray(value["schemes"]) || !Array.isArray(value["mlis"])) return null;
  if (!value["schemes"].every(isRecord) || !value["mlis"].every(isRecord)) return null;
  if (value["sharedMasters"] !== undefined &&
      (!Array.isArray(value["sharedMasters"]) || !value["sharedMasters"].every(isRecord))) return null;
  return {
    schemes: value["schemes"] as Array<Record<string, unknown>>,
    mlis: value["mlis"] as Array<Record<string, unknown>>,
    ...(Array.isArray(value["sharedMasters"])
      ? { sharedMasters: value["sharedMasters"] as Array<Record<string, unknown>> }
      : {}),
  };
}

router.get("/scheme-registry", async (_req, res): Promise<void> => {
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(404).json({ error: "The persistent scheme registry is available in local MySQL mode only." });
    return;
  }
  try {
    const snapshot = await readSchemeRegistry();
    res.json(snapshot ? { ...snapshot, auditHistory: await readSchemeAuditHistory() } : { schemes: [], mlis: [], auditHistory: [] });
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
  const actor = typeof req.body?.actor === "string" ? req.body.actor.trim().slice(0, 120) : "";
  if (!actor) {
    res.status(400).json({ error: "A staff actor is required when saving scheme changes." });
    return;
  }
  try {
    await writeSchemeRegistry(snapshot, actor);
    res.json({ saved: true, auditHistory: await readSchemeAuditHistory() });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Saving the scheme registry failed." });
  }
});

router.post("/scheme-registry/module-validation-preview", async (req, res): Promise<void> => {
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(404).json({ error: "SQL validation previews are available in local MySQL mode only." });
    return;
  }
  if (!isRecord(req.body?.scheme)) {
    res.status(400).json({ error: "A scheme definition is required to preview the validation." });
    return;
  }
  const queryText = typeof req.body?.queryText === "string" ? req.body.queryText : "";
  const failureMessage = typeof req.body?.failureMessage === "string" ? req.body.failureMessage : "";
  try {
    res.json(await previewMysqlModuleValidation(req.body.scheme, queryText, failureMessage));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Validating the module query failed." });
  }
});

router.post("/scheme-registry/module-validation-test", async (req, res): Promise<void> => {
  const unavailableReason = moduleValidationTestUnavailableReason(process.env["DATA_STORE"], req.get("origin"));
  if (unavailableReason) {
    const status = unavailableReason.includes("local MySQL mode") ? 404 : 403;
    res.status(status).json({ error: unavailableReason });
    return;
  }
  const parsed = TestSchemeModuleValidationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await testMysqlModuleValidation(
      parsed.data.scheme,
      parsed.data.moduleId,
      parsed.data.rule,
      parsed.data.samplePayload,
    );
    res.json(TestSchemeModuleValidationResponse.parse(result));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Testing the module validation failed." });
  }
});

router.get("/scheme-registry/module-validation-tables", async (_req, res): Promise<void> => {
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(404).json({ error: "The validation table catalog is available in local MySQL mode only." });
    return;
  }
  try {
    res.json({ tables: await readMysqlModuleValidationTables() });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Reading MySQL validation tables failed." });
  }
});

export default router;
