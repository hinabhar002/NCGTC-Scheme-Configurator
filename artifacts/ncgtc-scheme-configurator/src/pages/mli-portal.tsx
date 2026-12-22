import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useRoute } from 'wouter';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  FileBarChart2,
  FileCode2,
  FileText,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import ncgtcLogo from '@/assets/ncgtc-logo.webp';
import { SchemeSubmissionPanel } from '@/components/scheme-submission';
import { SubmissionDetailsDialog } from '@/components/submission-details-dialog';
import { fetchApiCollectionConfig, ApiCollectionConfig, ApiModule, isEndpointAssignedToMli, validationErrorsFor } from '@/data/api-collection';
import { hasSavedLocalApiCollectionConfig } from '@/data/api-collection-local';
import { endMliSession, getMliSession, MliSession } from '@/lib/mli-auth';
import { useStore } from '@/store';
import type { ELCodeMasterCatalog, ELCodeValue, Scheme, SchemeSubmission } from '@/store/schema';
import { getELNewCgFields } from '@/data/el-form-fields';

type ContractState = 'idle' | 'loading' | 'ready' | 'error';

function StatusPill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'success' | 'warning' }) {
  const toneClasses = {
    neutral: 'border-slate-200 bg-slate-50 text-slate-600',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    warning: 'border-amber-200 bg-amber-50 text-amber-800',
  };

  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] ${toneClasses[tone]}`}>{children}</span>;
}

function responseBodyForStatus(endpoint: ApiModule['endpoints'][number], status: { code: number; label: string; description?: string }): string {
  if (status.code < 400) return endpoint.responseExample;
  const errors = validationErrorsFor(endpoint).filter((error) => error.httpStatus === status.code);
  return JSON.stringify({
    status: status.code,
    error: status.label,
    errors: errors.length > 0
      ? errors.map((error) => ({ code: error.code, ...(error.field ? { field: error.field } : {}), message: error.message }))
      : [{ code: `HTTP-${status.code}`, message: status.description || status.label }],
  }, null, 2);
}

type PortalSection = 'overview' | 'submissions' | 'history' | 'api-reference';

function SidebarContent({ onNavigate, activeSection, onSectionChange }: { onNavigate?: () => void; activeSection: PortalSection; onSectionChange: (section: PortalSection) => void }) {
  const navItems = [
    { label: 'Workspace overview', icon: Building2, section: 'overview' as const },
    { label: 'Scheme submissions', icon: ClipboardCheck, section: 'submissions' as const },
    { label: 'Submission history', icon: FileBarChart2, section: 'history' as const },
    { label: 'API reference', icon: FileCode2, section: 'api-reference' as const },
  ];

  return (
    <>
      <div className="flex h-16 items-center border-b border-slate-200 px-5">
          <Link href="/mli-portal" onClick={onNavigate} className="flex items-center gap-3" data-testid="link-mli-home">
          <div className="grid h-9 w-9 place-items-center rounded-md bg-white p-1.5 ring-1 ring-slate-200">
            <img src={ncgtcLogo} alt="NCGTC" className="max-h-full max-w-full object-contain" />
          </div>
          <div>
            <p className="text-[13px] font-bold tracking-[0.08em] text-primary">NCGTC</p>
            <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-500">MLI workspace</p>
          </div>
        </Link>
      </div>
      <div className="px-3 py-6">
        <p className="px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Workspace</p>
        <nav className="mt-3 space-y-1" aria-label="MLI workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => { onSectionChange(item.section); onNavigate?.(); }}
                data-testid={`nav-${item.label.toLowerCase().replaceAll(' ', '-')}`}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-[13px] font-medium transition-colors ${activeSection === item.section ? 'bg-primary/10 text-primary shadow-sm' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
              >
                <Icon className="h-4 w-4" strokeWidth={activeSection === item.section ? 2.2 : 1.8} />
                <span>{item.label}</span>
                {activeSection === item.section && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />}
              </button>
            );
          })}
        </nav>
      </div>
      <div className="mt-auto border-t border-slate-200 p-4">
        <div className="rounded-md border border-sky-100 bg-sky-50 p-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 text-primary" />
            <div>
              <p className="text-xs font-semibold text-sky-900">Secure workspace</p>
              <p className="mt-1 text-[11px] leading-4 text-sky-700">Use this console for authorised scheme submissions only.</p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-[300px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-[#fbfcfd] px-6 py-12 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full border border-slate-200 bg-white text-slate-400 shadow-sm">
        <FileText className="h-5 w-5" />
      </div>
      <h2 className="mt-4 text-base font-bold text-slate-900" data-testid="empty-state-title">{title}</h2>
      <p className="mt-2 max-w-md text-sm leading-6 text-slate-500" data-testid="empty-state-description">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function ModuleCard({ module, selected, onSelect }: { module: ApiModule; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      data-testid={`button-module-${module.id}`}
      className={`group flex w-full items-start gap-3 rounded-lg border p-4 text-left transition-all duration-200 ${selected ? 'border-primary bg-primary/5 shadow-[0_8px_24px_rgba(15,118,170,0.08)]' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm'}`}
    >
      <span className={`mt-0.5 grid h-9 w-9 flex-none place-items-center rounded-md ${selected ? 'bg-primary text-primary-foreground' : 'bg-slate-100 text-slate-500'}`}>
        {module.id.toLowerCase().includes('disbursement') ? <UploadCloud className="h-4 w-4" /> : <ClipboardCheck className="h-4 w-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-bold text-slate-900">{module.name}</span>
          {selected && <CheckCircle2 className="h-4 w-4 flex-none text-primary" />}
        </span>
        <span className="mt-1 block text-xs leading-5 text-slate-500">{module.description || 'Configured submission workflow.'}</span>
        <span className="mt-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
          <span>{module.shortName || module.id}</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>v{module.version}</span>
        </span>
      </span>
      <ArrowRight className={`mt-1 h-4 w-4 flex-none transition-transform ${selected ? 'translate-x-0.5 text-primary' : 'text-slate-300 group-hover:translate-x-0.5 group-hover:text-slate-500'}`} />
    </button>
  );
}

