import { createLocalId, readBrowserValue, writeBrowserValue } from '@/data/browser-store';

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

const STORAGE_KEY = 'ncgtc-helpdesk-tickets';
const ATTACHMENT_DB = 'ncgtc-local-attachments';
const ATTACHMENT_STORE = 'files';
const meta: HelpdeskMeta = {
  categories: ['API Access', 'Scheme Configuration', 'Submission', 'Disbursement', 'Claims & Recovery', 'Account & Access', 'Technical Issue', 'Other'],
  priorities: ['low', 'medium', 'high', 'urgent'],
  statuses: ['open', 'in_progress', 'waiting_on_requester', 'resolved', 'closed'],
  agents: [
    { id: 'agent-001', name: 'Anita Rao', email: 'anita.rao@ncgtc.in', role: 'Platform support' },
    { id: 'agent-002', name: 'Rahul Menon', email: 'rahul.menon@ncgtc.in', role: 'Scheme operations' },
    { id: 'agent-003', name: 'Priya Shah', email: 'priya.shah@ncgtc.in', role: 'API and integrations' },
    { id: 'agent-004', name: 'Vikram Singh', email: 'vikram.singh@ncgtc.in', role: 'Claims and disbursement' },
  ],
};

const sampleTickets: HelpdeskTicket[] = [
  {
    id: 'ticket-local-api-1', ticketNumber: 'HD-2026-1042', subject: 'Sandbox API request returns a validation error',
    description: 'We are testing the application submission example and need help checking the borrower and loan fields.',
    category: 'API Access', priority: 'high', status: 'in_progress', schemeCode: 'CGFEL',
    requesterName: 'Demo MLI Operator', requesterEmail: 'mli.operator@example.in',
    assigneeId: 'agent-003', assigneeName: 'Priya Shah', slaDueAt: '2026-10-08T10:00:00.000Z',
    attachments: [], comments: [{ id: 'comment-local-api-1', authorName: 'Priya Shah', authorRole: 'API and integrations', message: 'Please use the sample JSON shown in the API collection and confirm the application ID is unique.', createdAt: '2026-10-02T09:30:00.000Z' }],
    createdAt: '2026-10-02T08:00:00.000Z', updatedAt: '2026-10-02T09:30:00.000Z',
  },
  {
    id: 'ticket-local-config-1', ticketNumber: 'HD-2026-1036', subject: 'Scheme preview is not showing the latest changes',
    description: 'The scheme was updated in the configurator. Please advise how to refresh the public preview.',
    category: 'Scheme Configuration', priority: 'medium', status: 'waiting_on_requester', schemeCode: 'CGFMU',
    requesterName: 'Demo Scheme Administrator', requesterEmail: 'scheme.admin@example.in',
    assigneeId: 'agent-002', assigneeName: 'Rahul Menon', slaDueAt: '2026-10-07T12:00:00.000Z',
    attachments: [], comments: [], createdAt: '2026-10-01T11:15:00.000Z', updatedAt: '2026-10-03T07:45:00.000Z',
  },
  {
    id: 'ticket-local-submission-1', ticketNumber: 'HD-2026-1028', subject: 'Bulk upload needs a review',
    description: 'A sample upload contains rows that were marked for review. Please help identify the validation messages.',
    category: 'Submission', priority: 'low', status: 'open', schemeCode: 'CGSE',
    requesterName: 'Demo Bank Maker', requesterEmail: 'bank.maker@example.in',
    assigneeId: null, assigneeName: null, slaDueAt: '2026-10-09T14:00:00.000Z',
    attachments: [], comments: [], createdAt: '2026-09-30T14:00:00.000Z', updatedAt: '2026-09-30T14:00:00.000Z',
  },
];

function tickets(): HelpdeskTicket[] {
  return readBrowserValue<HelpdeskTicket[]>(STORAGE_KEY, sampleTickets);
}

function saveTickets(next: HelpdeskTicket[]) {
  writeBrowserValue(STORAGE_KEY, next);
}

function dueAt(createdAt: string, priority: HelpdeskPriority, category: string) {
  const hoursByPriority: Record<HelpdeskPriority, number> = { low: 120, medium: 72, high: 48, urgent: 24 };
  const categoryCap = category === 'API Access' || category === 'Technical Issue' ? 48
    : category === 'Other' ? 120 : 72;
  return new Date(new Date(createdAt).getTime() + Math.min(hoursByPriority[priority], categoryCap) * 60 * 60 * 1000).toISOString();
}

function openAttachmentDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser does not support local attachment storage.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(ATTACHMENT_DB, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ATTACHMENT_STORE)) database.createObjectStore(ATTACHMENT_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local attachment storage.'));
  });
}

async function saveAttachmentBytes(objectPath: string, file: File) {
  const database = await openAttachmentDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(ATTACHMENT_STORE, 'readwrite');
      transaction.objectStore(ATTACHMENT_STORE).put(file, objectPath);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save this attachment in the browser.'));
      transaction.onabort = () => reject(transaction.error || new Error('Attachment saving was cancelled.'));
    });
  } finally {
    database.close();
  }
}

export async function createHelpdeskAttachmentObjectUrl(ticketId: string, attachmentId: string): Promise<string | null> {
  const attachment = tickets().find((ticket) => ticket.id === ticketId)?.attachments.find((item) => item.id === attachmentId);
  if (!attachment) return null;
  const database = await openAttachmentDatabase();
  try {
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const request = database.transaction(ATTACHMENT_STORE, 'readonly').objectStore(ATTACHMENT_STORE).get(attachment.objectPath);
      request.onsuccess = () => resolve(request.result as Blob | undefined);
      request.onerror = () => reject(request.error || new Error('Could not read this attachment.'));
    });
    return blob ? URL.createObjectURL(blob) : null;
  } finally {
    database.close();
  }
}

export function fetchHelpdeskMeta(): Promise<HelpdeskMeta> {
  return Promise.resolve(meta);
}

