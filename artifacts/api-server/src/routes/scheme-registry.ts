import { Router, type IRouter } from "express";
import {
  CreateSchemeModuleValidationTestCaseBody,
  CreateSchemeModuleValidationTestCaseResponse,
  DraftSchemeModuleValidationBody,
  DraftSchemeModuleValidationResponse,
  DeleteSchemeModuleValidationTestCaseQueryParams,
  DeleteSchemeModuleValidationTestCaseResponse,
  ListSchemeModuleValidationTestCasesQueryParams,
  ListSchemeModuleValidationTestCasesResponse,
  TestSchemeModuleValidationBody,
  TestSchemeModuleValidationResponse,
  UpdateSchemeModuleValidationTestCaseBody,
  UpdateSchemeModuleValidationTestCaseParams,
  UpdateSchemeModuleValidationTestCaseResponse,
} from "@workspace/api-zod";
import {
  readSchemeRegistry,
  readSchemeAuditHistory,
  readMysqlModuleValidationTables,
  readMysqlModuleValidationTestCases,
  previewMysqlModuleValidation,
  testMysqlModuleValidation,
  saveMysqlModuleValidationTestCase,
  deleteMysqlModuleValidationTestCase,
  writeSchemeRegistry,
  type SchemeRegistrySnapshot,
} from "../lib/mysql-store";
import { moduleValidationTestUnavailableReason } from "../lib/module-validation-test-runner.ts";
import { reserveStaffAiDraft } from "../lib/mysql-staff-auth";

import {
  draftModuleValidation,
  DraftingNotConfiguredError,
} from "../lib/module-validation-draft";
import { isNcgctStaffAccount, reserveDraftRequest } from "../lib/replit-auth";
import { requireNcgctStaff } from "../middlewares/staff-auth";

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

