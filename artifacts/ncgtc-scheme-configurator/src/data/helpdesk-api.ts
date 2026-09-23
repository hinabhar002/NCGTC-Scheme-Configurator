export type HelpdeskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type HelpdeskStatus = 'open' | 'in_progress' | 'waiting_on_requester' | 'resolved' | 'closed';

export interface HelpdeskComment {
  id: string;
  authorName: string;
  authorRole: string;
  message: string;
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

export function updateHelpdeskTicket(id: string, input: { status?: HelpdeskStatus; priority?: HelpdeskPriority; assigneeId?: string | null }) {
  return request<HelpdeskTicket>(`/helpdesk/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
}

export function addHelpdeskComment(id: string, input: { authorName: string; authorRole: string; message: string }) {
  return request<HelpdeskTicket>(`/helpdesk/tickets/${encodeURIComponent(id)}/comments`, { method: 'POST', body: JSON.stringify(input) });
}