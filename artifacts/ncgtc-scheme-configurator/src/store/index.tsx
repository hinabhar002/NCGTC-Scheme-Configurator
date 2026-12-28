import { createContext, useContext, useState, useEffect, ReactNode, useCallback, useRef, Dispatch, SetStateAction } from 'react';
import { Claim, createDefaultSchemeInputChannels, Disbursement, ELCodeMasterCatalog, ManagedMLI, MLIUser, MLIUserRole, NpaRecord, Recovery, ReportSchedule, Scheme, SchemeMasterDefinition, SchemeSubmission } from './schema';
import { initialSchemes } from './seed';
import { initialMlis } from './mli-seed';
import { initialSharedMasters, resolveSharedMasters } from '@/data/shared-masters';
import { emptyELCodeMasters, parseELCodeMasterWorkbook } from '@/data/el-code-masters';
import codeMasterWorkbookUrl from '@/data/surge-code-masters.xls?url';
import { decideSchemeSubmission as saveSchemeSubmissionDecision, fetchSchemeSubmissions } from '@/data/api-collection';
import { fetchSchemeRegistry, saveSchemeRegistry, SchemeAuditEvent } from '@/data/scheme-registry';
import { hasStaffSession } from '@/lib/demo-auth';

const mysqlMode = import.meta.env.VITE_DATA_STORE === 'mysql';

interface State {
  schemes: Scheme[];
  auditHistory: SchemeAuditEvent[];
  mlis: ManagedMLI[];
  sharedMasters: SchemeMasterDefinition[];
  setSharedMasters: Dispatch<SetStateAction<SchemeMasterDefinition[]>>;
  codeMasters: ELCodeMasterCatalog;
  codeMasterStatus: 'loading' | 'ready' | 'error';
  registryStatus: 'disabled' | 'loading' | 'ready' | 'error';
  registryError: string | null;
  disbursements: Disbursement[];
  npaRecords: NpaRecord[];
  claims: Claim[];
  recoveries: Recovery[];
  submissions: SchemeSubmission[];
  reportSchedules: ReportSchedule[];
  addScheme: (scheme: Scheme) => void;
  updateScheme: (id: string, scheme: Scheme) => void;
  deleteScheme: (id: string) => void;
  /** Writes one scheme's module rules to the database now; rejects if the database refuses them. */
  saveModuleValidations: (schemeId: string, rules: NonNullable<Scheme['moduleValidations']>) => Promise<void>;
  createMli: (input: Pick<ManagedMLI, 'bankName' | 'bankSector'>) => ManagedMLI;
  updateMliStatus: (id: string, status: ManagedMLI['status']) => void;
  setMliSchemeAccess: (schemeId: string, mliId: string, assigned: boolean) => void;
  upsertMliUser: (mliId: string, user: MLIUser) => { deactivatedAdmin?: MLIUser };
  removeMliUser: (mliId: string, userId: string) => void;
  updateMliUserStatus: (mliId: string, userId: string, status: MLIUser['status']) => void;
  addDisbursement: (record: Disbursement) => void;
  updateDisbursement: (id: string, record: Disbursement) => void;
  addNpaRecord: (record: NpaRecord) => void;
  updateNpaRecord: (id: string, record: NpaRecord) => void;
  addClaim: (claim: Claim) => void;
  updateClaim: (id: string, claim: Claim) => void;
  addRecovery: (recovery: Recovery) => void;
  updateRecovery: (id: string, recovery: Recovery) => void;
  addSubmission: (submission: SchemeSubmission) => void;
  addSubmissions: (submissions: SchemeSubmission[]) => void;
  refreshSubmissions: (filters?: { schemeCode?: string; mliId?: string; moduleId?: string; status?: string }) => Promise<void>;
  updateSubmissionDecision: (id: string, decision: 'approved' | 'rejected') => Promise<void>;
  addReportSchedule: (schedule: ReportSchedule) => void;
  updateReportSchedule: (id: string, schedule: ReportSchedule) => void;
  deleteReportSchedule: (id: string) => void;
}

