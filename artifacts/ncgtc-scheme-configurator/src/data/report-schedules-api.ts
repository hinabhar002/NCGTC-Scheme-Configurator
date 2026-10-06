import { ReportSchedule } from '@/store/schema';
import { API_BASE_PATH } from "./api-base";

export interface ReportSchedulePayload extends Omit<ReportSchedule, 'id' | 'source' | 'lastRunAt' | 'lastRunStatus' | 'lastError' | 'recentDeliveries'> {
  reportSnapshot: {
    schemeName?: string;
    generatedAt: string;
    disbursements: Array<Record<string, unknown>>;
    npaRecords: Array<Record<string, unknown>>;
    claims: Array<Record<string, unknown>>;
    recoveries: Array<Record<string, unknown>>;
    submissions: Array<Record<string, unknown>>;
  };
}

function headers() {
  return {
    'Content-Type': 'application/json',
    'X-Admin-Id': 'demo-administrator',
  };
}

async function readError(response: Response) {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error || `Request failed (${response.status})`;
  } catch {
    return `Request failed (${response.status})`;
  }
}

export async function fetchServerReportSchedules(): Promise<ReportSchedule[]> {
  const response = await fetch(`${API_BASE_PATH}/report-schedules`, { headers: headers() });
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { schedules: ReportSchedule[] };
  return body.schedules.map((schedule) => ({ ...schedule, source: 'server' }));
}

export async function createServerReportSchedule(payload: ReportSchedulePayload): Promise<ReportSchedule> {
  const response = await fetch(`${API_BASE_PATH}/report-schedules`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { schedule: ReportSchedule };
  return { ...body.schedule, source: 'server' };
}

export async function updateServerReportSchedule(id: string, status: ReportSchedule['status']): Promise<ReportSchedule> {
  const response = await fetch(`${API_BASE_PATH}/report-schedules/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ status }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { schedule: ReportSchedule };
  return { ...body.schedule, source: 'server' };
}

export async function deleteServerReportSchedule(id: string) {
  const response = await fetch(`${API_BASE_PATH}/report-schedules/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: headers(),
  });
  if (!response.ok) throw new Error(await readError(response));
}

export async function runServerReportSchedule(id: string): Promise<ReportSchedule[]> {
  const response = await fetch(`${API_BASE_PATH}/report-schedules/${encodeURIComponent(id)}/run`, {
    method: 'POST',
    headers: headers(),
  });
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { schedules: ReportSchedule[] };
  return body.schedules.map((schedule) => ({ ...schedule, source: 'server' }));
}