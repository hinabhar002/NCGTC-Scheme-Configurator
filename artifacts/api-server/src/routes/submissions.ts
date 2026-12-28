import { Router, type IRouter } from "express";
import {
  GetSubmissionTotalsQueryParams,
  GetSubmissionTotalsResponse,
  ListSchemeSubmissionsQueryParams,
  ListSchemeSubmissionsResponse,
} from "@workspace/api-zod";
import { schemeSubmissions, type SchemeSubmissionRecord } from "../lib/memory-store";
import {
  listMysqlSubmissionTotals,
  listMysqlSubmissions,
  saveMysqlSubmission,
  saveMysqlSubmissions,
  validateMysqlSubmissionBatch,
  commitMysqlSubmissionBatch,
  cancelMysqlSubmissionBatch,
  updateMysqlSubmissionDecision,
} from "../lib/mysql-store";
import { isCanonicalCgpanField } from "../lib/mysql-cgpan";

const router: IRouter = Router();

type SubmissionInput = Omit<SchemeSubmissionRecord, "createdAt">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseSubmission(input: unknown): { value?: SubmissionInput; error?: string } {
  if (!isRecord(input)) return { error: "record: expected an object" };
  const requiredStrings = ["id", "schemeCode", "moduleId", "channelType", "status"] as const;
  for (const key of requiredStrings) {
    if (typeof input[key] !== "string" || !(input[key] as string).trim()) {
      return { error: `${key}: expected a non-empty string` };
    }
  }
  if (input.mliId != null && typeof input.mliId !== "string") return { error: "mliId: expected a string or null" };
  if (input.sourceName != null && typeof input.sourceName !== "string") return { error: "sourceName: expected a string or null" };
  if (input.rowNumber != null && (!Number.isInteger(input.rowNumber) || typeof input.rowNumber !== "number")) {
    return { error: "rowNumber: expected an integer or null" };
  }
  if (!isRecord(input.values)) return { error: "values: expected an object" };
  if (!Array.isArray(input.validationMessages) || !input.validationMessages.every((item) => typeof item === "string")) {
    return { error: "validationMessages: expected an array of strings" };
  }
  const submittedAt = new Date(String(input.submittedAt ?? ""));
  if (Number.isNaN(submittedAt.getTime())) return { error: "submittedAt: expected a valid date" };
  const moduleToken = (input.moduleId as string).toLowerCase().replace(/[^a-z0-9]/g, "");
  const isNewCgModule = moduleToken.includes("newcg") || moduleToken.includes("newguarantee");
  const cgpanValue = isNewCgModule
    ? undefined
    : Object.entries(input.values).find(([key]) => isCanonicalCgpanField({ key }))?.[1];
  const cgpan = typeof cgpanValue === "string" || typeof cgpanValue === "number"
    ? String(cgpanValue).trim() || null
    : null;

  return {
    value: {
      id: input.id as string,
      cgpan,
      schemeCode: input.schemeCode as string,
      moduleId: input.moduleId as string,
      mliId: input.mliId as string | null ?? null,
      channelType: input.channelType as string,
      sourceName: input.sourceName as string | null ?? null,
      rowNumber: input.rowNumber as number | null ?? null,
      values: input.values,
      validationMessages: input.validationMessages as string[],
      status: input.status as string,
      submittedAt,
    },
  };
}

function serialize(record: SchemeSubmissionRecord) {
  return {
    id: record.id,
    cgpan: record.cgpan,
    schemeCode: record.schemeCode,
    moduleId: record.moduleId,
    mliId: record.mliId,
    channelType: record.channelType,
    sourceName: record.sourceName,
    rowNumber: record.rowNumber,
    values: record.values,
    validationMessages: record.validationMessages,
    status: record.status,
    approvalDecision: record.approvalDecision ?? null,
    approvalDecidedAt: record.approvalDecidedAt?.toISOString() ?? null,
    approvalDecidedBy: record.approvalDecidedBy ?? null,
    submittedAt: record.submittedAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
  };
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

router.get("/submissions/summary", async (req, res): Promise<void> => {
  if (!isCalendarDate(req.query.startDate) && req.query.startDate != null) {
    res.status(400).json({ error: "startDate must be a valid YYYY-MM-DD date." });
    return;
  }
  if (!isCalendarDate(req.query.endDate) && req.query.endDate != null) {
    res.status(400).json({ error: "endDate must be a valid YYYY-MM-DD date." });
    return;
  }
  const parsed = GetSubmissionTotalsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const startDate = parsed.data.startDate;
  const endDate = parsed.data.endDate;
  if (startDate && endDate && startDate > endDate) {
    res.status(400).json({ error: "startDate must be on or before endDate." });
    return;
  }
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(503).json({ error: "Persistent submission totals are available in MySQL-backed workspace mode only." });
    return;
  }
  try {
    const totals = await listMysqlSubmissionTotals({
      schemeCode: parsed.data.schemeCode?.trim().toUpperCase(),
      moduleId: parsed.data.moduleId?.trim(),
      startDate,
      endDate,
      channelType: parsed.data.channelType,
    });
    res.json(GetSubmissionTotalsResponse.parse(totals));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Reading persistent submission totals failed." });
  }
});