const StoreContext = createContext<State | null>(null);

function normalizeSchemes(value: Scheme[]) {
  const eclgsTemplate = initialSchemes.find((scheme) => scheme.code === 'ECLGS');
  const upgraded = value.map((scheme) => {
    const isLegacyPlaceholder = scheme.code === 'ECLGS' &&
      scheme.name === 'ECLGS Scheme' &&
      !scheme.fields?.length &&
      !scheme.dataTables?.length &&
      !scheme.sections?.length &&
      !scheme.documents?.length;
    if (!isLegacyPlaceholder || !eclgsTemplate) return scheme;
    return {
      ...eclgsTemplate,
      ...scheme,
      name: eclgsTemplate.name,
      shortDescription: eclgsTemplate.shortDescription,
      objective: eclgsTemplate.objective,
      sections: eclgsTemplate.sections,
      documents: eclgsTemplate.documents,
      fields: eclgsTemplate.fields,
      dataTables: eclgsTemplate.dataTables,
      internalTables: eclgsTemplate.internalTables,
      inputChannels: scheme.inputChannels?.length ? scheme.inputChannels : eclgsTemplate.inputChannels,
    };
  });
  const normalized = upgraded.map((scheme) => ({
    ...scheme,
    fields: scheme.fields || [],
    masters: scheme.masters || [],
    inputChannels: scheme.inputChannels?.length ? scheme.inputChannels : createDefaultSchemeInputChannels(),
  }));
  if (normalized.some((scheme) => scheme.mlis?.length)) return normalized;
  const seededAssignments = new Map(initialSchemes.filter((scheme) => scheme.mlis.length).map((scheme) => [scheme.code, scheme.mlis]));
  return normalized.map((scheme) => seededAssignments.has(scheme.code) ? { ...scheme, mlis: seededAssignments.get(scheme.code) || [] } : scheme);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [schemes, setSchemes] = useState<Scheme[]>(() => {
    try {
      const saved = localStorage.getItem('ncgtc-schemes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return normalizeSchemes(parsed as Scheme[]);
        }
      }
    } catch (e) {
      console.error("Failed to parse schemes from local storage", e);
    }
    return normalizeSchemes(initialSchemes);
  });
  const [auditHistory, setAuditHistory] = useState<SchemeAuditEvent[]>(() => {
    if (mysqlMode) return [];
    try {
      const saved = localStorage.getItem('ncgtc-scheme-audit-history');
      return saved ? JSON.parse(saved) as SchemeAuditEvent[] : [];
    } catch {
      return [];
    }
  });
  const [mlis, setMlis] = usePersistedState<ManagedMLI[]>('ncgtc-mlis', initialMlis);
  const [sharedMasters, setSharedMasters] = usePersistedState<SchemeMasterDefinition[]>('ncgtc-shared-masters', initialSharedMasters);
  const [registryStatus, setRegistryStatus] = useState<State['registryStatus']>(mysqlMode ? 'loading' : 'disabled');
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [registryReady, setRegistryReady] = useState(!mysqlMode);
  const registrySaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const registryLoadRequest = useRef(0);
  const [codeMasters, setCodeMasters] = useState<ELCodeMasterCatalog>(emptyELCodeMasters);
  const [codeMasterStatus, setCodeMasterStatus] = useState<State['codeMasterStatus']>('loading');
  const [disbursements, setDisbursements] = usePersistedState<Disbursement[]>('ncgtc-disbursements', [
    { id: 'dis-1', schemeCode: 'CGFEL', mliName: 'State Bank of India', borrowerCount: 128, amount: 18400000, disbursedOn: '2026-08-18', status: 'verified' },
    { id: 'dis-2', schemeCode: 'CGFMU', mliName: 'Canara Bank', borrowerCount: 96, amount: 7800000, disbursedOn: '2026-08-21', status: 'submitted' },
    { id: 'dis-3', schemeCode: 'CGSE', mliName: 'HDFC Bank', borrowerCount: 44, amount: 12600000, disbursedOn: '2026-08-24', status: 'flagged' },
  ]);
  const [npaRecords, setNpaRecords] = usePersistedState<NpaRecord[]>('ncgtc-npa-records', [
    { id: 'npa-1', schemeCode: 'CGFEL', borrowerName: 'Riya Sharma', mliName: 'State Bank of India', markedOn: '2026-08-12', outstanding: 420000, status: 'npa', reason: '90+ days overdue' },
    { id: 'npa-2', schemeCode: 'CGFMU', borrowerName: 'Metro Tools & Co.', mliName: 'Canara Bank', markedOn: '2026-08-19', outstanding: 180000, status: 'under_review', reason: 'Repayment variance' },
    { id: 'npa-3', schemeCode: 'CGSE', borrowerName: 'Bharat Exports LLP', mliName: 'HDFC Bank', markedOn: '2026-08-26', outstanding: 860000, status: 'standard', reason: 'Standard account' },
  ]);
  const [claims, setClaims] = usePersistedState<Claim[]>('ncgtc-claims', [
    { id: 'clm-1', claimNumber: 'CLM-2026-0412', schemeCode: 'CGFEL', mliName: 'State Bank of India', claimAmount: 320000, submittedOn: '2026-08-15', status: 'under_review' },
    { id: 'clm-2', claimNumber: 'CLM-2026-0405', schemeCode: 'CGFMU', mliName: 'Canara Bank', claimAmount: 125000, submittedOn: '2026-08-09', status: 'approved' },
    { id: 'clm-3', claimNumber: 'CLM-2026-0398', schemeCode: 'CGSE', mliName: 'HDFC Bank', claimAmount: 610000, submittedOn: '2026-07-28', status: 'paid' },
  ]);
  const [recoveries, setRecoveries] = usePersistedState<Recovery[]>('ncgtc-recoveries', [
    { id: 'rec-1', referenceNumber: 'REC-2026-0121', schemeCode: 'CGFEL', mliName: 'State Bank of India', type: 'recovery', amount: 92000, receivedOn: '2026-08-20', status: 'received' },
    { id: 'rec-2', referenceNumber: 'REF-2026-0067', schemeCode: 'CGFMU', mliName: 'Canara Bank', type: 'refund', amount: 28000, receivedOn: '2026-08-17', status: 'settled' },
  ]);
  const [submissions, setSubmissions] = usePersistedState<SchemeSubmission[]>('ncgtc-scheme-submissions', []);
  const [reportSchedules, setReportSchedules] = usePersistedState<ReportSchedule[]>('ncgtc-report-schedules', []);

  useEffect(() => {
    localStorage.setItem('ncgtc-schemes', JSON.stringify(schemes));
  }, [schemes]);

  useEffect(() => {
    if (!mysqlMode) return;
    let active = true;
    const loadRegistry = async () => {
      const requestId = ++registryLoadRequest.current;
      setRegistryStatus('loading');
      setRegistryError(null);
      try {
        const snapshot = await fetchSchemeRegistry();
        if (!active || requestId !== registryLoadRequest.current) return;
        if (snapshot && Array.isArray(snapshot.schemes) && snapshot.schemes.length > 0) {
          setSchemes(normalizeSchemes(snapshot.schemes as unknown as Scheme[]));
          setMlis(snapshot.mlis as unknown as ManagedMLI[]);
          setSharedMasters(snapshot.sharedMasters?.length ? snapshot.sharedMasters : initialSharedMasters);
          setAuditHistory(snapshot.auditHistory || []);
          setRegistryStatus('ready');
          setRegistryReady(true);
          return;
        }
        if (!hasStaffSession()) {
          setRegistryStatus('disabled');
          setRegistryReady(false);
          return;
        }
        const history = await saveSchemeRegistry({ schemes, mlis, sharedMasters }, getSchemeActor());
        if (!active || requestId !== registryLoadRequest.current) return;
        setAuditHistory(history);
        setRegistryStatus('ready');
        setRegistryReady(true);
      } catch (error) {
        if (!active || requestId !== registryLoadRequest.current) return;
        setRegistryError(error instanceof Error ? error.message : 'The local MySQL registry could not be loaded.');
        setRegistryStatus('error');
      }
    };
    void loadRegistry();
    window.addEventListener('ncgtc-staff-session-change', loadRegistry);
    return () => {
      active = false;
      registryLoadRequest.current += 1;
      window.removeEventListener('ncgtc-staff-session-change', loadRegistry);
      if (registrySaveTimer.current) clearTimeout(registrySaveTimer.current);
    };
  // The current browser data is used once only to seed an empty local database.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (mysqlMode) return;
    localStorage.setItem('ncgtc-scheme-audit-history', JSON.stringify(auditHistory));
  }, [auditHistory]);

  useEffect(() => {
    if (!mysqlMode || !registryReady || !hasStaffSession()) return;
    if (registrySaveTimer.current) clearTimeout(registrySaveTimer.current);
    registrySaveTimer.current = setTimeout(() => {
      saveSchemeRegistry({ schemes, mlis, sharedMasters }, getSchemeActor())
        .then((history) => {
          setAuditHistory(history);
          setRegistryError(null);
          setRegistryStatus('ready');
        })
        .catch((error: unknown) => {
          setRegistryError(error instanceof Error ? error.message : 'Saving to local MySQL failed.');
          setRegistryStatus('error');
        });
    }, 350);
    return () => {
      if (registrySaveTimer.current) clearTimeout(registrySaveTimer.current);
    };
  }, [schemes, mlis, sharedMasters, registryReady, registryStatus]);

  useEffect(() => {
    let active = true;
    fetchSchemeSubmissions()
      .then((records) => {
        if (!active) return;
        setSubmissions((previous) => {
          const existing = new Map(previous.map((submission) => [submission.id, submission]));
          records.forEach((record) => {
            if (record.status === 'failed') return;
            existing.set(record.id, {
              id: record.id,
              cgpan: record.cgpan || undefined,
              schemeCode: record.schemeCode,
              moduleId: record.moduleId,
              mliId: record.mliId || undefined,
              channelType: record.channelType,
              sourceName: record.sourceName || undefined,
              rowNumber: record.rowNumber || undefined,
              values: record.values,
              validationMessages: record.validationMessages,
              status: record.status,
              approvalDecision: record.approvalDecision ?? null,
              approvalDecidedAt: record.approvalDecidedAt ?? null,
              approvalDecidedBy: record.approvalDecidedBy ?? null,
              submittedAt: record.submittedAt,
            });
          });
          return Array.from(existing.values()).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
        });
      })
      .catch(() => {
        // Keep the local cache available when the API service is temporarily unavailable.
      });
    return () => {
      active = false;
    };
  }, [setSubmissions]);

  useEffect(() => {
    let active = true;
    fetch(codeMasterWorkbookUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Code master workbook request failed: ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => {
        if (!active) return;
        const parsed = parseELCodeMasterWorkbook(data);
        if (parsed.states.length === 0 || parsed.districts.length === 0 || parsed.gender.length === 0 || parsed.religion.length === 0) {
          throw new Error('The official EL code master workbook did not contain the expected list sections.');
        }
        setCodeMasters(parsed);
        setSharedMasters((current) => {
          const existingKeys = new Set(current.map((master) => master.key));
          const official = resolveSharedMasters(parsed, []);
          return [...current, ...official.filter((master) => !existingKeys.has(master.key))];
        });
        setCodeMasterStatus('ready');
      })
      .catch((error) => {
        console.error('Failed to load the official EL code master workbook', error);
        if (active) setCodeMasterStatus('error');
      });
    return () => {
      active = false;
    };
  }, []);

  const commitSchemes = useCallback((next: Scheme[]) => {
    if (!mysqlMode) {
      const events = createLocalAuditEvents(schemes, next, getSchemeActor());
      if (events.length) setAuditHistory((current) => [...events, ...current].slice(0, 1000));
    }
    setSchemes(next);
  }, [schemes]);

  const addScheme = useCallback((scheme: Scheme) => {
    commitSchemes([...schemes, scheme]);
  }, [commitSchemes, schemes]);

  const updateScheme = useCallback((id: string, scheme: Scheme) => {
    commitSchemes(schemes.map((item) => item.id === id ? scheme : item));
  }, [commitSchemes, schemes]);

  const deleteScheme = useCallback((id: string) => {
    commitSchemes(schemes.filter((item) => item.id !== id));
  }, [commitSchemes, schemes]);

  const saveModuleValidations = useCallback(async (schemeId: string, rules: NonNullable<Scheme['moduleValidations']>) => {
    if (mysqlMode && !registryReady) throw new Error('The database is not connected. Refresh the page and try again.');
    const next = schemes.map((item) => item.id === schemeId
      ? { ...item, moduleValidations: rules, lastUpdated: new Date().toISOString() }
      : item);
    if (mysqlMode) {
      if (registrySaveTimer.current) clearTimeout(registrySaveTimer.current);
      setAuditHistory(await saveSchemeRegistry({ schemes: next, mlis, sharedMasters }, getSchemeActor()));
      setRegistryError(null);
      setRegistryStatus('ready');
      setSchemes(next);
      return;
    }
    commitSchemes(next);
  }, [commitSchemes, mlis, registryReady, schemes, sharedMasters]);

  const createMli = useCallback((input: Pick<ManagedMLI, 'bankName' | 'bankSector'>) => {
    let created: ManagedMLI;
    setMlis((previous) => {
      const usedCodes = new Set(previous.map((item) => Number(item.mliCode)));
      let nextCode = 1000;
      while (usedCodes.has(nextCode) && nextCode <= 9999) nextCode += 1;
      if (nextCode > 9999) throw new Error('No four-digit MLI IDs are available.');
      created = {
        id: `mli-${nextCode}`,
        mliCode: String(nextCode),
        bankName: input.bankName.trim(),
        bankSector: input.bankSector.trim(),
        status: 'active',
        users: [],
      };
      return [...previous, created];
    });
    return created!;
  }, []);

  const updateMliStatus = useCallback((id: string, status: ManagedMLI['status']) => {
    setMlis((previous) => previous.map((mli) => mli.id === id ? { ...mli, status } : mli));
  }, []);

  const setMliSchemeAccess = useCallback((schemeId: string, mliId: string, assigned: boolean) => {
    const next = schemes.map((scheme) => {
      if (scheme.id !== schemeId) return scheme;
      const registryMli = mlis.find((mli) => mli.id === mliId);
      if (!registryMli) return scheme;
      const existing = scheme.mlis || [];
      if (assigned) {
        if (existing.some((mli) => mli.id === mliId)) return scheme;
        return {
          ...scheme,
          mlis: [...existing, {
            id: registryMli.id,
            bankName: registryMli.bankName,
            bankSector: registryMli.bankSector,
            status: registryMli.status,
          }],
        };
      }
      return { ...scheme, mlis: existing.filter((mli) => mli.id !== mliId) };
    });
    commitSchemes(next);
  }, [mlis, schemes, commitSchemes]);

  const upsertMliUser = useCallback((mliId: string, user: MLIUser) => {
    let deactivatedAdmin: MLIUser | undefined;
    setMlis((previous) => previous.map((mli) => {
      if (mli.id !== mliId) return mli;
      let users = mli.users;
      if (user.role === 'Admin' && user.status === 'active') {
        users = users.map((existing) => {
          if (existing.id === user.id || existing.role !== 'Admin' || existing.status !== 'active') return existing;
          deactivatedAdmin = { ...existing, status: 'inactive' };
          return { ...existing, status: 'inactive' };
        });
      }
      return {
        ...mli,
        users: users.some((existing) => existing.id === user.id)
          ? users.map((existing) => existing.id === user.id ? user : existing)
          : [...users, user],
      };
    }));
    return { deactivatedAdmin };
  }, []);

  const removeMliUser = useCallback((mliId: string, userId: string) => {
    setMlis((previous) => previous.map((mli) => mli.id === mliId ? { ...mli, users: mli.users.filter((user) => user.id !== userId) } : mli));
  }, []);

  const updateMliUserStatus = useCallback((mliId: string, userId: string, status: MLIUser['status']) => {
    setMlis((previous) => previous.map((mli) => mli.id === mliId ? { ...mli, users: mli.users.map((user) => user.id === userId ? { ...user, status } : user) } : mli));
  }, []);

  const addDisbursement = useCallback((record: Disbursement) => setDisbursements(prev => [record, ...prev]), []);
  const updateDisbursement = useCallback((id: string, record: Disbursement) => setDisbursements(prev => prev.map(item => item.id === id ? record : item)), []);
  const addNpaRecord = useCallback((record: NpaRecord) => setNpaRecords(prev => [record, ...prev]), []);
  const updateNpaRecord = useCallback((id: string, record: NpaRecord) => setNpaRecords(prev => prev.map(item => item.id === id ? record : item)), []);
  const addClaim = useCallback((claim: Claim) => setClaims(prev => [claim, ...prev]), []);
  const updateClaim = useCallback((id: string, claim: Claim) => setClaims(prev => prev.map(item => item.id === id ? claim : item)), []);
  const addRecovery = useCallback((recovery: Recovery) => setRecoveries(prev => [recovery, ...prev]), []);
  const updateRecovery = useCallback((id: string, recovery: Recovery) => setRecoveries(prev => prev.map(item => item.id === id ? recovery : item)), []);
  const addSubmission = useCallback((submission: SchemeSubmission) => setSubmissions(prev => [submission, ...prev]), []);
  const addSubmissions = useCallback((nextSubmissions: SchemeSubmission[]) => setSubmissions(prev => [[...nextSubmissions].reverse(), ...prev].flat()), []);
  const refreshSubmissions = useCallback(async (filters?: { schemeCode?: string; mliId?: string; moduleId?: string; status?: string }) => {
    const records = await fetchSchemeSubmissions(filters);
    setSubmissions((previous) => {
      const existing = new Map(previous.map((submission) => [submission.id, submission]));
      records.forEach((record) => {
        if (record.status === 'failed') return;
        existing.set(record.id, {
          id: record.id,
          cgpan: record.cgpan || undefined,
          schemeCode: record.schemeCode,
          moduleId: record.moduleId,
          mliId: record.mliId || undefined,
          channelType: record.channelType,
          sourceName: record.sourceName || undefined,
          rowNumber: record.rowNumber || undefined,
          values: record.values,
          validationMessages: record.validationMessages,
          status: record.status,
          approvalDecision: record.approvalDecision ?? null,
          approvalDecidedAt: record.approvalDecidedAt ?? null,
          approvalDecidedBy: record.approvalDecidedBy ?? null,
          submittedAt: record.submittedAt,
        });
      });
      return Array.from(existing.values()).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    });
  }, []);
  const updateSubmissionDecision = useCallback(async (id: string, decision: 'approved' | 'rejected') => {
    const record = await saveSchemeSubmissionDecision(id, decision);
    setSubmissions((previous) => previous.map((submission) => submission.id === id
      ? {
          ...submission,
          cgpan: record.cgpan || submission.cgpan,
          approvalDecision: record.approvalDecision ?? null,
          approvalDecidedAt: record.approvalDecidedAt ?? null,
          approvalDecidedBy: record.approvalDecidedBy ?? null,
        }
      : submission));
  }, []);
  const addReportSchedule = useCallback((schedule: ReportSchedule) => setReportSchedules(prev => [schedule, ...prev]), []);
  const updateReportSchedule = useCallback((id: string, schedule: ReportSchedule) => setReportSchedules(prev => prev.map(item => item.id === id ? schedule : item)), []);
  const deleteReportSchedule = useCallback((id: string) => setReportSchedules(prev => prev.filter(item => item.id !== id)), []);

  return (
    <StoreContext.Provider value={{
      schemes, auditHistory, mlis, sharedMasters, setSharedMasters, codeMasters, codeMasterStatus, registryStatus, registryError, disbursements, npaRecords, claims, recoveries, submissions, reportSchedules,
      addScheme, updateScheme, deleteScheme, saveModuleValidations,
      createMli, updateMliStatus, setMliSchemeAccess, upsertMliUser, removeMliUser, updateMliUserStatus,
      addDisbursement, updateDisbursement, addNpaRecord, updateNpaRecord,
      addClaim, updateClaim, addRecovery, updateRecovery, addSubmission, addSubmissions, refreshSubmissions, updateSubmissionDecision,
      addReportSchedule, updateReportSchedule, deleteReportSchedule,
    }}>
      {mysqlMode && (registryStatus === 'loading' || registryStatus === 'error') && (
        <div className={`fixed inset-x-0 top-0 z-[100] px-4 py-2 text-center text-sm font-medium ${registryStatus === 'error' ? 'bg-rose-700 text-white' : 'bg-amber-100 text-amber-950'}`} role={registryStatus === 'error' ? 'alert' : 'status'}>
          {registryStatus === 'loading' ? 'Connecting to your local MySQL scheme registry…' : `MySQL registry error: ${registryError || 'Could not synchronize scheme data.'}`}
        </div>
      )}
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useStore must be used within StoreProvider');
  return context;
}