function ApiReferenceSection({ modules }: { modules: ApiModule[] }) {
  return (
    <section className="mt-7 space-y-4" data-testid="section-mli-api-reference">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Assigned integration access</p>
        <h2 className="mt-1 text-lg font-bold tracking-[-0.02em] text-slate-900">API reference</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">Only APIs assigned to your institution are listed below. Response status codes are shown for each endpoint.</p>
      </div>
      {modules.length === 0 ? (
        <EmptyState title="No APIs assigned" description="Your institution does not have any published API endpoints assigned yet. Contact your NCGTC administrator." />
      ) : (
        modules.map((module) => (
      <div key={module.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
            <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">{module.shortName} · {module.version}</p><h3 className="mt-1 text-base font-bold text-slate-900">{module.name}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{module.description}</p></div>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">{module.endpoints.length} assigned</span>
            </div>
            <div className="mt-4 space-y-3">{module.endpoints.map((endpoint) => <ApiReferenceEndpoint key={endpoint.id} endpoint={endpoint} />)}</div>
          </div>
        ))
      )}
    </section>
  );
}

function ApiReferenceEndpoint({ endpoint }: { endpoint: ApiModule['endpoints'][number] }) {
  const statuses = endpoint.responseStatuses?.length
    ? endpoint.responseStatuses
    : [{ code: Number(endpoint.responseStatus.split(' ')[0]) || 200, label: endpoint.responseStatus.replace(/^\d+\s*/, '') || 'Response' }];
  const [selectedCode, setSelectedCode] = useState<number | null>(null);
  const selectedStatus = statuses.find((status) => status.code === selectedCode) || statuses[0];
  const selectedErrors = validationErrorsFor(endpoint).filter((error) => error.httpStatus === selectedStatus?.code);

  return (
    <div data-testid={`api-reference-endpoint-${endpoint.id}`} className="rounded-md border border-slate-200 bg-[#fbfcfd] p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">{endpoint.method}</span><h4 className="text-sm font-bold text-[#182b3f]">{endpoint.name}</h4></div><p className="mt-1 break-all font-mono text-[11px] text-slate-500">{endpoint.path}</p><p className="mt-2 text-xs leading-5 text-slate-500">{endpoint.summary}</p></div>
        <span className={`shrink-0 rounded-full border px-2 py-1 font-mono text-[10px] font-semibold ${endpoint.status === 'published' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>{endpoint.status}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {statuses.map((status) => <button type="button" key={status.code} data-testid={`api-reference-status-${endpoint.id}-${status.code}`} title={status.description} onClick={() => setSelectedCode(status.code)} className={`rounded-full border px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${selectedStatus?.code === status.code ? 'ring-2 ring-[#1a628f]/25' : ''} ${status.code >= 400 ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}>{status.code} {status.label}</button>)}
      </div>
      {selectedStatus && (
        <div className="mt-4 rounded-md border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="text-xs font-bold text-slate-800">Response for {selectedStatus.code} {selectedStatus.label}</h5><span className={`rounded-full px-2 py-1 font-mono text-[10px] font-semibold ${selectedStatus.code >= 400 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{selectedStatus.code}</span></div>
          {selectedStatus.description && <p className="mt-2 text-xs leading-5 text-slate-500">{selectedStatus.description}</p>}
          {selectedErrors.length > 0 && <div className="mt-3 overflow-hidden rounded border border-rose-100 bg-rose-50/40"><div className="border-b border-rose-100 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.14em] text-rose-700">Error messages</div><div className="divide-y divide-rose-100">{selectedErrors.map((error) => <div key={error.code} className="grid gap-1 px-3 py-2 text-xs sm:grid-cols-[90px_1fr] sm:gap-3"><span className="font-mono font-bold text-rose-800">{error.code}</span><span className="text-slate-700"><strong>{error.field || 'Request'}</strong> · {error.message}</span></div>)}</div></div>}
          <pre className="mt-3 overflow-auto rounded bg-[#172331] p-3 text-[11px] leading-5 text-slate-200"><code>{responseBodyForStatus(endpoint, selectedStatus)}</code></pre>
        </div>
      )}
    </div>
  );
}

