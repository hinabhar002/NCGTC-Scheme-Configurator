import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowUpRight,
  BadgeIndianRupee,
  CalendarClock,
  Check,
  ClipboardCheck,
  Download,
  FileCheck2,
  FileWarning,
  History,
  Mail,
  Landmark,
  Plus,
  Play,
  Pause,
  RefreshCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AdminLayout } from '@/components/layouts';
import { SubmissionDetailsDialog } from '@/components/submission-details-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useStore } from '@/store';
import { Claim, Disbursement, NpaRecord, Recovery, ReportSchedule, ReportScheduleFrequency, Scheme } from '@/store/schema';
import { fetchSubmissionTotals } from '@/data/api-collection';
import { downloadMliSchemeSubmissionReport, submissionReportModuleKey } from '@/data/scheme-submission-report';
import { getSchemeModuleOptions } from '@/data/scheme-module-selection';
import type { SubmissionSummaryRow } from '@workspace/api-client-react';
import { getReportsForScheme } from '@/data/report-catalog';
import { useAuth } from '@workspace/replit-auth-web';
import {
  fallbackReferenceSnapshot,
  fetchReferenceSnapshots,
  importReferenceSnapshot,
  setDemoOperationsEnabled,
  type ReferenceSnapshot,
} from '@/data/ncgtc-reference-api';
import {
  createServerReportSchedule,
  deleteServerReportSchedule,
  fetchServerReportSchedules,
  runServerReportSchedule,
  updateServerReportSchedule,
  type ReportSchedulePayload,
} from '@/data/report-schedules-api';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);

const formatCompactAmount = (amount: number) => {
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} L`;
  return formatCurrency(amount);
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value));

const today = () => new Date().toISOString().slice(0, 10);

const modules = {
  '/admin/disbursement': {
    key: 'disbursement',
    title: 'Disbursement',
    eyebrow: 'Operations / Fund flow',
    description: 'Capture and verify lender disbursement files before they enter the guarantee ledger.',
    icon: BadgeIndianRupee,
  },
  '/admin/npa-marking': {
    key: 'npa-marking',
    title: 'NPA marking',
    eyebrow: 'Operations / Portfolio health',
    description: 'Mark borrower accounts that have crossed the scheme’s NPA threshold and keep an auditable reason.',
    icon: ShieldAlert,
  },
  '/admin/npa-standardization': {
    key: 'npa-standardization',
    title: 'NPA standardization',
    eyebrow: 'Operations / Portfolio health',
    description: 'Review NPA flags, resolve exceptions, and standardize the status sent by member lending institutions.',
    icon: SlidersHorizontal,
  },
  '/admin/claims': {
    key: 'claims',
    title: 'Claims',
    eyebrow: 'Operations / Guarantee servicing',
    description: 'Register, review, approve and track guarantee claims from submission to payment.',
    icon: FileCheck2,
  },
  '/admin/recovery': {
    key: 'recovery',
    title: 'Recovery / refund',
    eyebrow: 'Operations / Post-claim',
    description: 'Record recovery inflows and refunds, then reconcile settled amounts against claims.',
    icon: RefreshCcw,
  },
  '/admin/reports': {
    key: 'reports',
    title: 'Reports',
    eyebrow: 'Operations / Oversight',
    description: 'Review scheme performance, exposure, claims movement and recovery outcomes in one place.',
    icon: TrendingUp,
  },
  '/admin/submissions': {
    key: 'submissions',
    title: 'Report and MIS',
    eyebrow: 'Operations / Intake review',
    description: 'Track staged submissions and download committed MLI response reports by scheme and module.',
    icon: ClipboardCheck,
  },
} as const;

type ModuleKey = keyof typeof modules;

function StatusPill({ children, tone = 'neutral' }: { children: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }) {
  const colors = {
    neutral: 'bg-slate-100 text-slate-700',
    success: 'bg-emerald-50 text-emerald-700',
    warning: 'bg-amber-50 text-amber-700',
    danger: 'bg-rose-50 text-rose-700',
    info: 'bg-sky-50 text-sky-700',
  };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${colors[tone]}`}>{children.replaceAll('_', ' ')}</span>;
}

function Metric({ label, value, detail, icon: Icon, tone = 'blue', onClick }: { label: string; value: string; detail: string; icon: typeof Landmark; tone?: 'blue' | 'orange' | 'green' | 'red'; onClick?: () => void }) {
  const colors = { blue: 'bg-blue-50 text-primary', orange: 'bg-orange-50 text-orange-600', green: 'bg-emerald-50 text-emerald-600', red: 'bg-rose-50 text-rose-600' };
  const content = (
    <Card className="border-slate-200 shadow-sm">
      <CardContent className="flex items-start justify-between p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-950">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{detail}</p>
        </div>
        <div className={`rounded-xl p-3 ${colors[tone]}`}><Icon className="h-5 w-5" /></div>
      </CardContent>
    </Card>
  );
  return onClick
    ? <button type="button" onClick={onClick} className="rounded-xl text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">{content}</button>
    : content;
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="space-y-1.5">
      <span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

function SchemeSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { schemes } = useStore();
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20">
      <option value="">Select scheme</option>
      {schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} · {scheme.name}</option>)}
    </select>
  );
}

function ActionNotice({ message, onClose }: { message: string; onClose: () => void }) {
  if (!message) return null;
  return (
    <div className="mb-5 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
      <span className="flex items-center gap-2"><Check className="h-4 w-4" />{message}</span>
      <button onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
    </div>
  );
}

function ModuleHeader({ config }: { config: (typeof modules)[ModuleKey] }) {
  const Icon = config.icon;
  return (
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{config.eyebrow}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{config.title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">{config.description}</p>
      </div>
      <div className="hidden rounded-2xl bg-primary/10 p-3 text-primary sm:block"><Icon className="h-6 w-6" /></div>
    </div>
  );
}

function DisbursementModule() {
  const { disbursements, addDisbursement, updateDisbursement } = useStore();
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ schemeCode: 'CGFEL', mliName: '', borrowerCount: '', amount: '', disbursedOn: today() });
  const filtered = disbursements.filter((item) => `${item.schemeCode} ${item.mliName}`.toLowerCase().includes(query.toLowerCase()));
  const total = disbursements.reduce((sum, item) => sum + item.amount, 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.mliName || !form.borrowerCount || !form.amount) return;
    addDisbursement({ id: `dis-${Date.now()}`, schemeCode: form.schemeCode, mliName: form.mliName, borrowerCount: Number(form.borrowerCount), amount: Number(form.amount), disbursedOn: form.disbursedOn, status: 'submitted' });
    setForm({ schemeCode: 'CGFEL', mliName: '', borrowerCount: '', amount: '', disbursedOn: today() });
    setNotice('Disbursement record submitted for verification.');
  }

  return (
    <>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Reported this cycle" value={formatCurrency(total)} detail={`${disbursements.length} lender files`} icon={BadgeIndianRupee} />
        <Metric label="Borrowers covered" value={disbursements.reduce((sum, item) => sum + item.borrowerCount, 0).toLocaleString('en-IN')} detail="Across submitted files" icon={Landmark} tone="orange" />
        <Metric label="Needs attention" value={disbursements.filter((item) => item.status === 'flagged').length.toString()} detail="Flagged for review" icon={FileWarning} tone="red" />
      </div>
      <ActionNotice message={notice} onClose={() => setNotice('')} />
      <Card className="mb-6 border-slate-200 shadow-sm">
        <CardHeader><CardTitle className="text-base">New disbursement record</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            <Field label="Scheme"><SchemeSelect value={form.schemeCode} onChange={(value) => setForm({ ...form, schemeCode: value })} /></Field>
            <Field label="MLI / bank"><Input value={form.mliName} onChange={(event) => setForm({ ...form, mliName: event.target.value })} placeholder="e.g. State Bank of India" /></Field>
            <Field label="Borrowers"><Input type="number" min="1" value={form.borrowerCount} onChange={(event) => setForm({ ...form, borrowerCount: event.target.value })} placeholder="0" /></Field>
            <Field label="Amount (INR)"><Input type="number" min="0" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder="0" /></Field>
            <div className="flex items-end"><Button type="submit" className="w-full gap-2"><Plus className="h-4 w-4" />Add record</Button></div>
          </form>
        </CardContent>
      </Card>
      <DataTableToolbar query={query} setQuery={setQuery} placeholder="Search scheme or lender..." />
      <Card className="mt-3 overflow-hidden border-slate-200 shadow-sm">
        <SimpleTable headers={['Scheme', 'MLI / bank', 'Borrowers', 'Amount', 'Date', 'Status', '']}>
          {filtered.map((item) => (
            <tr key={item.id} className="border-t border-slate-100">
              <td className="font-semibold">{item.schemeCode}</td><td>{item.mliName}</td><td>{item.borrowerCount.toLocaleString('en-IN')}</td><td className="font-medium">{formatCurrency(item.amount)}</td><td>{formatDate(item.disbursedOn)}</td>
              <td><StatusPill tone={item.status === 'verified' ? 'success' : item.status === 'flagged' ? 'danger' : 'warning'}>{item.status}</StatusPill></td>
              <td className="text-right">{item.status === 'submitted' && <Button variant="outline" size="sm" onClick={() => { updateDisbursement(item.id, { ...item, status: 'verified' }); setNotice('Disbursement marked as verified.'); }}>Verify</Button>}</td>
            </tr>
          ))}
        </SimpleTable>
      </Card>
    </>
  );
}

