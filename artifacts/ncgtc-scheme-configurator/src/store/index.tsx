import { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { Claim, createDefaultSchemeInputChannels, Disbursement, ELCodeMasterCatalog, NpaRecord, Recovery, ReportSchedule, Scheme, SchemeSubmission } from './schema';
import { initialSchemes } from './seed';
import { emptyELCodeMasters, parseELCodeMasterWorkbook } from '@/data/el-code-masters';
import codeMasterWorkbookUrl from '@/data/surge-code-masters.xls?url';

interface State {
  schemes: Scheme[];
  codeMasters: ELCodeMasterCatalog;
  codeMasterStatus: 'loading' | 'ready' | 'error';
  disbursements: Disbursement[];
  npaRecords: NpaRecord[];
  claims: Claim[];
  recoveries: Recovery[];
  submissions: SchemeSubmission[];
  reportSchedules: ReportSchedule[];
  addScheme: (scheme: Scheme) => void;
  updateScheme: (id: string, scheme: Scheme) => void;
  deleteScheme: (id: string) => void;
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
  addReportSchedule: (schedule: ReportSchedule) => void;
  updateReportSchedule: (id: string, schedule: ReportSchedule) => void;
  deleteReportSchedule: (id: string) => void;
}

const StoreContext = createContext<State | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [schemes, setSchemes] = useState<Scheme[]>(() => {
    try {
      const saved = localStorage.getItem('ncgtc-schemes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((scheme: Scheme) => ({
            ...scheme,
            fields: scheme.fields || [],
            masters: scheme.masters || [],
            inputChannels: scheme.inputChannels?.length ? scheme.inputChannels : createDefaultSchemeInputChannels(),
          }));
        }
      }
    } catch (e) {
      console.error("Failed to parse schemes from local storage", e);
    }
    return initialSchemes.map((scheme) => ({
      ...scheme,
      fields: scheme.fields || [],
      masters: scheme.masters || [],
      inputChannels: scheme.inputChannels?.length ? scheme.inputChannels : createDefaultSchemeInputChannels(),
    }));
  });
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

  const addScheme = useCallback((scheme: Scheme) => {
    setSchemes(prev => [...prev, scheme]);
  }, []);

  const updateScheme = useCallback((id: string, scheme: Scheme) => {
    setSchemes(prev => prev.map(s => s.id === id ? scheme : s));
  }, []);

  const deleteScheme = useCallback((id: string) => {
    setSchemes(prev => prev.filter(s => s.id !== id));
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
  const addReportSchedule = useCallback((schedule: ReportSchedule) => setReportSchedules(prev => [schedule, ...prev]), []);
  const updateReportSchedule = useCallback((id: string, schedule: ReportSchedule) => setReportSchedules(prev => prev.map(item => item.id === id ? schedule : item)), []);
  const deleteReportSchedule = useCallback((id: string) => setReportSchedules(prev => prev.filter(item => item.id !== id)), []);

  return (
    <StoreContext.Provider value={{
      schemes, codeMasters, codeMasterStatus, disbursements, npaRecords, claims, recoveries, submissions, reportSchedules,
      addScheme, updateScheme, deleteScheme,
      addDisbursement, updateDisbursement, addNpaRecord, updateNpaRecord,
      addClaim, updateClaim, addRecovery, updateRecovery, addSubmission, addSubmissions,
      addReportSchedule, updateReportSchedule, deleteReportSchedule,
    }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useStore must be used within StoreProvider');
  return context;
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
