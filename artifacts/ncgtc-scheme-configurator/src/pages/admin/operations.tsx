import { FormEvent, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowUpRight,
  BadgeIndianRupee,
  Check,
  ClipboardCheck,
  FileCheck2,
  FileWarning,
  Landmark,
  Plus,
  RefreshCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AdminLayout } from '@/components/layouts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useStore } from '@/store';
import { Claim, Disbursement, NpaRecord, Recovery } from '@/store/schema';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);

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
    title: 'Configured submissions',
    eyebrow: 'Operations / Intake review',
    description: 'Review records submitted through each scheme’s configured form and Excel channels.',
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

function Metric({ label, value, detail, icon: Icon, tone = 'blue' }: { label: string; value: string; detail: string; icon: typeof Landmark; tone?: 'blue' | 'orange' | 'green' | 'red' }) {
  const colors = { blue: 'bg-blue-50 text-primary', orange: 'bg-orange-50 text-orange-600', green: 'bg-emerald-50 text-emerald-600', red: 'bg-rose-50 text-rose-600' };
  return (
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
  const { claims, addClaim, updateClaim } = useStore();
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState({ claimNumber: '', schemeCode: 'CGFEL', mliName: '', claimAmount: '' });
  const filtered = claims.filter((item) => `${item.claimNumber} ${item.mliName} ${item.schemeCode}`.toLowerCase().includes(query.toLowerCase()));
  const openClaims = claims.filter((claim) => !['paid', 'rejected'].includes(claim.status));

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

function ReportsModule() {
  const { schemes, disbursements, npaRecords, claims, recoveries } = useStore();
  const schemeData = schemes.slice(0, 8).map((scheme) => ({
    name: scheme.code,
    disbursement: disbursements.filter((item) => item.schemeCode === scheme.code).reduce((sum, item) => sum + item.amount, 0) / 100000,
    claims: claims.filter((item) => item.schemeCode === scheme.code).reduce((sum, item) => sum + item.claimAmount, 0) / 100000,
  })).filter((item) => item.disbursement || item.claims);
  const statusData = [
    { name: 'Published', value: schemes.filter((scheme) => scheme.status === 'published').length, color: '#155E93' },
    { name: 'Draft', value: schemes.filter((scheme) => scheme.status === 'draft').length, color: '#FA9D1C' },
    { name: 'Archived', value: schemes.filter((scheme) => scheme.status === 'archived').length, color: '#CBD5E1' },
  ];
  const totalExposure = disbursements.reduce((sum, item) => sum + item.amount, 0);
  const totalClaims = claims.reduce((sum, item) => sum + item.claimAmount, 0);
  const totalRecovery = recoveries.reduce((sum, item) => sum + item.amount, 0);

  return (
    <>
      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Metric label="Disbursements" value={formatCurrency(totalExposure)} detail="Captured fund flow" icon={BadgeIndianRupee} />
        <Metric label="Claims exposure" value={formatCurrency(totalClaims)} detail={`${claims.length} claims registered`} icon={FileCheck2} tone="orange" />
        <Metric label="NPA accounts" value={npaRecords.filter((item) => item.status === 'npa').length.toString()} detail="Active NPA markers" icon={ShieldAlert} tone="red" />
        <Metric label="Recovery / refund" value={formatCurrency(totalRecovery)} detail="Recorded post-claim flow" icon={TrendingUp} tone="green" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.55fr_0.75fr]">
        <Card className="border-slate-200 shadow-sm">
          <CardHeader><div className="flex items-center justify-between"><div><CardTitle className="text-base">Disbursement vs claims</CardTitle><p className="mt-1 text-xs text-slate-500">Amounts shown in ₹ lakh for the current workspace records.</p></div><Button variant="outline" size="sm" className="gap-2"><ArrowUpRight className="h-4 w-4" />Export</Button></div></CardHeader>
          <CardContent className="h-[320px]">
            {schemeData.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={schemeData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" /><XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => [`₹${Number(value).toFixed(1)}L`, '']} /><Bar dataKey="disbursement" name="Disbursement" fill="#155E93" radius={[4, 4, 0, 0]} /><Bar dataKey="claims" name="Claims" fill="#FA9D1C" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer> : <EmptyState label="Add operational records to see the chart." />}
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardHeader><CardTitle className="text-base">Scheme catalogue</CardTitle></CardHeader>
          <CardContent className="h-[320px]">
            <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={statusData} dataKey="value" nameKey="name" innerRadius={72} outerRadius={102} paddingAngle={4}>{statusData.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
            <div className="-mt-8 grid grid-cols-3 gap-2 text-center text-xs">{statusData.map((item) => <div key={item.name}><span className="font-bold text-slate-900">{item.value}</span><span className="ml-1 text-slate-500">{item.name}</span></div>)}</div>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6 border-slate-200 shadow-sm">
        <CardHeader><CardTitle className="text-base">Operational checklist</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <ChecklistItem label="Disbursement files verified" count={disbursements.filter((item) => item.status === 'verified').length} total={disbursements.length} />
          <ChecklistItem label="NPA queue standardized" count={npaRecords.filter((item) => item.status === 'standard').length} total={npaRecords.length} />
          <ChecklistItem label="Claims paid" count={claims.filter((item) => item.status === 'paid').length} total={claims.length} />
        </CardContent>
      </Card>
    </>
  );
}

function SubmissionsModule() {
  const { submissions, schemes } = useStore();
  const [query, setQuery] = useState('');
  const filtered = submissions.filter((item) => {
    const scheme = schemes.find((candidate) => candidate.code === item.schemeCode);
    return `${item.schemeCode} ${scheme?.name || ''} ${item.sourceName || ''} ${item.status}`.toLowerCase().includes(query.toLowerCase());
  });

  return (
    <>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Total submissions" value={submissions.length.toString()} detail="Saved through configured channels" icon={ClipboardCheck} />
        <Metric label="Form entries" value={submissions.filter((item) => item.channelType === 'form').length.toString()} detail="One-record submissions" icon={FileCheck2} tone="green" />
        <Metric label="Needs review" value={submissions.filter((item) => item.status === 'needs_review').length.toString()} detail="Warn-mode validation items" icon={FileWarning} tone="orange" />
      </div>
      <DataTableToolbar query={query} setQuery={setQuery} placeholder="Search scheme, file or status..." />
      <Card className="mt-3 overflow-hidden border-slate-200 shadow-sm">
        {filtered.length ? (
          <SimpleTable headers={['Scheme', 'Channel', 'Source / row', 'Submitted', 'Status', 'Validation']}>
            {filtered.map((item) => (
              <tr key={item.id} className="border-t border-slate-100 align-top">
                <td className="px-5 py-4"><p className="font-semibold">{item.schemeCode}</p><p className="text-xs text-slate-400">{schemes.find((scheme) => scheme.code === item.schemeCode)?.name}</p></td>
                <td className="px-5 py-4 capitalize">{item.channelType === 'bulkExcel' ? 'Bulk Excel' : 'Form entry'}</td>
                <td className="px-5 py-4">{item.sourceName || 'Guided form'}{item.rowNumber ? <span className="block text-xs text-slate-400">Row {item.rowNumber}</span> : null}</td>
                <td className="px-5 py-4">{formatDate(item.submittedAt)}</td>
                <td className="px-5 py-4"><StatusPill tone={item.status === 'submitted' ? 'success' : 'warning'}>{item.status}</StatusPill></td>
                <td className="max-w-xs px-5 py-4 text-xs text-slate-500">{item.validationMessages.length ? item.validationMessages.join(' ') : 'Passed all configured rules.'}</td>
              </tr>
            ))}
          </SimpleTable>
        ) : (
          <div className="p-10 text-center text-sm text-slate-500">No configured submissions match this search.</div>
        )}
      </Card>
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