function NpaModule({ standardization = false }: { standardization?: boolean }) {
  const { npaRecords, addNpaRecord, updateNpaRecord } = useStore();
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState({ schemeCode: 'CGFEL', borrowerName: '', mliName: '', outstanding: '', reason: '90+ days overdue' });
  const filtered = npaRecords.filter((item) => `${item.borrowerName} ${item.mliName} ${item.schemeCode}`.toLowerCase().includes(query.toLowerCase()));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.borrowerName || !form.mliName || !form.outstanding) return;
    addNpaRecord({ id: `npa-${Date.now()}`, ...form, outstanding: Number(form.outstanding), markedOn: today(), status: 'npa' });
    setForm({ schemeCode: 'CGFEL', borrowerName: '', mliName: '', outstanding: '', reason: '90+ days overdue' });
    setNotice('Account marked as NPA and added to the review queue.');
  }

  return (
    <>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Review queue" value={npaRecords.filter((item) => item.status === 'under_review').length.toString()} detail="Accounts needing review" icon={ClipboardCheck} tone="orange" />
        <Metric label="NPA outstanding" value={formatCurrency(npaRecords.filter((item) => item.status === 'npa').reduce((sum, item) => sum + item.outstanding, 0))} detail="Current flagged exposure" icon={ShieldAlert} tone="red" />
        <Metric label="Standardized" value={npaRecords.filter((item) => item.status === 'standard').length.toString()} detail="Accounts cleared" icon={Check} tone="green" />
      </div>
      <ActionNotice message={notice} onClose={() => setNotice('')} />
      {!standardization && (
        <Card className="mb-6 border-slate-200 shadow-sm">
          <CardHeader><CardTitle className="text-base">Mark a new NPA</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
              <Field label="Scheme"><SchemeSelect value={form.schemeCode} onChange={(value) => setForm({ ...form, schemeCode: value })} /></Field>
              <Field label="Borrower / account"><Input value={form.borrowerName} onChange={(event) => setForm({ ...form, borrowerName: event.target.value })} placeholder="Borrower name" /></Field>
              <Field label="MLI / bank"><Input value={form.mliName} onChange={(event) => setForm({ ...form, mliName: event.target.value })} placeholder="Lender name" /></Field>
              <Field label="Outstanding (INR)"><Input type="number" min="0" value={form.outstanding} onChange={(event) => setForm({ ...form, outstanding: event.target.value })} placeholder="0" /></Field>
              <div className="flex items-end"><Button type="submit" className="w-full gap-2"><ShieldAlert className="h-4 w-4" />Mark NPA</Button></div>
            </form>
          </CardContent>
        </Card>
      )}
      <DataTableToolbar query={query} setQuery={setQuery} placeholder="Search borrower, lender or scheme..." />
      <Card className="mt-3 overflow-hidden border-slate-200 shadow-sm">
        <SimpleTable headers={['Account', 'Scheme', 'MLI / bank', 'Outstanding', 'Marked on', 'Status', 'Action']}>
          {filtered.map((item) => (
            <tr key={item.id} className="border-t border-slate-100">
              <td><p className="font-semibold">{item.borrowerName}</p><p className="text-xs text-slate-400">{item.reason}</p></td><td>{item.schemeCode}</td><td>{item.mliName}</td><td className="font-medium">{formatCurrency(item.outstanding)}</td><td>{formatDate(item.markedOn)}</td>
              <td><StatusPill tone={item.status === 'npa' ? 'danger' : item.status === 'under_review' ? 'warning' : 'success'}>{item.status}</StatusPill></td>
              <td className="text-right">{standardization && item.status !== 'standard' && <Button variant="outline" size="sm" onClick={() => { updateNpaRecord(item.id, { ...item, status: 'standard' }); setNotice('Account standardized and removed from the review queue.'); }}>Standardize</Button>}</td>
            </tr>
          ))}
        </SimpleTable>
      </Card>
    </>
  );
}

function ClaimsModule() {
  const { claims, addClaim, updateClaim, submissions, schemes, mlis, refreshSubmissions, updateSubmissionDecision } = useStore();
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState({ claimNumber: '', schemeCode: 'CGFEL', mliName: '', claimAmount: '' });
  const [decisionBusyId, setDecisionBusyId] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const filtered = claims.filter((item) => `${item.claimNumber} ${item.mliName} ${item.schemeCode}`.toLowerCase().includes(query.toLowerCase()));
  const openClaims = claims.filter((claim) => !['paid', 'rejected'].includes(claim.status));
  const submittedClaims = submissions.filter((submission) => {
    const scheme = schemes.find((item) => item.code === submission.schemeCode);
    const hasClaimFlow = scheme?.fields?.some((field) => field.flow.toLowerCase().includes('claim'));
    return Boolean(hasClaimFlow && submission.moduleId?.toLowerCase().includes('claim'));
  });

  useEffect(() => {
    void refreshSubmissions().catch((error: unknown) => {
      setDecisionError(error instanceof Error ? error.message : 'Could not load submitted claims.');
    });
  }, [refreshSubmissions]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.claimNumber || !form.mliName || !form.claimAmount) return;
    addClaim({ id: `clm-${Date.now()}`, ...form, claimAmount: Number(form.claimAmount), submittedOn: today(), status: 'submitted' });
    setForm({ claimNumber: '', schemeCode: 'CGFEL', mliName: '', claimAmount: '' });
    setNotice('Claim submitted to the review queue.');
  }

  function moveClaim(claim: Claim) {
    const next: Claim['status'] = claim.status === 'submitted' ? 'under_review' : claim.status === 'under_review' ? 'approved' : claim.status === 'approved' ? 'paid' : claim.status;
    if (next !== claim.status) {
      updateClaim(claim.id, { ...claim, status: next });
      setNotice(`Claim ${claim.claimNumber} moved to ${next.replaceAll('_', ' ')}.`);
    }
  }

  async function decideClaim(submissionId: string, decision: 'approved' | 'rejected') {
    setDecisionBusyId(submissionId);
    setDecisionError('');
    try {
      await updateSubmissionDecision(submissionId, decision);
      setNotice(`Submitted claim ${decision}.`);
    } catch (error) {
      setDecisionError(error instanceof Error ? error.message : 'Could not save the claim decision.');
    } finally {
      setDecisionBusyId('');
    }
  }

  return (
    <>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Open claims" value={openClaims.length.toString()} detail="Across active schemes" icon={FileCheck2} tone="orange" />
        <Metric label="Under review" value={claims.filter((claim) => claim.status === 'under_review').length.toString()} detail="Awaiting assessment" icon={ClipboardCheck} />
        <Metric label="Paid this cycle" value={formatCurrency(claims.filter((claim) => claim.status === 'paid').reduce((sum, claim) => sum + claim.claimAmount, 0))} detail="Settled guarantee claims" icon={BadgeIndianRupee} tone="green" />
      </div>
      <ActionNotice message={notice} onClose={() => setNotice('')} />
      <Card className="mb-6 border-slate-200 shadow-sm">
        <CardHeader><CardTitle className="text-base">Register a claim</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            <Field label="Claim number"><Input value={form.claimNumber} onChange={(event) => setForm({ ...form, claimNumber: event.target.value })} placeholder="CLM-2026-0001" /></Field>
            <Field label="Scheme"><SchemeSelect value={form.schemeCode} onChange={(value) => setForm({ ...form, schemeCode: value })} /></Field>
            <Field label="MLI / bank"><Input value={form.mliName} onChange={(event) => setForm({ ...form, mliName: event.target.value })} placeholder="Lender name" /></Field>
            <Field label="Claim amount (INR)"><Input type="number" min="0" value={form.claimAmount} onChange={(event) => setForm({ ...form, claimAmount: event.target.value })} placeholder="0" /></Field>
            <div className="flex items-end"><Button type="submit" className="w-full gap-2"><Plus className="h-4 w-4" />Register claim</Button></div>
          </form>
        </CardContent>
      </Card>
      <section className="mb-6">
        <div className="mb-3">
          <h3 className="text-base font-semibold text-slate-900">Submitted claims</h3>
          <p className="mt-1 text-sm text-slate-500">Record NCGTC’s decision separately from the MLI-submitted response.</p>
        </div>
        {decisionError && <p role="alert" className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{decisionError}</p>}
        <Card className="overflow-hidden border-slate-200 shadow-sm">
          {submittedClaims.length ? (
            <SimpleTable headers={['Scheme', 'CGPAN', 'MLI / bank', 'Submitted', 'NCGTC decision', 'Action']}>
              {submittedClaims.map((submission) => (
                <tr key={submission.id} className="border-t border-slate-100">
                  <td className="font-semibold">{submission.schemeCode}</td>
                  <td className="max-w-40 break-all text-xs">{submission.cgpan || 'No CGPAN'}</td>
                  <td>{mlis.find((mli) => mli.id === submission.mliId)?.bankName || submission.mliId || 'NCGTC entry'}</td>
                  <td>{formatDate(submission.submittedAt)}</td>
                  <td>
                    <StatusPill tone={submission.approvalDecision === 'approved' ? 'success' : submission.approvalDecision === 'rejected' ? 'danger' : 'warning'}>
                      {submission.approvalDecision || 'awaiting decision'}
                    </StatusPill>
                    {submission.approvalDecidedBy && <p className="mt-1 text-[11px] text-slate-500">By {submission.approvalDecidedBy}</p>}
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={!submission.cgpan || decisionBusyId === submission.id} onClick={() => void decideClaim(submission.id, 'approved')}>Approve</Button>
                      <Button type="button" size="sm" variant="outline" className="text-rose-700 hover:text-rose-800" disabled={!submission.cgpan || decisionBusyId === submission.id} onClick={() => void decideClaim(submission.id, 'rejected')}>Reject</Button>
                    </div>
                    {!submission.cgpan && <p className="mt-1 text-[11px] text-slate-500">A CGPAN is required for review.</p>}
                  </td>
                </tr>
              ))}
            </SimpleTable>
          ) : (
            <div className="p-8 text-center text-sm text-slate-500">No configured claim submissions are available for review.</div>
          )}
        </Card>
      </section>
      <DataTableToolbar query={query} setQuery={setQuery} placeholder="Search claim number, lender or scheme..." />
      <Card className="mt-3 overflow-hidden border-slate-200 shadow-sm">
        <SimpleTable headers={['Claim', 'Scheme', 'MLI / bank', 'Amount', 'Submitted', 'Status', '']}>
          {filtered.map((claim) => (
            <tr key={claim.id} className="border-t border-slate-100">
              <td className="font-semibold">{claim.claimNumber}</td><td>{claim.schemeCode}</td><td>{claim.mliName}</td><td className="font-medium">{formatCurrency(claim.claimAmount)}</td><td>{formatDate(claim.submittedOn)}</td>
              <td><StatusPill tone={claim.status === 'paid' ? 'success' : claim.status === 'rejected' ? 'danger' : claim.status === 'under_review' ? 'warning' : 'info'}>{claim.status}</StatusPill></td>
              <td className="text-right">{!['paid', 'rejected'].includes(claim.status) && <Button variant="outline" size="sm" onClick={() => moveClaim(claim)}>{claim.status === 'approved' ? 'Mark paid' : 'Advance'}</Button>}</td>
            </tr>
          ))}
        </SimpleTable>
      </Card>
    </>
  );
}