function mastersForEL(catalog: ELCodeMasterCatalog): NonNullable<Scheme['masters']> {
  const sources: Array<[string, string, ELCodeValue[]]> = [
    ['gender', 'Gender', catalog.gender],
    ['religion', 'Religion', catalog.religion],
    ['casteCategory', 'Caste category', catalog.casteCategory],
    ['state', 'State', catalog.states],
    ['district', 'District', catalog.districts],
    ['course', 'Course', catalog.course],
    ['courseType', 'Course type', catalog.courseType],
    ['courseCategory', 'Course category', catalog.courseCategory],
    ['relationship', 'Relationship', catalog.relationship],
    ['occupation', 'Occupation', catalog.occupation],
    ['yesNo', 'Yes / No', catalog.yesNo],
    ['npa', 'NPA status', catalog.npa],
  ];
  return sources.map(([key, label, values]) => ({
    id: `cgfel-master-${key}`,
    key,
    label,
    description: `Official ${label.toLowerCase()} values for the CGFEL EL form.`,
    source: catalog.sourceFile,
    versionDate: catalog.versionDate,
    values: values.map((value) => ({ ...value, active: true })),
  }));
}

function entrySchemeForModule(scheme: Scheme, module: ApiModule, catalog: ELCodeMasterCatalog): Scheme {
  if (module.id.startsWith('scheme-workflow-')) {
    const selectedFlow = module.shortName;
    return {
      ...scheme,
      fields: (scheme.fields || []).filter((field) => (field.flow?.trim() || 'General Submission') === selectedFlow),
    };
  }
  if (scheme.code === 'CGFEL' && module.id === 'el-new-cg') {
    return {
      ...scheme,
      fields: getELNewCgFields(),
      masters: mastersForEL(catalog),
      inputChannels: (scheme.inputChannels || []).map((channel) => channel.type === 'bulkExcel'
        ? {
            ...channel,
            templateFileName: 'CGFEL_EL_New_CG.xlsx',
            sheetName: 'EL_New_CG',
            headerRow: 1,
            maxRows: channel.maxRows || 5000,
            notes: 'Download the complete EL New CG template, fill one record per row, then validate and upload it here.',
          }
        : channel),
    };
  }
  if (scheme.fields?.length) return scheme;
  const endpoint = module.endpoints.find((item) => item.method !== 'GET') || module.endpoints[0];
  const fields = (endpoint?.requestFields || []).filter((field, index, all) => field.name !== 'schemeCode' && all.findIndex((item) => item.name === field.name) === index).map((field, index) => ({
    id: `${module.id}-${field.name}-${index}`,
    key: field.name,
    label: field.name.split('.').map((part) => part.replace(/([A-Z])/g, ' $1')).join(' · ').replace(/\b\w/g, (character) => character.toUpperCase()),
    type: field.type === 'number' || field.type === 'integer' ? 'Number' : field.type === 'date' ? 'Date' : field.type === 'boolean' ? 'Boolean' : 'Text',
    requirement: field.required ? 'Mandatory' : 'Optional',
    description: field.description,
    validation: field.example ? `Example: ${field.example}` : 'Use the value defined by the module contract.',
    flow: module.shortName || module.name,
  } as NonNullable<Scheme['fields']>[number]));
  return { ...scheme, fields };
}

