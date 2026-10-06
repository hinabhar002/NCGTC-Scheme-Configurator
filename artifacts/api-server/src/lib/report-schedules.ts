import { randomUUID } from "node:crypto";
import {
  reportDeliveries,
  reportSchedules,
  type ReportDeliveryRecord,
  type StoredReportSchedule,
} from "./memory-store";
import { logger } from "./logger";

export type ScheduleFrequency = "daily" | "weekly" | "monthly";
export type ScheduleStatus = "active" | "paused";

export interface ReportSnapshot {
  schemeName?: string;
  generatedAt?: string;
  disbursements: Array<Record<string, unknown>>;
  npaRecords: Array<Record<string, unknown>>;
  claims: Array<Record<string, unknown>>;
  recoveries: Array<Record<string, unknown>>;
  submissions: Array<Record<string, unknown>>;
}

type ReportSchedule = StoredReportSchedule;
type ReportDelivery = ReportDeliveryRecord;

export interface ScheduleInput {
  id?: string;
  name: string;
  recipientEmails: string[];
  frequency: ScheduleFrequency;
  time: string;
  timezone: string;
  dayOfWeek?: number;
  dayOfMonth?: number;
  schemeCode: string;
  reportKey: string;
  reportName: string;
  reportSnapshot: ReportSnapshot;
  status?: ScheduleStatus;
  nextRunAt?: string;
}

export interface ScheduleWithDeliveries {
  id: string;
  ownerKey: string;
  name: string;
  recipientEmails: string[];
  frequency: string;
  time: string;
  timezone: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  schemeCode: string;
  reportKey: string;
  reportName: string;
  status: string;
  nextRunAt: string;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastError: string | null;
  recentDeliveries: Array<{
    id: string;
    recipientEmail: string;
    status: string;
    attemptedAt: string;
    sentAt: string | null;
    error: string | null;
  }>;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const inFlightSchedules = new Set<string>();

function asIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function getLocalParts(date: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map(({ type, value }) => [type, Number(value)]),
  ) as Record<string, number>;
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

function zonedDateToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): Date {
  const approximate = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  const local = getLocalParts(approximate, timezone);
  const localAsUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  return new Date(approximate.getTime() + desiredAsUtc - localAsUtc);
}

function dateKey(date: Date, timezone: string) {
  const local = getLocalParts(date, timezone);
  return `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
}

export function validateScheduleInput(input: Partial<ScheduleInput>): string | null {
  if (!input.name?.trim()) return "Schedule name is required.";
  if (!input.recipientEmails?.length || input.recipientEmails.some((email) => !EMAIL_PATTERN.test(email))) {
    return "At least one valid recipient email is required.";
  }
  if (!input.frequency || !["daily", "weekly", "monthly"].includes(input.frequency)) {
    return "Frequency must be daily, weekly, or monthly.";
  }
  if (!input.time || !TIME_PATTERN.test(input.time)) return "Time must use HH:MM format.";
  if (!input.timezone) return "A valid timezone is required.";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: input.timezone }).format();
  } catch {
    return "The configured timezone is not valid.";
  }
  if (!input.schemeCode || !input.reportKey || !input.reportName) {
    return "Scheme and report are required.";
  }
  if (!input.reportSnapshot || typeof input.reportSnapshot !== "object") {
    return "A report snapshot is required to generate the scheduled report.";
  }
  if (input.frequency === "weekly" && (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek! < 0 || input.dayOfWeek! > 6)) {
    return "A weekday is required for weekly schedules.";
  }
  if (input.frequency === "monthly" && (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth! < 1 || input.dayOfMonth! > 31)) {
    return "A day of month from 1 to 31 is required for monthly schedules.";
  }
  return null;
}

export function nextScheduleRunAt(
  frequency: ScheduleFrequency,
  time: string,
  timezone: string,
  dayOfWeek = 1,
  dayOfMonth = 1,
  from = new Date(),
) {
  const [hour, minute] = time.split(":").map(Number);
  const localNow = getLocalParts(from, timezone);
  const start = new Date(Date.UTC(localNow.year, localNow.month - 1, localNow.day));

  for (let offset = 0; offset <= 370; offset += 1) {
    const candidate = new Date(start.getTime() + offset * 86400000);
    const candidateLocal = getLocalParts(candidate, timezone);
    const candidateDayOfWeek = new Date(Date.UTC(candidateLocal.year, candidateLocal.month - 1, candidateLocal.day)).getUTCDay();
    const matchesFrequency =
      frequency === "daily" ||
      (frequency === "weekly" && candidateDayOfWeek === dayOfWeek) ||
      (frequency === "monthly" && candidateLocal.day === Math.min(dayOfMonth, new Date(candidateLocal.year, candidateLocal.month, 0).getDate()));
    if (!matchesFrequency) continue;

    const runAt = zonedDateToUtc(
      candidateLocal.year,
      candidateLocal.month,
      candidateLocal.day,
      hour,
      minute,
      timezone,
    );
    if (runAt > from) return runAt;
  }

  throw new Error("Could not calculate the next scheduled run.");
}

function formatMetric(value: unknown) {
  if (typeof value !== "number") return String(value ?? "—");
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function generateReport(snapshot: ReportSnapshot, reportName: string, reportKey: string, schemeCode: string) {
  const sections = [
    ["Disbursements", snapshot.disbursements],
    ["NPA records", snapshot.npaRecords],
    ["Claims", snapshot.claims],
    ["Recoveries / refunds", snapshot.recoveries],
    ["Submissions", snapshot.submissions],
  ] as const;
  const activeSections = sections.filter(([, records]) => records.length > 0);
  const summary = activeSections
    .map(([label, records]) => `<li><strong>${escapeHtml(label)}:</strong> ${records.length} records</li>`)
    .join("");
  const tables = activeSections
    .map(([label, records]) => {
      const columns = Object.keys(records[0] ?? {}).filter((key) => key !== "values").slice(0, 8);
      const rows = records
        .slice(0, 100)
        .map((record: Record<string, unknown>) => `<tr>${columns.map((column) => `<td>${escapeHtml(formatMetric(record[column]))}</td>`).join("")}</tr>`)
        .join("");
      return `<h2>${escapeHtml(label)}</h2><table><thead><tr>${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
    })
    .join("");
  const title = `${schemeCode} — ${reportName}`;
  const text = `${title}\n\n${activeSections.map(([label, records]) => `${label}: ${records.length} records`).join("\n")}\n\nGenerated from the latest saved report data.`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#172033;line-height:1.45}h1{color:#155e93}h2{margin-top:28px;color:#155e93}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #dbe3ec;padding:6px;text-align:left}th{background:#f1f5f9}li{margin:4px 0}</style></head><body><h1>${escapeHtml(title)}</h1><p>Generated ${escapeHtml(new Date().toISOString())}</p><ul>${summary || "<li>No records were available for this report.</li>"}</ul>${tables}</body></html>`;
  return { subject: title, text, html };
}

interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

async function sendEmail(message: EmailMessage) {
  if (process.env.REPORT_EMAIL_DRY_RUN === "true") {
    return { providerMessageId: `dry-run-${randomUUID()}` };
  }

  const provider = process.env.REPORT_EMAIL_PROVIDER ?? "resend";
  if (provider !== "resend") {
    throw new Error(`Unsupported report email provider "${provider}".`);
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.REPORT_EMAIL_FROM;
  if (!apiKey || !from) {
    throw new Error("Report email delivery is not configured. Connect Resend and set the sender address before activating schedules.");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Email provider rejected the message (${response.status}): ${detail.slice(0, 300)}`);
  }
  const result = (await response.json()) as { id?: string };
  return { providerMessageId: result.id ?? null };
}

function serializeSchedule(schedule: ReportSchedule, deliveries: ReportDelivery[]): ScheduleWithDeliveries {
  return {
    id: schedule.id,
    ownerKey: schedule.ownerKey,
    name: schedule.name,
    recipientEmails: schedule.recipientEmails,
    frequency: schedule.frequency,
    time: schedule.time,
    timezone: schedule.timezone,
    dayOfWeek: schedule.dayOfWeek,
    dayOfMonth: schedule.dayOfMonth,
    schemeCode: schedule.schemeCode,
    reportKey: schedule.reportKey,
    reportName: schedule.reportName,
    status: schedule.status,
    nextRunAt: schedule.nextRunAt.toISOString(),
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString(),
    lastRunAt: asIso(schedule.lastRunAt),
    lastRunStatus: schedule.lastRunStatus,
    lastError: schedule.lastError,
    recentDeliveries: deliveries.map((delivery) => ({
      id: delivery.id,
      recipientEmail: delivery.recipientEmail,
      status: delivery.status,
      attemptedAt: delivery.attemptedAt.toISOString(),
      sentAt: asIso(delivery.sentAt),
      error: delivery.error,
    })),
  };
}

export async function listSchedules(ownerKey: string) {
  const schedules = reportSchedules
    .filter((schedule) => schedule.ownerKey === ownerKey)
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  if (schedules.length === 0) return [];
  const scheduleIds = new Set(schedules.map((schedule) => schedule.id));
  const deliveries = reportDeliveries
    .filter((delivery) => scheduleIds.has(delivery.scheduleId))
    .sort((left, right) => right.attemptedAt.getTime() - left.attemptedAt.getTime());
  return schedules.map((schedule) => serializeSchedule(schedule, deliveries.filter((delivery) => delivery.scheduleId === schedule.id).slice(0, 10)));
}

export async function getSchedule(ownerKey: string, id: string) {
  return reportSchedules.find((schedule) => schedule.ownerKey === ownerKey && schedule.id === id);
}

export async function createSchedule(ownerKey: string, input: ScheduleInput) {
  const now = new Date();
  const nextRunAt = input.nextRunAt ? new Date(input.nextRunAt) : nextScheduleRunAt(input.frequency, input.time, input.timezone, input.dayOfWeek, input.dayOfMonth, now);
  const schedule: ReportSchedule = {
    id: input.id?.trim() || `report-schedule-${randomUUID()}`,
    ownerKey,
    name: input.name.trim(),
    recipientEmails: input.recipientEmails,
    frequency: input.frequency,
    time: input.time,
    timezone: input.timezone,
    dayOfWeek: input.frequency === "weekly" ? input.dayOfWeek ?? null : null,
    dayOfMonth: input.frequency === "monthly" ? input.dayOfMonth ?? null : null,
    schemeCode: input.schemeCode,
    reportKey: input.reportKey,
    reportName: input.reportName,
    reportSnapshot: input.reportSnapshot,
    status: input.status ?? "active",
    nextRunAt,
    createdAt: now,
    updatedAt: now,
    lastRunAt: null,
    lastRunStatus: null,
    lastError: null,
  };
  reportSchedules.push(schedule);
  return schedule;
}

export async function updateSchedule(ownerKey: string, id: string, status: ScheduleStatus) {
  const schedule = await getSchedule(ownerKey, id);
  if (!schedule) return undefined;
  const nextRunAt = status === "active"
    ? nextScheduleRunAt(schedule.frequency as ScheduleFrequency, schedule.time, schedule.timezone, schedule.dayOfWeek ?? 1, schedule.dayOfMonth ?? 1)
    : schedule.nextRunAt;
  schedule.status = status;
  schedule.nextRunAt = nextRunAt;
  schedule.updatedAt = new Date();
  schedule.lastError = null;
  return schedule;
}

export async function deleteSchedule(ownerKey: string, id: string) {
  const index = reportSchedules.findIndex((schedule) => schedule.ownerKey === ownerKey && schedule.id === id);
  if (index < 0) return undefined;
  const [deleted] = reportSchedules.splice(index, 1);
  for (let deliveryIndex = reportDeliveries.length - 1; deliveryIndex >= 0; deliveryIndex -= 1) {
    if (reportDeliveries[deliveryIndex].scheduleId === id) reportDeliveries.splice(deliveryIndex, 1);
  }
  return deleted;
}

export async function runSchedule(schedule: ReportSchedule) {
  if (inFlightSchedules.has(schedule.id)) return;
  inFlightSchedules.add(schedule.id);
  const runAt = new Date();
  const report = generateReport(schedule.reportSnapshot, schedule.reportName, schedule.reportKey, schedule.schemeCode);
  let failure: string | null = null;
  try {
    for (const recipientEmail of schedule.recipientEmails) {
      const deliveryId = randomUUID();
      const delivery: ReportDelivery = {
        id: deliveryId,
        scheduleId: schedule.id,
        recipientEmail,
        status: "sending",
        attemptedAt: runAt,
        sentAt: null,
        providerMessageId: null,
        error: null,
      };
      reportDeliveries.push(delivery);
      try {
        const result = await sendEmail({ to: recipientEmail, ...report });
        delivery.status = "sent";
        delivery.sentAt = new Date();
        delivery.providerMessageId = result.providerMessageId;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failure = failure ? `${failure}; ${recipientEmail}: ${message}` : `${recipientEmail}: ${message}`;
        delivery.status = "failed";
        delivery.error = message;
      }
    }
    const nextRunAt = nextScheduleRunAt(schedule.frequency as ScheduleFrequency, schedule.time, schedule.timezone, schedule.dayOfWeek ?? 1, schedule.dayOfMonth ?? 1, runAt);
    schedule.nextRunAt = nextRunAt;
    schedule.lastRunAt = runAt;
    schedule.lastRunStatus = failure ? "failed" : "sent";
    schedule.lastError = failure;
    schedule.updatedAt = new Date();
  } finally {
    inFlightSchedules.delete(schedule.id);
  }
  if (failure) logger.error({ scheduleId: schedule.id, error: failure }, "Scheduled report delivery failed");
}

export async function processDueSchedules() {
  const now = new Date();
  const due = reportSchedules
    .filter((schedule) => schedule.status === "active" && schedule.nextRunAt <= now)
    .slice(0, 50);
  await Promise.all(due.map((schedule) => runSchedule(schedule)));
}