function getSchemeActor(): string {
  return hasStaffSession() ? 'Admin User' : 'System';
}

function createLocalAuditEvents(previous: Scheme[], current: Scheme[], actor: string): SchemeAuditEvent[] {
  const now = new Date().toISOString();
  const oldByCode = new Map(previous.map((scheme) => [scheme.code.toUpperCase(), scheme]));
  const newByCode = new Map(current.map((scheme) => [scheme.code.toUpperCase(), scheme]));
  const events: SchemeAuditEvent[] = [];
  const append = (scheme: Scheme, action: string, details: string) => events.push({
    id: `${Date.now()}-${events.length}-${scheme.code}`,
    schemeCode: scheme.code,
    schemeName: scheme.name,
    action,
    actor,
    details,
    timestamp: now,
  });

  for (const [code, scheme] of newByCode) {
    const oldScheme = oldByCode.get(code);
    if (!oldScheme) {
      append(scheme, 'scheme_created', 'Scheme created.');
      if (scheme.status === 'published' || scheme.status === 'archived') append(scheme, scheme.status, `Scheme created with ${scheme.status} status.`);
    } else {
      if (oldScheme.status !== scheme.status) {
        const action = scheme.status === 'published' || scheme.status === 'archived' ? scheme.status : 'status_changed';
        append(scheme, action, `Status changed from ${oldScheme.status} to ${scheme.status}.`);
      }
      const oldFields = new Map((oldScheme.fields || []).map((field) => [field.id || field.key, field]));
      const newFields = new Map((scheme.fields || []).map((field) => [field.id || field.key, field]));
      for (const [id, field] of newFields) {
        const oldField = oldFields.get(id);
        if (!oldField) append(scheme, 'field_added', `Added field “${field.label || field.key}”.`);
        else if (JSON.stringify(oldField) !== JSON.stringify(field)) append(scheme, 'field_updated', `Updated field “${field.label || field.key}”.`);
      }
      for (const [id, field] of oldFields) {
        if (!newFields.has(id)) append(scheme, 'field_removed', `Removed field “${field.label || field.key}”.`);
      }
      const oldRest = { ...oldScheme, fields: undefined, status: undefined };
      const newRest = { ...scheme, fields: undefined, status: undefined };
      if (JSON.stringify(oldRest) !== JSON.stringify(newRest)) append(scheme, 'scheme_updated', 'Updated scheme details, sections, masters, or input settings.');
    }
  }
  for (const [code, scheme] of oldByCode) {
    if (!newByCode.has(code)) append(scheme, 'scheme_deleted', 'Scheme removed from the active registry; saved versions were retained.');
  }
  return events;
}

function usePersistedState<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) return JSON.parse(saved) as T;
    } catch {
      // Use seed data when a previous local value is unreadable.
    }
    return initialValue;
  });

  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue];
}