function filteredTickets(filters?: Record<string, string>): HelpdeskTicket[] {
  const query = filters || {};
  const needle = query.search?.trim().toLowerCase();
  return tickets().filter((ticket) => {
    if (query.status && ticket.status !== query.status) return false;
    if (query.category && ticket.category !== query.category) return false;
    if (query.priority && ticket.priority !== query.priority) return false;
    if (query.schemeCode && ticket.schemeCode.toUpperCase() !== query.schemeCode.toUpperCase()) return false;
    if (query.assigneeId === 'unassigned' && ticket.assigneeId) return false;
    if (query.assigneeId && query.assigneeId !== 'unassigned' && ticket.assigneeId !== query.assigneeId) return false;
    if (needle && ![ticket.ticketNumber, ticket.subject, ticket.requesterName, ticket.requesterEmail].some((value) => value.toLowerCase().includes(needle))) return false;
    if (query.createdFrom && ticket.createdAt.slice(0, 10) < query.createdFrom) return false;
    if (query.createdTo && ticket.createdAt.slice(0, 10) > query.createdTo) return false;
    if (query.updatedFrom && ticket.updatedAt.slice(0, 10) < query.updatedFrom) return false;
    if (query.updatedTo && ticket.updatedAt.slice(0, 10) > query.updatedTo) return false;
    return true;
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 500);
}

export function fetchHelpdeskTickets(filters?: Record<string, string>): Promise<HelpdeskTicket[]> {
  return Promise.resolve(filteredTickets(filters));
}

function csvCell(value: unknown) {
  return `"${String(value ?? '').replaceAll('"', '""').replace(/\r?\n/g, ' ')}"`;
}

export function downloadHelpdeskReport(records: HelpdeskTicket[]) {
  const headers = ['Ticket ID', 'Subject', 'Requester Name', 'Requester Email', 'Status', 'Priority', 'Category', 'Scheme', 'Assigned To', 'Created Date', 'Updated Date', 'SLA Due Date', 'Comments', 'Attachments'];
  const rows = records.map((ticket) => [
    ticket.ticketNumber, ticket.subject, ticket.requesterName, ticket.requesterEmail,
    ticket.status, ticket.priority, ticket.category, ticket.schemeCode,
    ticket.assigneeName || 'Unassigned', ticket.createdAt, ticket.updatedAt, ticket.slaDueAt,
    ticket.comments.length, ticket.attachments.length,
  ].map(csvCell).join(','));
  const blob = new Blob([[headers.map(csvCell).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `helpdesk-tickets-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function getHelpdeskReportUrl(filters?: Record<string, string>) {
  const records = filteredTickets(filters);
  const headers = ['Ticket ID', 'Subject', 'Requester Name', 'Requester Email', 'Status', 'Priority', 'Category', 'Scheme', 'Assigned To', 'Created Date', 'Updated Date', 'SLA Due Date', 'Comments', 'Attachments'];
  const rows = records.map((ticket) => [
    ticket.ticketNumber, ticket.subject, ticket.requesterName, ticket.requesterEmail,
    ticket.status, ticket.priority, ticket.category, ticket.schemeCode,
    ticket.assigneeName || 'Unassigned', ticket.createdAt, ticket.updatedAt, ticket.slaDueAt,
    ticket.comments.length, ticket.attachments.length,
  ].map(csvCell).join(','));
  const csv = [headers.map(csvCell).join(','), ...rows].join('\r\n');
  return `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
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
  const now = new Date().toISOString();
  const assignee = meta.agents.find((agent) => agent.id === input.assigneeId);
  const list = tickets();
  const sequence = list.length + 1043;
  const record: HelpdeskTicket = {
    id: createLocalId('ticket'),
    ticketNumber: `HD-${new Date().getUTCFullYear()}-${String(sequence).padStart(4, '0')}`,
    subject: input.subject.trim(),
    description: input.description.trim(),
    category: input.category,
    priority: input.priority,
    status: 'open',
    schemeCode: input.schemeCode.trim().toUpperCase(),
    requesterName: input.requesterName.trim(),
    requesterEmail: input.requesterEmail.trim(),
    assigneeId: assignee?.id ?? null,
    assigneeName: assignee?.name ?? null,
    slaDueAt: dueAt(now, input.priority, input.category),
    attachments: [],
    comments: [],
    createdAt: now,
    updatedAt: now,
  };
  saveTickets([record, ...list]);
  return Promise.resolve(record);
}

export function updateHelpdeskTicket(id: string, input: { status?: HelpdeskStatus; priority?: HelpdeskPriority; category?: string; assigneeId?: string | null }) {
  const list = tickets();
  const existing = list.find((ticket) => ticket.id === id);
  if (!existing) return Promise.reject(new Error('Helpdesk ticket not found.'));
  const assigneeId = input.assigneeId === undefined ? existing.assigneeId : input.assigneeId;
  const assignee = meta.agents.find((agent) => agent.id === assigneeId);
  const now = new Date().toISOString();
  const updated = {
    ...existing,
    ...input,
    assigneeId: assignee?.id ?? null,
    assigneeName: assignee?.name ?? null,
    slaDueAt: dueAt(existing.createdAt, input.priority ?? existing.priority, input.category ?? existing.category),
    updatedAt: now,
  };
  saveTickets(list.map((ticket) => ticket.id === id ? updated : ticket));
  return Promise.resolve(updated);
}

export function addHelpdeskComment(id: string, input: { authorName: string; authorRole: string; message: string; attachmentIds?: string[] }) {
  const list = tickets();
  const existing = list.find((ticket) => ticket.id === id);
  if (!existing) return Promise.reject(new Error('Helpdesk ticket not found.'));
  if (!input.message.trim()) return Promise.reject(new Error('A comment message is required.'));
  const attached = existing.attachments.filter((attachment) => input.attachmentIds?.includes(attachment.id));
  const now = new Date().toISOString();
  const updated: HelpdeskTicket = {
    ...existing,
    comments: [...existing.comments, {
      id: createLocalId('comment'), authorName: input.authorName.trim(), authorRole: input.authorRole.trim(),
      message: input.message.trim(), attachments: attached, createdAt: now,
    }],
    updatedAt: now,
  };
  saveTickets(list.map((ticket) => ticket.id === id ? updated : ticket));
  return Promise.resolve(updated);
}

export async function uploadHelpdeskAttachment(id: string, file: File) {
  const list = tickets();
  const existing = list.find((ticket) => ticket.id === id);
  if (!existing) throw new Error('Helpdesk ticket not found.');
  const attachmentId = createLocalId('attachment');
  const objectPath = `${id}/${attachmentId}`;
  await saveAttachmentBytes(objectPath, file);
  const now = new Date().toISOString();
  const attachment: HelpdeskAttachment = {
    id: attachmentId, name: file.name, size: file.size,
    contentType: file.type || 'application/octet-stream', objectPath, createdAt: now,
  };
  const updated = { ...existing, attachments: [...existing.attachments, attachment], updatedAt: now };
  saveTickets(list.map((ticket) => ticket.id === id ? updated : ticket));
  return { ticket: updated, attachment };
}