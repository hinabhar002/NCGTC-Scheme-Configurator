import { useMemo, useState } from 'react';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { getApiCollectionConfig, ApiEndpoint, ApiModule } from '@/data/api-collection';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  ArrowDownToLine,
  Check,
  ChevronRight,
  Clipboard,
  Code2,
  Copy,
  FileJson,
  KeyRound,
  Layers3,
  PanelLeft,
  Server,
  ShieldCheck,
} from 'lucide-react';

const methodStyles: Record<ApiEndpoint['method'], string> = {
  GET: 'bg-sky-50 text-sky-700 border-sky-200',
  POST: 'bg-amber-50 text-amber-800 border-amber-200',
  PATCH: 'bg-violet-50 text-violet-700 border-violet-200',
};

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
        <span className="text-[11px] text-slate-400">{module.endpoints.length} endpoints</span>
      </div>
    </button>
  );
}

export default function ApiCollection() {
  const { schemes } = useStore();
  const { toast } = useToast();
  const [selectedSchemeCode, setSelectedSchemeCode] = useState(schemes[0]?.code ?? '');
  const [selectedModuleId, setSelectedModuleId] = useState('el-new-cg');
  const [selectedEndpointId, setSelectedEndpointId] = useState('new-cg-create');

  const scheme = useMemo(() => schemes.find((item) => item.code === selectedSchemeCode), [schemes, selectedSchemeCode]);
  const config = useMemo(() => getApiCollectionConfig(selectedSchemeCode), [selectedSchemeCode]);
  const selectedModule = config.modules.find((module) => module.id === selectedModuleId) ?? config.modules[0];
  const selectedEndpoint = selectedModule?.endpoints.find((endpoint) => endpoint.id === selectedEndpointId) ?? selectedModule?.endpoints[0];
  const totalEndpoints = config.modules.reduce((total, module) => total + module.endpoints.length, 0);

  const selectModule = (module: ApiModule) => {
    setSelectedModuleId(module.id);
    setSelectedEndpointId(module.endpoints[0]?.id ?? '');
  };

  const selectScheme = (value: string) => {
    setSelectedSchemeCode(value);
    setSelectedModuleId('el-new-cg');
    setSelectedEndpointId('new-cg-create');
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `${label} copied`, description: 'The contract snippet is ready to paste.' });
    } catch {
      toast({ title: 'Copy unavailable', description: 'Your browser did not grant clipboard access.', variant: 'destructive' });
    }
  };

  const exportOpenApi = () => {
    if (!selectedEndpoint || !selectedModule) return;
    const paths = Object.fromEntries(config.modules.flatMap((module) => module.endpoints.map((endpoint) => [
      endpoint.path,
      {
        [endpoint.method.toLowerCase()]: {
          operationId: endpoint.id,
          summary: endpoint.summary,
          security: [{ bearerAuth: [] }],
          requestBody: endpoint.method === 'GET' ? undefined : {
            required: endpoint.requestFields.some((field) => field.required),
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: Object.fromEntries(endpoint.requestFields.map((field) => [field.name, { type: field.type === 'integer' ? 'integer' : field.type === 'number' ? 'number' : field.type }])),
                  required: endpoint.requestFields.filter((field) => field.required).map((field) => field.name),
                },
              },
            },
          },
          parameters: endpoint.method === 'GET' ? endpoint.requestFields.map((field) => ({
            name: field.name,
            in: endpoint.path.includes(`{${field.name}}`) ? 'path' : 'query',
            required: field.required,
            schema: { type: field.type === 'integer' ? 'integer' : field.type === 'number' ? 'number' : field.type },
            description: field.description,
          })) : undefined,
          responses: {
            [endpoint.responseStatus.split(' ')[0]]: {
              description: endpoint.responseStatus,
              content: { 'application/json': { example: JSON.parse(endpoint.responseExample) } },
            },
          },
        },
      },
    ])));
    const openApi = {
      openapi: '3.0.3',
      info: { title: `${scheme?.name ?? config.schemeCode} API collection`, version: config.apiVersion },
      servers: [{ url: config.baseUrl }],
      tags: config.modules.map((module) => ({ name: module.name, description: module.description })),
      components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
      paths,
    };
    const blob = new Blob([JSON.stringify(openApi, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${config.schemeCode}-api-collection.openapi.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast({ title: 'OpenAPI file exported', description: `${selectedEndpoint.name} contract downloaded.` });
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
            </div>
            <Button variant="outline" className="h-11 gap-2 bg-white" onClick={exportOpenApi}>
              <ArrowDownToLine className="h-4 w-4" /> Export OpenAPI
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500"><Server className="h-4 w-4 text-primary" /> Base URL</div>
            <div className="mt-2 truncate font-mono text-sm font-semibold text-slate-700">{config.baseUrl}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500"><Layers3 className="h-4 w-4 text-amber-600" /> Published contract</div>
            <div className="mt-2 flex items-center gap-2"><span className="font-mono text-sm font-semibold text-slate-700">{config.apiVersion}</span><Badge variant="success" className="gap-1"><Check className="h-3 w-3" /> Current</Badge></div>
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
                  <div className="text-xs text-slate-400">Published {config.publishedAt}</div>
                </div>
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
                      <div className="mb-3 flex items-center justify-between"><div><h4 className="text-sm font-bold text-slate-800">Response example</h4><p className="mt-0.5 text-xs text-slate-400">Successful response contract.</p></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700">{selectedEndpoint.responseStatus}</span></div>
                      <CodeBlock label="application/json" onCopy={() => copyText(selectedEndpoint.responseExample, 'Response example')}>{selectedEndpoint.responseExample}</CodeBlock>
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
                    <div className="mb-3 flex items-center justify-between"><div><h4 className="text-sm font-bold text-slate-800">cURL example</h4><p className="mt-0.5 text-xs text-slate-400">Ready to run against the UAT gateway.</p></div><Button variant="outline" size="sm" className="h-8 gap-1.5 bg-white text-xs" onClick={() => copyText(selectedEndpoint.curlExample, 'cURL example')}><Copy className="h-3.5 w-3.5" /> Copy command</Button></div>
                    <CodeBlock label="shell" onCopy={() => copyText(selectedEndpoint.curlExample, 'cURL example')}>{selectedEndpoint.curlExample}</CodeBlock>
                  </section>

                  <div className="flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2 text-xs text-slate-500"><FileJson className="h-4 w-4 text-primary" /><span>Need the machine-readable contract?</span></div>
                    <Button onClick={exportOpenApi} className="gap-2"><ArrowDownToLine className="h-4 w-4" /> Export this endpoint as OpenAPI</Button>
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