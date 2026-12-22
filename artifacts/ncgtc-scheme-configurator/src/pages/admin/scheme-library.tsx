import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { createDefaultSchemeInputChannels, Scheme } from '@/store/schema';
import { officialSchemeTemplates, SchemeTemplateProfile, helpTopicsSource } from '@/data/scheme-templates';
import { saveApiCollectionConfig } from '@/data/api-collection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  ChevronRight,
  ClipboardList,
  CopyPlus,
  ExternalLink,
  FileCheck2,
  FileText,
  GitBranch,
  History,
  Library,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Workflow,
} from 'lucide-react';

type LibraryTab = 'catalogue' | 'clone' | 'changes';
type ChangeType = 'New version' | 'Rule update' | 'Template update' | 'Document update';

interface SchemeChange {
  id: string;
  schemeCode: string;
  version: string;
  changeType: ChangeType;
  summary: string;
  effectiveDate: string;
  affectedFlows: string[];
  status: 'draft' | 'approved';
  createdOn: string;
}

const defaultClone = {
  code: '',
  name: '',
  shortDescription: '',
  objective: '',
  effectiveFrom: new Date().toISOString().slice(0, 10),
  productGroup: 'Product I' as Scheme['productGroup'],
};

const changeTypes: ChangeType[] = ['New version', 'Rule update', 'Template update', 'Document update'];

function sourceUrl(profile: SchemeTemplateProfile) {
  return profile.sourceUrl || (profile.sourcePage ? `https://surge.ncgtc.in/${profile.sourcePage}#nbb` : '');
}