function configuredFieldModules(scheme: Scheme): ApiModule[] {
  const formChannel = (scheme.inputChannels || []).find((channel) => channel.type === 'form');
  if (scheme.status !== 'published' || (formChannel && !formChannel.enabled) || !scheme.fields?.length) return [];
  const flowGroups = new Map<string, NonNullable<Scheme['fields']>>();
  for (const field of scheme.fields) {
    const flow = field.flow?.trim() || 'General Submission';
    flowGroups.set(flow, [...(flowGroups.get(flow) || []), field]);
  }
  return Array.from(flowGroups.entries()).map(([flow, fields]) => {
    const slug = flow.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
    const id = `scheme-workflow-${slug}`;
    const endpoint: ApiModule['endpoints'][number] = {
      id: `${id}-submit`,
      name: `Submit ${flow}`,
      summary: `Submit a ${scheme.name} response for the ${flow} workflow.`,
      method: 'POST',
      path: '/api/submissions',
      auth: 'Authenticated MLI workspace session',
      requestFields: fields.map((field) => ({
        name: field.key,
        type: field.type,
        required: field.requirement === 'Mandatory',
        description: field.description || field.validation || `${field.label} (${field.requirement.toLowerCase()}).`,
        example: '',
      })),
      responseStatus: '201 Created',
      responseExample: JSON.stringify({ status: 'submitted', schemeCode: scheme.code, moduleId: id }, null, 2),
      curlExample: `POST /api/submissions with schemeCode=${scheme.code} and moduleId=${id}`,
      status: 'published',
    };
    return {
      id,
      name: flow,
      shortName: flow,
      description: `Form submission for ${scheme.name}.`,
      version: '1',
      status: 'published',
      endpoints: [endpoint],
    };
  });
}