function RecoveryModule() {
  const { recoveries, addRecovery, updateRecovery } = useStore();
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState({ referenceNumber: '', schemeCode: 'CGFEL', mliName: '', type: 'recovery' as Recovery['type'], amount: '' });
  const filtered = recoveries.filter((item) => `${item.referenceNumber} ${item.mliName} ${item.schemeCode}`.toLowerCase().includes(query.toLowerCase()));
  const totalRecovery = recoveries.filter((item) => item.type === 'recovery').reduce((sum, item) => sum + item.amount, 0);
  const totalRefund = recoveries.filter((item) => item.type === 'refund').reduce((sum, item) => sum + item.amount, 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.referenceNumber || !form.mliName || !form.amount) return;
    addRecovery({ id: `rec-${Date.now()}`, ...form, amount: Number(form.amount), receivedOn: today(), status: 'initiated' });
    setForm({ referenceNumber: '', schemeCode: 'CGFEL', mliName: '', type: 'recovery', amount: '' });
    setNotice(`${form.type === 'recovery' ? 'Recovery' : 'Refund'} entry initiated.`);
  }

  return (
    <>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Recovery received" value={formatCurrency(totalRecovery)} detail="Post-claim recoveries" icon={TrendingUp} tone="green" />
        <Metric label="Refunds processed" value={formatCurrency(totalRefund)} detail="Returned or excess amounts" icon={RefreshCcw} tone="orange" />
        <Metric label="Awaiting settlement" value={recoveries.filter((item) => item.status !== 'settled').length.toString()} detail="Entries to reconcile" icon={ClipboardCheck} />
      </div>
      <ActionNotice message={notice} onClose={() => setNotice('')} />
      <Card className="mb-6 border-slate-200 shadow-sm">
        <CardHeader><CardTitle className="text-base">Add recovery or refund</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
            <Field label="Reference number"><Input value={form.referenceNumber} onChange={(event) => setForm({ ...form, referenceNumber: event.target.value })} placeholder="REC-2026-0001" /></Field>
            <Field label="Scheme"><SchemeSelect value={form.schemeCode} onChange={(value) => setForm({ ...form, schemeCode: value })} /></Field>
            <Field label="MLI / bank"><Input value={form.mliName} onChange={(event) => setForm({ ...form, mliName: event.target.value })} placeholder="Lender name" /></Field>
            <Field label="Type"><select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as Recovery['type'] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="recovery">Recovery</option><option value="refund">Refund</option></select></Field>
            <Field label="Amount (INR)"><Input type="number" min="0" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder="0" /></Field>
            <div className="flex items-end"><Button type="submit" className="w-full gap-2"><Plus className="h-4 w-4" />Add entry</Button></div>
          </form>
        </CardContent>
      </Card>
      <DataTableToolbar query={query} setQuery={setQuery} placeholder="Search reference, lender or scheme..." />
      <Card className="mt-3 overflow-hidden border-slate-200 shadow-sm">
        <SimpleTable headers={['Reference', 'Type', 'Scheme', 'MLI / bank', 'Amount', 'Received', 'Status', '']}>
          {filtered.map((item) => (
            <tr key={item.id} className="border-t border-slate-100">
              <td className="font-semibold">{item.referenceNumber}</td><td><StatusPill tone={item.type === 'recovery' ? 'success' : 'warning'}>{item.type}</StatusPill></td><td>{item.schemeCode}</td><td>{item.mliName}</td><td className="font-medium">{formatCurrency(item.amount)}</td><td>{formatDate(item.receivedOn)}</td><td><StatusPill tone={item.status === 'settled' ? 'success' : 'warning'}>{item.status}</StatusPill></td>
              <td className="text-right">{item.status !== 'settled' && <Button variant="outline" size="sm" onClick={() => { updateRecovery(item.id, { ...item, status: item.status === 'initiated' ? 'received' : 'settled' }); setNotice('Recovery entry updated.'); }}>{item.status === 'initiated' ? 'Mark received' : 'Settle'}</Button>}</td>
            </tr>
          ))}
        </SimpleTable>
      </Card>
    </>
  );
}

const frequencyLabels: Record<ReportScheduleFrequency, string> = {
  daily: 'Every day',
  weekly: 'Every week',
  monthly: 'Every month',
};

const weekdayLabels = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatScheduleDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function nextScheduleRun(frequency: ReportScheduleFrequency, time: string, dayOfWeek: string, dayOfMonth: string) {
  const [hours, minutes] = time.split(':').map(Number);
  const now = new Date();
  const candidate = new Date(now);
  candidate.setHours(hours || 0, minutes || 0, 0, 0);

  if (frequency === 'daily') {
    if (candidate <= now) candidate.setDate(candidate.getDate() + 1);
  } else if (frequency === 'weekly') {
    const targetDay = Number(dayOfWeek);
    let daysAhead = (targetDay - candidate.getDay() + 7) % 7;
    if (daysAhead === 0 && candidate <= now) daysAhead = 7;
    candidate.setDate(candidate.getDate() + daysAhead);
  } else {
    const requestedDay = Math.min(Math.max(Number(dayOfMonth) || 1, 1), 31);
    const setToMonthDay = () => {
      const daysInMonth = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
      candidate.setDate(Math.min(requestedDay, daysInMonth));
    };
    setToMonthDay();
    if (candidate <= now) {
      candidate.setMonth(candidate.getMonth() + 1, 1);
      setToMonthDay();
    }
  }

  return candidate.toISOString();
}

function parseRecipientEmails(value: string) {
  return value
    .split(/[\n,;]+/)
    .map((email) => email.trim())
    .filter(Boolean);
}

