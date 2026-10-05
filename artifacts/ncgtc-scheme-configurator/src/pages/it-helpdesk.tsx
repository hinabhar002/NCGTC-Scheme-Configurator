import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Download,
  FileText,
  Filter,
  Inbox,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Ticket,
  UserRound,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { HelpdeskLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { getHelpdeskSession } from '@/lib/helpdesk-auth';
import {
  addHelpdeskComment,
  createHelpdeskTicket,
  fetchHelpdeskMeta,
  fetchHelpdeskTickets,
  type HelpdeskMeta,
  type HelpdeskAttachment,
  type HelpdeskPriority,
  type HelpdeskStatus,
  type HelpdeskTicket,
  createHelpdeskAttachmentObjectUrl,
  downloadHelpdeskReport,
  getHelpdeskReportUrl,
  updateHelpdeskTicket,
  uploadHelpdeskAttachment,
} from '@/data/helpdesk-api';

const priorityLabels: Record<HelpdeskPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

const statusLabels: Record<HelpdeskStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_on_requester: 'Waiting on requester',
  resolved: 'Resolved',
  closed: 'Closed',
};

const blankForm = {
  subject: '',
  description: '',
  category: '',
  priority: 'medium' as HelpdeskPriority,
  schemeCode: '',
  requesterName: '',
  requesterEmail: '',
  assigneeId: '',
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function statusTone(status: HelpdeskStatus) {
  if (status === 'resolved' || status === 'closed') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'in_progress') return 'border-sky-200 bg-sky-50 text-sky-700';
  if (status === 'waiting_on_requester') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-rose-200 bg-rose-50 text-rose-700';
}

function priorityTone(priority: HelpdeskPriority) {
  if (priority === 'urgent') return 'bg-rose-100 text-rose-700';
  if (priority === 'high') return 'bg-orange-100 text-orange-700';
  if (priority === 'medium') return 'bg-amber-100 text-amber-700';
  return 'bg-slate-100 text-slate-600';
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentLink({ ticketId, attachment }: { ticketId: string; attachment: HelpdeskAttachment }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    createHelpdeskAttachmentObjectUrl(ticketId, attachment.id)
      .then((value) => {
        if (!active || !value) return;
        objectUrl = value;
        setUrl(value);
      })
      .catch(() => setUrl(''));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [ticketId, attachment.id]);
  return (
    <a
      key={attachment.id}
      href={url || undefined}
      target="_blank"
      rel="noreferrer"
      aria-disabled={!url}
      className={`inline-flex max-w-full items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 transition-colors ${url ? 'hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700' : 'cursor-wait opacity-60'}`}
    >
      <Paperclip className="h-3.5 w-3.5 shrink-0 text-sky-600" />
      <span className="truncate font-medium">{attachment.name}</span>
      <span className="shrink-0 text-[10px] text-slate-400">{formatFileSize(attachment.size)}</span>
    </a>
  );
}

function AttachmentList({ ticketId, attachments }: { ticketId: string; attachments: HelpdeskAttachment[] }) {
  if (attachments.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {attachments.map((attachment) => <AttachmentLink key={attachment.id} ticketId={ticketId} attachment={attachment} />)}
    </div>
  );
}