export default function MliPortal() {
  const [, setLocation] = useLocation();
  const [, routeParams] = useRoute('/mli-portal/:schemeCode/:moduleId');
  const { mlis, schemes, submissions, codeMasters, refreshSubmissions } = useStore();
  const [session, setSession] = useState<MliSession | null>(() => getMliSession());
  const [selectedSchemeCode, setSelectedSchemeCode] = useState(routeParams?.schemeCode?.toUpperCase() || '');
  const [selectedModuleId, setSelectedModuleId] = useState(routeParams?.moduleId || '');
  const [contract, setContract] = useState<ApiCollectionConfig | null>(null);
  const [contractState, setContractState] = useState<ContractState>('idle');
  const [contractError, setContractError] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<PortalSection>('overview');
  const [selectedSubmission, setSelectedSubmission] = useState<SchemeSubmission | null>(null);
  const [historySchemeFilter, setHistorySchemeFilter] = useState<string | null>(null);
  const [historyModuleFilter, setHistoryModuleFilter] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    const currentSession = getMliSession();
    if (!currentSession) {
      setLocation('/login/mli');
      return;
    }
    setSession(currentSession);
  }, [setLocation]);

  useEffect(() => {
    if (!session?.mliId) return;
    let active = true;
    void refreshSubmissions({ mliId: session.mliId }).catch((error: unknown) => {
      if (active) setHistoryError(error instanceof Error ? error.message : 'Could not load saved responses.');
    });
    return () => { active = false; };
  }, [refreshSubmissions, session?.mliId]);

  async function reloadMliSubmissions() {
    if (!session?.mliId) return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      await refreshSubmissions({ mliId: session.mliId });
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Could not load saved responses.');
    } finally {
      setHistoryLoading(false);
    }
  }

  function navigateSection(section: PortalSection) {
    if (section === 'history') {
      setHistorySchemeFilter(null);
      setHistoryModuleFilter(null);
    }
    setActiveSection(section);
  }

  const currentMli = useMemo(() => mlis.find((mli) => mli.id === session?.mliId), [mlis, session?.mliId]);
  const assignedSchemes = useMemo(
    () => schemes.filter((scheme) => currentMli?.status === 'active' && scheme.status === 'published' && scheme.mlis?.some((mli) => mli.id === session?.mliId)),
    [currentMli, schemes, session?.mliId],
  );
  const selectedScheme = useMemo(() => assignedSchemes.find((scheme) => scheme.code === selectedSchemeCode) || assignedSchemes[0], [assignedSchemes, selectedSchemeCode]);
  const mliSubmissions = useMemo(
    () => submissions.filter((submission) => submission.mliId === session?.mliId),
    [session?.mliId, submissions],
  );
  const schemeResponseCounts = useMemo(
    () => assignedSchemes.map((scheme) => ({
      scheme,
      count: mliSubmissions.filter((submission) => submission.schemeCode === scheme.code).length,
    })),
    [assignedSchemes, mliSubmissions],
  );
  const moduleResponseCounts = useMemo(() => {
    const counts = new Map<string, { schemeCode: string; moduleId: string; count: number }>();
    mliSubmissions.forEach((submission) => {
      const moduleId = submission.moduleId || 'unknown';
      const key = `${submission.schemeCode}::${moduleId}`;
      const prior = counts.get(key);
      counts.set(key, { schemeCode: submission.schemeCode, moduleId, count: (prior?.count || 0) + 1 });
    });
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [mliSubmissions]);
  const visibleMliSubmissions = useMemo(
    () => mliSubmissions.filter((submission) =>
      (!historySchemeFilter || submission.schemeCode === historySchemeFilter) &&
      (!historyModuleFilter || `${submission.schemeCode}::${submission.moduleId}` === historyModuleFilter)),
    [historyModuleFilter, historySchemeFilter, mliSubmissions],
  );
  const publishedModules = useMemo(
    () => {
      if (selectedScheme?.fields?.length && !hasSavedLocalApiCollectionConfig(selectedScheme.code)) {
        return configuredFieldModules(selectedScheme);
      }
      if (contract) {
        return contract.publicationStatus === 'published'
          ? contract.modules
              .map((module) => ({
                ...module,
                endpoints: module.endpoints.filter((endpoint) => endpoint.status === 'published' && currentMli && isEndpointAssignedToMli(contract, currentMli.id, endpoint.id)),
              }))
              .filter((module) => module.status === 'published' && module.endpoints.length > 0)
          : [];
      }
      return selectedScheme ? configuredFieldModules(selectedScheme) : [];
    },
    [contract, currentMli, selectedScheme],
  );
  const selectedModule = useMemo(() => publishedModules.find((module) => module.id === selectedModuleId) || publishedModules[0], [publishedModules, selectedModuleId]);
  const schemeSubmissionCount = useMemo(
    () => selectedScheme ? mliSubmissions.filter((submission) => submission.schemeCode === selectedScheme.code && (!submission.moduleId || submission.moduleId === selectedModule?.id)).length : 0,
    [mliSubmissions, selectedModule, selectedScheme],
  );

  useEffect(() => {
    if (!selectedSchemeCode || !assignedSchemes.some((scheme) => scheme.code === selectedSchemeCode)) {
      setSelectedSchemeCode(assignedSchemes[0]?.code || '');
    }
  }, [assignedSchemes, selectedSchemeCode]);

  useEffect(() => {
    if (routeParams?.moduleId) setActiveSection('submissions');
  }, [routeParams?.moduleId]);

  useEffect(() => {
    const routeKeepsModule = routeParams?.schemeCode?.toUpperCase() === selectedScheme?.code && routeParams?.moduleId;
    setSelectedModuleId(routeKeepsModule ? routeParams.moduleId : '');
    setContract(null);
    setContractError('');
    if (!selectedScheme?.code) {
      setContractState('idle');
      return;
    }
    let cancelled = false;
    setContractState('loading');
    fetchApiCollectionConfig(selectedScheme.code)
      .then((nextContract) => {
        if (cancelled) return;
        setContract(nextContract);
        setContractState('ready');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (configuredFieldModules(selectedScheme).length > 0) {
          setContract(null);
          setContractState('ready');
          setContractError('');
        } else {
          setContractState('error');
          setContractError(error instanceof Error ? error.message : 'The live API contract could not be loaded.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedScheme?.code]);

  function handleLogout() {
    endMliSession();
    setSession(null);
    setLocation('/login/mli');
  }

  function reloadContract() {
    if (!selectedScheme?.code) return;
    setContract(null);
    setContractError('');
    setContractState('loading');
    fetchApiCollectionConfig(selectedScheme.code)
      .then((nextContract) => {
        setContract(nextContract);
        setContractState('ready');
      })
      .catch((error: unknown) => {
        if (configuredFieldModules(selectedScheme).length > 0) {
          setContract(null);
          setContractState('ready');
          setContractError('');
        } else {
          setContractState('error');
          setContractError(error instanceof Error ? error.message : 'The live API contract could not be loaded.');
        }
      });
  }

  if (!session) return null;

  return (
    <div className="min-h-[100dvh] bg-muted/30 text-slate-900">
      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b bg-white px-4 shadow-sm sm:px-6">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setMobileNavOpen((open) => !open)} className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 md:hidden" aria-label="Toggle navigation" data-testid="button-toggle-navigation">
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-md bg-white p-1 ring-1 ring-slate-200">
              <img src={ncgtcLogo} alt="NCGTC" className="max-h-full max-w-full object-contain" />
            </div>
            <div>
              <p className="text-sm font-bold leading-tight text-primary">NCGTC MLI Workspace</p>
              <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">Scheme submission portal</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
          {currentMli && <span className="hidden border-r border-slate-200 pr-3 sm:inline">{currentMli.bankName}</span>}
          <span className="rounded-md bg-primary/10 px-2 py-1 text-primary" data-testid="status-session-role">{session.role}</span>
          <button type="button" onClick={handleLogout} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 transition-colors hover:bg-slate-50 hover:text-slate-900" data-testid="button-logout">
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1600px]">
        <aside className="hidden min-h-[calc(100dvh-4rem)] w-64 flex-none flex-col border-r bg-white md:flex">
           <SidebarContent activeSection={activeSection} onSectionChange={navigateSection} />
        </aside>
        {mobileNavOpen && (
          <div className="fixed inset-0 top-16 z-30 md:hidden">
            <button type="button" className="absolute inset-0 bg-slate-900/30" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} data-testid="button-close-navigation" />
            <aside className="relative flex h-full w-[min(82vw,280px)] flex-col border-r bg-white shadow-xl">
               <SidebarContent onNavigate={() => setMobileNavOpen(false)} activeSection={activeSection} onSectionChange={navigateSection} />
            </aside>
          </div>
        )}

        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-[1420px] px-4 py-6 sm:px-7 sm:py-8 lg:px-10">
            <div className="flex flex-col justify-between gap-5 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                  <span>MLI portal</span>
                  <span className="h-1 w-1 rounded-full bg-slate-300" />
                  <span>Operational console</span>
                </div>
                <h1 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-slate-900 sm:text-3xl" data-testid="heading-mli-portal">{activeSection === 'overview' ? 'Workspace overview' : activeSection === 'history' ? 'Submission history' : activeSection === 'api-reference' ? 'API reference' : 'Scheme submissions'}</h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">{activeSection === 'history' ? 'Review responses submitted by your institution and open each response to inspect its saved fields.' : activeSection === 'overview' ? 'Track your institution’s submissions across the schemes available to you.' : 'Submit records against the live scheme contract assigned to your institution.'}</p>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Session active
                {currentMli && <span className="border-l border-slate-300 pl-2 font-semibold text-slate-700">{currentMli.bankName}</span>}
              </div>
            </div>

            {!currentMli || assignedSchemes.length === 0 ? (
              <div className="mt-7">
                <EmptyState title="No active schemes assigned" description="Your institution does not have an active scheme assignment yet. Contact your NCGTC administrator when a scheme should be made available in this workspace." />
              </div>
            ) : (
              <>
                <section className="mt-7 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
                  <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                      <div>
                        <label htmlFor="mli-scheme-select" className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Active scheme</label>
                        <div className="relative mt-2 max-w-xl">
                          <select
                            id="mli-scheme-select"
                            value={selectedScheme?.code || ''}
                             onChange={(event) => {
                               setSelectedSchemeCode(event.target.value);
                               setSelectedModuleId('');
                               setLocation('/mli-portal');
                             }}
                             className="h-12 w-full appearance-none rounded-md border border-slate-300 bg-slate-50 px-4 pr-10 text-sm font-bold text-slate-900 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
                            data-testid="select-active-scheme"
                          >
                            {assignedSchemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} — {scheme.name}</option>)}
                          </select>
                          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        </div>
                      </div>
                      <StatusPill tone="success"><CheckCircle2 className="h-3 w-3" /> Active assignment</StatusPill>
                    </div>
                    {selectedScheme && <p className="mt-3 max-w-2xl text-xs leading-5 text-slate-500" data-testid="text-selected-scheme-description">{selectedScheme.shortDescription || selectedScheme.objective}</p>}
                  </div>
                  <button type="button" onClick={() => { setHistorySchemeFilter(selectedScheme?.code || null); setHistoryModuleFilter(selectedModule?.id ? `${selectedScheme?.code}::${selectedModule.id}` : null); setActiveSection('history'); }} className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-left transition hover:border-primary/40 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label="Open your submitted response history">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Submission record</p>
                      <FileBarChart2 className="h-4 w-4 text-slate-400" />
                    </div>
                     <p className="mt-2 text-2xl font-bold tracking-[-0.03em] text-slate-900" data-testid="text-submission-count">{schemeSubmissionCount}</p>
                    <p className="mt-1 text-xs text-slate-500">records submitted for this scheme</p>
                  </button>
                </section>

                {activeSection === 'api-reference' ? (
                  <ApiReferenceSection modules={publishedModules} />
                ) : activeSection === 'history' ? (
                  <section className="mt-8" data-testid="section-mli-submission-history">
                    <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Your institution’s records</p>
                        <h2 className="mt-1 text-lg font-bold text-slate-900">{visibleMliSubmissions.length} saved response{visibleMliSubmissions.length === 1 ? '' : 's'}{historySchemeFilter ? ` for ${historySchemeFilter}` : ''}</h2>
                      </div>
                      <button type="button" onClick={() => void reloadMliSubmissions()} disabled={historyLoading} className="inline-flex items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60" data-testid="button-refresh-mli-history">
                        <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />{historyLoading ? 'Refreshing…' : 'Refresh responses'}
                      </button>
                    </div>
                    {historyError && <p role="alert" className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{historyError}</p>}
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                      {visibleMliSubmissions.length ? (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[760px] text-left text-sm">
                            <thead className="bg-slate-50 text-[10px] uppercase tracking-[0.12em] text-slate-500"><tr><th className="px-4 py-3">Scheme</th><th className="px-4 py-3">Module</th><th className="px-4 py-3">CGPAN</th><th className="px-4 py-3">Submitted</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Response</th></tr></thead>
                            <tbody className="text-slate-700">
                              {visibleMliSubmissions.map((submission) => {
                                const scheme = schemes.find((candidate) => candidate.code === submission.schemeCode);
                                return (
                                  <tr key={submission.id} className="border-t border-slate-100">
                                    <td className="px-4 py-3"><strong>{submission.schemeCode}</strong><span className="mt-0.5 block max-w-56 truncate text-xs text-slate-400">{scheme?.name || 'Scheme'}</span></td>
                                    <td className="px-4 py-3 text-xs">{submission.moduleId}</td>
                                    <td className="px-4 py-3 text-xs font-semibold text-primary">{submission.cgpan || '—'}</td>
                                    <td className="px-4 py-3 text-xs">{new Date(submission.submittedAt).toLocaleString('en-IN')}</td>
                                    <td className="px-4 py-3"><StatusPill tone={submission.status === 'submitted' ? 'success' : 'warning'}>{submission.status.replaceAll('_', ' ')}</StatusPill></td>
                                    <td className="px-4 py-3"><button type="button" onClick={() => setSelectedSubmission(submission)} className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-primary/40 hover:text-primary">View details</button></td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : <EmptyState title="No responses yet" description="Responses submitted by your institution will appear here after they are saved." />}
                    </div>
                  </section>
                ) : activeSection === 'overview' ? (
                  <section className="mt-8 space-y-6" data-testid="section-mli-dashboard">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <button type="button" onClick={() => setActiveSection('history')} className="rounded-lg border border-slate-200 bg-white p-5 text-left shadow-sm hover:border-primary/40">
                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Your submissions</span>
                          <span className="mt-2 block text-3xl font-bold text-slate-900">{mliSubmissions.length}</span>
                        <span className="mt-1 block text-xs text-slate-500">Click to open response history</span>
                      </button>
                      <button type="button" onClick={() => setActiveSection('history')} className="rounded-lg border border-amber-200 bg-amber-50/50 p-5 text-left shadow-sm hover:border-amber-400">
                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-amber-700">Needs review</span>
                        <span className="mt-2 block text-3xl font-bold text-amber-900">{mliSubmissions.filter((submission) => submission.status === 'needs_review').length}</span>
                        <span className="mt-1 block text-xs text-amber-700">Click to review flagged responses</span>
                      </button>
                    </div>
                    <div>
                      <h2 className="mb-3 text-sm font-semibold text-slate-900">Responses by scheme</h2>
                      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {schemeResponseCounts.map(({ scheme, count }) => (
                          <button key={scheme.code} type="button" onClick={() => { setSelectedSchemeCode(scheme.code); setHistorySchemeFilter(scheme.code); setHistoryModuleFilter(null); setActiveSection('history'); }} className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-primary/40 hover:bg-blue-50/30">
                            <span><strong className="block text-sm">{scheme.code}</strong><span className="mt-1 block max-w-64 truncate text-xs text-slate-500">{scheme.name}</span></span>
                            <span className="ml-4 text-2xl font-bold text-primary">{count}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    {moduleResponseCounts.length > 0 && <div><h2 className="mb-3 text-sm font-semibold text-slate-900">Responses by module</h2><div className="flex flex-wrap gap-2">{moduleResponseCounts.map(({ schemeCode, moduleId, count }) => <button key={`${schemeCode}-${moduleId}`} type="button" onClick={() => { setHistorySchemeFilter(schemeCode); setHistoryModuleFilter(`${schemeCode}::${moduleId}`); setActiveSection('history'); }} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:border-primary/40"><strong>{schemeCode}</strong> · {moduleId} <strong className="ml-1 text-primary">{count}</strong></button>)}</div></div>}
                  </section>
                ) : (
                <>
                <section className="mt-8">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Choose a workflow</p>
                      <h2 className="mt-1 text-lg font-bold tracking-[-0.02em] text-slate-900">Published modules</h2>
                    </div>
                    {contractState === 'ready' && contract?.publishedAt && <p className="text-[11px] text-slate-400">Contract published {new Date(contract.publishedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</p>}
                  </div>

                  {contractState === 'loading' && (
                    <div className="mt-4 grid gap-3 md:grid-cols-2" data-testid="state-contract-loading">
                      {[0, 1].map((item) => <div key={item} className="h-[132px] animate-pulse rounded-lg border border-slate-200 bg-white p-4"><div className="h-9 w-9 rounded-md bg-slate-100" /><div className="mt-3 h-3 w-2/3 rounded bg-slate-100" /><div className="mt-2 h-2 w-5/6 rounded bg-slate-100" /></div>)}
                    </div>
                  )}
                  {contractState === 'error' && (
                    <div className="mt-4 flex flex-col items-start gap-3 rounded-lg border border-rose-200 bg-rose-50/70 p-5 sm:flex-row sm:items-center sm:justify-between" data-testid="state-contract-error">
                      <div>
                        <p className="text-sm font-bold text-rose-900">Live contract unavailable</p>
                        <p className="mt-1 text-xs leading-5 text-rose-700">{contractError}</p>
                      </div>
                      <button type="button" onClick={reloadContract} className="inline-flex items-center gap-2 rounded-md border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-50" data-testid="button-retry-contract"><RefreshCw className="h-3.5 w-3.5" />Try again</button>
                    </div>
                  )}
                  {contractState === 'ready' && publishedModules.length === 0 && (
                    <div className="mt-4">
                      <EmptyState title="No published modules available" description="This scheme is assigned to your institution, but no workflow has been published for MLI submission yet. Check back after the scheme administrator publishes a module." />
                    </div>
                  )}
                  {contractState === 'ready' && publishedModules.length > 0 && (
                    <div className="mt-4 grid gap-3 md:grid-cols-2" data-testid="list-published-modules">
                       {publishedModules.map((module) => <ModuleCard key={module.id} module={module} selected={module.id === selectedModule?.id} onSelect={() => {
                         setSelectedModuleId(module.id);
                         if (selectedScheme) setLocation(`/mli-portal/${selectedScheme.code}/${module.id}`);
                       }} />)}
                    </div>
                  )}
                </section>

                {selectedScheme && selectedModule && contractState === 'ready' && (
                   <section className="mt-8 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:p-6" data-testid="section-submission-workspace">
                    <div className="flex flex-col gap-4 border-b border-slate-200/90 pb-5 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusPill tone="success"><CheckCircle2 className="h-3 w-3" /> Published</StatusPill>
                          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{selectedModule.shortName || selectedModule.id}</span>
                        </div>
                         <h2 className="mt-3 text-xl font-bold tracking-[-0.025em] text-slate-900" data-testid="heading-selected-module">{selectedModule.name}</h2>
                        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">{selectedModule.description || 'Use one of the configured channels below to submit scheme records.'}</p>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <CircleHelp className="h-4 w-4 text-slate-400" />
                        <span>Configured channels</span>
                      </div>
                    </div>
                    <div className="mt-5">
                     <SchemeSubmissionPanel scheme={entrySchemeForModule(selectedScheme, selectedModule, codeMasters)} moduleId={selectedModule.id} />
                    </div>
                  </section>
                )}
                </>
                )}
              </>
            )}
          </div>
        </main>
        <SubmissionDetailsDialog
          submission={selectedSubmission}
          scheme={schemes.find((scheme) => scheme.code === selectedSubmission?.schemeCode)}
          mliName={currentMli?.bankName}
          onOpenChange={(open) => { if (!open) setSelectedSubmission(null); }}
        />
      </div>
    </div>
  );
}