function ReportSchedulesModule() {
  const {
    schemes,
    disbursements,
    npaRecords,
    claims,
    recoveries,
    submissions,
    reportSchedules,
    addReportSchedule,
    updateReportSchedule,
    deleteReportSchedule,
  } = useStore();
  const auth = useAuth();
  const defaultSchemeCode = schemes[0]?.code ?? '';
  const [serverSchedules, setServerSchedules] = useState<ReportSchedule[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [scheduleAccess, setScheduleAccess] = useState<'checking' | 'required' | 'allowed'>('checking');
  const [form, setForm] = useState({
    name: '',
    emails: '',
    frequency: 'monthly' as ReportScheduleFrequency,
    time: '09:00',
    dayOfWeek: '1',
    dayOfMonth: '1',
    schemeCode: defaultSchemeCode,
    reportKey: getReportsForScheme(defaultSchemeCode)[0]?.key ?? '',
  });

  const reportOptions = useMemo(() => getReportsForScheme(form.schemeCode), [form.schemeCode]);
  const selectedReport = reportOptions.find((report) => report.key === form.reportKey) ?? reportOptions[0];
  const allSchedules = useMemo(
    () => [...serverSchedules, ...reportSchedules.map((schedule) => ({ ...schedule, source: 'browser' as const }))],
    [reportSchedules, serverSchedules],
  );
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';

  useEffect(() => {
    if (!reportOptions.some((report) => report.key === form.reportKey)) {
      setForm((current) => ({ ...current, reportKey: reportOptions[0]?.key ?? '' }));
    }
  }, [form.reportKey, reportOptions]);

  useEffect(() => {
    if (auth.isLoading) return;
    if (!auth.user?.isStaff) {
      setScheduleAccess('required');
      return;
    }
    setScheduleAccess('allowed');
    let mounted = true;
    fetchServerReportSchedules()
      .then((schedules) => {
        if (mounted) setServerSchedules(schedules);
      })
      .catch(() => {
        if (mounted) setNotice('Server schedules are unavailable. Existing browser schedules remain available below.');
      });
    return () => {
      mounted = false;
    };
  }, [auth.isLoading, auth.user?.isStaff]);

  const updateForm = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError('');
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const emails = parseRecipientEmails(form.emails);
    const invalidEmail = emails.find((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    if (!form.name.trim() || !emails.length || invalidEmail || !form.schemeCode || !selectedReport) {
      setError(invalidEmail ? `${invalidEmail} is not a valid email address.` : 'Add a schedule name, at least one valid email, scheme and report.');
      return;
    }
    if (form.frequency === 'weekly' && form.dayOfWeek === '') {
      setError('Choose the weekday for a weekly schedule.');
      return;
    }
    if (form.frequency === 'monthly' && form.dayOfMonth === '') {
      setError('Choose the day of month for a monthly schedule.');
      return;
    }

    const now = new Date().toISOString();
    const schedule: ReportSchedule = {
      id: `report-schedule-${Date.now()}`,
      name: form.name.trim(),
      recipientEmails: emails,
      frequency: form.frequency,
      time: form.time,
      dayOfWeek: form.frequency === 'weekly' ? Number(form.dayOfWeek) : undefined,
      dayOfMonth: form.frequency === 'monthly' ? Number(form.dayOfMonth) : undefined,
      schemeCode: form.schemeCode,
      reportKey: selectedReport.key,
      reportName: selectedReport.name,
      status: 'active',
      timezone,
      nextRunAt: nextScheduleRun(form.frequency, form.time, form.dayOfWeek, form.dayOfMonth),
      createdAt: now,
      updatedAt: now,
    };
    const payload: ReportSchedulePayload = {
      ...schedule,
      reportSnapshot: {
        schemeName: schemes.find((scheme) => scheme.code === form.schemeCode)?.name,
        generatedAt: now,
        disbursements: disbursements.filter((item) => item.schemeCode === form.schemeCode) as unknown as Array<Record<string, unknown>>,
        npaRecords: npaRecords.filter((item) => item.schemeCode === form.schemeCode) as unknown as Array<Record<string, unknown>>,
        claims: claims.filter((item) => item.schemeCode === form.schemeCode) as unknown as Array<Record<string, unknown>>,
        recoveries: recoveries.filter((item) => item.schemeCode === form.schemeCode) as unknown as Array<Record<string, unknown>>,
        submissions: submissions.filter((item) => item.schemeCode === form.schemeCode) as unknown as Array<Record<string, unknown>>,
      },
    };
    try {
      const saved = await createServerReportSchedule(payload);
      setServerSchedules((current) => [saved, ...current]);
      setNotice(`“${saved.name}” was saved on the server and will run in ${timezone}.`);
    } catch (saveError) {
      addReportSchedule({ ...schedule, source: 'browser' });
      setNotice(`“${schedule.name}” was kept in this browser because server saving failed. It will not run while this app is closed.`);
    }
    setForm((current) => ({ ...current, name: '', emails: '' }));
    setError('');
  }

  async function toggleSchedule(schedule: ReportSchedule) {
    const nextStatus = schedule.status === 'active' ? 'paused' : 'active';
    if (schedule.source === 'server') {
      try {
        const updated = await updateServerReportSchedule(schedule.id, nextStatus);
        setServerSchedules((current) => current.map((item) => item.id === updated.id ? updated : item));
      } catch {
        setError('The server could not update this schedule. Try again.');
      }
      return;
    }
    updateReportSchedule(schedule.id, {
      ...schedule,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
      nextRunAt: nextStatus === 'active'
        ? nextScheduleRun(schedule.frequency, schedule.time, String(schedule.dayOfWeek ?? 1), String(schedule.dayOfMonth ?? 1))
        : schedule.nextRunAt,
    });
  }

  async function removeSchedule(schedule: ReportSchedule) {
    if (schedule.source === 'server') {
      try {
        await deleteServerReportSchedule(schedule.id);
        setServerSchedules((current) => current.filter((item) => item.id !== schedule.id));
      } catch {
        setError('The server could not delete this schedule. Try again.');
      }
      return;
    }
    deleteReportSchedule(schedule.id);
  }

  async function runNow(schedule: ReportSchedule) {
    if (schedule.source !== 'server') return;
    try {
      const refreshed = await runServerReportSchedule(schedule.id);
      setServerSchedules(refreshed);
      setNotice(`“${schedule.name}” was processed. Delivery results are shown below.`);
    } catch {
      setError('The server could not run this schedule. Try again.');
    }
  }

  if (scheduleAccess !== 'allowed') {
    return (
      <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        {scheduleAccess === 'checking' ? (
          <p>Checking access to scheduled report emails…</p>
        ) : (
          <>
            <p className="font-semibold">Scheduled report emails require NCGTC staff sign-in.</p>
            <p className="mt-1">The rest of the workspace is open. Sign in to create, update, or send scheduled emails.</p>
            <Link href="/login/ncgtc-staff" className="mt-3 inline-block font-semibold underline">Sign in to manage report emails</Link>
          </>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Scheduled report emails</h2>
          <p className="mt-1 text-sm text-slate-500">Choose who receives which scheme report and when it should be prepared.</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
          <CalendarClock className="h-4 w-4 text-primary" />
          <span><strong className="text-slate-700">{allSchedules.filter((schedule) => schedule.status === 'active').length}</strong> active schedules</span>
        </div>
      </div>
      {reportSchedules.length > 0 && (
        <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Browser-only schedules are kept separately and were not silently migrated. They run only while this browser is open; newly created schedules are saved on the server when available.
        </div>
      )}
      <ActionNotice message={notice} onClose={() => setNotice('')} />
      {error && <div className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      <Card className="mb-6 border-slate-200 shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Mail className="h-4 w-4 text-primary" /> Add scheduled email</CardTitle>
          <p className="text-sm text-slate-500">Recipients can be separated with commas, semicolons or new lines.</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Schedule name">
              <Input value={form.name} onChange={(event) => updateForm('name', event.target.value)} placeholder="e.g. Monthly CGFEL review" />
            </Field>
            <Field label="Recipient emails" hint="Example: reports@bank.com, finance@bank.com">
              <Input value={form.emails} onChange={(event) => updateForm('emails', event.target.value)} placeholder="Add email addresses" type="email" multiple />
            </Field>
            <Field label="Scheme">
              <select value={form.schemeCode} onChange={(event) => {
                const schemeCode = event.target.value;
                updateForm('schemeCode', schemeCode);
                updateForm('reportKey', getReportsForScheme(schemeCode)[0]?.key ?? '');
              }} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20">
                <option value="">Select scheme</option>
                {schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} · {scheme.name}</option>)}
              </select>
            </Field>
            <Field label="Scheme report">
              <select value={form.reportKey} onChange={(event) => updateForm('reportKey', event.target.value)} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20">
                {reportOptions.map((report) => <option key={report.key} value={report.key}>{report.name}</option>)}
              </select>
            </Field>
            <Field label="Repeat">
              <select value={form.frequency} onChange={(event) => updateForm('frequency', event.target.value as ReportScheduleFrequency)} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20">
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </Field>
            {form.frequency === 'weekly' ? (
              <Field label="Day of week">
                <select value={form.dayOfWeek} onChange={(event) => updateForm('dayOfWeek', event.target.value)} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20">
                  {weekdayLabels.map((day, index) => <option key={day} value={index}>{day}</option>)}
                </select>
              </Field>
            ) : form.frequency === 'monthly' ? (
              <Field label="Day of month">
                <select value={form.dayOfMonth} onChange={(event) => updateForm('dayOfMonth', event.target.value)} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20">
                  {Array.from({ length: 31 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}{index === 0 ? 'st' : index === 1 ? 'nd' : index === 2 ? 'rd' : 'th'}</option>)}
                </select>
              </Field>
            ) : <div />}
            <Field label="Send time" hint="Uses the administrator’s local timezone.">
              <Input type="time" value={form.time} onChange={(event) => updateForm('time', event.target.value)} />
            </Field>
            <div className="flex items-end">
              <Button type="submit" className="w-full gap-2"><Plus className="h-4 w-4" />Add schedule</Button>
            </div>
          </form>
          {selectedReport && <p className="mt-4 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500"><strong className="text-slate-700">{selectedReport.name}:</strong> {selectedReport.description}</p>}
        </CardContent>
      </Card>

      <Card className="overflow-hidden border-slate-200 shadow-sm">
        <CardHeader><CardTitle className="text-base">Saved schedules</CardTitle></CardHeader>
        <CardContent className="p-0">
          {reportSchedules.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-[0.08em] text-slate-500">
                  <tr><th className="px-5 py-3">Schedule</th><th className="px-5 py-3">Recipients</th><th className="px-5 py-3">Scheme / report</th><th className="px-5 py-3">Cadence</th><th className="px-5 py-3">Next run</th><th className="px-5 py-3">Delivery</th><th className="px-5 py-3">Status</th><th className="px-5 py-3 text-right">Actions</th></tr>
                </thead>
                <tbody className="text-slate-700">
                  {allSchedules.map((schedule) => (
                    <tr key={schedule.id} className="border-t border-slate-100 align-top">
                      <td className="px-5 py-4"><p className="font-semibold text-slate-900">{schedule.name}</p><p className="mt-1 text-xs text-slate-400">Added {formatScheduleDate(schedule.createdAt)}</p><p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{schedule.source === 'server' ? 'Server schedule' : 'Browser only'}</p></td>
                      <td className="max-w-[220px] px-5 py-4 text-xs leading-5">{schedule.recipientEmails.join(', ')}</td>
                      <td className="px-5 py-4"><p className="font-semibold">{schedule.schemeCode}</p><p className="mt-1 text-xs text-slate-500">{schedule.reportName}</p></td>
                      <td className="px-5 py-4"><p className="font-medium">{frequencyLabels[schedule.frequency]}</p><p className="mt-1 text-xs text-slate-500">{schedule.frequency === 'weekly' ? weekdayLabels[schedule.dayOfWeek ?? 1] : schedule.frequency === 'monthly' ? `Day ${schedule.dayOfMonth}` : 'Every day'} at {schedule.time}</p></td>
                      <td className="whitespace-nowrap px-5 py-4 text-xs">{schedule.status === 'active' ? <>{formatScheduleDate(schedule.nextRunAt)}<span className="mt-1 block text-[11px] text-slate-400">{schedule.timezone}</span></> : 'Paused'}</td>
                      <td className="px-5 py-4 text-xs">{schedule.source === 'browser' ? <span className="text-slate-400">Not queued</span> : schedule.lastRunStatus ? <><StatusPill tone={schedule.lastRunStatus === 'sent' ? 'success' : 'danger'}>{schedule.lastRunStatus}</StatusPill>{schedule.lastRunAt && <span className="mt-1 block text-[11px] text-slate-400">{formatScheduleDate(schedule.lastRunAt)}</span>}{schedule.lastError && <span className="mt-1 block max-w-[220px] text-[11px] text-rose-600">{schedule.lastError}</span>}</> : <span className="text-slate-400">Not run yet</span>}</td>
                      <td className="px-5 py-4"><StatusPill tone={schedule.status === 'active' ? 'success' : 'neutral'}>{schedule.status}</StatusPill></td>
                      <td className="px-5 py-4"><div className="flex justify-end gap-2">{schedule.source === 'server' && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => runNow(schedule)}><Play className="h-3.5 w-3.5" />Run now</Button>}<Button variant="outline" size="sm" className="gap-1.5" onClick={() => toggleSchedule(schedule)}>{schedule.status === 'active' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{schedule.status === 'active' ? 'Pause' : 'Resume'}</Button><Button variant="ghost" size="icon" className="text-slate-400 hover:text-rose-600" onClick={() => removeSchedule(schedule)} aria-label={`Delete ${schedule.name}`}><Trash2 className="h-4 w-4" /></Button></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center"><CalendarClock className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 font-medium text-slate-700">No scheduled emails yet</p><p className="mt-1 text-sm text-slate-500">Add a schedule above to automate a recurring scheme report.</p></div>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function snapshotImportJson(snapshot: ReferenceSnapshot) {
  return JSON.stringify({
    source: snapshot.source,
    sourceUrl: snapshot.sourceUrl || undefined,
    reportingDate: snapshot.reportingDate,
    effectiveFrom: snapshot.effectiveFrom,
    notes: snapshot.notes || undefined,
    figures: snapshot.figures,
    demoOperations: snapshot.demoOperations,
    demoOperationsEnabled: snapshot.demoOperationsEnabled,
  }, null, 2);
}

function ReferenceDataControls({
  snapshot,
  history,
  onChange,
}: {
  snapshot: ReferenceSnapshot;
  history: ReferenceSnapshot[];
  onChange: (current: ReferenceSnapshot, history: ReferenceSnapshot[]) => void;
}) {
  const [json, setJson] = useState(() => snapshotImportJson(snapshot));
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setJson(snapshotImportJson(snapshot));
  }, [snapshot.id]);

  async function refresh() {
    setBusy(true);
    setError('');
    try {
      const result = await fetchReferenceSnapshots();
      onChange(result.current, result.history);
      setNotice('Reference figures refreshed from the server.');
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : 'Reference figures could not be refreshed.');
    } finally {
      setBusy(false);
    }
  }

  async function importJson(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = JSON.parse(json) as Parameters<typeof importReferenceSnapshot>[0];
      const result = await importReferenceSnapshot(payload);
      onChange(result.current, result.history);
      setNotice(`Imported figures effective ${result.current.effectiveFrom}. Previous snapshots remain in history.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'The import JSON is invalid.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleDemoOperations() {
    setBusy(true);
    setError('');
    try {
      const result = await setDemoOperationsEnabled(!snapshot.demoOperationsEnabled);
      onChange(result.current, result.history);
      setNotice(result.current.demoOperationsEnabled ? 'Synthetic demo operations are visible.' : 'Synthetic demo operations are hidden from Reports.');
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'The demo data setting could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  async function loadFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setJson(await file.text());
      setNotice(`${file.name} loaded. Review the JSON and choose Import figures.`);
      setError('');
    } catch {
      setError('The selected file could not be read.');
    } finally {
      event.target.value = '';
    }
  }

  return (
    <Card className="mb-6 border-slate-200 shadow-sm">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base"><Landmark className="h-4 w-4 text-primary" />Reference data controls</CardTitle>
            <p className="mt-1 text-xs text-slate-500">Refresh the current Government/DFS figures or import a dated JSON snapshot. Every import is retained for audit history.</p>
          </div>
          <Button variant="outline" size="sm" className="gap-2" onClick={refresh} disabled={busy}><RefreshCcw className="h-4 w-4" />Refresh current</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {notice && <ActionNotice message={notice} onClose={() => setNotice('')} />}
        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Current snapshot</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">{snapshot.source}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div><p className="text-slate-400">Reporting date</p><p className="mt-1 font-semibold text-slate-700">{snapshot.reportingDate}</p></div>
                <div><p className="text-slate-400">Effective from</p><p className="mt-1 font-semibold text-slate-700">{snapshot.effectiveFrom}</p></div>
                <div><p className="text-slate-400">Imported</p><p className="mt-1 font-semibold text-slate-700">{formatScheduleDate(snapshot.importedAt)}</p></div>
                <div><p className="text-slate-400">Imported by</p><p className="mt-1 font-semibold text-slate-700">{snapshot.importedBy}</p></div>
              </div>
              {snapshot.notes && <p className="mt-3 text-xs leading-5 text-slate-500">{snapshot.notes}</p>}
            </div>
            <div className={`flex items-center justify-between gap-3 rounded-xl border p-4 ${snapshot.demoOperationsEnabled ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}>
              <div>
                <p className="text-sm font-semibold text-slate-900">Synthetic operational demo data</p>
                <p className="mt-1 text-xs text-slate-600">{snapshot.demoOperationsEnabled ? 'Visible in the demo portfolio below.' : 'Hidden because real operational records are available.'}</p>
              </div>
              <Button variant="outline" size="sm" onClick={toggleDemoOperations} disabled={busy}>{snapshot.demoOperationsEnabled ? 'Switch off' : 'Switch on'}</Button>
            </div>
            <div>
              <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500"><History className="h-3.5 w-3.5" />Previous snapshots</p>
              <div className="max-h-40 space-y-2 overflow-y-auto">
                {history.slice(1).map((item) => (
                  <div key={item.id} className="rounded-lg border border-slate-100 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-3"><span className="font-semibold text-slate-700">{item.effectiveFrom}</span><span className="text-slate-400">{formatScheduleDate(item.importedAt)}</span></div>
                    <p className="mt-1 truncate text-slate-500">{item.source}</p>
                  </div>
                ))}
                {history.length <= 1 && <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-400">No previous snapshots yet.</p>}
              </div>
            </div>
          </div>
          <form onSubmit={importJson} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">Import JSON snapshot</p>
                <p className="mt-1 text-xs text-slate-500">Include source, reportingDate, effectiveFrom, figures, demoOperations and demoOperationsEnabled.</p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />Load file
                <input type="file" accept=".json,application/json" className="sr-only" onChange={loadFile} />
              </label>
            </div>
            <textarea value={json} onChange={(event) => setJson(event.target.value)} className="min-h-[360px] w-full rounded-md border border-input bg-slate-950 px-3 py-3 font-mono text-xs leading-5 text-slate-100 outline-none focus:ring-2 focus:ring-primary/20" spellCheck={false} />
            <Button type="submit" className="w-full" disabled={busy}>Import figures as new snapshot</Button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}

function ReportsModule() {
  const { schemes, disbursements, npaRecords, claims, recoveries, submissions } = useStore();
  const [activeTab, setActiveTab] = useState<'overview' | 'schedules'>('overview');
  const [referenceSnapshot, setReferenceSnapshot] = useState<ReferenceSnapshot>(fallbackReferenceSnapshot);
  useEffect(() => {
    let mounted = true;
    fetchReferenceSnapshots().then((result) => {
      if (mounted) {
        setReferenceSnapshot(result.current);
      }
    }).catch(() => {
      // The bundled verified snapshot remains visible if the API is unavailable.
    });
    return () => {
      mounted = false;
    };
  }, []);
  const schemeStats = schemes.map((scheme) => {
    const schemeDisbursements = disbursements.filter((item) => item.schemeCode === scheme.code);
    const schemeClaims = claims.filter((item) => item.schemeCode === scheme.code);
    const schemeRecoveries = recoveries.filter((item) => item.schemeCode === scheme.code);
    const schemeNpa = npaRecords.filter((item) => item.schemeCode === scheme.code);
    const schemeSubmissions = submissions.filter((item) => item.schemeCode === scheme.code);
    const disbursement = schemeDisbursements.reduce((sum, item) => sum + item.amount, 0);
    const claimsAmount = schemeClaims.reduce((sum, item) => sum + item.claimAmount, 0);
    const recovery = schemeRecoveries.reduce((sum, item) => sum + item.amount, 0);
    const npaOutstanding = schemeNpa.filter((item) => item.status === 'npa').reduce((sum, item) => sum + item.outstanding, 0);

    return {
      code: scheme.code,
      name: scheme.name,
      disbursement,
      claims: claimsAmount,
      recovery,
      npaOutstanding,
      borrowers: schemeDisbursements.reduce((sum, item) => sum + item.borrowerCount, 0),
      submissions: schemeSubmissions.length,
      totalMovement: disbursement + claimsAmount + recovery,
    };
  });
  const schemeData = schemeStats
    .filter((item) => item.totalMovement || item.npaOutstanding || item.submissions)
    .sort((a, b) => b.totalMovement - a.totalMovement)
    .slice(0, 8)
    .map((item) => ({
      name: item.code,
      disbursement: item.disbursement / 100000,
      claims: item.claims / 100000,
      recovery: item.recovery / 100000,
    }));
  const schemeShareData = schemeStats
    .filter((item) => item.disbursement > 0)
    .sort((a, b) => b.disbursement - a.disbursement)
    .slice(0, 6)
    .map((item, index) => ({
      name: item.code,
      value: item.disbursement,
      color: ['#155E93', '#0E7490', '#16A6A0', '#F59E0B', '#F97316', '#94A3B8'][index],
    }));
  const statusData = [
    { name: 'Published', value: schemes.filter((scheme) => scheme.status === 'published').length, color: '#155E93' },
    { name: 'Draft', value: schemes.filter((scheme) => scheme.status === 'draft').length, color: '#FA9D1C' },
    { name: 'Archived', value: schemes.filter((scheme) => scheme.status === 'archived').length, color: '#CBD5E1' },
  ];
  const totalExposure = disbursements.reduce((sum, item) => sum + item.amount, 0);
  const totalClaims = claims.reduce((sum, item) => sum + item.claimAmount, 0);
  const totalRecovery = recoveries.reduce((sum, item) => sum + item.amount, 0);
  const totalNpaOutstanding = npaRecords.filter((item) => item.status === 'npa').reduce((sum, item) => sum + item.outstanding, 0);
  const totalBorrowers = disbursements.reduce((sum, item) => sum + item.borrowerCount, 0);
  const totalMovement = totalExposure + totalClaims + totalRecovery;
  const highestScheme = schemeStats.reduce<(typeof schemeStats)[number] | null>((highest, current) => (
    !highest || current.totalMovement > highest.totalMovement ? current : highest
  ), null);
  const highestSchemeShare = totalExposure && highestScheme ? Math.round((highestScheme.disbursement / totalExposure) * 100) : 0;
  const demoTotals = referenceSnapshot.demoOperations.reduce((totals, item) => ({
    disbursementCrore: totals.disbursementCrore + item.disbursementCrore,
    claimsCrore: totals.claimsCrore + item.claimsCrore,
    recoveryCrore: totals.recoveryCrore + item.recoveryCrore,
    borrowers: totals.borrowers + item.borrowers,
  }), { disbursementCrore: 0, claimsCrore: 0, recoveryCrore: 0, borrowers: 0 });
  const demoChartData = referenceSnapshot.demoOperations.map((item) => ({
    name: item.code,
    disbursement: item.disbursementCrore,
    claims: item.claimsCrore,
    recovery: item.recoveryCrore,
  }));

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm" role="tablist" aria-label="Reports views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            onClick={() => setActiveTab('overview')}
            className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors ${activeTab === 'overview' ? 'bg-primary text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            Reports overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'schedules'}
            onClick={() => setActiveTab('schedules')}
            className={`flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors ${activeTab === 'schedules' ? 'bg-primary text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <CalendarClock className="h-4 w-4" />
            Scheduled emails
          </button>
        </div>
        {activeTab === 'overview' && <p className="text-xs text-slate-500">Operational reporting for all configured schemes</p>}
      </div>
        {activeTab === 'schedules' ? <ReportSchedulesModule /> : (
        <>
          <div className="mb-6 grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
            <Card className="overflow-hidden border-0 bg-gradient-to-br from-primary via-sky-800 to-slate-950 text-white shadow-lg">
              <CardContent className="relative p-6">
                <div className="absolute -right-12 -top-16 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
                <div className="relative">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-100">NCGTC portfolio movement</p>
                      <h2 className="mt-3 text-3xl font-bold tracking-tight">{formatCompactAmount(referenceSnapshot.figures.committedCorpusCrore * 10000000)}</h2>
                      <p className="mt-2 max-w-lg text-sm leading-6 text-sky-100">Committed corpus across the whole NCGTC portal and all {referenceSnapshot.figures.trustCount} credit-guarantee trusts as of {referenceSnapshot.figures.corpusAsOf}. This is corpus, not guarantees issued.</p>
                    </div>
                    <div className="hidden rounded-2xl border border-white/20 bg-white/10 p-3 sm:block"><BadgeIndianRupee className="h-7 w-7" /></div>
                  </div>
                  <div className="mt-7 grid grid-cols-3 gap-3 border-t border-white/15 pt-4">
                    <div><p className="text-xs text-sky-100">Trusts / schemes</p><p className="mt-1 text-lg font-bold">{referenceSnapshot.figures.trustCount}</p></div>
                    <div><p className="text-xs text-sky-100">ECLGS guarantees</p><p className="mt-1 text-lg font-bold">{referenceSnapshot.figures.eclgsCombinedGuarantees.toLocaleString('en-IN')}</p></div>
                    <div><p className="text-xs text-sky-100">Education guarantees</p><p className="mt-1 text-lg font-bold">{referenceSnapshot.figures.educationGuarantees.toLocaleString('en-IN')}</p></div>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="border-slate-200 bg-white shadow-sm">
              <CardHeader><CardTitle className="text-base">Whole NCGTC reference snapshot</CardTitle><p className="text-xs text-slate-500">Verified reference totals across all NCGTC trusts</p></CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 pt-0">
                <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Trusts / schemes</p><p className="mt-1 text-xl font-bold text-slate-950">{referenceSnapshot.figures.trustCount}</p></div>
                <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">ECLGS guarantees</p><p className="mt-1 text-xl font-bold text-slate-950">{referenceSnapshot.figures.eclgsCombinedGuarantees.toLocaleString('en-IN')}</p></div>
                <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Committed corpus</p><p className="mt-1 text-xl font-bold text-slate-950">₹{referenceSnapshot.figures.committedCorpusCrore.toLocaleString('en-IN')} Cr</p></div>
                <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-600">Education guarantees</p><p className="mt-1 text-xl font-bold text-emerald-700">{referenceSnapshot.figures.educationGuarantees.toLocaleString('en-IN')}</p></div>
              </CardContent>
            </Card>
          </div>
          <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Metric label="Total disbursed" value={formatCurrency(totalExposure)} detail="Across all NCGTC schemes" icon={BadgeIndianRupee} />
            <Metric label="Claims exposure" value={formatCurrency(totalClaims)} detail={`${claims.length} claims registered`} icon={FileCheck2} tone="orange" />
            <Metric label="NPA exposure" value={formatCurrency(totalNpaOutstanding)} detail={`${npaRecords.filter((item) => item.status === 'npa').length} active NPA markers`} icon={ShieldAlert} tone="red" />
            <Metric label="Borrowers covered" value={totalBorrowers.toLocaleString('en-IN')} detail="Across disbursement files" icon={Landmark} tone="green" />
          </div>
          <Card className="border-slate-200 shadow-sm">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><CardTitle className="text-base">Scheme-wise amount comparison</CardTitle><p className="mt-1 text-xs text-slate-500">Values shown in ₹ lakh. Compare the NCGTC flow recorded for each scheme.</p></div>
                <Button variant="outline" size="sm" className="gap-2"><ArrowUpRight className="h-4 w-4" />Export</Button>
              </div>
            </CardHeader>
            <CardContent className="h-[380px]">
              {schemeData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={schemeData} barGap={8} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}L`} />
                    <Tooltip formatter={(value, name) => [`₹${Number(value).toFixed(1)}L`, name]} />
                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 10 }} />
                    <Bar dataKey="disbursement" name="Disbursement" fill="#155E93" radius={[5, 5, 0, 0]} />
                    <Bar dataKey="claims" name="Claims" fill="#F59E0B" radius={[5, 5, 0, 0]} />
                    <Bar dataKey="recovery" name="Recovery / refund" fill="#16A6A0" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <EmptyState label="Add operational records to see scheme-wise amounts." />}
            </CardContent>
          </Card>
          {referenceSnapshot.demoOperationsEnabled && <Card className="mt-6 border-amber-200 bg-amber-50/40 shadow-sm">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><CardTitle className="text-base">Demo operational portfolio</CardTitle><p className="mt-1 text-xs text-slate-500">Synthetic disbursement, claim and recovery values for GUI demonstration across all 20 scheme codes.</p></div>
                <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-amber-800">Demo data</span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-amber-100 bg-white p-3"><p className="text-[11px] text-slate-500">Demo disbursement</p><p className="mt-1 text-sm font-bold text-slate-900">₹{demoTotals.disbursementCrore.toLocaleString('en-IN')} Cr</p></div>
                <div className="rounded-xl border border-amber-100 bg-white p-3"><p className="text-[11px] text-slate-500">Demo claims</p><p className="mt-1 text-sm font-bold text-slate-900">₹{demoTotals.claimsCrore.toLocaleString('en-IN')} Cr</p></div>
                <div className="rounded-xl border border-amber-100 bg-white p-3"><p className="text-[11px] text-slate-500">Demo recovery</p><p className="mt-1 text-sm font-bold text-slate-900">₹{demoTotals.recoveryCrore.toLocaleString('en-IN')} Cr</p></div>
              </div>
            </CardHeader>
            <CardContent className="h-[560px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={demoChartData} layout="vertical" barGap={4} margin={{ top: 8, right: 20, left: 18, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E8E3D8" />
                  <XAxis type="number" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => `₹${value} Cr`} />
                  <YAxis type="category" dataKey="name" width={76} tick={{ fontSize: 10, fontWeight: 600 }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(value, name) => [`₹${Number(value).toLocaleString('en-IN')} Cr`, name]} />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                  <Bar dataKey="disbursement" name="Disbursement" fill="#155E93" radius={[0, 5, 5, 0]} />
                  <Bar dataKey="claims" name="Claims" fill="#F59E0B" radius={[0, 5, 5, 0]} />
                  <Bar dataKey="recovery" name="Recovery" fill="#16A6A0" radius={[0, 5, 5, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>}
          <div className="mt-6 grid gap-6 xl:grid-cols-[0.85fr_1.15fr]">
            <Card className="border-slate-200 shadow-sm">
              <CardHeader><CardTitle className="text-base">Disbursement share by scheme</CardTitle><p className="text-xs text-slate-500">Contribution to the whole NCGTC disbursement value.</p></CardHeader>
              <CardContent className="h-[330px]">
                {schemeShareData.length ? (
                  <>
                    <ResponsiveContainer width="100%" height="78%">
                      <PieChart>
                        <Pie data={schemeShareData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={98} paddingAngle={3}>
                          {schemeShareData.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                        </Pie>
                        <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      {schemeShareData.map((item) => <div key={item.name}><span className="mx-auto mb-1 block h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} /><span className="font-semibold text-slate-700">{item.name}</span><span className="block text-slate-400">{totalExposure ? `${Math.round((item.value / totalExposure) * 100)}%` : '0%'}</span></div>)}
                    </div>
                  </>
                ) : <EmptyState label="Add disbursements to see scheme contribution." />}
              </CardContent>
            </Card>
            <Card className="border-slate-200 shadow-sm">
              <CardHeader><CardTitle className="text-base">Scheme-wise data stats</CardTitle><p className="text-xs text-slate-500">Ranked by total recorded movement, with portfolio coverage indicators.</p></CardHeader>
              <CardContent className="space-y-4">
                {schemeStats.filter((item) => item.totalMovement || item.npaOutstanding || item.submissions).sort((a, b) => b.totalMovement - a.totalMovement).slice(0, 5).map((item) => (
                  <div key={item.code}>
                    <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-slate-900">{item.code}</p><p className="text-xs text-slate-400">{item.name}</p></div><p className="text-sm font-bold text-slate-900">{formatCompactAmount(item.totalMovement)}</p></div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-primary to-cyan-400" style={{ width: `${highestScheme && highestScheme.totalMovement ? Math.max(5, Math.round((item.totalMovement / highestScheme.totalMovement) * 100)) : 0}%` }} /></div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500"><span>{item.borrowers.toLocaleString('en-IN')} borrowers</span><span>{item.submissions} submissions</span><span>{formatCompactAmount(item.npaOutstanding)} NPA</span></div>
                  </div>
                ))}
                {highestScheme && <div className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-xs text-sky-800"><strong>{highestScheme.code}</strong> currently contributes {highestSchemeShare}% of total disbursements and leads recorded scheme movement.</div>}
              </CardContent>
            </Card>
          </div>
          <div className="mt-6 grid gap-6 xl:grid-cols-[0.75fr_1.25fr]">
            <Card className="border-slate-200 shadow-sm">
              <CardHeader><CardTitle className="text-base">Scheme catalogue status</CardTitle></CardHeader>
              <CardContent className="h-[280px]">
                <ResponsiveContainer width="100%" height="88%"><PieChart><Pie data={statusData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={94} paddingAngle={4}>{statusData.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
                <div className="-mt-2 grid grid-cols-3 gap-2 text-center text-xs">{statusData.map((item) => <div key={item.name}><span className="font-bold text-slate-900">{item.value}</span><span className="ml-1 text-slate-500">{item.name}</span></div>)}</div>
              </CardContent>
            </Card>
            <Card className="border-slate-200 shadow-sm">
              <CardHeader><CardTitle className="text-base">Operational checklist</CardTitle><p className="text-xs text-slate-500">Data quality and processing progress across the NCGTC workspace.</p></CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-3">
                <ChecklistItem label="Disbursement files verified" count={disbursements.filter((item) => item.status === 'verified').length} total={disbursements.length} />
                <ChecklistItem label="NPA queue standardized" count={npaRecords.filter((item) => item.status === 'standard').length} total={npaRecords.length} />
                <ChecklistItem label="Claims paid" count={claims.filter((item) => item.status === 'paid').length} total={claims.length} />
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function utcDateDaysAgo(daysAgo: number) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function SubmissionTotalsPanel({ schemes }: { schemes: Scheme[] }) {
  const [filters, setFilters] = useState({
    schemeCode: '',
    moduleId: '',
    startDate: utcDateDaysAgo(29),
    endDate: utcDateDaysAgo(0),
    channelType: '' as '' | 'form' | 'bulkExcel',
  });
  const [rows, setRows] = useState<SubmissionSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchSubmissionTotals({
      schemeCode: filters.schemeCode || undefined,
      moduleId: filters.moduleId || undefined,
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      channelType: filters.channelType || undefined,
    }).then((result) => {
      if (active) setRows(result);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load persistent submission totals.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [filters, refreshVersion]);

  const totals = useMemo(() => rows.reduce((sum, row) => ({
    totalCount: sum.totalCount + row.totalCount,
    validatedCount: sum.validatedCount + row.validatedCount,
    failedCount: sum.failedCount + row.failedCount,
    cancelledCount: sum.cancelledCount + row.cancelledCount,
    committedCount: sum.committedCount + row.committedCount,
    processingCount: sum.processingCount + row.processingCount,
    otherCount: sum.otherCount + row.otherCount,
  }), {
    totalCount: 0,
    validatedCount: 0,
    failedCount: 0,
    cancelledCount: 0,
    committedCount: 0,
    processingCount: 0,
    otherCount: 0,
  }), [rows]);
  const moduleOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.moduleId))).sort((left, right) => left.localeCompare(right)),
    [rows],
  );
  const schemeNames = useMemo(() => new Map(schemes.map((scheme) => [scheme.code, scheme.name])), [schemes]);
  const summaryCards = [
    { label: 'All staged rows', value: totals.totalCount, icon: ClipboardCheck, tone: 'blue' as const },
    { label: 'Validated, pending final submission', value: totals.validatedCount, icon: Check, tone: 'green' as const },
    { label: 'Failed validation', value: totals.failedCount, icon: FileWarning, tone: 'red' as const },
    { label: 'Cancelled', value: totals.cancelledCount, icon: X, tone: 'orange' as const },
    { label: 'Final submitted', value: totals.committedCount, icon: FileCheck2, tone: 'green' as const },
    { label: 'Processing / other', value: totals.processingCount + totals.otherCount, icon: RefreshCcw, tone: 'orange' as const },
  ];

  return (
    <Card className="mb-6 border-slate-200 shadow-sm">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Persistent validation totals</CardTitle>
            <p className="mt-1 text-xs text-slate-500">Counts come from saved MySQL staging rows. Excel totals reconcile against each workbook’s row validation status. Dates are UTC.</p>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => setRefreshVersion((value) => value + 1)}>
            <RefreshCcw className={`mr-2 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh totals
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 xl:grid-cols-6">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Scheme</span>
            <select value={filters.schemeCode} onChange={(event) => setFilters((current) => ({ ...current, schemeCode: event.target.value, moduleId: '' }))} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm">
              <option value="">All schemes</option>
              {schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} · {scheme.name}</option>)}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Module ID</span>
            <Input value={filters.moduleId} list="submission-module-options" placeholder="All modules" onChange={(event) => setFilters((current) => ({ ...current, moduleId: event.target.value }))} />
            <datalist id="submission-module-options">
              {moduleOptions.map((moduleId) => <option key={moduleId} value={moduleId} />)}
            </datalist>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">From date (UTC)</span>
            <input type="date" value={filters.startDate} max={filters.endDate || undefined} onChange={(event) => setFilters((current) => ({ ...current, startDate: event.target.value }))} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm" />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">To date (UTC)</span>
            <input type="date" value={filters.endDate} min={filters.startDate || undefined} onChange={(event) => setFilters((current) => ({ ...current, endDate: event.target.value }))} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm" />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Channel</span>
            <select value={filters.channelType} onChange={(event) => setFilters((current) => ({ ...current, channelType: event.target.value as '' | 'form' | 'bulkExcel' }))} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm">
              <option value="">All channels</option>
              <option value="form">Form entry</option>
              <option value="bulkExcel">Bulk Excel</option>
            </select>
          </label>
        </div>

        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {summaryCards.map((card) => (
            <Metric key={card.label} label={card.label} value={card.value.toLocaleString('en-IN')} detail="Saved submission rows" icon={card.icon} tone={card.tone} />
          ))}
        </div>

        {error && <p role="alert" className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{error}</p>}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[1050px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-[0.08em] text-slate-500">
              <tr>
                {['Date (UTC)', 'Scheme', 'Module', 'Channel', 'Total', 'Validated', 'Failed', 'Cancelled', 'Final submitted', 'Processing / other'].map((heading) => (
                  <th key={heading} className="px-4 py-3 font-semibold">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="text-slate-700">
              {rows.map((row) => (
                <tr key={`${row.date}-${row.schemeCode}-${row.moduleId}-${row.channelType}`} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-4 py-3">{row.date}</td>
                  <td className="px-4 py-3"><span className="font-semibold">{row.schemeCode}</span><span className="mt-0.5 block text-xs text-slate-400">{schemeNames.get(row.schemeCode) || 'Scheme name unavailable'}</span></td>
                  <td className="max-w-56 break-all px-4 py-3 text-xs">{row.moduleId}</td>
                  <td className="whitespace-nowrap px-4 py-3">{row.channelType === 'bulkExcel' ? 'Bulk Excel' : row.channelType === 'form' ? 'Form entry' : row.channelType}</td>
                  <td className="px-4 py-3 font-semibold">{row.totalCount.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3 text-emerald-700">{row.validatedCount.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3 text-rose-700">{row.failedCount.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3 text-amber-700">{row.cancelledCount.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3 text-sky-700">{row.committedCount.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3">{(row.processingCount + row.otherCount).toLocaleString('en-IN')}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-500">
                    {loading ? 'Loading persistent submission totals…' : error ? 'Totals could not be loaded for these filters.' : 'No staged submissions match these filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function SubmissionsModule() {
  const { submissions, schemes, mlis, refreshSubmissions } = useStore();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedSubmission, setSelectedSubmission] = useState<import('@/store/schema').SchemeSubmission | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reportSchemeCode, setReportSchemeCode] = useState('');
  const [reportModuleKey, setReportModuleKey] = useState('');
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [reportMessage, setReportMessage] = useState('');

  useEffect(() => {
    void refreshSubmissions().catch((error: unknown) => {
      setLoadError(error instanceof Error ? error.message : 'Could not refresh saved responses.');
    });
  }, [refreshSubmissions]);

  const schemeCounts = useMemo(() => schemes.map((scheme) => ({
    scheme,
    count: submissions.filter((item) => item.schemeCode === scheme.code).length,
  })).filter((entry) => entry.count > 0), [schemes, submissions]);
  const moduleCounts = useMemo(() => {
    const counts = new Map<string, { schemeCode: string; moduleId: string; count: number }>();
    submissions.forEach((submission) => {
      const moduleId = submission.moduleId || 'unknown';
      const key = `${submission.schemeCode}::${moduleId}`;
      const prior = counts.get(key);
      counts.set(key, { schemeCode: submission.schemeCode, moduleId, count: (prior?.count || 0) + 1 });
    });
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [submissions]);

  const filtered = submissions.filter((item) => {
    const scheme = schemes.find((candidate) => candidate.code === item.schemeCode);
    const matchesFilter = filter === 'all'
      || (filter === 'form' && item.channelType === 'form')
      || (filter === 'review' && item.status === 'needs_review')
      || (filter.startsWith('scheme:') && item.schemeCode === filter.slice('scheme:'.length))
      || (filter.startsWith('module:') && `${item.schemeCode}::${item.moduleId}` === filter.slice('module:'.length));
    return matchesFilter && `${item.schemeCode} ${scheme?.name || ''} ${item.moduleId} ${item.cgpan || ''} ${item.mliId || ''} ${item.sourceName || ''} ${item.status}`.toLowerCase().includes(query.toLowerCase());
  });
  const selectedReportScheme = schemes.find((scheme) => scheme.code === reportSchemeCode);
  const reportModules = useMemo(() => {
    if (!selectedReportScheme) return [];
    const options = new Map<string, string>();
    for (const module of getSchemeModuleOptions(selectedReportScheme)) {
      const key = submissionReportModuleKey(module.flow);
      if (key && !options.has(key)) options.set(key, module.flow);
    }
    return Array.from(options, ([key, label]) => ({ key, label }));
  }, [selectedReportScheme]);
  const selectedReportModule = reportModules.find((module) => module.key === reportModuleKey);
  const downloadReport = async () => {
    if (!selectedReportScheme) return;
    setIsDownloadingReport(true);
    setReportMessage('');
    setLoadError('');
    try {
      const count = await downloadMliSchemeSubmissionReport(selectedReportScheme, mlis, selectedReportModule);
      setReportMessage(count
        ? `Downloaded ${count.toLocaleString('en-IN')} committed MLI submission${count === 1 ? '' : 's'}${selectedReportModule ? ` for ${selectedReportModule.label}` : ''}.`
        : `No committed MLI submissions were found for this scheme${selectedReportModule ? ` and module ${selectedReportModule.label}` : ''}.`);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not download the MLI submission report.');
    } finally {
      setIsDownloadingReport(false);
    }
  };

  return (
    <>
      <SubmissionTotalsPanel schemes={schemes} />
      <Card className="mb-5 border-slate-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Download MLI submissions</CardTitle>
          <p className="text-xs text-slate-500">Choose a scheme and optionally a module to export committed MLI responses, including generated CGPANs and saved fields.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
            <select
              aria-label="Choose a scheme for the MLI report"
              data-testid="select-mli-report-scheme"
              value={reportSchemeCode}
              onChange={(event) => { setReportSchemeCode(event.target.value); setReportModuleKey(''); setReportMessage(''); }}
              className="h-10 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800"
            >
              <option value="">Select a scheme</option>
              {schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} — {scheme.name}</option>)}
            </select>
            <select
              aria-label="Choose a module for the MLI report"
              data-testid="select-mli-report-module"
              value={reportModuleKey}
              onChange={(event) => { setReportModuleKey(event.target.value); setReportMessage(''); }}
              disabled={!selectedReportScheme}
              className="h-10 min-w-0 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 disabled:bg-slate-100"
            >
              <option value="">All modules</option>
              {reportModules.map((module) => <option key={module.key} value={module.key}>{module.label}</option>)}
            </select>
            <Button type="button" data-testid="button-download-mli-report" onClick={() => void downloadReport()} disabled={!selectedReportScheme || isDownloadingReport} className="gap-2">
              <Download className="h-4 w-4" />{isDownloadingReport ? 'Preparing report…' : 'Download Excel report'}
            </Button>
          </div>
          <p className="text-xs text-slate-500">Failed or unsubmitted staged uploads are excluded. This workspace is open without sign-in, so anyone who can open this page can download the selected scheme’s MLI response data.</p>
          {reportMessage && <p role="status" data-testid="status-mli-report-download" className="text-xs font-medium text-emerald-700">{reportMessage}</p>}
        </CardContent>
      </Card>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Total submissions" value={submissions.length.toString()} detail="Click to view all responses" icon={ClipboardCheck} onClick={() => setFilter('all')} />
        <Metric label="Form entries" value={submissions.filter((item) => item.channelType === 'form').length.toString()} detail="Click to show form submissions" icon={FileCheck2} tone="green" onClick={() => setFilter('form')} />
        <Metric label="Needs review" value={submissions.filter((item) => item.status === 'needs_review').length.toString()} detail="Click to show flagged responses" icon={FileWarning} tone="orange" onClick={() => setFilter('review')} />
      </div>
      {schemeCounts.length > 0 && (
        <section className="mb-5">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Responses by scheme</h3>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {schemeCounts.map(({ scheme, count }) => (
              <button key={scheme.code} type="button" onClick={() => setFilter(`scheme:${scheme.code}`)} className={`flex items-center justify-between rounded-lg border px-4 py-3 text-left transition hover:border-primary/40 hover:bg-blue-50/50 ${filter === `scheme:${scheme.code}` ? 'border-primary bg-blue-50/60' : 'border-slate-200 bg-white'}`}>
                <span><strong className="block text-sm text-slate-900">{scheme.code}</strong><span className="block max-w-[210px] truncate text-xs text-slate-500">{scheme.name}</span></span>
                <span className="ml-3 text-lg font-bold text-primary">{count}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {moduleCounts.length > 0 && (
        <section className="mb-5">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Responses by module</h3>
          <div className="flex flex-wrap gap-2">
            {moduleCounts.map(({ schemeCode, moduleId, count }) => (
              <button key={`${schemeCode}-${moduleId}`} type="button" onClick={() => setFilter(`module:${schemeCode}::${moduleId}`)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${filter === `module:${schemeCode}::${moduleId}` ? 'border-primary bg-blue-50 text-primary' : 'border-slate-200 bg-white text-slate-600 hover:border-primary/40'}`}>
                {schemeCode} · {moduleId} <strong className="ml-1">{count}</strong>
              </button>
            ))}
          </div>
        </section>
      )}
      {loadError && <p role="alert" className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{loadError}</p>}
      <DataTableToolbar query={query} setQuery={setQuery} placeholder="Search scheme, file or status..." />
      <div className="mt-2 flex justify-end"><Button type="button" variant="outline" size="sm" onClick={() => void refreshSubmissions().catch((error: unknown) => setLoadError(error instanceof Error ? error.message : 'Could not refresh saved responses.'))}><RefreshCcw className="mr-2 h-3.5 w-3.5" />Refresh responses</Button></div>
      <Card className="mt-3 overflow-hidden border-slate-200 shadow-sm">
        {filtered.length ? (
          <SimpleTable headers={['Scheme', 'Module / CGPAN', 'MLI', 'Channel', 'Submitted', 'Status', 'Details']}>
            {filtered.map((item) => (
              <tr key={item.id} className="border-t border-slate-100 align-top">
                <td className="px-5 py-4"><p className="font-semibold">{item.schemeCode}</p><p className="text-xs text-slate-400">{schemes.find((scheme) => scheme.code === item.schemeCode)?.name}</p></td>
                <td className="px-5 py-4"><p className="max-w-48 break-all text-xs font-medium">{item.moduleId}</p><p className="mt-1 text-xs text-primary">{item.cgpan || '—'}</p></td>
                <td className="px-5 py-4 text-xs">{mlis.find((mli) => mli.id === item.mliId)?.bankName || item.mliId || 'NCGTC entry'}</td>
                <td className="px-5 py-4 capitalize">{item.channelType === 'bulkExcel' ? 'Bulk Excel' : 'Form entry'}</td>
                <td className="px-5 py-4">{formatDate(item.submittedAt)}</td>
                <td className="px-5 py-4"><StatusPill tone={item.status === 'submitted' ? 'success' : 'warning'}>{item.status}</StatusPill></td>
                <td className="px-5 py-4"><Button type="button" variant="outline" size="sm" onClick={() => setSelectedSubmission(item)}>View response</Button></td>
              </tr>
            ))}
          </SimpleTable>
        ) : (
          <div className="p-10 text-center text-sm text-slate-500">No configured submissions match this search.</div>
        )}
      </Card>
      <SubmissionDetailsDialog submission={selectedSubmission} scheme={schemes.find((scheme) => scheme.code === selectedSubmission?.schemeCode)} mliName={mlis.find((mli) => mli.id === selectedSubmission?.mliId)?.bankName} onOpenChange={(open) => { if (!open) setSelectedSubmission(null); }} />
    </>
  );
}

function ChecklistItem({ label, count, total }: { label: string; count: number; total: number }) {
  const percentage = total ? Math.round((count / total) * 100) : 0;
  return <div className="rounded-xl border border-slate-100 bg-slate-50 p-4"><div className="flex items-center justify-between text-sm"><span className="font-medium text-slate-700">{label}</span><span className="font-bold text-primary">{percentage}%</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percentage}%` }} /></div><p className="mt-2 text-xs text-slate-500">{count} of {total} records complete</p></div>;
}

function DataTableToolbar({ query, setQuery, placeholder }: { query: string; setQuery: (value: string) => void; placeholder: string }) {
  return <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div className="relative w-full max-w-md"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={placeholder} className="pl-9 bg-white" /></div><div className="flex items-center gap-2 text-xs text-slate-500"><span className="rounded-md border border-slate-200 bg-white px-3 py-2"><ClipboardCheck className="mr-1 inline h-3.5 w-3.5" />Live workspace data</span></div></div>;
}

function SimpleTable({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-[0.08em] text-slate-500"><tr>{headers.map((header) => <th key={header} className="px-5 py-3 font-semibold">{header}</th>)}</tr></thead><tbody className="text-slate-700">{children}</tbody></table></div>;
}

function EmptyState({ label }: { label: string }) {
  return <div className="flex h-full items-center justify-center text-center text-sm text-slate-500">{label}</div>;
}

export default function OperationsPage() {
  const [location] = useLocation();
  const config = modules[location as ModuleKey] ?? modules['/admin/reports'];
  const content = config.key === 'disbursement' ? <DisbursementModule /> :
    config.key === 'npa-marking' ? <NpaModule /> :
    config.key === 'npa-standardization' ? <NpaModule standardization /> :
    config.key === 'claims' ? <ClaimsModule /> :
    config.key === 'recovery' ? <RecoveryModule /> :
    config.key === 'submissions' ? <SubmissionsModule /> :
    <ReportsModule />;

  return <AdminLayout><ModuleHeader config={config} />{content}</AdminLayout>;
}