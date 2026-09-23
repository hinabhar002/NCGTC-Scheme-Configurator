export type HelpdeskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type HelpdeskStatus = 'open' | 'in_progress' | 'waiting_on_requester' | 'resolved' | 'closed';

export interface HelpdeskComment {
  id: string;
  authorName: string;
  authorRole: string;
  message: string;
  attachments?: HelpdeskAttachment[];
  createdAt: string;
}

export interface HelpdeskAttachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
  objectPath: string;
  createdAt: string;
}

export interface HelpdeskTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  category: string;
  priority: HelpdeskPriority;
  status: HelpdeskStatus;
  schemeCode: string;
  requesterName: string;
  requesterEmail: string;
  assigneeId: string | null;
  assigneeName: string | null;
  slaDueAt: string;
  attachments: HelpdeskAttachment[];
  comments: HelpdeskComment[];
  createdAt: string;
  updatedAt: string;
}

export interface HelpdeskAgent {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface HelpdeskMeta {
  categories: string[];
  priorities: HelpdeskPriority[];
  statuses: HelpdeskStatus[];
  agents: HelpdeskAgent[];
}

const API_BASE_PATH = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_PATH}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Helpdesk request failed');
  return body as T;
}

export function fetchHelpdeskMeta() {
  return request<HelpdeskMeta>('/helpdesk/meta');
}

export function fetchHelpdeskTickets(filters?: Record<string, string>) {
  const query = new URLSearchParams(Object.entries(filters || {}).filter(([, value]) => value));
  return request<HelpdeskTicket[]>(`/helpdesk/tickets${query.size ? `?${query.toString()}` : ''}`);
}

export function getHelpdeskReportUrl(filters?: Record<string, string>) {
  const query = new URLSearchParams(Object.entries(filters || {}).filter(([, value]) => value));
  return `${API_BASE_PATH}/helpdesk/tickets/report.csv${query.size ? `?${query.toString()}` : ''}`;
}

export function createHelpdeskTicket(input: {
  subject: string;
  description: string;
  category: string;
  priority: HelpdeskPriority;
  schemeCode: string;
  requesterName: string;
  requesterEmail: string;
  assigneeId?: string;
}) {
  return request<HelpdeskTicket>('/helpdesk/tickets', { method: 'POST', body: JSON.stringify(input) });
}

export function updateHelpdeskTicket(id: string, input: { status?: HelpdeskStatus; priority?: HelpdeskPriority; category?: string; assigneeId?: string | null }) {
  return request<HelpdeskTicket>(`/helpdesk/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
}

export function addHelpdeskComment(id: string, input: { authorName: string; authorRole: string; message: string; attachmentIds?: string[] }) {
  return request<HelpdeskTicket>(`/helpdesk/tickets/${encodeURIComponent(id)}/comments`, { method: 'POST', body: JSON.stringify(input) });
}

export async function uploadHelpdeskAttachment(id: string, file: File) {
  const upload = await request<{
    uploadURL: string;
    objectPath: string;
    metadata: { name: string; size: number; contentType: string };
  }>(`/helpdesk/tickets/${encodeURIComponent(id)}/attachments/request-url`, {
    method: 'POST',
    body: JSON.stringify({
      name: file.name,
      size: file.size,
      contentType: file.type || 'application/octet-stream',
    }),
  });
  const response = await fetch(upload.uploadURL, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
  });
  if (!response.ok) throw new Error('Unable to upload attachment');
  const ticket = await request<HelpdeskTicket>(`/helpdesk/tickets/${encodeURIComponent(id)}/attachments`, {
    method: 'POST',
    body: JSON.stringify({ objectPath: upload.objectPath, ...upload.metadata }),
  });
  return {
    ticket,
    attachment: ticket.attachments[ticket.attachments.length - 1],
  };
}

export function getHelpdeskAttachmentUrl(ticketId: string, attachmentId: string) {
  return `${API_BASE_PATH}/helpdesk/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`;
}