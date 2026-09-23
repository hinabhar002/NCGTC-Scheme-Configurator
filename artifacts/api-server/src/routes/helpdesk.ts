import { Router, type IRouter } from "express";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  db,
  helpdeskTicketsTable,
  type HelpdeskComment,
  type HelpdeskTicket,
} from "@workspace/db";
import {
  helpdeskAgent,
  helpdeskAgents,
  helpdeskCategories,
  helpdeskPriorities,
  helpdeskStatuses,
} from "../lib/helpdesk";

const router: IRouter = Router();

function serialize(record: HelpdeskTicket) {
  return {
    ...record,
    comments: record.comments || [],
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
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
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const status = enumValue(req.query.status, helpdeskStatuses);
    const category = enumValue(req.query.category, helpdeskCategories);
    const priority = enumValue(req.query.priority, helpdeskPriorities);
    const schemeCode = typeof req.query.schemeCode === "string" && req.query.schemeCode.trim()
      ? req.query.schemeCode.trim().toUpperCase()
      : undefined;
    const assigneeId = typeof req.query.assigneeId === "string" && req.query.assigneeId.trim()
      ? req.query.assigneeId.trim()
      : undefined;
    const conditions = [
      status ? eq(helpdeskTicketsTable.status, status) : undefined,
      category ? eq(helpdeskTicketsTable.category, category) : undefined,
      priority ? eq(helpdeskTicketsTable.priority, priority) : undefined,
      schemeCode ? eq(helpdeskTicketsTable.schemeCode, schemeCode) : undefined,
      assigneeId ? eq(helpdeskTicketsTable.assigneeId, assigneeId) : undefined,
      search ? or(
        ilike(helpdeskTicketsTable.ticketNumber, `%${search}%`),
        ilike(helpdeskTicketsTable.subject, `%${search}%`),
        ilike(helpdeskTicketsTable.requesterName, `%${search}%`),
      ) : undefined,
    ].filter(Boolean) as Array<ReturnType<typeof eq>>;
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
    const [record] = await db.update(helpdeskTicketsTable)
      .set(updates)
      .where(eq(helpdeskTicketsTable.id, req.params.ticketId))
      .returning();
    if (!record) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }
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
    const comment: HelpdeskComment = {
      id: `comment-${randomUUID()}`,
      authorName,
      authorRole,
      message,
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