router.get("/submissions", async (req, res): Promise<void> => {
  const parsed = ListSchemeSubmissionsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const schemeCode = parsed.data.schemeCode?.trim().toUpperCase();
  const mliId = parsed.data.mliId?.trim();
  const moduleId = parsed.data.moduleId?.trim();
  const status = parsed.data.status?.trim();
  const limit = parsed.data.limit;
  const offset = parsed.data.offset;
  const mliOnly = parsed.data.mliOnly === "true";
  if (process.env["DATA_STORE"] === "mysql") {
    try {
      res.json(ListSchemeSubmissionsResponse.parse(
        (await listMysqlSubmissions({ schemeCode, mliId, moduleId, status, mliOnly, limit, offset })).map(serialize),
      ));
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Reading responses failed." });
    }
    return;
  }
  const records = schemeSubmissions
    .filter((record) => (!schemeCode || record.schemeCode.toUpperCase() === schemeCode) &&
      (!mliId || record.mliId === mliId) &&
      (!mliOnly || (Boolean(record.mliId) && record.status !== "failed")) &&
      (!moduleId || record.moduleId === moduleId) &&
      (!status || record.status === status))
    .sort((left, right) =>
      right.submittedAt.getTime() - left.submittedAt.getTime() || right.id.localeCompare(left.id),
    )
    .slice(offset, offset + limit);
  res.json(ListSchemeSubmissionsResponse.parse(records.map(serialize)));
});

router.patch("/submissions/:id/decision", async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const decision = req.body?.decision;
  const actor = req.header("x-admin-id")?.trim();
  if (!id) {
    res.status(400).json({ error: "A submission ID is required." });
    return;
  }
  if (decision !== "approved" && decision !== "rejected") {
    res.status(400).json({ error: "decision must be approved or rejected." });
    return;
  }
  if (!actor) {
    res.status(401).json({ error: "An NCGTC staff identity is required to record a claim decision." });
    return;
  }
  if (actor.length > 120) {
    res.status(400).json({ error: "The NCGTC staff identity must be 120 characters or fewer." });
    return;
  }
  if (process.env["DATA_STORE"] === "mysql") {
    try {
      const updated = await updateMysqlSubmissionDecision(id, decision, actor);
      if (!updated) {
        res.status(404).json({ error: "Submission not found." });
        return;
      }
      res.json(serialize(updated));
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Saving claim decision failed." });
    }
    return;
  }
  const record = schemeSubmissions.find((item) => item.id === id);
  if (!record) {
    res.status(404).json({ error: "Submission not found." });
    return;
  }
  if (!record.moduleId.toLowerCase().includes("claim")) {
    res.status(400).json({ error: "Only submitted claim responses can receive an NCGTC claim decision." });
    return;
  }
  record.approvalDecision = decision;
  record.approvalDecidedAt = new Date();
  record.approvalDecidedBy = actor;
  res.json(serialize(record));
});

router.post("/submissions", async (req, res): Promise<void> => {
  const parsed = parseSubmission(req.body);
  if (parsed.error || !parsed.value) {
    res.status(400).json({ error: parsed.error || "Invalid submission" });
    return;
  }
  const record: SchemeSubmissionRecord = { ...parsed.value, createdAt: new Date() };
  if (process.env["DATA_STORE"] === "mysql") {
    try {
      res.status(201).json(serialize(await saveMysqlSubmission(record)));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Saving response failed." });
    }
    return;
  }
  schemeSubmissions.push(record);
  res.status(201).json(serialize(record));
});

