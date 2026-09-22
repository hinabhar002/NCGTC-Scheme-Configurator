import { useEffect, useState } from 'react';
import { Link, useLocation, useRoute } from 'wouter';
import { ArrowLeft, Building2, ExternalLink, FileInput, Loader2 } from 'lucide-react';
import { PublicLayout } from '@/components/layouts';
import { Badge } from '@/components/ui/badge';
import { SchemeSubmissionPanel } from '@/components/scheme-submission';
import { useStore } from '@/store';
import { ApiModule, fetchApiCollectionConfig, isEndpointAssignedToMli } from '@/data/api-collection';
import { getMliSession } from '@/lib/mli-auth';

function readableModuleName(moduleId: string) {
  return moduleId
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function apiFieldsForEntry(module: ApiModule) {
  const endpoint = module.endpoints.find((item) => item.method !== 'GET') || module.endpoints[0];
  const seen = new Set<string>();
  return (endpoint?.requestFields || []).filter((field) => {
    if (seen.has(field.name) || field.name === 'schemeCode') return false;
    seen.add(field.name);
    return true;
  }).map((field, index) => {
    const label = field.name.split('.').map((part) => part.replace(/([A-Z])/g, ' $1')).join(' · ').replace(/\b\w/g, (character) => character.toUpperCase());
    const type = field.type === 'number' || field.type === 'integer' ? 'Number' : field.type === 'date' ? 'Date' : field.type === 'boolean' ? 'Boolean' : 'Text';
    return {
      id: `${module.id}-${field.name}-${index}`,
      key: field.name,
      label,
      type,
      requirement: field.required ? 'Mandatory' : 'Optional',
      description: field.description,
      validation: field.example ? `Example: ${field.example}` : 'Use the value defined by the module contract.',
      flow: module.shortName,
    } as NonNullable<import('@/store/schema').Scheme['fields']>[number];
  });
}

export default function MliModule() {
  const [, params] = useRoute('/mli/:schemeCode/:moduleId');
  const [, setLocation] = useLocation();
  const { mlis, schemes } = useStore();
  const scheme = schemes.find((item) => item.code === params?.schemeCode);
  const [module, setModule] = useState<ApiModule | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  useEffect(() => {
    if (!params?.schemeCode || !params.moduleId) {
      setIsLoading(false);
      return;
    }
    const session = getMliSession();
    if (!session) {
      setLocation('/login/mli');
      setIsLoading(false);
      return;
    }
    const currentMli = mlis.find((item) => item.id === session.mliId);
    const hasSchemeAccess = Boolean(currentMli?.status === 'active' && scheme?.status === 'published' && scheme.mlis?.some((item) => item.id === currentMli.id));
    if (!currentMli || !hasSchemeAccess) {
      setAccessDenied(true);
      setIsLoading(false);
      return;
    }
    setAccessDenied(false);
    let active = true;
    fetchApiCollectionConfig(params.schemeCode)
      .then((config) => {
        const nextModule = config.modules.find((item) => item.id === params.moduleId);
        const hasEndpointAccess = Boolean(nextModule?.status === 'published' && nextModule.endpoints.some((endpoint) => endpoint.status === 'published' && isEndpointAssignedToMli(config, currentMli.id, endpoint.id)));
        if (active) {
          setAccessDenied(!hasEndpointAccess);
          setModule(hasEndpointAccess && nextModule ? {
            ...nextModule,
            endpoints: nextModule.endpoints.filter((endpoint) => endpoint.status === 'published' && isEndpointAssignedToMli(config, currentMli.id, endpoint.id)),
          } : null);
        }
      })
      .catch(() => {
        if (active) setModule(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mlis, params?.moduleId, params?.schemeCode, scheme, setLocation]);

  if (!scheme) {
    return (
      <PublicLayout>
        <div className="container mx-auto px-4 py-20 text-center">
          <h1 className="text-2xl font-bold text-slate-900">Scheme module not found</h1>
          <p className="mt-3 text-sm text-slate-500">This scheme is not published or the MLI link is no longer available.</p>
          <Link href="/" className="mt-7 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"><ArrowLeft className="h-4 w-4" />Return to directory</Link>
        </div>
      </PublicLayout>
    );
  }

  const moduleName = module?.name || readableModuleName(params?.moduleId || '');
  const moduleReady = module?.status === 'published';
  const entryScheme = module && !(scheme.fields || []).length
    ? { ...scheme, fields: apiFieldsForEntry(module) }
    : scheme;

  return (
    <PublicLayout>
      <div className="border-b bg-primary py-10 text-white">
        <div className="container mx-auto px-4">
          <Link href={`/schemes/${scheme.slug}`} className="inline-flex items-center gap-2 text-sm text-primary-foreground/75 hover:text-white"><ArrowLeft className="h-4 w-4" />Back to scheme</Link>
          <div className="mt-7 flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{scheme.code}</Badge>
            <Badge variant="outline" className="border-white/25 text-white">{module?.shortName || 'MLI module'}</Badge>
            {scheme.status === 'published' ? <Badge className="border-emerald-300 bg-emerald-500/20 text-emerald-50">Ready for MLI entry</Badge> : <Badge className="border-amber-300 bg-amber-500/20 text-amber-50">Draft preview</Badge>}
          </div>
          <h1 className="mt-4 max-w-4xl text-3xl font-bold tracking-tight sm:text-4xl">{moduleName}</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-primary-foreground/85">{module?.description || `Submit records for the ${scheme.name} scheme using the configured MLI input channels.`}</p>
        </div>
      </div>

      <div className="container mx-auto grid gap-8 px-4 py-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <main className="space-y-6">
          {isLoading ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading module configuration…</div>
          ) : accessDenied ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm leading-6 text-rose-900">This module is not assigned to your MLI. Contact your NCGTC administrator if you need access.</div>
          ) : !moduleReady ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-900">This module does not have a published contract yet. The MLI entry form will become available when the administrator publishes the module.</div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-5 flex items-start gap-3">
                <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-primary/10 text-primary"><FileInput className="h-5 w-5" /></div>
                <div><h2 className="text-lg font-bold text-slate-900">Enter module details</h2><p className="mt-1 text-sm leading-6 text-slate-500">Choose form entry for one record or use the configured Excel workflow for bulk submission. Validation and submission status are retained for review.</p></div>
              </div>
              <SchemeSubmissionPanel scheme={entryScheme} moduleId={params?.moduleId} autoOpen />
            </div>
          )}
        </main>

        <aside className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Building2 className="h-4 w-4 text-primary" />Participating MLI</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Use the credentials and submission process issued by NCGTC for your participating institution.</p>
            <p className="mt-4 text-xs text-slate-500">{scheme.mlis?.length || 0} participating MLI{scheme.mlis?.length === 1 ? '' : 's'} configured for this scheme.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-slate-900">Module reference</h2>
            <p className="mt-2 break-all font-mono text-xs leading-5 text-slate-500">{module?.id || params?.moduleId}</p>
            {module?.version && <p className="mt-3 text-xs text-slate-500">Contract version: <span className="font-semibold text-slate-700">{module.version}</span></p>}
            <a href={`/schemes/${scheme.slug}`} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5" />View scheme details</a>
          </div>
        </aside>
      </div>
    </PublicLayout>
  );
}