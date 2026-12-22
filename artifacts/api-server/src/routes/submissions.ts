import { Router, type IRouter } from "express";
import { schemeSubmissions, type SchemeSubmissionRecord } from "../lib/memory-store";
import {
  listMysqlSubmissions,
  saveMysqlSubmission,
  saveMysqlSubmissions,
} from "../lib/mysql-store";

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

  return {
    value: {
      id: input.id as string,
      cgpan: null,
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
    submittedAt: record.submittedAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
  };
}

router.get("/submissions", async (req, res): Promise<void> => {
  const schemeCode = typeof req.query.schemeCode === "string" ? req.query.schemeCode.toUpperCase() : undefined;
  const mliId = typeof req.query.mliId === "string" ? req.query.mliId : undefined;
  const moduleId = typeof req.query.moduleId === "string" ? req.query.moduleId : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  if (process.env["DATA_STORE"] === "mysql") {
    try {
      res.json((await listMysqlSubmissions({ schemeCode, mliId, moduleId, status })).map(serialize));
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Reading responses failed." });
    }
    return;
  }
  const records = schemeSubmissions
    .filter((record) => (!schemeCode || record.schemeCode.toUpperCase() === schemeCode) &&
      (!mliId || record.mliId === mliId) &&
      (!moduleId || record.moduleId === moduleId) &&
      (!status || record.status === status))
    .sort((left, right) => right.submittedAt.getTime() - left.submittedAt.getTime())
    .slice(0, 1000);
  res.json(records.map(serialize));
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