import { Readable } from "node:stream";
import { Router, type IRouter } from "express";
import { and, desc, eq, gte, ilike, isNull, lt, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  db,
  helpdeskTicketsTable,
  type HelpdeskAttachment,
  type HelpdeskComment,
  type HelpdeskTicket,
} from "@workspace/db";
import {
  helpdeskAgent,
  helpdeskAgents,
  helpdeskCategories,
  helpdeskPriorities,
  helpdeskStatuses,
  calculateHelpdeskSlaDueAt,
} from "../lib/helpdesk";
import {
  getHelpdeskObject,
  HelpdeskObjectNotFoundError,
  requestHelpdeskUpload,
} from "../lib/helpdesk-storage";

const router: IRouter = Router();

function serialize(record: HelpdeskTicket) {
  return {
    ...record,
    attachments: record.attachments || [],
    comments: record.comments || [],
    slaDueAt: (record.slaDueAt || calculateHelpdeskSlaDueAt(record.createdAt, record.priority, record.category)).toISOString(),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function dateValue(value: unknown, endOfDay = false): Date | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function ticketConditions(query: Record<string, unknown>) {
  const search = typeof query.search === "string" ? query.search.trim() : "";
  const status = enumValue(query.status, helpdeskStatuses);
  const category = enumValue(query.category, helpdeskCategories);
  const priority = enumValue(query.priority, helpdeskPriorities);
  const schemeCode = typeof query.schemeCode === "string" && query.schemeCode.trim()
    ? query.schemeCode.trim().toUpperCase()
    : undefined;
  const assigneeId = typeof query.assigneeId === "string" && query.assigneeId.trim()
    ? query.assigneeId.trim()
    : undefined;
  const createdFrom = dateValue(query.createdFrom);
  const createdTo = dateValue(query.createdTo, true);
  const updatedFrom = dateValue(query.updatedFrom);
  const updatedTo = dateValue(query.updatedTo, true);
  return [
    status ? eq(helpdeskTicketsTable.status, status) : undefined,
    category ? eq(helpdeskTicketsTable.category, category) : undefined,
    priority ? eq(helpdeskTicketsTable.priority, priority) : undefined,
    schemeCode ? eq(helpdeskTicketsTable.schemeCode, schemeCode) : undefined,
    assigneeId === "unassigned" ? isNull(helpdeskTicketsTable.assigneeId) : assigneeId ? eq(helpdeskTicketsTable.assigneeId, assigneeId) : undefined,
    search ? or(
      ilike(helpdeskTicketsTable.ticketNumber, `%${search}%`),
      ilike(helpdeskTicketsTable.subject, `%${search}%`),
      ilike(helpdeskTicketsTable.requesterName, `%${search}%`),
      ilike(helpdeskTicketsTable.requesterEmail, `%${search}%`),
    ) : undefined,
    createdFrom ? gte(helpdeskTicketsTable.createdAt, createdFrom) : undefined,
    createdTo ? lt(helpdeskTicketsTable.createdAt, new Date(createdTo.getTime() + 1)) : undefined,
    updatedFrom ? gte(helpdeskTicketsTable.updatedAt, updatedFrom) : undefined,
    updatedTo ? lt(helpdeskTicketsTable.updatedAt, new Date(updatedTo.getTime() + 1)) : undefined,
  ].filter(Boolean) as Array<ReturnType<typeof eq>>;
}

function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  return `"${text.replaceAll('"', '""').replace(/\r?\n/g, " ")}"`;
}

function textValue(value: unknown, maxLength = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function enumValue<T extends readonly string[]>(value: unknown, values: T): T[number] | null {
  return typeof value === "string" && values.includes(value) ? value as T[number] : null;
}

function ticketNumber(): string {
  return `HD-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

router.get("/helpdesk/meta", (_req, res): void => {
  res.json({
    categories: helpdeskCategories,
    priorities: helpdeskPriorities,
    statuses: helpdeskStatuses,
    agents: helpdeskAgents,
  });
});

router.get("/helpdesk/tickets", async (req, res): Promise<void> => {
  try {
    const conditions = ticketConditions(req.query as Record<string, unknown>);
    const records = await db.select()
      .from(helpdeskTicketsTable)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(helpdeskTicketsTable.updatedAt))
      .limit(500);
    res.json(records.map(serialize));
  } catch (error) {
    req.log.error({ err: error }, "Unable to list helpdesk tickets");
    res.status(500).json({ error: "Unable to list helpdesk tickets" });
  }
});

router.get("/helpdesk/tickets/report.csv", async (req, res): Promise<void> => {
  try {
    const conditions = ticketConditions(req.query as Record<string, unknown>);
    const records = await db.select()
      .from(helpdeskTicketsTable)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(helpdeskTicketsTable.createdAt))
      .limit(5000);
    const header = [
      "Ticket ID", "Subject", "Requester Name", "Requester Email", "Status",
      "Priority", "Category", "Scheme", "Assigned To", "Created Date",
      "Updated Date", "SLA Due Date", "Comments", "Attachments",
    ];
    const rows = records.map((record) => [
      record.ticketNumber,
      record.subject,
      record.requesterName,
      record.requesterEmail,
      record.status,
      record.priority,
      record.category,
      record.schemeCode,
      record.assigneeName || "Unassigned",
      record.createdAt.toISOString(),
      record.updatedAt.toISOString(),
      (record.slaDueAt || calculateHelpdeskSlaDueAt(record.createdAt, record.priority, record.category)).toISOString(),
      record.comments?.length || 0,
      record.attachments?.length || 0,
    ].map(csvCell).join(","));
    const csv = [header.map(csvCell).join(","), ...rows].join("\r\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="helpdesk-tickets-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  } catch (error) {
    req.log.error({ err: error }, "Unable to export helpdesk report");
    res.status(500).json({ error: "Unable to export helpdesk report" });
  }
});

router.get("/helpdesk/tickets/:ticketId", async (req, res): Promise<void> => {
  try {
    const [record] = await db.select()
      .from(helpdeskTicketsTable)
      .where(eq(helpdeskTicketsTable.id, req.params.ticketId));
    if (!record) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }
    res.json(serialize(record));
  } catch (error) {
    req.log.error({ err: error }, "Unable to read helpdesk ticket");
    res.status(500).json({ error: "Unable to read helpdesk ticket" });
  }
});

router.post("/helpdesk/tickets", async (req, res): Promise<void> => {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const subject = textValue(body.subject, 160);
  const description = textValue(body.description, 5000);
  const category = enumValue(body.category, helpdeskCategories);
  const priority = enumValue(body.priority, helpdeskPriorities);
  const schemeCode = textValue(body.schemeCode, 40);
  const requesterName = textValue(body.requesterName, 120);
  const requesterEmail = textValue(body.requesterEmail, 180);
  const assigneeId = body.assigneeId == null || body.assigneeId === "" ? null : textValue(body.assigneeId, 80);
  const assignee = helpdeskAgent(assigneeId);
  if (!subject || !description || !category || !priority || !schemeCode || !requesterName || !requesterEmail || (assigneeId && !assignee)) {
    res.status(400).json({ error: "subject, description, category, priority, schemeCode, requesterName and requesterEmail are required" });
    return;
  }
  try {
    const now = new Date();
    const [record] = await db.insert(helpdeskTicketsTable).values({
      id: `ticket-${randomUUID()}`,
      ticketNumber: ticketNumber(),
      subject,
      description,
      category,
      priority,
      status: "open",
      schemeCode: schemeCode.toUpperCase(),
      requesterName,
      requesterEmail,
      assigneeId,
      assigneeName: assignee?.name || null,
      slaDueAt: calculateHelpdeskSlaDueAt(now, priority, category),
      attachments: [],
      comments: [],
      createdAt: now,
      updatedAt: now,
    }).returning();
    res.status(201).json(serialize(record));
  } catch (error) {
    req.log.error({ err: error }, "Unable to create helpdesk ticket");
    res.status(500).json({ error: "Unable to create helpdesk ticket" });
  }
});

router.post("/helpdesk/tickets/:ticketId/attachments/request-url", async (req, res): Promise<void> => {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const name = textValue(body.name, 240);
  const contentType = textValue(body.contentType, 160) || "application/octet-stream";
  const size = typeof body.size === "number" && Number.isInteger(body.size) ? body.size : 0;
  if (!name || size <= 0 || size > 25 * 1024 * 1024) {
    res.status(400).json({ error: "A file name and a size between 1 byte and 25 MB are required" });
    return;
  }
  try {
    const [ticket] = await db.select({ id: helpdeskTicketsTable.id })
      .from(helpdeskTicketsTable)
      .where(eq(helpdeskTicketsTable.id, req.params.ticketId));
    if (!ticket) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }
    const upload = await requestHelpdeskUpload(req.params.ticketId);
    res.json({ ...upload, metadata: { name, size, contentType } });
  } catch (error) {
    req.log.error({ err: error }, "Unable to create helpdesk attachment upload");
    res.status(500).json({ error: "Unable to create attachment upload" });
  }
});

router.post("/helpdesk/tickets/:ticketId/attachments", async (req, res): Promise<void> => {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const name = textValue(body.name, 240);
  const contentType = textValue(body.contentType, 160) || "application/octet-stream";
  const size = typeof body.size === "number" && Number.isInteger(body.size) ? body.size : 0;
  const objectPath = textValue(body.objectPath, 500);
  if (!name || size <= 0 || size > 25 * 1024 * 1024 || !objectPath?.startsWith("/objects/")) {
    res.status(400).json({ error: "A valid uploaded attachment is required" });
    return;
  }
  try {
    await getHelpdeskObject(objectPath);
    const [current] = await db.select().from(helpdeskTicketsTable).where(eq(helpdeskTicketsTable.id, req.params.ticketId));
    if (!current) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }
    if (current.attachments?.some((attachment) => attachment.objectPath === objectPath)) {
      res.status(409).json({ error: "Attachment already added to this ticket" });
      return;
    }
    const attachment: HelpdeskAttachment = {
      id: `attachment-${randomUUID()}`,
      name,
      size,
      contentType,
      objectPath,
      createdAt: new Date().toISOString(),
    };
    const [record] = await db.update(helpdeskTicketsTable)
      .set({ attachments: [...(current.attachments || []), attachment], updatedAt: new Date() })
      .where(eq(helpdeskTicketsTable.id, req.params.ticketId))
      .returning();
    res.status(201).json(serialize(record));
  } catch (error) {
    if (error instanceof HelpdeskObjectNotFoundError) {
      res.status(400).json({ error: "The uploaded attachment could not be found in storage" });
      return;
    }
    req.log.error({ err: error }, "Unable to add helpdesk attachment");
    res.status(500).json({ error: "Unable to add helpdesk attachment" });
  }
});

router.get("/helpdesk/tickets/:ticketId/attachments/:attachmentId", async (req, res): Promise<void> => {
  try {
    const [ticket] = await db.select().from(helpdeskTicketsTable).where(eq(helpdeskTicketsTable.id, req.params.ticketId));
    const attachment = ticket?.attachments?.find((item) => item.id === req.params.attachmentId);
    if (!attachment) {
      res.status(404).json({ error: "Helpdesk attachment not found" });
      return;
    }
    const file = await getHelpdeskObject(attachment.objectPath);
    const [metadata] = await file.getMetadata();
    res.setHeader("Content-Type", metadata.contentType || attachment.contentType);
    res.setHeader("Content-Disposition", `inline; filename="${attachment.name.replaceAll('"', "")}"`);
    if (metadata.size) res.setHeader("Content-Length", String(metadata.size));
    Readable.from(file.createReadStream()).pipe(res);
  } catch (error) {
    if (error instanceof HelpdeskObjectNotFoundError) {
      res.status(404).json({ error: "Helpdesk attachment not found" });
      return;
    }
    req.log.error({ err: error }, "Unable to download helpdesk attachment");
    res.status(500).json({ error: "Unable to download helpdesk attachment" });
  }
});

