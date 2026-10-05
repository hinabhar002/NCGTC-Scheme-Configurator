import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { db, insertSchemeSubmissionSchema, schemeSubmissionsTable, type InsertSchemeSubmission } from "@workspace/db";

const router: IRouter = Router();

function serialize(record: typeof schemeSubmissionsTable.$inferSelect) {
  return {
    id: record.id,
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

function parseSubmission(input: unknown) {
  const candidate = input && typeof input === "object"
    ? { ...(input as Record<string, unknown>), submittedAt: new Date(String((input as Record<string, unknown>).submittedAt || "")) }
    : input;
  const result = insertSchemeSubmissionSchema.safeParse(candidate);
  if (!result.success) {
    return { error: result.error.issues.map((issue) => `${issue.path.join(".") || "record"}: ${issue.message}`).join("; ") };
  }
  return { value: result.data };
}

router.get("/submissions", async (req, res): Promise<void> => {
  try {
    const schemeCode = typeof req.query.schemeCode === "string" ? req.query.schemeCode.toUpperCase() : undefined;
    const mliId = typeof req.query.mliId === "string" ? req.query.mliId : undefined;
    const conditions = [
      schemeCode ? eq(schemeSubmissionsTable.schemeCode, schemeCode) : undefined,
      mliId ? eq(schemeSubmissionsTable.mliId, mliId) : undefined,
    ].filter(Boolean) as Array<ReturnType<typeof eq>>;
    const records = await db.select()
      .from(schemeSubmissionsTable)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schemeSubmissionsTable.submittedAt))
      .limit(1000);
    res.json(records.map(serialize));
  } catch (error) {
    req.log.error({ err: error }, "Unable to read scheme submissions");
    res.status(500).json({ error: "Unable to read scheme submissions" });
  }
});

router.post("/submissions", async (req, res): Promise<void> => {
  const parsed = parseSubmission(req.body);
  if (parsed.error || !parsed.value) {
    res.status(400).json({ error: parsed.error || "Invalid submission" });
    return;
  }
  try {
    const [record] = await db.insert(schemeSubmissionsTable).values(parsed.value).returning();
    res.status(201).json(serialize(record));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save scheme submission");
    res.status(500).json({ error: "Unable to save scheme submission" });
  }
});

router.post("/submissions/bulk", async (req, res): Promise<void> => {
  if (!req.body || !Array.isArray(req.body.records) || req.body.records.length === 0) {
    res.status(400).json({ error: "records must be a non-empty array" });
    return;
  }
  const parsedRecords = req.body.records.map(parseSubmission);
  const invalid = parsedRecords.find((item: { error?: string }) => item.error);
  if (invalid?.error || parsedRecords.some((item: { value?: InsertSchemeSubmission }) => !item.value)) {
    res.status(400).json({ error: invalid?.error || "Invalid submission" });
    return;
  }
  try {
    const records = await db.insert(schemeSubmissionsTable)
      .values(parsedRecords.map((item: { value?: InsertSchemeSubmission }) => item.value!))
      .returning();
    res.status(201).json(records.map(serialize));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save bulk scheme submissions");
    res.status(500).json({ error: "Unable to save bulk scheme submissions" });
  }
});

export default router;