// Existing local validation tools use origin checks as a preview/local safeguard.
function requestOrigin(req: { get(name: string): string | undefined }): string | undefined {
  return req.get("origin") ?? req.get("referer");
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

router.put("/scheme-registry", requireNcgctStaff, async (req, res): Promise<void> => {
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

router.post("/scheme-registry/module-validation-preview", requireNcgctStaff, async (req, res): Promise<void> => {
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
  const moduleId = typeof req.body?.moduleId === "string" ? req.body.moduleId : undefined;
  try {
    res.json(await previewMysqlModuleValidation(req.body.scheme, queryText, failureMessage, moduleId));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Validating the module query failed." });
  }
});

router.post("/scheme-registry/module-validation-draft", async (req, res): Promise<void> => {
  if (req.header("authorization")) {
    res.status(401).json({ error: "Bearer credentials cannot access staff-only AI drafting." });
    return;
  }
  if (process.env["DATA_STORE"] === "mysql") {
    if (!req.isAuthenticated() || req.user?.role !== "super_admin") {
      res.status(403).json({ error: "Super Admin access is required to use AI validation drafting." });
      return;
    }
  } else if (!req.isAuthenticated() || !isNcgctStaffAccount(req.user.id)) {
    res.status(403).json({ error: "This Replit account is not approved for NCGTC staff drafting." });
    return;
  }
  const staffUserId = req.user!.id;
  const parsed = DraftSchemeModuleValidationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Describe the rule in 5 to 2000 characters for a module in this scheme." });
    return;
  }
  const businessRule = parsed.data.businessRule.trim();
  if (businessRule.length < 5) {
    res.status(400).json({ error: "Describe the rule in at least five non-space characters." });
    return;
  }
  let requestReserved: boolean;
  try {
    requestReserved = process.env["DATA_STORE"] === "mysql"
      ? reserveStaffAiDraft(staffUserId)
      : await reserveDraftRequest(staffUserId);
  } catch (error) {
    req.log.error({ err: error }, "Module validation draft rate limiting is unavailable");
    res.status(503).json({ error: "AI drafting is temporarily unavailable. Try again later." });
    return;
  }
  if (!requestReserved) {
    res.status(429).json({ error: "Too many drafting requests. Wait a minute and try again." });
    return;
  }
  try {
    const draft = await draftModuleValidation(parsed.data.scheme, parsed.data.moduleId, businessRule);
    res.json(DraftSchemeModuleValidationResponse.parse(draft));
  } catch (error) {
    req.log.warn({ err: error }, "Module validation drafting failed");
    res.status(error instanceof DraftingNotConfiguredError ? 503 : 400)
      .json({ error: error instanceof Error ? error.message : "Drafting the validation failed." });
  }
});

router.post("/scheme-registry/module-validation-test", requireNcgctStaff, async (req, res): Promise<void> => {
  const unavailableReason = moduleValidationTestUnavailableReason(process.env["DATA_STORE"], requestOrigin(req));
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

router.get("/scheme-registry/module-validation-test-cases", requireNcgctStaff, async (req, res): Promise<void> => {
  const unavailableReason = moduleValidationTestUnavailableReason(process.env["DATA_STORE"], requestOrigin(req));
  if (unavailableReason) {
    res.status(unavailableReason.includes("local MySQL mode") ? 404 : 403).json({ error: unavailableReason });
    return;
  }
  const parsedQuery = ListSchemeModuleValidationTestCasesQueryParams.safeParse(req.query);
  if (!parsedQuery.success) {
    res.status(400).json({ error: parsedQuery.error.message });
    return;
  }
  try {
    const result = ListSchemeModuleValidationTestCasesResponse.parse({
      cases: await readMysqlModuleValidationTestCases(
        parsedQuery.data.schemeCode.trim().toUpperCase(),
        parsedQuery.data.moduleId.trim(),
        parsedQuery.data.ruleId.trim(),
      ),
    });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Loading saved test cases failed." });
  }
});

router.post("/scheme-registry/module-validation-test-cases", requireNcgctStaff, async (req, res): Promise<void> => {
  const unavailableReason = moduleValidationTestUnavailableReason(process.env["DATA_STORE"], requestOrigin(req));
  if (unavailableReason) {
    res.status(unavailableReason.includes("local MySQL mode") ? 404 : 403).json({ error: unavailableReason });
    return;
  }
  const parsedBody = CreateSchemeModuleValidationTestCaseBody.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: parsedBody.error.message });
    return;
  }
  try {
    const response = CreateSchemeModuleValidationTestCaseResponse.parse({
      case: await saveMysqlModuleValidationTestCase(parsedBody.data),
    });
    res.status(201).json(response);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Saving the test case failed." });
  }
});

router.put("/scheme-registry/module-validation-test-cases/:caseId", requireNcgctStaff, async (req, res): Promise<void> => {
  const unavailableReason = moduleValidationTestUnavailableReason(process.env["DATA_STORE"], requestOrigin(req));
  if (unavailableReason) {
    res.status(unavailableReason.includes("local MySQL mode") ? 404 : 403).json({ error: unavailableReason });
    return;
  }
  const parsedParams = UpdateSchemeModuleValidationTestCaseParams.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({ error: parsedParams.error.message });
    return;
  }
  const parsedBody = UpdateSchemeModuleValidationTestCaseBody.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: parsedBody.error.message });
    return;
  }
  try {
    const response = UpdateSchemeModuleValidationTestCaseResponse.parse({
      case: await saveMysqlModuleValidationTestCase({
        id: parsedParams.data.caseId,
        ...parsedBody.data,
      }),
    });
    res.json(response);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Updating the test case failed." });
  }
});

router.delete("/scheme-registry/module-validation-test-cases", requireNcgctStaff, async (req, res): Promise<void> => {
  const unavailableReason = moduleValidationTestUnavailableReason(process.env["DATA_STORE"], requestOrigin(req));
  if (unavailableReason) {
    res.status(unavailableReason.includes("local MySQL mode") ? 404 : 403).json({ error: unavailableReason });
    return;
  }
  const parsedQuery = DeleteSchemeModuleValidationTestCaseQueryParams.safeParse(req.query);
  if (!parsedQuery.success) {
    res.status(400).json({ error: parsedQuery.error.message });
    return;
  }
  try {
    const { caseId, schemeCode, moduleId, ruleId } = parsedQuery.data;
    const deleted = await deleteMysqlModuleValidationTestCase(caseId, schemeCode, moduleId, ruleId);
    if (!deleted) {
      res.status(404).json({ error: "This saved test case no longer exists for the selected rule." });
      return;
    }
    res.json(DeleteSchemeModuleValidationTestCaseResponse.parse({ deleted: true }));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Deleting the test case failed." });
  }
});

router.get("/scheme-registry/module-validation-tables", requireNcgctStaff, async (_req, res): Promise<void> => {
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