function FilePicker({ files, onChange, onRemove, disabled = false }: { files: File[]; onChange: (files: File[]) => void; onRemove: (index: number) => void; disabled?: boolean }) {
  return (
    <div className="space-y-2">
      <label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
        <Paperclip className="h-3.5 w-3.5" />
        Attach files
        <input type="file" multiple disabled={disabled} className="sr-only" onChange={(event) => {
          onChange([...files, ...Array.from(event.target.files || [])]);
          event.currentTarget.value = '';
        }} />
      </label>
      {files.length > 0 && <div className="flex flex-wrap gap-2">{files.map((file, index) => <span key={`${file.name}-${index}`} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] text-slate-600"><span className="max-w-[180px] truncate">{file.name}</span><span className="text-slate-400">{formatFileSize(file.size)}</span><button type="button" onClick={() => onRemove(index)} className="text-slate-400 hover:text-rose-600" aria-label={`Remove ${file.name}`}>×</button></span>)}</div>}
    </div>
  );
}

function Metric({ label, value, caption, icon: Icon, tone }: { label: string; value: number; caption: string; icon: typeof Ticket; tone: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex items-start justify-between"><div><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{value}</p></div><span className={`grid h-9 w-9 place-items-center rounded-lg ${tone}`}><Icon className="h-4 w-4" /></span></div>
      <p className="mt-3 text-[11px] text-slate-400">{caption}</p>
    </div>
  );
}

function isActiveTicket(ticket: HelpdeskTicket) {
  return ticket.status !== 'resolved' && ticket.status !== 'closed';
}

function isOverdueTicket(ticket: HelpdeskTicket, now = Date.now()) {
  return isActiveTicket(ticket) && new Date(ticket.slaDueAt).getTime() < now;
}

function DashboardCard({ title, caption, children, className = '' }: { title: string; caption?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
          {caption && <p className="mt-1 text-[11px] text-slate-400">{caption}</p>}
        </div>
        <BarChart3 className="h-4 w-4 shrink-0 text-sky-600" />
      </div>
      {children}
    </section>
  );
}

function HelpdeskDashboard({ tickets, agents, now, onFilter }: { tickets: HelpdeskTicket[]; agents: HelpdeskMeta['agents']; now: number; onFilter: (key: 'assigneeId' | 'category', value: string) => void }) {
  const dashboard = useMemo(() => {
    const activeTickets = tickets.filter(isActiveTicket);
    const technicianRows = agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      open: tickets.filter((ticket) => ticket.assigneeId === agent.id && ticket.status === 'open').length,
      onHold: tickets.filter((ticket) => ticket.assigneeId === agent.id && ticket.status === 'waiting_on_requester').length,
      overdue: tickets.filter((ticket) => ticket.assigneeId === agent.id && isOverdueTicket(ticket, now)).length,
    }));
    const unassigned = tickets.filter((ticket) => !ticket.assigneeId);
    if (unassigned.length > 0) {
      technicianRows.push({
        id: 'unassigned',
        name: 'Unassigned',
        open: unassigned.filter((ticket) => ticket.status === 'open').length,
        onHold: unassigned.filter((ticket) => ticket.status === 'waiting_on_requester').length,
        overdue: unassigned.filter((ticket) => isOverdueTicket(ticket, now)).length,
      });
    }

    const categoryData = Array.from(new Set(activeTickets.map((ticket) => ticket.category)))
      .map((category) => ({ label: category, count: activeTickets.filter((ticket) => ticket.category === category).length }))
      .sort((left, right) => right.count - left.count)
      .slice(0, 7);

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);
    const weekData = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      const key = date.toISOString().slice(0, 10);
      const dayTickets = tickets.filter((ticket) => ticket.createdAt.slice(0, 10) === key);
      return {
        label: new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(date),
        received: dayTickets.length,
        pending: dayTickets.filter(isActiveTicket).length,
        resolved: dayTickets.filter((ticket) => ticket.status === 'resolved' || ticket.status === 'closed').length,
      };
    });

    const slaData = technicianRows
      .filter((row) => row.overdue > 0)
      .sort((left, right) => right.overdue - left.overdue)
      .slice(0, 7)
      .map((row) => ({ label: row.name.split(' ')[0], overdue: row.overdue }));

    return { technicianRows, categoryData, weekData, slaData, overdueTotal: tickets.filter((ticket) => isOverdueTicket(ticket, now)).length };
  }, [agents, now, tickets]);

  return (
    <div className="mt-6 grid gap-5 xl:grid-cols-2">
      <DashboardCard title="Requests by technician" caption="Open, waiting on requester, and tickets beyond their support deadline">
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.12em] text-slate-400">
                <th className="pb-2 font-semibold">Technician</th>
                <th className="pb-2 text-center font-semibold">Open</th>
                <th className="pb-2 text-center font-semibold">On hold</th>
                <th className="pb-2 text-center font-semibold">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.technicianRows.map((row) => (
                <tr key={row.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-2.5">
                    <button type="button" onClick={() => onFilter('assigneeId', row.id)} className="font-medium text-slate-700 hover:text-sky-700">{row.name}</button>
                  </td>
                  <td className="py-2.5 text-center font-medium text-slate-600">{row.open}</td>
                  <td className="py-2.5 text-center font-medium text-slate-600">{row.onHold}</td>
                  <td className={`py-2.5 text-center font-semibold ${row.overdue > 0 ? 'text-rose-600' : 'text-slate-400'}`}>{row.overdue}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {dashboard.technicianRows.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No technician activity to display.</p>}
        </div>
      </DashboardCard>

      <DashboardCard title="Open requests by category" caption={`${dashboard.categoryData.reduce((sum, item) => sum + item.count, 0)} active requests in the current view`}>
        <div className="mt-3 h-[220px]">
          {dashboard.categoryData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.categoryData} margin={{ top: 8, right: 8, left: -18, bottom: 34 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis dataKey="label" angle={-22} textAnchor="end" interval={0} height={54} tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis allowDecimals={false} width={30} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <Tooltip cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="count" name="Open requests" fill="#1687bd" radius={[4, 4, 0, 0]} onClick={(item) => onFilter('category', String(item.label))} />
              </BarChart>
            </ResponsiveContainer>
          ) : <div className="grid h-full place-items-center text-xs text-slate-400">No open requests in the current view.</div>}
        </div>
      </DashboardCard>

      <DashboardCard title="Requests last 7 days" caption="New requests compared with their current resolution state">
        <div className="mt-3 h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dashboard.weekData} margin={{ top: 8, right: 8, left: -18, bottom: 8 }}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
              <YAxis allowDecimals={false} width={30} tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <Tooltip cursor={{ fill: '#f8fafc' }} />
              <Bar dataKey="received" name="Received" fill="#1687bd" radius={[3, 3, 0, 0]} />
              <Bar dataKey="pending" name="Pending" fill="#7cc7a5" radius={[3, 3, 0, 0]} />
              <Bar dataKey="resolved" name="Resolved" fill="#94a3b8" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </DashboardCard>

      <DashboardCard title="SLA attention by technician" caption={`${dashboard.overdueTotal} active ticket${dashboard.overdueTotal === 1 ? '' : 's'} past the support deadline`}>
        <div className="mt-3 h-[220px]">
          {dashboard.slaData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.slaData} margin={{ top: 8, right: 8, left: -18, bottom: 8 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis allowDecimals={false} width={30} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <Tooltip cursor={{ fill: '#fff7ed' }} />
                <Bar dataKey="overdue" name="Overdue" fill="#e45757" radius={[4, 4, 0, 0]} onClick={(item) => onFilter('assigneeId', dashboard.technicianRows.find((row) => row.name.startsWith(String(item.label)))?.id || '')} />
              </BarChart>
            </ResponsiveContainer>
          ) : <div className="grid h-full place-items-center text-xs text-emerald-600">No active SLA violations.</div>}
        </div>
      </DashboardCard>
    </div>
  );
}

function TicketRow({ ticket, selected, onSelect }: { ticket: HelpdeskTicket; selected: boolean; onSelect: () => void }) {
  const overdue = isOverdueTicket(ticket);
  return (
    <button type="button" onClick={onSelect} className={`w-full border-b border-slate-100 px-4 py-4 text-left transition-colors hover:bg-slate-50 ${selected ? 'bg-sky-50/70 shadow-[inset_3px_0_0_#1687bd]' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono text-[10px] font-bold text-sky-700">{ticket.ticketNumber}</span><span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${priorityTone(ticket.priority)}`}>{priorityLabels[ticket.priority]}</span></div><h3 className="mt-1 truncate text-sm font-semibold text-slate-800">{ticket.subject}</h3><p className="mt-1 truncate text-xs text-slate-500">{ticket.description}</p></div>
        <ChevronRight className={`mt-1 h-4 w-4 shrink-0 ${selected ? 'text-sky-600' : 'text-slate-300'}`} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400"><span>{ticket.schemeCode}</span><span>{ticket.category}</span><span className={overdue ? 'font-semibold text-rose-600' : ''}>{overdue ? 'SLA overdue' : `Due ${formatDate(ticket.slaDueAt)}`}</span><span>Updated {formatDate(ticket.updatedAt)}</span></div>
    </button>
  );
}

function TicketDetails({ ticket, meta, onUpdated, onOpenConversation }: { ticket: HelpdeskTicket; meta: HelpdeskMeta; onUpdated: (ticket: HelpdeskTicket) => void; onOpenConversation: () => void }) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  async function update(field: 'status' | 'priority' | 'category' | 'assigneeId', value: string) {
    setIsSaving(true);
    setError('');
    try {
      onUpdated(await updateHelpdeskTicket(ticket.id, { [field]: value === 'unassigned' ? null : value } as { status?: HelpdeskStatus; priority?: HelpdeskPriority; category?: string; assigneeId?: string | null }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update ticket');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="flex min-h-[640px] flex-col rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="border-b border-slate-200 p-5">
        <div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[11px] font-bold text-sky-700">{ticket.ticketNumber}</p><h2 className="mt-1 text-lg font-bold text-slate-900">{ticket.subject}</h2></div><span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${statusTone(ticket.status)}`}>{statusLabels[ticket.status]}</span></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-[11px] font-semibold text-slate-500">Status<select value={ticket.status} onChange={(event) => void update('status', event.target.value)} disabled={isSaving} className="mt-1.5 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500">{meta.statuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}</select></label>
          <label className="text-[11px] font-semibold text-slate-500">Priority<select value={ticket.priority} onChange={(event) => void update('priority', event.target.value)} disabled={isSaving} className="mt-1.5 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500">{meta.priorities.map((priority) => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}</select></label>
          <label className="text-[11px] font-semibold text-slate-500">Category<select value={ticket.category} onChange={(event) => void update('category', event.target.value)} disabled={isSaving} className="mt-1.5 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500">{meta.categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
          <label className="text-[11px] font-semibold text-slate-500">Assign to<select value={ticket.assigneeId || 'unassigned'} onChange={(event) => void update('assigneeId', event.target.value)} disabled={isSaving} className="mt-1.5 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500"><option value="unassigned">Unassigned</option>{meta.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>
        </div>
        {error && <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Original mail</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{ticket.description}</p><AttachmentList ticketId={ticket.id} attachments={ticket.attachments} /></div>
        <div className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs ${isOverdueTicket(ticket) ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-sky-100 bg-sky-50 text-sky-700'}`}><Clock3 className="h-4 w-4 shrink-0" /><span className="font-semibold">{isOverdueTicket(ticket) ? 'SLA overdue' : 'SLA due'}</span><span>{formatDate(ticket.slaDueAt)}</span></div>
        <div className="grid gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs sm:grid-cols-2"><div><span className="text-slate-400">Requester</span><p className="mt-1 font-semibold text-slate-700">{ticket.requesterName}</p><p className="text-slate-500">{ticket.requesterEmail}</p></div><div><span className="text-slate-400">Scheme / category</span><p className="mt-1 font-semibold text-slate-700">{ticket.schemeCode}</p><p className="text-slate-500">{ticket.category}</p></div></div>
        <div><div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-sky-600" /><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Conversation</p></div><Button type="button" variant="outline" onClick={onOpenConversation} className="h-8 gap-1.5 px-2.5 text-[11px] text-sky-700"><MessageSquare className="h-3.5 w-3.5" />Open full conversation</Button></div><p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-xs text-slate-500">{ticket.comments.length === 0 ? 'No replies yet.' : `${ticket.comments.length} conversation ${ticket.comments.length === 1 ? 'entry' : 'entries'} available.`} <span className="text-slate-400">Open the conversation to read the full history and reply.</span></p></div>
      </div>
      <div className="border-t border-slate-200 p-4"><Button type="button" onClick={onOpenConversation} className="w-full gap-2 bg-sky-600 text-white hover:bg-sky-700"><MessageSquare className="h-4 w-4" />Open full conversation to reply</Button></div>
    </section>
  );
}

function ConversationModal({ ticket, sessionName, onUpdated, onClose }: { ticket: HelpdeskTicket; sessionName: string; onUpdated: (ticket: HelpdeskTicket) => void; onClose: () => void }) {
  const [comment, setComment] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setComment('');
    setFiles([]);
    setError('');
  }, [ticket.id]);

  async function submitComment() {
    if (!comment.trim()) return;
    setIsSaving(true);
    setError('');
    try {
      let current = ticket;
      const attachmentIds: string[] = [];
      for (const file of files) {
        const uploaded = await uploadHelpdeskAttachment(ticket.id, file);
        current = uploaded.ticket;
        attachmentIds.push(uploaded.attachment.id);
      }
      const updated = await addHelpdeskComment(ticket.id, {
        authorName: sessionName,
        authorRole: ticket.status === 'resolved' || ticket.status === 'closed' ? 'IT Helpdesk reply' : 'IT Helpdesk note',
        message: comment.trim(),
        attachmentIds,
      });
      onUpdated(updated || current);
      setComment('');
      setFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add comment');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="conversation-title">
      <section className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-bold text-sky-700">{ticket.ticketNumber}</p>
            <h2 id="conversation-title" className="mt-1 truncate text-lg font-bold text-slate-900">{ticket.subject}</h2>
            <p className="mt-1 text-xs text-slate-500">{ticket.requesterName} · {ticket.requesterEmail}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${statusTone(ticket.status)}`}>{statusLabels[ticket.status]}</span>
            <button type="button" onClick={onClose} className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close conversation">
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="rounded-lg border border-sky-100 bg-sky-50/50 p-4">
            <div className="flex items-center gap-2"><FileText className="h-4 w-4 text-sky-600" /><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-sky-700">Original request</p></div>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{ticket.description}</p>
            <AttachmentList ticketId={ticket.id} attachments={ticket.attachments} />
          </div>
          <div>
            <div className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-sky-600" /><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Full conversation history</p></div>
            <div className="mt-3 space-y-3">
              {ticket.comments.length === 0 ? <p className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-xs text-slate-400">No replies yet. You can send the first response below.</p> : ticket.comments.map((item) => (
                <article key={item.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold text-slate-800">{item.authorName} <span className="font-normal text-slate-400">· {item.authorRole}</span></p><span className="shrink-0 text-[10px] text-slate-400">{formatDate(item.createdAt)}</span></div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.message}</p>
                  {item.attachments && <AttachmentList ticketId={ticket.id} attachments={item.attachments} />}
                </article>
              ))}
            </div>
          </div>
        </div>
        <footer className="border-t border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-3 flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">{ticket.status === 'resolved' || ticket.status === 'closed' ? 'Reply after resolution' : 'Reply / internal note'}</p><p className="mt-1 text-[11px] text-slate-400">Replies are added to this conversation history.</p></div>{(ticket.status === 'resolved' || ticket.status === 'closed') && <span className="text-[10px] text-amber-700">Ticket status stays unchanged</span>}</div>
          <div className="flex gap-2"><Textarea value={comment} onChange={(event) => setComment(event.target.value)} placeholder={ticket.status === 'resolved' || ticket.status === 'closed' ? 'Send a follow-up reply to the requester…' : 'Add an internal note or reply…'} className="min-h-[76px] resize-none bg-white text-xs" /><Button type="button" onClick={() => void submitComment()} disabled={!comment.trim() || isSaving} className="h-10 shrink-0 gap-2 bg-sky-600 text-white hover:bg-sky-700">{isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}Send</Button></div>
          <div className="mt-3"><FilePicker files={files} onChange={setFiles} onRemove={(index) => setFiles((current) => current.filter((_, item) => item !== index))} disabled={isSaving} /></div>
          {error && <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        </footer>
      </section>
    </div>
  );
}

export default function HelpdeskPortal() {
  const { schemes } = useStore();
  const [location] = useLocation();
  const session = getHelpdeskSession();
  const [meta, setMeta] = useState<HelpdeskMeta | null>(null);
  const [tickets, setTickets] = useState<HelpdeskTicket[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [conversationId, setConversationId] = useState('');
  const [filters, setFilters] = useState({ search: '', status: '', category: '', priority: '', schemeCode: '', assigneeId: '', createdFrom: '', createdTo: '' });
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [form, setForm] = useState(blankForm);
  const [createFiles, setCreateFiles] = useState<File[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const viewMine = new URLSearchParams(location.split('?')[1] || '').get('view') === 'mine';
  const selectedTicket = tickets.find((ticket) => ticket.id === selectedId) || tickets[0];
  const conversationTicket = tickets.find((ticket) => ticket.id === conversationId);
  const metrics = useMemo(() => ({
    total: tickets.length,
    open: tickets.filter((ticket) => ticket.status === 'open').length,
    active: tickets.filter((ticket) => ticket.status === 'in_progress').length,
    urgent: tickets.filter((ticket) => ticket.priority === 'urgent' && !['resolved', 'closed'].includes(ticket.status)).length,
  }), [tickets]);

  async function loadTickets(nextFilters = filters) {
    setIsLoading(true);
    setError('');
    try {
      const effectiveFilters = viewMine ? { ...nextFilters, assigneeId: 'agent-001' } : nextFilters;
      const next = await fetchHelpdeskTickets(effectiveFilters);
      setTickets(next);
      setSelectedId((current) => next.some((ticket) => ticket.id === current) ? current : next[0]?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load helpdesk tickets');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    fetchHelpdeskMeta().then(setMeta).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to load helpdesk settings'));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadTickets(); }, 180);
    return () => window.clearTimeout(timer);
  }, [filters.search, filters.status, filters.category, filters.priority, filters.schemeCode, filters.assigneeId, filters.createdFrom, filters.createdTo, viewMine]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function filterFromDashboard(key: 'assigneeId' | 'category', value: string) {
    if (value) updateFilter(key, value);
  }

  async function submitTicket(event: React.FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    try {
      const created = await createHelpdeskTicket({ ...form, ...(form.assigneeId ? { assigneeId: form.assigneeId } : {}) });
      let current = created;
      for (const file of createFiles) {
        current = (await uploadHelpdeskAttachment(created.id, file)).ticket;
      }
      setTickets((items) => [current, ...items.filter((ticket) => ticket.id !== current.id)]);
      setSelectedId(current.id);
      setIsCreateOpen(false);
      setForm(blankForm);
      setCreateFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create ticket');
    } finally {
      setIsSaving(false);
    }
  }

  function replaceTicket(updated: HelpdeskTicket) {
    setTickets((current) => current.map((ticket) => ticket.id === updated.id ? updated : ticket));
  }

  function openTicket(ticketId: string) {
    setSelectedId(ticketId);
    setConversationId(ticketId);
  }

  function reportFilters() {
    return viewMine ? { ...filters, assigneeId: 'agent-001' } : filters;
  }

  return (
    <HelpdeskLayout>
      <div className="mx-auto max-w-[1320px]">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-sky-700">IT support operations</p><h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Ticket workspace</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Triage scheme issues, route requests to the right specialist, and keep every resolution visible.</p></div><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => downloadHelpdeskReport(tickets)} className="gap-2 bg-white"><Download className="h-4 w-4" />Export CSV</Button><Button variant="outline" onClick={() => void loadTickets()} disabled={isLoading} className="gap-2 bg-white"><RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh</Button><Button onClick={() => setIsCreateOpen(true)} className="gap-2 bg-sky-600 text-white hover:bg-sky-700"><Plus className="h-4 w-4" />New ticket</Button></div></div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="All tickets" value={metrics.total} caption="Across every scheme and category" icon={Inbox} tone="bg-slate-100 text-slate-600" /><Metric label="Open" value={metrics.open} caption="Waiting for first response" icon={Ticket} tone="bg-rose-50 text-rose-600" /><Metric label="In progress" value={metrics.active} caption="Being handled by the team" icon={Clock3} tone="bg-sky-50 text-sky-600" /><Metric label="Urgent queue" value={metrics.urgent} caption="Needs immediate attention" icon={AlertCircle} tone="bg-amber-50 text-amber-600" /></div>
         {meta && <HelpdeskDashboard tickets={tickets} agents={meta.agents} now={now} onFilter={filterFromDashboard} />}

        {isCreateOpen && meta && <div className="mt-6 rounded-xl border border-sky-200 bg-white p-5 shadow-[0_8px_30px_rgba(14,116,144,0.08)]"><div className="flex items-center justify-between"><div><h2 className="text-base font-bold text-slate-900">Create support ticket</h2><p className="mt-1 text-xs text-slate-500">Capture enough context for the right scheme owner to act quickly.</p></div><button type="button" onClick={() => setIsCreateOpen(false)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button></div><form onSubmit={submitTicket} className="mt-5 grid gap-4 md:grid-cols-2"><label className="text-xs font-semibold text-slate-600 md:col-span-2">Subject<Input required value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} placeholder="Briefly describe the issue" className="mt-1.5" /></label><label className="text-xs font-semibold text-slate-600 md:col-span-2">Description<Textarea required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Include error messages, affected workflow, and expected behavior" className="mt-1.5 min-h-[100px]" /></label><label className="text-xs font-semibold text-slate-600">Category<select required value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-sky-500"><option value="">Choose category</option>{meta.categories.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="text-xs font-semibold text-slate-600">Scheme<select required value={form.schemeCode} onChange={(event) => setForm({ ...form, schemeCode: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-sky-500"><option value="">Choose scheme</option>{schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} · {scheme.name}</option>)}</select></label><label className="text-xs font-semibold text-slate-600">Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as HelpdeskPriority })} className="mt-1.5 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-sky-500">{meta.priorities.map((item) => <option key={item} value={item}>{priorityLabels[item]}</option>)}</select></label><label className="text-xs font-semibold text-slate-600">Assign now<select value={form.assigneeId} onChange={(event) => setForm({ ...form, assigneeId: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-sky-500"><option value="">Leave unassigned</option>{meta.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.role}</option>)}</select></label><label className="text-xs font-semibold text-slate-600">Requester name<Input required value={form.requesterName} onChange={(event) => setForm({ ...form, requesterName: event.target.value })} className="mt-1.5" /></label><label className="text-xs font-semibold text-slate-600">Requester email<Input required type="email" value={form.requesterEmail} onChange={(event) => setForm({ ...form, requesterEmail: event.target.value })} className="mt-1.5" /></label><div className="md:col-span-2"><p className="mb-1.5 text-xs font-semibold text-slate-600">Attachments</p><FilePicker files={createFiles} onChange={setCreateFiles} onRemove={(index) => setCreateFiles((current) => current.filter((_, item) => item !== index))} disabled={isSaving} /></div><div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>Cancel</Button><Button type="submit" disabled={isSaving} className="gap-2 bg-sky-600 text-white hover:bg-sky-700">{isSaving && <Loader2 className="h-4 w-4 animate-spin" />}Create ticket</Button></div></form></div>}

        {error && <div className="mt-5 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
        <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(360px,0.8fr)_minmax(520px,1.2fr)]">
           <section className="min-h-[640px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]"><div className="border-b border-slate-200 p-4"><div className="flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-900">{viewMine ? 'My assigned tickets' : 'Support queue'}</h2><p className="mt-1 text-xs text-slate-400">{tickets.length} result{tickets.length === 1 ? '' : 's'} · click a row to open the full conversation</p></div><div className="flex items-center gap-2"><Filter className="h-4 w-4 text-slate-400" /><UserRound className="h-4 w-4 text-slate-400" /></div></div><div className="relative mt-4"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input value={filters.search} onChange={(event) => updateFilter('search', event.target.value)} placeholder="Search ticket, subject, requester…" className="pl-9 text-xs" /></div><div className="mt-3 grid grid-cols-2 gap-2"><select value={filters.status} onChange={(event) => updateFilter('status', event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600"><option value="">All statuses</option>{meta?.statuses.map((item) => <option key={item} value={item}>{statusLabels[item]}</option>)}</select><select value={filters.assigneeId} onChange={(event) => updateFilter('assigneeId', event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600"><option value="">All assignees</option><option value="unassigned">Unassigned</option>{meta?.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select><select value={filters.category} onChange={(event) => updateFilter('category', event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600"><option value="">All categories</option>{meta?.categories.map((item) => <option key={item} value={item}>{item}</option>)}</select><select value={filters.schemeCode} onChange={(event) => updateFilter('schemeCode', event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600"><option value="">All schemes</option>{schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code}</option>)}</select><select value={filters.priority} onChange={(event) => updateFilter('priority', event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600"><option value="">All priorities</option>{meta?.priorities.map((item) => <option key={item} value={item}>{priorityLabels[item]}</option>)}</select><label className="relative"><CalendarDays className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-slate-400" /><input type="date" value={filters.createdFrom} onChange={(event) => updateFilter('createdFrom', event.target.value)} className="h-9 w-full rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs text-slate-600" aria-label="Created from" /></label><label className="relative"><CalendarDays className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-slate-400" /><input type="date" value={filters.createdTo} onChange={(event) => updateFilter('createdTo', event.target.value)} className="h-9 w-full rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs text-slate-600" aria-label="Created to" /></label></div><a href={getHelpdeskReportUrl(reportFilters())} download className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-700 hover:text-sky-800"><FileText className="h-3.5 w-3.5" />Download the filtered CSV report</a></div><div>{isLoading ? <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Loading tickets…</div> : tickets.length === 0 ? <div className="px-6 py-16 text-center"><CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" /><p className="mt-3 text-sm font-semibold text-slate-700">Queue is clear</p><p className="mt-1 text-xs leading-5 text-slate-400">No tickets match the current filters.</p></div> : tickets.map((ticket) => <TicketRow key={ticket.id} ticket={ticket} selected={ticket.id === selectedTicket?.id} onSelect={() => openTicket(ticket.id)} />)}</div></section>
           {selectedTicket && meta ? <TicketDetails ticket={selectedTicket} meta={meta} onUpdated={replaceTicket} onOpenConversation={() => setConversationId(selectedTicket.id)} /> : <section className="flex min-h-[640px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center"><div><Ticket className="mx-auto h-10 w-10 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-600">Select a ticket to inspect it</p><p className="mt-1 text-xs text-slate-400">Ticket details, assignment, status, and conversation will appear here.</p></div></section>}
        </div>
         {conversationTicket && <ConversationModal ticket={conversationTicket} sessionName={session?.displayName || 'IT Helpdesk'} onUpdated={replaceTicket} onClose={() => setConversationId('')} />}
      </div>
    </HelpdeskLayout>
  );
}