router.patch("/helpdesk/tickets/:ticketId", async (req, res): Promise<void> => {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const updates: Partial<typeof helpdeskTicketsTable.$inferInsert> = { updatedAt: new Date() };
  if (body.status !== undefined) {
    const status = enumValue(body.status, helpdeskStatuses);
    if (!status) {
      res.status(400).json({ error: "Invalid ticket status" });
      return;
    }
    updates.status = status;
  }
  if (body.priority !== undefined) {
    const priority = enumValue(body.priority, helpdeskPriorities);
    if (!priority) {
      res.status(400).json({ error: "Invalid ticket priority" });
      return;
    }
    updates.priority = priority;
  }
  if (body.category !== undefined) {
    const category = enumValue(body.category, helpdeskCategories);
    if (!category) {
      res.status(400).json({ error: "Invalid ticket category" });
      return;
    }
    updates.category = category;
  }
  if (body.assigneeId !== undefined) {
    const assigneeId = body.assigneeId == null || body.assigneeId === "" ? null : textValue(body.assigneeId, 80);
    const assignee = helpdeskAgent(assigneeId);
    if (assigneeId && !assignee) {
      res.status(400).json({ error: "Invalid helpdesk assignee" });
      return;
    }
    updates.assigneeId = assigneeId;
    updates.assigneeName = assignee?.name || null;
  }
  try {
    const [current] = await db.select()
      .from(helpdeskTicketsTable)
      .where(eq(helpdeskTicketsTable.id, req.params.ticketId));
    if (!current) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }
    const nextPriority = updates.priority || current.priority;
    const nextCategory = updates.category || current.category;
    if (updates.priority || updates.category || !current.slaDueAt) {
      updates.slaDueAt = calculateHelpdeskSlaDueAt(current.createdAt, nextPriority, nextCategory);
    }
    const [record] = await db.update(helpdeskTicketsTable)
      .set(updates)
      .where(eq(helpdeskTicketsTable.id, req.params.ticketId))
      .returning();
    res.json(serialize(record));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update helpdesk ticket");
    res.status(500).json({ error: "Unable to update helpdesk ticket" });
  }
});