function useStoredChanges(): [SchemeChange[], (changes: SchemeChange[]) => void] {
  const [changes, setChanges] = useState<SchemeChange[]>(() => {
    try {
      const saved = localStorage.getItem('ncgtc-scheme-changes');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  function persist(next: SchemeChange[]) {
    setChanges(next);
    localStorage.setItem('ncgtc-scheme-changes', JSON.stringify(next));
  }
  return [changes, persist];
}

function TemplateBadge({ children }: { children: string }) {
  return <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-600">{children}</span>;
}

function WorkflowPill({ children }: { children: string }) {
  return <span className="inline-flex items-center gap-1 rounded-md bg-primary/8 px-2 py-1 text-xs font-medium text-primary"><Workflow className="h-3 w-3" />{children}</span>;
}

function TemplateCard({ profile, selected, onSelect }: { profile: SchemeTemplateProfile; selected: boolean; onSelect: () => void }) {
  return (
    <button onClick={onSelect} className={`w-full rounded-xl border p-4 text-left transition-all ${selected ? 'border-primary bg-primary/5 shadow-sm' : 'border-slate-200 bg-white hover:border-primary/40 hover:shadow-sm'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
        <div className="flex items-center gap-2"><span className="text-sm font-bold text-slate-950">{profile.code}</span><TemplateBadge>{`${profile.assetCount} assets`}</TemplateBadge></div>
          <p className="mt-2 text-sm font-medium leading-5 text-slate-800">{profile.name}</p>
        </div>
        <ChevronRight className={`mt-1 h-4 w-4 flex-none ${selected ? 'text-primary' : 'text-slate-300'}`} />
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">{profile.formats.map((format) => <TemplateBadge key={format}>{format}</TemplateBadge>)}</div>
      <p className="mt-3 text-xs leading-5 text-slate-500">{profile.workflows.slice(0, 4).join(' · ')}{profile.workflows.length > 4 ? ` +${profile.workflows.length - 4} more` : ''}</p>
    </button>
  );
}

function Metric({ label, value, icon: Icon, tone = 'blue' }: { label: string; value: string; icon: typeof Library; tone?: 'blue' | 'orange' | 'green' }) {
  const colors = { blue: 'bg-blue-50 text-primary', orange: 'bg-orange-50 text-orange-600', green: 'bg-emerald-50 text-emerald-600' };
  return <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4"><div><p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-950">{value}</p></div><span className={`rounded-lg p-2.5 ${colors[tone]}`}><Icon className="h-5 w-5" /></span></div>;
}

export default function SchemeLibrary() {
  const { schemes, addScheme, updateScheme } = useStore();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [tab, setTab] = useState<LibraryTab>('catalogue');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(officialSchemeTemplates[0].id);
  const [clone, setClone] = useState(defaultClone);
  const [changes, persistChanges] = useStoredChanges();
  const [changeForm, setChangeForm] = useState({ schemeCode: schemes[0]?.code || '', changeType: 'Rule update' as ChangeType, version: 'v2.0', summary: '', effectiveDate: new Date().toISOString().slice(0, 10), affectedFlows: [] as string[] });

  const selected = officialSchemeTemplates.find((profile) => profile.id === selectedId) || officialSchemeTemplates[0];
  const filtered = officialSchemeTemplates.filter((profile) => `${profile.code} ${profile.name} ${profile.workflows.join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  const schemeCodes = useMemo(() => schemes.map((scheme) => scheme.code), [schemes]);
  const selectedScheme = schemes.find((scheme) => scheme.code === changeForm.schemeCode);
  const changeHistory = changes.filter((change) => change.schemeCode === changeForm.schemeCode).sort((a, b) => b.createdOn.localeCompare(a.createdOn));

  function selectTemplate(profile: SchemeTemplateProfile) {
    setSelectedId(profile.id);
    setClone({
      code: `${profile.code}X`,
      name: `${profile.name} - Custom`,
      shortDescription: profile.notes,
      objective: `Provide a reusable ${profile.name} structure with configurable operational flows, document controls and versioned input contracts.`,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      productGroup: 'Product I',
    });
  }

  function buildSections(profile: SchemeTemplateProfile) {
    return [
      { id: '1', type: 'richText' as const, title: 'Scheme overview', description: clone.objective, items: [], displayOrder: 1, visible: true },
      { id: '2', type: 'featureCards' as const, title: 'Operational workflows', description: 'Configure each transaction and servicing workflow as an independent versioned module.', items: profile.workflows.map((flow) => ({ title: flow, description: 'Workflow enabled for this scheme template.' })), displayOrder: 2, visible: true },
      { id: '3', type: 'eligibility' as const, title: 'Governance controls', description: 'Controls extracted from the official template and manual set.', items: profile.governance.map((item) => ({ description: item })), displayOrder: 3, visible: true },
      { id: '4', type: 'timeline' as const, title: 'Change and document lifecycle', description: 'Use the scheme change register to version input layouts, code masters, manuals and approvals.', items: profile.workflows.map((flow) => ({ title: flow, description: 'Define owner, effective date and supporting document version.' })), displayOrder: 4, visible: true },
    ];
  }

  function cloneScheme(event: FormEvent) {
    event.preventDefault();
    const code = clone.code.trim().toUpperCase();
    if (!code || !clone.name.trim()) {
      toast({ title: 'Complete the new scheme identity', description: 'Scheme code and name are required.', variant: 'destructive' });
      return;
    }
    if (schemeCodes.some((item) => item.toLowerCase() === code.toLowerCase())) {
      toast({ title: 'Scheme code already exists', description: `Choose a different code than ${code}.`, variant: 'destructive' });
      return;
    }
    const newScheme: Scheme = {
      id: `s-${Date.now()}`,
      code,
      slug: code.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: clone.name.trim(),
      shortDescription: clone.shortDescription.trim(),
      objective: clone.objective.trim(),
      productGroup: clone.productGroup,
      status: 'draft',
      effectiveFrom: clone.effectiveFrom,
      displayOrder: schemes.length + 1,
      lastUpdated: new Date().toISOString(),
      sections: buildSections(selected),
      documents: sourceUrl(selected)
        ? [
            { id: `doc-source-${selected.id}`, title: 'Official source page', documentType: 'Reference', fileName: selected.sourcePage || selected.sourceLabel, fileUrl: sourceUrl(selected) },
            ...selected.formats.map((format, index) => ({ id: `doc-${selected.id}-${format}`, title: `${selected.code} ${format} template set`, documentType: format, fileName: `${selected.code}-template-${index + 1}.${format.toLowerCase()}`, fileUrl: sourceUrl(selected) })),
          ]
        : [],
      mlis: [],
      fields: selected.fields?.map((field) => ({ ...field, rules: field.rules ? { ...field.rules } : undefined })) || [],
      masters: [],
      dataTables: selected.dataTables?.map((table) => ({ ...table, columns: table.columns.map((column) => ({ ...column })) })),
      internalTables: selected.internalTables ? [...selected.internalTables] : undefined,
      inputChannels: createDefaultSchemeInputChannels().map((channel) => ({
        ...channel,
        workflows: selected.workflows.join(', '),
        ...(channel.type === 'bulkExcel'
          ? { templateFileName: `${code}_upload.xlsx`, sheetName: selected.id === 'eclgs-old' ? 'ECLGS_OLD' : 'Sheet1', headerRow: 1 }
          : {}),
      })),
    };
    addScheme(newScheme);
    toast({ title: 'Scheme created from template', description: `${code} was added as a draft based on ${selected.code}.` });
    void saveApiCollectionConfig(code, {
      publicationStatus: 'draft',
      definition: {
        schemeCode: code,
        workflows: selected.workflows,
        fields: newScheme.fields?.map((field) => ({
          key: field.key,
          label: field.label,
          type: field.type,
          requirement: field.requirement,
          description: field.description,
          flow: field.flow,
        })),
        inputChannels: newScheme.inputChannels?.map((channel) => ({
          label: channel.label,
          type: channel.type,
          enabled: channel.enabled,
          workflows: channel.workflows,
        })),
      },
    }).then(() => {
      toast({ title: 'Safe API template ready', description: `${code} has a draft module template ready for review in API collection.` });
    }).catch(() => {
      toast({ title: 'Scheme saved without API template', description: 'The API server could not be reached. Open API collection after it is running to generate the draft template.', variant: 'destructive' });
    });
    setLocation(`/admin/schemes/${code}/edit`);
  }

  function toggleFlow(flow: string) {
    setChangeForm((previous) => ({ ...previous, affectedFlows: previous.affectedFlows.includes(flow) ? previous.affectedFlows.filter((item) => item !== flow) : [...previous.affectedFlows, flow] }));
  }

  function saveChange(event: FormEvent) {
    event.preventDefault();
    if (!changeForm.schemeCode || !changeForm.summary.trim() || changeForm.affectedFlows.length === 0) {
      toast({ title: 'Complete the change record', description: 'Choose a scheme, add a summary, and select at least one affected workflow.', variant: 'destructive' });
      return;
    }
    const record: SchemeChange = { id: `change-${Date.now()}`, schemeCode: changeForm.schemeCode, version: changeForm.version, changeType: changeForm.changeType, summary: changeForm.summary.trim(), effectiveDate: changeForm.effectiveDate, affectedFlows: changeForm.affectedFlows, status: 'draft', createdOn: new Date().toISOString() };
    persistChanges([record, ...changes]);
    if (selectedScheme) updateScheme(selectedScheme.id, { ...selectedScheme, status: 'draft', lastUpdated: new Date().toISOString() });
    setChangeForm((previous) => ({ ...previous, summary: '', affectedFlows: [] }));
    toast({ title: 'Change record saved', description: `${record.version} is ready for review on ${record.schemeCode}.` });
  }

  return (
    <AdminLayout>
      <div className="mb-7 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Scheme governance / source library</p>
          <h1 className="mt-2 flex items-center gap-3 text-3xl font-bold tracking-tight text-slate-950"><Library className="hidden h-8 w-8 text-primary sm:block" />Scheme templates & changes</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">Create new schemes from reviewed NCGTC patterns, keep transaction flows modular, and record controlled changes to existing schemes.</p>
        </div>
        <a href={helpTopicsSource} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"><ExternalLink className="h-4 w-4" />Open all official help topics</a>
      </div>

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Scheme templates available" value={officialSchemeTemplates.length.toString()} icon={Library} />
        <Metric label="Source assets listed" value={officialSchemeTemplates.reduce((total, profile) => total + profile.assetCount, 0).toString()} icon={FileText} tone="orange" />
        <Metric label="Existing schemes" value={schemes.length.toString()} icon={ShieldCheck} tone="green" />
      </div>

      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200">
        {[
          { key: 'catalogue', label: 'Template catalogue', icon: BookOpen },
          { key: 'clone', label: 'Create similar scheme', icon: CopyPlus },
          { key: 'changes', label: 'Existing scheme changes', icon: History },
        ].map((item) => { const Icon = item.icon; return <button key={item.key} onClick={() => setTab(item.key as LibraryTab)} className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold ${tab === item.key ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><Icon className="h-4 w-4" />{item.label}</button>; })}
      </div>

      {tab === 'catalogue' && (
        <div className="grid gap-6 xl:grid-cols-[390px_1fr]">
          <div>
            <div className="relative mb-3"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search scheme family or workflow..." className="bg-white pl-9" /></div>
            <div className="max-h-[720px] space-y-3 overflow-auto pr-1">{filtered.map((profile) => <TemplateCard key={profile.id} profile={profile} selected={profile.id === selected.id} onSelect={() => setSelectedId(profile.id)} />)}</div>
          </div>
          <Card className="h-fit border-slate-200 shadow-sm">
            <CardHeader className="border-b bg-slate-50/70"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><div className="flex items-center gap-2"><Badge className="bg-primary">{selected.code}</Badge><span className="text-xs text-slate-500">{selected.lastReviewed === 'User-provided' ? 'User-provided schema' : `Reviewed ${selected.lastReviewed}`}</span></div><CardTitle className="mt-3 text-xl">{selected.name}</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">{selected.notes}</p></div><Button onClick={() => { selectTemplate(selected); setTab('clone'); }} className="gap-2"><CopyPlus className="h-4 w-4" />Use this template</Button></div></CardHeader>
            <CardContent className="space-y-7 p-6">
              <div><p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Operational workflows</p><div className="flex flex-wrap gap-2">{selected.workflows.map((flow) => <WorkflowPill key={flow}>{flow}</WorkflowPill>)}</div></div>
              {selected.dataTables?.length ? <div><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Mapped legacy tables</p><span className="text-xs text-slate-500">{selected.fields?.length || 0} form fields</span></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{selected.dataTables.map((table) => <div key={table.name} className="rounded-lg border border-slate-200 bg-white p-3"><p className="font-mono text-xs font-semibold text-slate-900">{table.name}</p><p className="mt-1 text-xs text-slate-500">{table.workflow} · {table.columns.length} columns</p></div>)}</div>{selected.internalTables?.length ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">Internal tables are not MLI form modules: {selected.internalTables.join(', ')}.</p> : null}</div> : null}
              <div><p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Governance controls from source documents</p><div className="grid gap-3 sm:grid-cols-2">{selected.governance.map((item) => <div key={item} className="flex items-start gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm text-slate-700"><Check className="mt-0.5 h-4 w-4 flex-none text-emerald-600" />{item}</div>)}</div></div>
              <div className="grid gap-4 md:grid-cols-3"><div className="rounded-lg border p-4"><p className="text-xs text-slate-500">Source formats</p><p className="mt-2 font-semibold text-slate-900">{selected.formats.join(' · ')}</p></div><div className="rounded-lg border p-4"><p className="text-xs text-slate-500">Linked assets</p><p className="mt-2 font-semibold text-slate-900">{selected.assetCount} {selected.lastReviewed === 'User-provided' ? 'provided file' : 'reviewed files'}</p></div><div className="rounded-lg border p-4"><p className="text-xs text-slate-500">Source</p>{sourceUrl(selected) ? <a href={sourceUrl(selected)} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-semibold text-primary hover:underline">Open source <Link2 className="h-3.5 w-3.5" /></a> : <p className="mt-2 font-semibold text-slate-900">{selected.sourceLabel}</p>}</div></div>
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-sm leading-6 text-blue-900"><Sparkles className="mr-2 inline h-4 w-4" /><strong>Reusable pattern:</strong> every new scheme should define its workflow list, input contract, code masters, supporting manuals, source version date, effective date and change owner before it is published.</div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'clone' && (
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="border-b bg-slate-50/70"><CardTitle className="flex items-center gap-2 text-base"><CopyPlus className="h-4 w-4 text-primary" />Create a similar scheme</CardTitle><p className="text-sm leading-6 text-slate-500">This creates a draft with reusable sections, workflow cards, governance controls and source-document references. You can then edit the content in the existing configurator.</p></CardHeader>
          <CardContent className="grid gap-6 p-6 lg:grid-cols-[1fr_1fr]">
            <div className="space-y-4">
              <div className="rounded-xl border border-primary/15 bg-primary/5 p-4"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Based on</p><p className="mt-1 text-lg font-bold text-slate-950">{selected.code} · {selected.name}</p><p className="mt-1 text-sm text-slate-500">{selected.workflows.length} workflows · {selected.fields?.length || 0} starter fields · {selected.dataTables?.length || 0} mapped tables</p></div>
              <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">New scheme code</span><Input value={clone.code} onChange={(event) => setClone({ ...clone, code: event.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="e.g. CGNEW" /></label>
              <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">New scheme name</span><Input value={clone.name} onChange={(event) => setClone({ ...clone, name: event.target.value })} placeholder="Name of the new scheme" /></label>
              <div className="grid gap-4 sm:grid-cols-2"><label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Effective from</span><Input type="date" value={clone.effectiveFrom} onChange={(event) => setClone({ ...clone, effectiveFrom: event.target.value })} /></label><label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Product group</span><select value={clone.productGroup} onChange={(event) => setClone({ ...clone, productGroup: event.target.value as Scheme['productGroup'] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option>Product I</option><option>Product II</option></select></label></div>
            </div>
            <div className="space-y-4">
              <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Directory description</span><Textarea value={clone.shortDescription} onChange={(event) => setClone({ ...clone, shortDescription: event.target.value })} className="min-h-[92px] resize-none" /></label>
              <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Objective</span><Textarea value={clone.objective} onChange={(event) => setClone({ ...clone, objective: event.target.value })} className="min-h-[132px] resize-none" /></label>
              <div className="flex flex-wrap gap-2">{selected.workflows.map((flow) => <WorkflowPill key={flow}>{flow}</WorkflowPill>)}</div>
              <div className="flex flex-wrap gap-3 pt-2"><Button onClick={cloneScheme} className="gap-2"><Plus className="h-4 w-4" />Create draft scheme</Button><Button variant="outline" onClick={() => setTab('catalogue')}>Choose another template</Button></div>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'changes' && (
        <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="border-b bg-slate-50/70"><CardTitle className="flex items-center gap-2 text-base"><GitBranch className="h-4 w-4 text-primary" />Record an existing scheme change</CardTitle><p className="text-sm leading-6 text-slate-500">Keep input layouts, rules, manuals and effective dates versioned instead of overwriting the previous decision.</p></CardHeader>
            <CardContent>
              <form onSubmit={saveChange} className="space-y-4">
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Scheme</span><select value={changeForm.schemeCode} onChange={(event) => setChangeForm({ ...changeForm, schemeCode: event.target.value })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="">Select scheme</option>{schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} · {scheme.name}</option>)}</select></label>
                <div className="grid gap-4 sm:grid-cols-2"><label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Change type</span><select value={changeForm.changeType} onChange={(event) => setChangeForm({ ...changeForm, changeType: event.target.value as ChangeType })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm">{changeTypes.map((type) => <option key={type}>{type}</option>)}</select></label><label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Version label</span><Input value={changeForm.version} onChange={(event) => setChangeForm({ ...changeForm, version: event.target.value })} placeholder="v2.0" /></label></div>
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Effective date</span><Input type="date" value={changeForm.effectiveDate} onChange={(event) => setChangeForm({ ...changeForm, effectiveDate: event.target.value })} /></label>
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Change summary</span><Textarea value={changeForm.summary} onChange={(event) => setChangeForm({ ...changeForm, summary: event.target.value })} placeholder="Describe the rule, field, workflow or document change." className="min-h-[110px] resize-none" /></label>
                <div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Affected workflows</p><div className="flex flex-wrap gap-2">{(selectedScheme?.sections.find((section) => section.title === 'Operational workflows')?.items || []).map((item: any) => <button type="button" key={item.title} onClick={() => toggleFlow(item.title)} className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${changeForm.affectedFlows.includes(item.title) ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-slate-600'}`}>{item.title}</button>)}</div><p className="mt-2 text-[11px] text-slate-400">For legacy schemes without generated workflow cards, add the affected flow name to the scheme first.</p></div>
                <Button type="submit" className="w-full gap-2"><ClipboardList className="h-4 w-4" />Save change record</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="border-b bg-slate-50/70"><div className="flex items-start justify-between gap-3"><div><CardTitle className="flex items-center gap-2 text-base"><History className="h-4 w-4 text-primary" />Version history</CardTitle><p className="mt-1 text-sm text-slate-500">{selectedScheme ? `${selectedScheme.code} · ${selectedScheme.name}` : 'Select a scheme to see its change history.'}</p></div>{selectedScheme && <Link href={`/admin/schemes/${selectedScheme.code}/edit`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">Open editor <ArrowRight className="h-3.5 w-3.5" /></Link>}</div></CardHeader>
            <CardContent className="p-6">
              {selectedScheme && changeHistory.length > 0 ? <div className="space-y-4">{changeHistory.map((change) => <div key={change.id} className="relative border-l-2 border-primary/20 pl-5"><span className="absolute -left-[7px] top-1 h-3 w-3 rounded-full border-2 border-white bg-primary" /><div className="flex flex-wrap items-center gap-2"><span className="font-bold text-slate-900">{change.version}</span><Badge variant="outline">{change.changeType}</Badge><span className="text-xs text-slate-400">Effective {change.effectiveDate}</span></div><p className="mt-2 text-sm leading-5 text-slate-700">{change.summary}</p><div className="mt-2 flex flex-wrap gap-1.5">{change.affectedFlows.map((flow) => <TemplateBadge key={flow}>{flow}</TemplateBadge>)}</div></div>)}</div> : <div className="rounded-xl border-2 border-dashed border-slate-200 p-10 text-center"><CalendarClock className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 font-medium text-slate-700">{selectedScheme ? 'No change records yet' : 'Choose a scheme to begin'}</p><p className="mt-1 text-sm text-slate-500">Every rule, layout, code-master or manual change can be captured here.</p></div>}
              <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-800"><FileCheck2 className="mr-1 inline h-3.5 w-3.5" /><strong>Recommended control:</strong> keep the prior published version active until the new change record is reviewed and its effective date arrives.</div>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminLayout>
  );
}