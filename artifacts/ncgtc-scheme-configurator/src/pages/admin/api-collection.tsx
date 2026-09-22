import { useEffect, useMemo, useState } from 'react';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import {
  ApiCollectionConfig,
  ApiEndpoint,
  ApiResponseStatus,
  ApiValidationError,
  ApiRequestField,
  ApiModule,
  fetchApiCollectionConfig,
  fetchOpenApiDocument,
  isEndpointAssignedToMli,
  OpenApiDocument,
  saveApiCollectionConfig,
} from '@/data/api-collection';
import { ManagedMLI, Scheme } from '@/store/schema';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import {
  ArrowDownToLine,
  ChevronRight,
  Clipboard,
  Code2,
  Copy,
  Clock3,
  FileJson,
  ExternalLink,
  Globe2,
  History,
  KeyRound,
  Layers3,
  PanelLeft,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';

const methodStyles: Record<ApiEndpoint['method'], string> = {
  GET: 'bg-sky-50 text-sky-700 border-sky-200',
  POST: 'bg-amber-50 text-amber-800 border-amber-200',
  PATCH: 'bg-violet-50 text-violet-700 border-violet-200',
};

const statusStyles: Record<ApiEndpoint['status'], string> = {
  published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  draft: 'bg-amber-50 text-amber-800 border-amber-200',
  unavailable: 'bg-slate-100 text-slate-500 border-slate-200',
};

function StatusBadge({ status }: { status: ApiEndpoint['status'] }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${statusStyles[status]}`}>
      {status}
    </span>
  );
}

function responseStatusesFor(endpoint: ApiEndpoint): ApiResponseStatus[] {
  if (endpoint.responseStatuses?.length) return endpoint.responseStatuses;
  const code = Number(endpoint.responseStatus.split(' ')[0]) || 200;
  return [{ code, label: endpoint.responseStatus.replace(/^\d+\s*/, '') || 'Response' }];
}

function responseStatusText(endpoint: ApiEndpoint): string {
  return responseStatusesFor(endpoint).map((status) => `${status.code} ${status.label}`).join(', ');
}

function parseResponseStatusText(value: string): ApiResponseStatus[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean).map((item) => {
    const match = item.match(/^(\d{3})\s*(.*)$/);
    return {
      code: match ? Number(match[1]) : 200,
      label: match?.[2]?.trim() || 'Response',
    };
  }).filter((status, index, statuses) => statuses.findIndex((item) => item.code === status.code) === index);
}

function validationErrorsFor(endpoint: ApiEndpoint): ApiValidationError[] {
  return endpoint.validationErrors || [];
}

function responseBodyForStatus(endpoint: ApiEndpoint, status: ApiResponseStatus): string {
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

function validationErrorsText(endpoint: ApiEndpoint): string {
  return validationErrorsFor(endpoint).map((error) => `${error.code}|${error.httpStatus}|${error.field || ''}|${error.message}`).join('\n');
}

function parseValidationErrorsText(value: string): ApiValidationError[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const [code = 'VAL-001', status = '400', field = '', ...messageParts] = line.split('|');
    return {
      code: code.trim(),
      httpStatus: Number(status) || 400,
      field: field.trim() || undefined,
      message: messageParts.join('|').trim() || 'Validation error.',
    };
  }).filter((error, index, errors) => errors.findIndex((item) => item.code === error.code) === index);
}

function CodeBlock({ children, label, onCopy }: { children: string; label: string; onCopy: () => void }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#172331] shadow-inner">
      <div className="flex items-center justify-between border-b border-slate-700/80 px-4 py-2.5">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">{label}</span>
        <button type="button" onClick={onCopy} className="inline-flex items-center gap-1.5 text-xs text-slate-400 transition-colors hover:text-white">
          <Copy className="h-3.5 w-3.5" />
          Copy
        </button>
      </div>
      <pre className="max-h-[280px] overflow-auto p-4 text-[12px] leading-6 text-slate-200"><code>{children}</code></pre>
    </div>
  );
}

function ModuleItem({
  module,
  active,
  onSelect,
}: {
  module: ApiModule;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group w-full border-l-2 px-4 py-3.5 text-left transition-colors ${
        active ? 'border-primary bg-primary/[0.06]' : 'border-transparent hover:bg-slate-50'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className={`truncate text-sm font-semibold ${active ? 'text-primary' : 'text-slate-700'}`}>{module.name}</div>
          <div className="mt-1 text-xs leading-5 text-slate-500">{module.description}</div>
        </div>
        <ChevronRight className={`mt-0.5 h-4 w-4 shrink-0 transition-transform ${active ? 'translate-x-0.5 text-primary' : 'text-slate-300 group-hover:text-slate-500'}`} />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${active ? 'border-primary/20 bg-primary/10 text-primary' : 'border-slate-200 bg-white text-slate-500'}`}>{module.version}</span>
        <span className="text-[11px] text-slate-400">{module.endpoints.filter((endpoint) => endpoint.status === 'published').length} live / {module.endpoints.length} endpoints</span>
        <StatusBadge status={module.status} />
      </div>
    </button>
  );
}

function apiFieldFromSchemeField(field: NonNullable<Scheme['fields']>[number]): ApiRequestField {
  const typeMap: Record<string, string> = {
    Text: 'string', 'Long Text': 'string', Alphanumeric: 'string', Email: 'string', Phone: 'string',
    Number: 'number', Decimal: 'number', Currency: 'number', Percentage: 'number',
    Date: 'date', DateTime: 'date-time', List: 'string', Boolean: 'boolean', File: 'string',
  };
  const type = typeMap[field.type] || 'string';
  return {
    name: field.key,
    type,
    required: field.requirement === 'Mandatory',
    description: field.description || `${field.label} for this scheme.`,
    example: type === 'number' ? '0' : type === 'boolean' ? 'true' : field.type === 'Date' ? '2026-08-26' : field.label,
  };
}

function moduleStatusForEndpoints(module: ApiModule, endpoints: ApiEndpoint[]): ApiModule['status'] {
  if (module.status === 'unavailable') return 'unavailable';
  return endpoints.some((endpoint) => endpoint.status === 'published') ? 'published' : 'draft';
}