router.post("/submissions/batches/validate", async (req, res): Promise<void> => {
  if (!req.body || !Array.isArray(req.body.records) || req.body.records.length === 0) {
    res.status(400).json({ error: "records must be a non-empty array" });
    return;
  }
  if (req.body.records.length > 5000) {
    res.status(400).json({ error: "A New CG upload can contain at most 5,000 rows." });
    return;
  }
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(503).json({ error: "Server-side New CG batch validation requires the configured MySQL database." });
    return;
  }
  const parsedRecords: Array<{ value?: SubmissionInput; error?: string }> = req.body.records.map(
    (record: unknown) => parseSubmission(record),
  );
  const invalid = parsedRecords.find((item) => item.error);
  if (invalid?.error || parsedRecords.some((item) => !item.value)) {
    res.status(400).json({ error: invalid?.error || "Invalid submission" });
    return;
  }
  try {
    const result = await validateMysqlSubmissionBatch(parsedRecords.map((item) => ({
      ...item.value!,
      createdAt: new Date(),
    })));
    res.status(200).json(result);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Validating the New CG upload failed." });
  }
});

router.post("/submissions/batches/:batchId/commit", async (req, res): Promise<void> => {
  const batchId = Array.isArray(req.params.batchId) ? req.params.batchId[0] : req.params.batchId;
  const mliId = typeof req.body?.mliId === "string" ? req.body.mliId.trim() : "";
  if (!batchId || !mliId) {
    res.status(400).json({ error: "batchId and mliId are required." });
    return;
  }
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(503).json({ error: "Submitting a validated New CG batch requires the configured MySQL database." });
    return;
  }
  try {
    const result = await commitMysqlSubmissionBatch(batchId, mliId);
    res.status(201).json({
      batchId: result.batchId,
      saved: result.saved.map(serialize),
      skippedRowCount: result.skippedRowCount,
    });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Committing the New CG upload failed." });
  }
});

router.post("/submissions/batches/:batchId/cancel", async (req, res): Promise<void> => {
  const batchId = Array.isArray(req.params.batchId) ? req.params.batchId[0] : req.params.batchId;
  const mliId = typeof req.body?.mliId === "string" ? req.body.mliId.trim() : "";
  if (!batchId || !mliId) {
    res.status(400).json({ error: "batchId and mliId are required." });
    return;
  }
  if (process.env["DATA_STORE"] !== "mysql") {
    res.status(503).json({ error: "Cancelling a staged New CG batch requires the configured MySQL database." });
    return;
  }
  try {
    const cancelled = await cancelMysqlSubmissionBatch(batchId, mliId);
    if (!cancelled) {
      res.status(404).json({ error: "The staged upload was not found or can no longer be cancelled." });
      return;
    }
    res.json({ batchId, status: "cancelled" });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Cancelling the staged upload failed." });
  }
});

router.post("/submissions/bulk", async (req, res): Promise<void> => {
  if (!req.body || !Array.isArray(req.body.records) || req.body.records.length === 0) {
    res.status(400).json({ error: "records must be a non-empty array" });
    return;
  }
  const parsedRecords: Array<{ value?: SubmissionInput; error?: string }> = req.body.records.map(
    (record: unknown) => parseSubmission(record),
  );
  const invalid = parsedRecords.find((item) => item.error);
  if (invalid?.error || parsedRecords.some((item) => !item.value)) {
    res.status(400).json({ error: invalid?.error || "Invalid submission" });
    return;
  }
  const records = parsedRecords.map((item) => ({ ...item.value!, createdAt: new Date() }));
  if (process.env["DATA_STORE"] === "mysql") {
    if (records.some((record) => {
      const module = record.moduleId.toLowerCase().replace(/[^a-z0-9]/g, "");
      return module.includes("newcg") || module.includes("newguarantee");
    })) {
      res.status(400).json({ error: "New CG workbook uploads must use the staged batch validation endpoint." });
      return;
    }
    try {
      res.status(201).json((await saveMysqlSubmissions(records)).map(serialize));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Saving bulk responses failed." });
    }
    return;
  }
  schemeSubmissions.push(...records);
  res.status(201).json(records.map(serialize));
});

export default router;