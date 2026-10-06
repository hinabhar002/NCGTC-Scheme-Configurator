import { raw, Router, type IRouter } from "express";
import { randomUUID } from "node:crypto";
import {
  helpdeskTickets,
  type HelpdeskAttachment,
  type HelpdeskComment,
  type HelpdeskTicket,
} from "../lib/memory-store";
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
  storeHelpdeskObject,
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

function ticketMatches(ticket: HelpdeskTicket, query: Record<string, unknown>): boolean {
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
  const searchValue = search.toLocaleLowerCase();
  const matchesSearch = !searchValue || [
    ticket.ticketNumber,
    ticket.subject,
    ticket.requesterName,
    ticket.requesterEmail,
  ].some((value) => value.toLocaleLowerCase().includes(searchValue));
  return (!status || ticket.status === status)
    && (!category || ticket.category === category)
    && (!priority || ticket.priority === priority)
    && (!schemeCode || ticket.schemeCode === schemeCode)
    && (!assigneeId || (assigneeId === "unassigned" ? ticket.assigneeId === null : ticket.assigneeId === assigneeId))
    && matchesSearch
    && (!createdFrom || ticket.createdAt >= createdFrom)
    && (!createdTo || ticket.createdAt <= createdTo)
    && (!updatedFrom || ticket.updatedAt >= updatedFrom)
    && (!updatedTo || ticket.updatedAt <= updatedTo);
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

router.get("/helpdesk/tickets", (req, res): void => {
  const records = helpdeskTickets
    .filter((ticket) => ticketMatches(ticket, req.query as Record<string, unknown>))
    .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime())
    .slice(0, 500);
  res.json(records.map(serialize));
});

router.get("/helpdesk/tickets/report.csv", (req, res): void => {
    const records = helpdeskTickets
      .filter((ticket) => ticketMatches(ticket, req.query as Record<string, unknown>))
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, 5000);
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
});

router.get("/helpdesk/tickets/:ticketId", (req, res): void => {
  const record = helpdeskTickets.find((ticket) => ticket.id === req.params.ticketId);
  if (!record) {
    res.status(404).json({ error: "Helpdesk ticket not found" });
    return;
  }
  res.json(serialize(record));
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
  const now = new Date();
  const record: HelpdeskTicket = {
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
  };
  helpdeskTickets.push(record);
  res.status(201).json(serialize(record));
});

router.post(
  "/helpdesk/tickets/:ticketId/attachments",
  raw({ type: "application/octet-stream", limit: "25mb" }),
  (req, res): void => {
    const nameHeader = req.header("x-file-name");
    let decodedName = "";
    try {
      decodedName = nameHeader ? decodeURIComponent(nameHeader) : "";
    } catch {
      decodedName = "";
    }
    const name = textValue(decodedName, 240);
    const contentType = textValue(req.header("x-file-content-type"), 160) || "application/octet-stream";
    const contents = Buffer.isBuffer(req.body) ? req.body : null;
    if (!name || !contents || contents.length <= 0 || contents.length > 25 * 1024 * 1024) {
      res.status(400).json({ error: "A file name and a size between 1 byte and 25 MB are required" });
      return;
    }

    const current = helpdeskTickets.find((ticket) => ticket.id === req.params.ticketId);
    if (!current) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }

    const objectPath = storeHelpdeskObject(contents);
    const attachment: HelpdeskAttachment = {
      id: `attachment-${randomUUID()}`,
      name,
      size: contents.length,
      contentType,
      objectPath,
      createdAt: new Date().toISOString(),
    };
    current.attachments.push(attachment);
    current.updatedAt = new Date();
    res.status(201).json(serialize(current));
  },
);

router.get("/helpdesk/tickets/:ticketId/attachments/:attachmentId", (req, res): void => {
  const ticket = helpdeskTickets.find((item) => item.id === req.params.ticketId);
  const attachment = ticket?.attachments.find((item) => item.id === req.params.attachmentId);
  if (!attachment) {
    res.status(404).json({ error: "Helpdesk attachment not found" });
    return;
  }
  try {
    const contents = getHelpdeskObject(attachment.objectPath);
    const safeName = attachment.name.replace(/[\r\n"\\]/g, "_");
    res.setHeader("Content-Type", attachment.contentType);
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    res.setHeader("Content-Length", String(contents.length));
    res.send(contents);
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
  const updates: Partial<HelpdeskTicket> = { updatedAt: new Date() };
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
    const current = helpdeskTickets.find((ticket) => ticket.id === req.params.ticketId);
    if (!current) {
      res.status(404).json({ error: "Helpdesk ticket not found" });
      return;
    }
    const nextPriority = updates.priority || current.priority;
    const nextCategory = updates.category || current.category;
    if (updates.priority || updates.category || !current.slaDueAt) {
      updates.slaDueAt = calculateHelpdeskSlaDueAt(current.createdAt, nextPriority, nextCategory);
    }
    Object.assign(current, updates);
    res.json(serialize(current));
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
    const current = helpdeskTickets.find((ticket) => ticket.id === req.params.ticketId);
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
    current.comments.push(comment);
    current.updatedAt = new Date();
    res.status(201).json(serialize(current));
  } catch (error) {
    req.log.error({ err: error }, "Unable to add helpdesk comment");
    res.status(500).json({ error: "Unable to add helpdesk comment" });
  }
});

export default router;