function ContractEditor({
  config,
  scheme,
  onSaved,
  onCancel,
}: {
  config: ApiCollectionConfig;
  scheme?: Scheme;
  onSaved: (nextConfig: ApiCollectionConfig) => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const [modules, setModules] = useState<ApiModule[]>(() => structuredClone(config.modules));
  const [activeId, setActiveId] = useState(config.modules[0]?.id || '');
  const [isSaving, setIsSaving] = useState(false);
  const activeModule = modules.find((module) => module.id === activeId) || modules[0];

  const updateModule = (id: string, patch: Partial<ApiModule>) => {
    setModules((current) => current.map((module) => module.id === id ? { ...module, ...patch } : module));
  };

  const updateEndpoint = (moduleId: string, endpointId: string, patch: Partial<ApiEndpoint>) => {
    setModules((current) => current.map((module) => {
      if (module.id !== moduleId) return module;
      const endpoints = module.endpoints.map((endpoint) => endpoint.id === endpointId ? { ...endpoint, ...patch } : endpoint);
      return { ...module, endpoints, status: moduleStatusForEndpoints(module, endpoints) };
    }));
  };

  const updateField = (moduleId: string, endpointId: string, fieldName: string, patch: Partial<ApiRequestField>) => {
    setModules((current) => current.map((module) => module.id === moduleId ? {
      ...module,
      endpoints: module.endpoints.map((endpoint) => endpoint.id === endpointId ? {
        ...endpoint,
        requestFields: endpoint.requestFields.map((field) => field.name === fieldName ? { ...field, ...patch } : field),
      } : endpoint),
    } : module));
  };

  const applySchemeFields = (module: ApiModule, endpoint: ApiEndpoint) => {
    const fields = (scheme?.fields || []).filter((field) => {
      if (!field.flow) return true;
      return module.name.toLowerCase().includes(field.flow.toLowerCase()) || field.flow.toLowerCase().includes(module.name.toLowerCase());
    }).map(apiFieldFromSchemeField);
    if (!fields.length) {
      toast({ title: 'No matching scheme fields', description: 'Add fields to the scheme definition or leave the endpoint fields unchanged.', variant: 'destructive' });
      return;
    }
    updateEndpoint(module.id, endpoint.id, { requestFields: fields });
    toast({ title: 'Request fields updated', description: `${fields.length} scheme field${fields.length === 1 ? '' : 's'} applied to ${endpoint.name}.` });
  };

  const addModule = () => {
    const id = `custom-module-${Date.now()}`;
    const endpointId = `${id}-submit`;
    const endpointItem: ApiEndpoint = {
      id: endpointId,
      name: 'Submit request',
      summary: 'Submit a request for this scheme workflow.',
      method: 'POST',
      path: `/v1/schemes/{schemeCode}/${id}`,
      auth: 'MLI service credential',
      requestFields: [],
      responseStatus: '202 Accepted',
      responseExample: '{\n  "status": "received"\n}',
      curlExample: '',
      status: 'draft',
      statusReason: 'This module is awaiting administrator contract review.',
    };
    const module: ApiModule = {
      id,
      name: 'New workflow module',
      shortName: 'New workflow',
      description: 'Describe the workflow this API module serves.',
      version: 'v1.0',
      status: 'draft',
      endpoints: [endpointItem],
    };
    setModules((current) => [...current, module]);
    setActiveId(id);
  };

  const addEndpoint = () => {
    if (!activeModule) return;
    const endpointId = `${activeModule.id}-endpoint-${activeModule.endpoints.length + 1}`;
    const endpointItem: ApiEndpoint = {
      id: endpointId,
      name: 'New endpoint',
      summary: 'Describe this endpoint.',
      method: 'POST',
      path: `/v1/schemes/{schemeCode}/${activeModule.id}/requests`,
      auth: 'MLI service credential',
      requestFields: [],
      responseStatus: '200 OK',
      responseExample: '{\n  "status": "received"\n}',
      curlExample: '',
      status: 'draft',
    };
    updateModule(activeModule.id, { endpoints: [...activeModule.endpoints, endpointItem], status: 'draft' });
  };

  const save = async (publish: boolean) => {
    if (!modules.length || modules.some((module) => !module.name.trim() || !module.endpoints.length)) {
      toast({ title: 'Complete the API modules', description: 'Every module needs a name and at least one endpoint.', variant: 'destructive' });
      return;
    }
    const nextModules = modules.map((module) => {
      if (module.status === 'unavailable') return module;
      if (!publish) return module;
      const endpoints = module.endpoints.map((endpoint) => ({ ...endpoint, status: 'published' as const, statusReason: undefined }));
      return { ...module, status: 'published' as const, endpoints, statusReason: undefined };
    });
    setIsSaving(true);
    try {
      const nextConfig = await saveApiCollectionConfig(config.schemeCode, {
        modules: nextModules,
        publicationStatus: publish ? 'published' : 'draft',
        definition: {
          schemeCode: config.schemeCode,
          workflows: scheme?.sections.find((section) => section.title === 'Operational workflows')?.items?.map((item: { title?: string }) => item.title || '').filter(Boolean),
          fields: scheme?.fields?.map((field) => ({ key: field.key, label: field.label, type: field.type, requirement: field.requirement, description: field.description, flow: field.flow })),
          inputChannels: scheme?.inputChannels?.map((channel) => ({ label: channel.label, type: channel.type, enabled: channel.enabled, workflows: channel.workflows })),
        },
      });
      onSaved(nextConfig);
      toast({ title: publish ? 'API contract published' : 'API contract saved as draft', description: `${config.schemeCode} now has ${nextConfig.modules.length} configured module${nextConfig.modules.length === 1 ? '' : 's'}.` });
    } catch (error) {
      toast({ title: 'Could not save API contract', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5 rounded-xl border border-primary/20 bg-primary/[0.025] p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900">Customize API modules</h3>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">Rename, enable or disable modules, then align endpoint fields with this scheme’s workflows and input channels. Save a draft while reviewing or publish the live contract.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => save(false)} disabled={isSaving}><Save className="h-3.5 w-3.5" />Save draft</Button>
          <Button size="sm" className="gap-1.5" onClick={() => save(true)} disabled={isSaving}><Globe2 className="h-3.5 w-3.5" />Publish</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-4">
        {modules.map((module) => (
          <button type="button" key={module.id} onClick={() => setActiveId(module.id)} className={`rounded-md border px-3 py-2 text-xs font-semibold ${activeModule?.id === module.id ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-slate-600'}`}>
            {module.name || 'Unnamed module'}
          </button>
        ))}
        <Button variant="outline" size="sm" className="gap-1.5" onClick={addModule}><Plus className="h-3.5 w-3.5" />Add module</Button>
      </div>
      {activeModule && (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2">
            <label className="space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Module name</span><Input value={activeModule.name} onChange={(event) => updateModule(activeModule.id, { name: event.target.value })} /></label>
            <label className="space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Short name</span><Input value={activeModule.shortName} onChange={(event) => updateModule(activeModule.id, { shortName: event.target.value })} /></label>
            <label className="space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Version</span><Input value={activeModule.version} onChange={(event) => updateModule(activeModule.id, { version: event.target.value })} /></label>
            <label className="flex items-center gap-2 pt-6 text-sm font-medium text-slate-700"><input type="checkbox" checked={activeModule.status !== 'unavailable'} onChange={(event) => {
              const enabled = event.target.checked;
              updateModule(activeModule.id, { status: enabled ? 'draft' : 'unavailable', endpoints: activeModule.endpoints.map((endpoint) => ({ ...endpoint, status: enabled ? (endpoint.status === 'unavailable' ? 'draft' : endpoint.status) : 'unavailable' })) });
            }} />Module enabled</label>
            <label className="space-y-1.5 sm:col-span-2"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Description</span><Textarea value={activeModule.description} onChange={(event) => updateModule(activeModule.id, { description: event.target.value })} className="min-h-[72px] resize-none" /></label>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between"><div><h4 className="text-sm font-bold text-slate-800">Endpoints and request fields</h4><p className="mt-1 text-xs text-slate-500">Use the scheme definition to replace a generated field list, or tune fields individually.</p></div><Button variant="outline" size="sm" className="gap-1.5" onClick={addEndpoint}><Plus className="h-3.5 w-3.5" />Add endpoint</Button></div>
            {activeModule.endpoints.map((endpoint) => (
              <div key={endpoint.id} className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="grid gap-3 sm:grid-cols-[1fr_0.85fr_2fr]">
                  <label className="space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Endpoint name</span><Input value={endpoint.name} onChange={(event) => updateEndpoint(activeModule.id, endpoint.id, { name: event.target.value })} /></label>
                  <label className="space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Method</span><Select value={endpoint.method} onValueChange={(value: ApiEndpoint['method']) => updateEndpoint(activeModule.id, endpoint.id, { method: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="GET">GET</SelectItem><SelectItem value="POST">POST</SelectItem><SelectItem value="PATCH">PATCH</SelectItem></SelectContent></Select></label>
                  <label className="space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Path</span><Input value={endpoint.path} onChange={(event) => updateEndpoint(activeModule.id, endpoint.id, { path: event.target.value })} /></label>
                </div>
                <label className="mt-3 block space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Summary</span><Input value={endpoint.summary} onChange={(event) => updateEndpoint(activeModule.id, endpoint.id, { summary: event.target.value })} /></label>
                 <label className="mt-3 block space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Response status codes</span><Input value={responseStatusText(endpoint)} onChange={(event) => {
                   const responseStatuses = parseResponseStatusText(event.target.value);
                   updateEndpoint(activeModule.id, endpoint.id, { responseStatuses, responseStatus: responseStatuses[0] ? `${responseStatuses[0].code} ${responseStatuses[0].label}` : endpoint.responseStatus });
                 }} placeholder="201 Created, 400 Bad Request, 401 Unauthorized" /><span className="block text-[11px] text-slate-400">Comma-separated codes shown to MLIs and included in the OpenAPI contract.</span></label>
                 <label className="mt-3 block space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Validation and error codes</span><Textarea value={validationErrorsText(endpoint)} onChange={(event) => updateEndpoint(activeModule.id, endpoint.id, { validationErrors: parseValidationErrorsText(event.target.value) })} placeholder="VAL-001|400|applicationId|Application ID is required." className="min-h-[104px] font-mono text-xs" /><span className="block text-[11px] text-slate-400">One per line: CODE|HTTP status|Field|Message. These entries appear in MLI documentation.</span></label>
                <div className="mt-4 flex items-center justify-between"><div><h5 className="text-xs font-bold text-slate-700">Request fields</h5><p className="mt-1 text-[11px] text-slate-400">{endpoint.requestFields.length} configured field{endpoint.requestFields.length === 1 ? '' : 's'}</p></div><Button variant="outline" size="sm" className="gap-1.5" onClick={() => applySchemeFields(activeModule, endpoint)} disabled={!scheme?.fields?.length}><RefreshCw className="h-3.5 w-3.5" />Use scheme fields</Button></div>
                <div className="mt-2 space-y-2">
                  {endpoint.requestFields.map((field) => <div key={`${endpoint.id}-${field.name}`} className="grid gap-2 rounded-md bg-slate-50 p-2 sm:grid-cols-[1.1fr_0.7fr_auto_1.5fr_0.9fr_auto] sm:items-center"><Input aria-label="Field name" value={field.name} onChange={(event) => updateField(activeModule.id, endpoint.id, field.name, { name: event.target.value })} /><Input aria-label="Field type" value={field.type} onChange={(event) => updateField(activeModule.id, endpoint.id, field.name, { type: event.target.value })} /><label className="flex items-center gap-1 text-[11px] text-slate-600"><input type="checkbox" checked={field.required} onChange={(event) => updateField(activeModule.id, endpoint.id, field.name, { required: event.target.checked })} />Required</label><Input aria-label="Field description" value={field.description} onChange={(event) => updateField(activeModule.id, endpoint.id, field.name, { description: event.target.value })} /><Input aria-label="Field example" value={field.example} onChange={(event) => updateField(activeModule.id, endpoint.id, field.name, { example: event.target.value })} /><button type="button" className="inline-flex justify-center text-slate-400 hover:text-rose-600" onClick={() => updateEndpoint(activeModule.id, endpoint.id, { requestFields: endpoint.requestFields.filter((item) => item.name !== field.name) })} aria-label={`Remove ${field.name}`}><Trash2 className="h-4 w-4" /></button></div>)}
                  <Button variant="ghost" size="sm" className="gap-1.5 text-primary" onClick={() => updateEndpoint(activeModule.id, endpoint.id, { requestFields: [...endpoint.requestFields, { name: `field${endpoint.requestFields.length + 1}`, type: 'string', required: false, description: '', example: '' }] })}><Plus className="h-3.5 w-3.5" />Add request field</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MliApiAssignmentPanel({
  config,
  mlis,
  mliId,
  onSaved,
}: {
  config: ApiCollectionConfig;
  mlis: ManagedMLI[];
  mliId: string;
  onSaved: (nextConfig: ApiCollectionConfig) => void;
}) {
  const { toast } = useToast();
  const mli = mlis.find((item) => item.id === mliId);
  const publishedEndpoints = config.modules.flatMap((module) => module.status === 'published'
    ? module.endpoints.filter((endpoint) => endpoint.status === 'published').map((endpoint) => ({ module, endpoint }))
    : []);
  const allEndpointIds = publishedEndpoints.map(({ endpoint }) => endpoint.id);
  const [selectedEndpointIds, setSelectedEndpointIds] = useState<string[]>(allEndpointIds);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setSelectedEndpointIds(config.mliAssignments?.[mliId] ?? allEndpointIds);
  }, [config, mliId]);

  if (!mli) return null;

  const toggleEndpoint = (endpointId: string, assigned: boolean) => {
    setSelectedEndpointIds((current) => assigned ? [...new Set([...current, endpointId])] : current.filter((id) => id !== endpointId));
  };

  const saveAssignments = async () => {
    setIsSaving(true);
    try {
      const nextConfig = await saveApiCollectionConfig(config.schemeCode, {
        mliAssignments: { ...config.mliAssignments, [mliId]: selectedEndpointIds },
      });
      onSaved(nextConfig);
      toast({ title: 'MLI API access saved', description: `${mli.bankName} can now see ${selectedEndpointIds.length} of ${allEndpointIds.length} published APIs.` });
    } catch (error) {
      toast({ title: 'Could not save MLI API access', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-primary/20 bg-primary/[0.025] p-5" data-testid="mli-api-assignment-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2"><UserRound className="h-4 w-4 text-primary" /><h2 className="text-base font-bold text-slate-900">{mli.bankName} API access</h2></div>
          <p className="mt-1 text-xs leading-5 text-slate-500">Choose exactly which published endpoints this MLI can see in its API reference. Unchecked endpoints remain unavailable to this institution.</p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={saveAssignments} disabled={isSaving}><Save className="h-3.5 w-3.5" />{isSaving ? 'Saving…' : 'Save access'}</Button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge variant="outline">{selectedEndpointIds.length} assigned</Badge>
        <Badge variant="outline">{allEndpointIds.length} published</Badge>
        <Button type="button" variant="ghost" size="sm" className="ml-auto text-xs" onClick={() => setSelectedEndpointIds(allEndpointIds)}>Select all</Button>
        <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedEndpointIds([])}>Clear all</Button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {config.modules.map((module) => module.endpoints.filter((endpoint) => endpoint.status === 'published').map((endpoint) => {
          const assigned = selectedEndpointIds.includes(endpoint.id);
          return (
            <label key={endpoint.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${assigned ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-white'}`}>
              <input type="checkbox" checked={assigned} onChange={(event) => toggleEndpoint(endpoint.id, event.target.checked)} className="mt-1 h-4 w-4 accent-primary" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800"><span>{endpoint.name}</span><span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500">{endpoint.method}</span></span>
                <span className="mt-1 block truncate font-mono text-[11px] text-slate-500">{endpoint.path}</span>
                <span className="mt-2 flex flex-wrap gap-1">{responseStatusesFor(endpoint).map((status) => <span key={status.code} className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] ${status.code >= 400 ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{status.code}</span>)}</span>
              </span>
            </label>
          );
        }))}
      </div>
    </section>
  );
}

type TestEnvironment = 'sandbox' | 'uat';

interface TestResponse {
  status: number | 'ERR';
  statusText: string;
  duration: number;
  body: string;
}

interface RequestHistoryItem {
  method: ApiEndpoint['method'];
  url: string;
  status: number | 'ERR';
  duration: number;
}

const sandboxBaseUrl = '/api/sandbox';

function mliModuleUrl(schemeCode: string, moduleId: string) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
  const path = `${basePath}/mli/${encodeURIComponent(schemeCode)}/${encodeURIComponent(moduleId)}`;
  return typeof window === 'undefined' ? path : `${window.location.origin}${path}`;
}

function resolveEndpointPath(endpoint: ApiEndpoint, schemeCode: string): string {
  return endpoint.path.replace(/\{([^}]+)\}/g, (_match, fieldName: string) => {
    if (fieldName === 'schemeCode') return schemeCode;
    return endpoint.requestFields.find((field) => field.name === fieldName)?.example ?? `{${fieldName}}`;
  });
}

function exampleValue(field: ApiEndpoint['requestFields'][number]): string | number {
  if (field.type === 'number') return Number(field.example);
  if (field.type === 'integer') return Number.parseInt(field.example, 10);
  return field.example;
}

function setNestedValue(target: Record<string, unknown>, fieldName: string, value: string | number) {
  const parts = fieldName.split('.');
  let current = target;
  parts.forEach((part, index) => {
    if (index === parts.length - 1) {
      current[part] = value;
      return;
    }
    const next = current[part];
    if (!next || typeof next !== 'object' || Array.isArray(next)) current[part] = {};
    current = current[part] as Record<string, unknown>;
  });
}

function createRequestBody(endpoint: ApiEndpoint): string {
  if (endpoint.method === 'GET') return '';

  const body: Record<string, unknown> = {};
  endpoint.requestFields
    .filter((field) => !endpoint.path.includes(`{${field.name}}`))
    .forEach((field) => setNestedValue(body, field.name, exampleValue(field)));
  return JSON.stringify(body, null, 2);
}

function buildCurl(endpoint: ApiEndpoint, url: string, body: string, bearerToken: string): string {
  const lines = [`curl --request ${endpoint.method}`, `  --url '${url}'`];
  if (bearerToken.trim()) lines.push(`  --header 'Authorization: Bearer ${bearerToken.trim()}'`);
  if (endpoint.method !== 'GET') {
    lines.push(`  --header 'Content-Type: application/json'`);
    lines.push(`  --data '${body.replaceAll("'", "'\\''")}'`);
  }
  return lines.join(' \\\n');
}

export default function ApiCollection() {
  const { schemes, mlis } = useStore();
  const { toast } = useToast();
  const [selectedSchemeCode, setSelectedSchemeCode] = useState(schemes[0]?.code ?? '');
  const [selectedMliId, setSelectedMliId] = useState('');
  const [selectedModuleId, setSelectedModuleId] = useState('el-new-cg');
  const [selectedEndpointId, setSelectedEndpointId] = useState('new-cg-create');
  const [testEnvironment, setTestEnvironment] = useState<TestEnvironment>('sandbox');
  const [requestUrl, setRequestUrl] = useState('');
  const [bearerToken, setBearerToken] = useState('');
  const [requestBody, setRequestBody] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [response, setResponse] = useState<TestResponse | null>(null);
  const [history, setHistory] = useState<RequestHistoryItem[]>([]);
  const [config, setConfig] = useState<ApiCollectionConfig | null>(null);
  const [openApiDocument, setOpenApiDocument] = useState<OpenApiDocument | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isEditingContract, setIsEditingContract] = useState(false);

  const scheme = useMemo(() => schemes.find((item) => item.code === selectedSchemeCode), [schemes, selectedSchemeCode]);
  const visibleModules = useMemo(() => {
    if (!config || !selectedMliId) return config?.modules || [];
    return config.modules
      .map((module) => ({
        ...module,
        endpoints: module.endpoints.filter((endpoint) => endpoint.status === 'published' && isEndpointAssignedToMli(config, selectedMliId, endpoint.id)),
      }))
      .filter((module) => module.endpoints.length > 0);
  }, [config, selectedMliId]);
  const selectedModule = visibleModules.find((module) => module.id === selectedModuleId) ?? visibleModules[0];
  const selectedEndpoint = selectedModule?.endpoints.find((endpoint) => endpoint.id === selectedEndpointId) ?? selectedModule?.endpoints[0];
  const totalEndpoints = visibleModules.reduce((total, module) => total + module.endpoints.length, 0);
  const [selectedResponseCode, setSelectedResponseCode] = useState<number | null>(null);
  const responseStatuses = selectedEndpoint ? responseStatusesFor(selectedEndpoint) : [];
  const selectedResponseStatus = responseStatuses.find((status) => status.code === selectedResponseCode) ?? responseStatuses[0];

  useEffect(() => {
    if (!selectedSchemeCode) return;
    let active = true;
    setIsLoading(true);
    setLoadError(null);
    setConfig(null);
    setOpenApiDocument(null);
    Promise.all([
      fetchApiCollectionConfig(selectedSchemeCode),
      fetchOpenApiDocument(selectedSchemeCode),
    ])
      .then(([nextConfig, nextOpenApi]) => {
        if (!active) return;
        setConfig(nextConfig);
        setOpenApiDocument(nextOpenApi);
        setSelectedModuleId(nextConfig.modules[0]?.id ?? '');
        setSelectedEndpointId(nextConfig.modules[0]?.endpoints[0]?.id ?? '');
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : 'The live API contract could not be loaded.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSchemeCode]);

  useEffect(() => {
    if (!selectedSchemeCode && schemes[0]?.code) {
      setSelectedSchemeCode(schemes[0].code);
    }
  }, [schemes, selectedSchemeCode]);

  useEffect(() => {
    if (!selectedEndpoint || !config) return;
    const baseUrl = testEnvironment === 'sandbox' ? sandboxBaseUrl : config.baseUrl;
    setRequestUrl(`${baseUrl}${resolveEndpointPath(selectedEndpoint, selectedSchemeCode)}`);
    setRequestBody(createRequestBody(selectedEndpoint));
    setResponse(null);
    setSelectedResponseCode(null);
  }, [config?.baseUrl, selectedEndpoint?.id, selectedSchemeCode, testEnvironment]);

  const selectModule = (module: ApiModule) => {
    setSelectedModuleId(module.id);
    setSelectedEndpointId(module.endpoints[0]?.id ?? '');
  };

  const selectScheme = (value: string) => {
    setSelectedSchemeCode(value);
    setSelectedModuleId('');
    setSelectedEndpointId('');
    setSelectedMliId('');
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `${label} copied`, description: 'The contract snippet is ready to paste.' });
    } catch {
      toast({ title: 'Copy unavailable', description: 'Your browser did not grant clipboard access.', variant: 'destructive' });
    }
  };

  const resetRequest = () => {
    if (!selectedEndpoint || !config) return;
    const baseUrl = testEnvironment === 'sandbox' ? sandboxBaseUrl : config.baseUrl;
    setRequestUrl(`${baseUrl}${resolveEndpointPath(selectedEndpoint, selectedSchemeCode)}`);
    setRequestBody(createRequestBody(selectedEndpoint));
    setBearerToken('');
    setResponse(null);
  };

  const sendRequest = async () => {
    if (!selectedEndpoint || !requestUrl.trim()) return;

    let parsedBody: string | undefined;
    if (selectedEndpoint.method !== 'GET') {
      try {
        parsedBody = JSON.stringify(JSON.parse(requestBody));
      } catch {
        setResponse({ status: 'ERR', statusText: 'Invalid JSON', duration: 0, body: 'Request body is not valid JSON.' });
        toast({ title: 'Request body is invalid', description: 'Fix the JSON body before sending.', variant: 'destructive' });
        return;
      }
    }

    setIsSending(true);
    setResponse(null);
    const startedAt = performance.now();
    try {
      const result = await fetch(requestUrl.trim(), {
        method: selectedEndpoint.method,
        headers: {
          ...(selectedEndpoint.method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
          ...(bearerToken.trim() ? { Authorization: `Bearer ${bearerToken.trim()}` } : {}),
        },
        body: parsedBody,
      });
      const rawBody = await result.text();
      let formattedBody = rawBody;
      try {
        formattedBody = JSON.stringify(JSON.parse(rawBody), null, 2);
      } catch {
        // Keep non-JSON response bodies readable.
      }
      const duration = Math.round(performance.now() - startedAt);
      setResponse({ status: result.status, statusText: result.statusText, duration, body: formattedBody });
      setHistory((current) => [{ method: selectedEndpoint.method, url: requestUrl.trim(), status: result.status, duration }, ...current].slice(0, 5));
    } catch (error) {
      const duration = Math.round(performance.now() - startedAt);
      const message = error instanceof Error ? error.message : 'The request could not be completed.';
      setResponse({ status: 'ERR', statusText: 'Network error', duration, body: message });
      setHistory((current) => [{ method: selectedEndpoint.method, url: requestUrl.trim(), status: 'ERR' as const, duration }, ...current].slice(0, 5));
    } finally {
      setIsSending(false);
    }
  };

  const exportOpenApi = () => {
    if (!selectedEndpoint || !selectedModule || !openApiDocument || !config) return;
    const blob = new Blob([JSON.stringify(openApiDocument, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${config.schemeCode}-api-collection.openapi.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast({ title: 'Live OpenAPI file exported', description: `${config.schemeCode} contract downloaded from the API server.` });
  };

  const handleSavedConfig = async (nextConfig: ApiCollectionConfig) => {
    setConfig(nextConfig);
    setOpenApiDocument(await fetchOpenApiDocument(nextConfig.schemeCode));
    const nextVisibleModules = selectedMliId
      ? nextConfig.modules.map((module) => ({ ...module, endpoints: module.endpoints.filter((endpoint) => endpoint.status === 'published' && isEndpointAssignedToMli(nextConfig, selectedMliId, endpoint.id)) })).filter((module) => module.endpoints.length > 0)
      : nextConfig.modules;
    setSelectedModuleId(nextVisibleModules[0]?.id ?? '');
    setSelectedEndpointId(nextVisibleModules[0]?.endpoints[0]?.id ?? '');
    setIsEditingContract(false);
  };

  if (!scheme && schemes.length === 0) {
    return (
      <AdminLayout>
        <div className="mx-auto max-w-5xl py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500"><Layers3 className="h-5 w-5" /></div>
          <h1 className="mt-5 text-xl font-semibold text-slate-800">No schemes configured</h1>
          <p className="mt-2 text-sm text-slate-500">Add a scheme to inspect its integration contract.</p>
        </div>
      </AdminLayout>
    );
  }

  if (loadError) {
    return (
      <AdminLayout>
        <div className="mx-auto max-w-5xl py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><Server className="h-5 w-5" /></div>
          <h1 className="mt-5 text-xl font-semibold text-slate-800">Live API contract unavailable</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-500">{loadError}</p>
          <p className="mt-3 text-xs text-slate-400">The local endpoint reference is intentionally not shown when the server cannot confirm it.</p>
        </div>
      </AdminLayout>
    );
  }

  if (isLoading || !config) {
    return (
      <AdminLayout>
        <div className="mx-auto max-w-5xl py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500"><Server className="h-5 w-5" /></div>
          <h1 className="mt-5 text-xl font-semibold text-slate-800">Loading live API contract</h1>
          <p className="mt-2 text-sm text-slate-500">Reading the published scheme endpoints from the API server.</p>
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="mx-auto max-w-[1540px] space-y-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="mb-3 flex items-center gap-2 text-xs font-medium text-slate-400">
              <span>Admin</span><ChevronRight className="h-3.5 w-3.5" /><span className="text-slate-600">API collection</span>
            </div>
            <div className="flex items-start gap-3">
              <div className="mt-1 flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm"><Code2 className="h-5 w-5" /></div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">API collection</h1>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">A dependable contract reference for bank and operations integrations.</p>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
             <div className="min-w-[250px]">
              <label htmlFor="scheme-select" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-400">Active scheme</label>
              <Select value={selectedSchemeCode} onValueChange={selectScheme}>
                <SelectTrigger id="scheme-select" className="h-11 bg-white shadow-sm"><SelectValue placeholder="Choose a scheme" /></SelectTrigger>
                <SelectContent>
                  {schemes.map((item) => <SelectItem key={item.code} value={item.code}>{item.code} · {item.name}</SelectItem>)}
                </SelectContent>
              </Select>
               <p className="mt-1.5 text-[11px] text-slate-400">{schemes.length} schemes available · contracts generate from the selected scheme code</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-11 gap-2 bg-white" onClick={() => setIsEditingContract(true)}><Layers3 className="h-4 w-4" /> Customize modules</Button>
              <Button variant="outline" className="h-11 gap-2 bg-white" onClick={exportOpenApi} disabled={config.publicationStatus !== 'published' || !openApiDocument}>
                <ArrowDownToLine className="h-4 w-4" /> Export OpenAPI
              </Button>
            </div>
          </div>
        </div>

        {isEditingContract && <ContractEditor config={config} scheme={scheme} onSaved={handleSavedConfig} onCancel={() => setIsEditingContract(false)} />}

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm" data-testid="api-collection-mli-tabs">
          <div className="flex min-w-max items-center gap-2">
            <button type="button" onClick={() => setSelectedMliId('')} className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors ${!selectedMliId ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-50'}`}>All APIs</button>
            {mlis.map((mli) => (
              <button type="button" key={mli.id} onClick={() => setSelectedMliId(mli.id)} className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${selectedMliId === mli.id ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
                <UserRound className="h-3.5 w-3.5" />{mli.bankName}
              </button>
            ))}
          </div>
        </div>

        {selectedMliId && <MliApiAssignmentPanel config={config} mlis={mlis} mliId={selectedMliId} onSaved={handleSavedConfig} />}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500"><Server className="h-4 w-4 text-primary" /> Base URL</div>
            <div className="mt-2 truncate font-mono text-sm font-semibold text-slate-700">{config.baseUrl}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500"><Layers3 className="h-4 w-4 text-amber-600" /> Published contract</div>
            <div className="mt-2 flex items-center gap-2"><span className="font-mono text-sm font-semibold text-slate-700">{config.apiVersion}</span><StatusBadge status={config.publicationStatus} /></div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Collection coverage</div>
            <div className="mt-2 text-sm font-semibold text-slate-700">{totalEndpoints} endpoints <span className="font-normal text-slate-400">across {config.modules.length} modules</span></div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex min-h-[680px] flex-col lg:flex-row">
            <aside className="w-full shrink-0 border-b border-slate-200 bg-[#fbfcfd] lg:w-[275px] lg:border-b-0 lg:border-r">
              <div className="border-b border-slate-200 px-5 py-4">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400"><PanelLeft className="h-3.5 w-3.5" /> Modules</div>
                <p className="mt-2 text-xs leading-5 text-slate-500">Select a contract family to view its endpoints.</p>
              </div>
              <div className="py-2">
                {config.modules.map((module) => <ModuleItem key={module.id} module={module} active={module.id === selectedModule?.id} onSelect={() => selectModule(module)} />)}
              </div>
              <div className="mx-4 mt-4 rounded-lg border border-dashed border-slate-200 bg-white px-3.5 py-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-600"><KeyRound className="h-3.5 w-3.5 text-primary" /> Authentication</div>
                <p className="mt-1.5 text-[11px] leading-5 text-slate-500">Bearer token required on every request. Credentials are issued per MLI.</p>
              </div>
            </aside>

            <div className="min-w-0 flex-1">
              <div className="border-b border-slate-200 px-5 py-4 sm:px-7">
                <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                  <div>
                    <div className="flex items-center gap-2"><span className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{selectedModule?.shortName}</span><span className="text-slate-300">/</span><span className="text-xs text-slate-400">{selectedModule?.version}</span></div>
                    <h2 className="mt-1 text-lg font-bold text-slate-800">{selectedModule?.name}</h2>
                  </div>
                  <div className="text-right text-xs text-slate-400">
                    <div>{config.publicationStatus === 'published' ? 'Published' : 'Contract status'} {new Date(config.publishedAt).toLocaleString()}</div>
                    <div className="mt-1 font-medium text-slate-500">Source: live API server</div>
                  </div>
                </div>
                 {selectedModule?.status === 'published' && (
                   <div className="mt-4 flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                     <div className="min-w-0">
                       <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900"><ExternalLink className="h-3.5 w-3.5" />MLI module entry link ready</div>
                       <p className="mt-1 truncate font-mono text-[11px] text-emerald-800">{mliModuleUrl(selectedSchemeCode, selectedModule.id)}</p>
                     </div>
                     <div className="flex shrink-0 gap-2">
                       <Button variant="outline" size="sm" className="gap-1.5 border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100" onClick={() => copyText(mliModuleUrl(selectedSchemeCode, selectedModule.id), 'MLI module link')}><Clipboard className="h-3.5 w-3.5" />Copy link</Button>
                       <a href={mliModuleUrl(selectedSchemeCode, selectedModule.id)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-sm font-medium text-white hover:bg-emerald-800"><ExternalLink className="h-3.5 w-3.5" />Open</a>
                     </div>
                   </div>
                 )}
                <div className="mt-5 flex gap-2 overflow-x-auto pb-0.5">
                  {selectedModule?.endpoints.map((endpoint) => (
                    <button
                      key={endpoint.id}
                      type="button"
                      onClick={() => setSelectedEndpointId(endpoint.id)}
                      className={`flex min-w-max items-center gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors ${endpoint.id === selectedEndpoint?.id ? 'border-primary/25 bg-primary/[0.07] text-primary' : 'border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-50'}`}
                    >
                      <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${endpoint.id === selectedEndpoint?.id ? methodStyles[endpoint.method] : 'border-slate-200 bg-slate-50 text-slate-500'}`}>{endpoint.method}</span>
                      <span>{endpoint.name}</span>
                      <StatusBadge status={endpoint.status} />
                    </button>
                  ))}
                </div>
              </div>

              {selectedEndpoint && (
                <div className="space-y-7 px-5 py-6 sm:px-7">
                  <section>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className={`rounded-md border px-2.5 py-1 font-mono text-xs font-bold ${methodStyles[selectedEndpoint.method]}`}>{selectedEndpoint.method}</span>
                      <code className="break-all font-mono text-sm font-semibold text-slate-700">{selectedEndpoint.path}</code>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-400 hover:text-primary" onClick={() => copyText(selectedEndpoint.path, 'Endpoint path')} aria-label="Copy endpoint path"><Clipboard className="h-3.5 w-3.5" /></Button>
                    </div>
                     <h3 className="mt-4 text-xl font-bold tracking-tight text-slate-900">{selectedEndpoint.name}</h3>
                    <p className="mt-1.5 max-w-3xl text-sm leading-6 text-slate-500">{selectedEndpoint.summary}</p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <StatusBadge status={selectedEndpoint.status} />
                      <span className="text-xs text-slate-400">{selectedEndpoint.statusReason ?? 'This route is implemented and included in the live OpenAPI document.'}</span>
                    </div>
                  </section>

                   <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#172331] shadow-lg">
                     <div className="flex flex-col gap-3 border-b border-slate-700/80 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                       <div>
                         <div className="flex items-center gap-2 text-sm font-bold text-white"><Play className="h-4 w-4 text-emerald-400" /> Try it</div>
                         <p className="mt-1 text-xs text-slate-400">Send a real request from this collection. Sandbox calls are safe and need no credentials.</p>
                       </div>
                       <div className="flex items-center gap-2">
                         <label htmlFor="test-environment" className="sr-only">Test environment</label>
                         <Select value={testEnvironment} onValueChange={(value: TestEnvironment) => setTestEnvironment(value)}>
                           <SelectTrigger id="test-environment" className="h-9 w-[145px] border-slate-600 bg-slate-800 text-xs text-slate-100"><Globe2 className="mr-1.5 h-3.5 w-3.5 text-emerald-400" /><SelectValue /></SelectTrigger>
                           <SelectContent>
                             <SelectItem value="sandbox">Local sandbox</SelectItem>
                             <SelectItem value="uat">UAT gateway</SelectItem>
                           </SelectContent>
                         </Select>
                         <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400 hover:bg-slate-700 hover:text-white" onClick={resetRequest} aria-label="Reset request"><RotateCcw className="h-4 w-4" /></Button>
                       </div>
                     </div>
                     <div className="border-b border-slate-700/80 p-4">
                       <div className="flex flex-col gap-2 sm:flex-row">
                         <span className={`inline-flex h-10 items-center justify-center rounded-md border px-3 font-mono text-xs font-bold ${methodStyles[selectedEndpoint.method]}`}>{selectedEndpoint.method}</span>
                         <Input value={requestUrl} onChange={(event) => setRequestUrl(event.target.value)} className="h-10 flex-1 border-slate-600 bg-slate-900 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus-visible:ring-emerald-500" aria-label="Request URL" />
                         <Button onClick={sendRequest} disabled={isSending || selectedEndpoint.status === 'unavailable'} className="h-10 gap-2 bg-emerald-600 px-5 text-white hover:bg-emerald-500">
                           <Play className="h-3.5 w-3.5 fill-current" /> {isSending ? 'Sending…' : 'Send'}
                         </Button>
                       </div>
                       <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500">
                         <span className="rounded bg-slate-800 px-2 py-1 text-slate-300">{testEnvironment === 'sandbox' ? 'SAFE SANDBOX' : 'UAT'}</span>
                         <span>{testEnvironment === 'sandbox' ? 'Uses the project API server with sample responses.' : 'Uses the configured UAT gateway; credentials may be required.'}</span>
                       </div>
                     </div>
                     <div className="grid gap-4 p-4 xl:grid-cols-[1fr_1fr]">
                       <div>
                         <div className="mb-2 flex items-center justify-between">
                           <label htmlFor="request-body" className="text-xs font-semibold text-slate-300">Request body</label>
                           {selectedEndpoint.method === 'GET' && <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">No body</span>}
                         </div>
                         {selectedEndpoint.method === 'GET' ? (
                           <div className="flex min-h-[178px] items-center justify-center rounded-lg border border-dashed border-slate-700 bg-slate-900/60 px-4 text-center text-xs text-slate-500">This GET request uses the values in the URL.</div>
                         ) : (
                           <Textarea id="request-body" value={requestBody} onChange={(event) => setRequestBody(event.target.value)} className="min-h-[178px] resize-y border-slate-700 bg-slate-900 font-mono text-xs leading-5 text-slate-200 focus-visible:ring-emerald-500" spellCheck={false} />
                         )}
                         <div className="mt-3">
                           <form onSubmit={(event) => event.preventDefault()}>
                             <label htmlFor="bearer-token" className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-300"><KeyRound className="h-3.5 w-3.5 text-slate-500" /> Bearer token <span className="font-normal text-slate-500">(optional in sandbox)</span></label>
                             <Input id="bearer-token" type="password" value={bearerToken} onChange={(event) => setBearerToken(event.target.value)} placeholder="Paste token for UAT requests" className="border-slate-700 bg-slate-900 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus-visible:ring-emerald-500" />
                           </form>
                         </div>
                       </div>
                       <div>
                         <div className="mb-2 flex items-center justify-between">
                           <span className="text-xs font-semibold text-slate-300">Response</span>
                           {response && <span className={`rounded px-2 py-1 font-mono text-[10px] font-bold ${response.status === 'ERR' || response.status >= 400 ? 'bg-red-500/15 text-red-300' : 'bg-emerald-500/15 text-emerald-300'}`}>{response.status} {response.statusText}</span>}
                         </div>
                         {response ? (
                           <div className="relative min-h-[178px] overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
                             <div className="flex items-center gap-3 border-b border-slate-800 px-3 py-2 text-[10px] text-slate-500"><span className="font-mono">application/json</span><span>{response.duration} ms</span><button type="button" className="ml-auto inline-flex items-center gap-1 hover:text-white" onClick={() => copyText(response.body, 'Response')}><Copy className="h-3 w-3" /> Copy</button></div>
                             <pre className="max-h-[260px] overflow-auto p-3 text-[11px] leading-5 text-slate-200"><code>{response.body}</code></pre>
                           </div>
                         ) : (
                           <div className="flex min-h-[178px] items-center justify-center rounded-lg border border-dashed border-slate-700 bg-slate-900/60 px-4 text-center text-xs text-slate-500"><span>Send the request to inspect the response here.</span></div>
                         )}
                       </div>
                     </div>
                     {history.length > 0 && (
                       <div className="border-t border-slate-700/80 px-4 py-3">
                         <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500"><History className="h-3 w-3" /> Recent requests</div>
                         <div className="flex flex-wrap gap-2">
                           {history.map((item, index) => <span key={`${item.url}-${index}`} className="inline-flex max-w-full items-center gap-2 rounded border border-slate-700 bg-slate-800 px-2 py-1 font-mono text-[10px] text-slate-400"><span className={item.method === 'GET' ? 'text-sky-300' : 'text-amber-300'}>{item.method}</span><span className="max-w-[280px] truncate">{item.url}</span><span className={item.status === 'ERR' || item.status >= 400 ? 'text-red-300' : 'text-emerald-300'}>{item.status}</span><span className="text-slate-600">{item.duration}ms</span></span>)}
                         </div>
                       </div>
                     )}
                   </section>

                  <section>
                    <div className="mb-3 flex items-center justify-between">
                      <div><h4 className="text-sm font-bold text-slate-800">Request fields</h4><p className="mt-0.5 text-xs text-slate-400">Path and body fields accepted by this endpoint.</p></div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">{selectedEndpoint.requestFields.length} fields</span>
                    </div>
                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      <div className="hidden grid-cols-[1.2fr_0.7fr_0.7fr_2fr_1.1fr] gap-3 bg-slate-50 px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 sm:grid">
                        <span>Field</span><span>Type</span><span>Required</span><span>Description</span><span>Example</span>
                      </div>
                      {selectedEndpoint.requestFields.map((field) => (
                        <div key={field.name} className="grid gap-1 border-t border-slate-100 px-4 py-3 first:border-t-0 sm:grid-cols-[1.2fr_0.7fr_0.7fr_2fr_1.1fr] sm:items-center sm:gap-3">
                          <code className="text-xs font-semibold text-slate-700">{field.name}</code>
                          <span className="font-mono text-[11px] text-slate-500">{field.type}</span>
                          <span className={`text-[11px] font-semibold ${field.required ? 'text-amber-700' : 'text-slate-400'}`}>{field.required ? 'Required' : 'Optional'}</span>
                          <span className="text-xs leading-5 text-slate-500">{field.description}</span>
                          <code className="break-all text-[11px] text-slate-600">{field.example}</code>
                        </div>
                      ))}
                    </div>
                  </section>

                  <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
                    <section>
                      <div className="mb-3"><div className="flex items-center justify-between"><div><h4 className="text-sm font-bold text-slate-800">Response status codes</h4><p className="mt-0.5 text-xs text-slate-400">Select a code to view its response and validation errors.</p></div><span className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${selectedResponseStatus?.code && selectedResponseStatus.code >= 400 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{selectedResponseStatus?.code} {selectedResponseStatus?.label}</span></div><div className="mt-3 flex flex-wrap gap-2">{responseStatuses.map((status) => <button type="button" key={status.code} title={status.description} onClick={() => setSelectedResponseCode(status.code)} className={`rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${selectedResponseStatus?.code === status.code ? 'ring-2 ring-primary/30' : ''} ${status.code >= 400 ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}>{status.code} {status.label}</button>)}</div>{selectedResponseStatus?.description && <p className="mt-2 text-xs leading-5 text-slate-500">{selectedResponseStatus.description}</p>}</div>
                      {validationErrorsFor(selectedEndpoint).length > 0 && <div className="mb-5 overflow-hidden rounded-lg border border-rose-100 bg-rose-50/40"><div className="border-b border-rose-100 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.14em] text-rose-700">Validation and error codes</div><div className="divide-y divide-rose-100">{validationErrorsFor(selectedEndpoint).map((error) => <div key={error.code} className="grid gap-1 px-3 py-2 text-xs sm:grid-cols-[90px_58px_1fr] sm:items-start sm:gap-3"><span className="font-mono font-bold text-rose-800">{error.code}</span><span className="font-mono text-rose-700">{error.httpStatus}</span><span className="text-slate-700"><strong>{error.field || 'Request'}</strong> · {error.message}</span></div>)}</div></div>}
                      <div className="mb-3 flex items-center justify-between"><div><h4 className="text-sm font-bold text-slate-800">Response example</h4><p className="mt-0.5 text-xs text-slate-400">{selectedResponseStatus?.code && selectedResponseStatus.code >= 400 ? 'Error response and validation messages for the selected code.' : 'Successful response contract.'}</p></div><span className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${selectedResponseStatus?.code && selectedResponseStatus.code >= 400 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{selectedResponseStatus?.code} {selectedResponseStatus?.label}</span></div>
                      {selectedResponseStatus && <CodeBlock label="application/json" onCopy={() => copyText(responseBodyForStatus(selectedEndpoint, selectedResponseStatus), 'Response example')}>{responseBodyForStatus(selectedEndpoint, selectedResponseStatus)}</CodeBlock>}
                    </section>
                    <section>
                      <div className="mb-3"><h4 className="text-sm font-bold text-slate-800">Authentication</h4><p className="mt-0.5 text-xs text-slate-400">Request header required by the gateway.</p></div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                        <div className="flex items-center gap-2"><KeyRound className="h-4 w-4 text-primary" /><code className="text-xs font-semibold text-slate-700">Authorization</code><Badge variant="outline" className="ml-auto text-[10px]">Bearer</Badge></div>
                        <p className="mt-3 font-mono text-xs text-slate-500">Authorization: Bearer &lt;token&gt;</p>
                        <p className="mt-3 text-xs leading-5 text-slate-500">{selectedEndpoint.auth}. Rotate credentials through the MLI access desk.</p>
                      </div>
                    </section>
                  </div>

                  <section>
                     <div className="mb-3 flex items-center justify-between"><div><h4 className="text-sm font-bold text-slate-800">Generated cURL</h4><p className="mt-0.5 text-xs text-slate-400">Reflects the editable URL, body and token above.</p></div><Button variant="outline" size="sm" className="h-8 gap-1.5 bg-white text-xs" onClick={() => copyText(buildCurl(selectedEndpoint, requestUrl, requestBody, bearerToken), 'cURL example')}><Copy className="h-3.5 w-3.5" /> Copy command</Button></div>
                     <CodeBlock label="shell" onCopy={() => copyText(buildCurl(selectedEndpoint, requestUrl, requestBody, bearerToken), 'cURL example')}>{buildCurl(selectedEndpoint, requestUrl, requestBody, bearerToken)}</CodeBlock>
                  </section>

                  <div className="flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2 text-xs text-slate-500"><FileJson className="h-4 w-4 text-primary" /><span>Need the machine-readable contract?</span></div>
                     <Button onClick={exportOpenApi} disabled={selectedEndpoint.status !== 'published' || !openApiDocument} className="gap-2"><ArrowDownToLine className="h-4 w-4" /> Export live OpenAPI</Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}