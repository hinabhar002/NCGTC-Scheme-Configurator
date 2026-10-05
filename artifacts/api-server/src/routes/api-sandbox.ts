import { Router, type IRouter } from "express";

const router: IRouter = Router();

type JsonRecord = Record<string, unknown>;

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function requiredBodyFields(body: JsonRecord, fields: string[]): string[] {
  return fields.filter((field) => {
    const value = body[field];
    return value === undefined || value === null || value === "";
  });
}

function rejectMissingFields(req: Parameters<Parameters<IRouter["post"]>[1]>[0], res: Parameters<Parameters<IRouter["post"]>[1]>[1], fields: string[]): boolean {
  const body = (req.body ?? {}) as JsonRecord;
  const missing = requiredBodyFields(body, fields);
  if (missing.length === 0) return false;

  req.log.warn({ missing }, "Sandbox request is missing required fields");
  res.status(400).json({
    error: "validation_error",
    message: "Complete the required fields and try again.",
    missing,
  });
  return true;
}

router.post("/sandbox/v1/schemes/:schemeCode/applications", (req, res): void => {
  if (rejectMissingFields(req, res, ["applicationId"])) return;

  const schemeCode = param(req.params.schemeCode);
  const applicationId = String((req.body as JsonRecord).applicationId);
  res.status(201).json({
    applicationId,
    schemeCode,
    guaranteeReference: `SANDBOX-${schemeCode}-001`,
    status: "submitted",
    receivedAt: new Date().toISOString(),
    sandbox: true,
  });
});

router.get("/sandbox/v1/schemes/:schemeCode/applications/:applicationId", (req, res): void => {
  res.json({
    applicationId: param(req.params.applicationId),
    schemeCode: param(req.params.schemeCode),
    guaranteeReference: "SANDBOX-GRT-001",
    status: "approved",
    coveragePercentage: 75,
    lastUpdated: new Date().toISOString(),
    sandbox: true,
  });
});

router.post("/sandbox/v1/schemes/:schemeCode/applications/:applicationId/submit", (req, res): void => {
  res.status(202).json({
    applicationId: param(req.params.applicationId),
    schemeCode: param(req.params.schemeCode),
    status: "under_review",
    submittedAt: new Date().toISOString(),
    sandbox: true,
  });
});

router.post("/sandbox/v1/schemes/:schemeCode/disbursements", (req, res): void => {
  if (rejectMissingFields(req, res, ["disbursementId", "guaranteeReference", "amount", "disbursedOn"])) return;

  const body = req.body as JsonRecord;
  res.status(201).json({
    disbursementId: String(body.disbursementId),
    guaranteeReference: String(body.guaranteeReference),
    amount: Number(body.amount),
    status: "received",
    receivedAt: new Date().toISOString(),
    sandbox: true,
  });
});

router.get("/sandbox/v1/schemes/:schemeCode/disbursements/:disbursementId", (req, res): void => {
  res.json({
    disbursementId: param(req.params.disbursementId),
    amount: 420000,
    status: "verified",
    verifiedAt: new Date().toISOString(),
    exceptions: [],
    sandbox: true,
  });
});

router.post("/sandbox/v1/schemes/:schemeCode/disbursements/:disbursementId/confirm", (req, res): void => {
  if (rejectMissingFields(req, res, ["confirmedBy"])) return;

  res.json({
    disbursementId: param(req.params.disbursementId),
    status: "verified",
    confirmedAt: new Date().toISOString(),
    sandbox: true,
  });
});

export default router;