router.post("/helpdesk/tickets/:ticketId/comments", async (req, res): Promise<void> => {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const authorName = textValue(body.authorName, 120);
  const authorRole = textValue(body.authorRole, 80);
  const message = textValue(body.message, 3000);
  const attachmentIds = Array.isArray(body.attachmentIds)
    ? body.attachmentIds.filter((item): item is string => typeof item === "string").slice(0, 10)
    : [];
  if (!authorName || !authorRole || !message) {
    res.status(400).json({ error: "authorName, authorRole and message are required" });
    return;
  }
  try {
    const [current] = await db.select().from(helpdeskTicketsTable).where(eq(helpdeskTicketsTable.id, req.params.ticketId));
    if (!current) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }
    const attachments = (current.attachments || []).filter((attachment) => attachmentIds.includes(attachment.id));
    const comment: HelpdeskComment = {
      id: `comment-${randomUUID()}`,
      authorName,
      authorRole,
      message,
      attachments,
      createdAt: new Date().toISOString(),
    };
    const [record] = await db.update(helpdeskTicketsTable)
      .set({ comments: [...(current.comments || []), comment], updatedAt: new Date() })
      .where(eq(helpdeskTicketsTable.id, req.params.ticketId))
      .returning();
    res.status(201).json(serialize(record));
  } catch (error) {
    req.log.error({ err: error }, "Unable to add helpdesk comment");
    res.status(500).json({ error: "Unable to add helpdesk comment" });
  }
});

export default router;