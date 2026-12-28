import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import {
  getListSchemeModuleValidationTestCasesQueryKey,
  useCreateSchemeModuleValidationTestCase,
  useDeleteSchemeModuleValidationTestCase,
  useDraftSchemeModuleValidation,
  useListSchemeModuleValidationTestCases,
  useTestSchemeModuleValidation,
  useUpdateSchemeModuleValidationTestCase,
  type SchemeModuleValidationTestCase,
  type SchemeModuleValidationTestCaseInput,
  type SchemeModuleValidationTestInput,
  type SchemeModuleValidationTestResult,
} from '@workspace/api-client-react';
import { fetchModuleValidationTables, previewModuleValidation, type ModuleValidationTable } from '@/data/scheme-registry';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@workspace/replit-auth-web';
import type {
  Scheme,
  SchemeFieldDefinition,
  SchemeModuleValidation,
  SchemeModuleValidationCondition,
  SchemeModuleValidationOperator,
} from '@/store/schema';

interface ValidationModule {
  id: string;
  flow: string;
  fields: SchemeFieldDefinition[];
}

interface ModuleValidationEditorProps {
  scheme: Scheme;
  fields: SchemeFieldDefinition[];
  validations: SchemeModuleValidation[];
  onChange: (validations: SchemeModuleValidation[]) => void;
}

const emptyValue = '__select__';
const sampleNotProvided = '__not_provided__';
const sampleEmptyString = '__empty_string__';

function queryPreviewSignature(schemeCode: string, rule: SchemeModuleValidation) {
  return JSON.stringify([schemeCode, rule.moduleId, rule.queryText || '', rule.failureMessage || '']);
}

const operators: Array<{ value: SchemeModuleValidationOperator; label: string }> = [
  { value: 'equals', label: 'equals' },
  { value: 'notEquals', label: 'does not equal' },
  { value: 'contains', label: 'contains' },
  { value: 'greaterThan', label: 'is greater than' },
  { value: 'lessThan', label: 'is less than' },
  { value: 'isEmpty', label: 'is empty' },
  { value: 'isNotEmpty', label: 'is not empty' },
];

function moduleIdForFlow(flow: string) {
  const slug = flow.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
  return `scheme-workflow-${slug}`;
}

function modulesFromFields(fields: SchemeFieldDefinition[]): ValidationModule[] {
  const modules = new Map<string, ValidationModule>();
  for (const field of fields) {
    const flow = field.flow.trim() || 'General Submission';
    const id = moduleIdForFlow(flow);
    const current = modules.get(id) || { id, flow, fields: [] };
    current.fields.push(field);
    modules.set(id, current);
  }
  return Array.from(modules.values()).sort((left, right) => left.flow.localeCompare(right.flow));
}

function newRule(modules: ValidationModule[]): SchemeModuleValidation {
  return {
    id: `module-validation-${Math.random().toString(36).slice(2, 10)}`,
    moduleId: modules[0]?.id || '',
    name: '',
    failureMessage: 'This submission does not meet the configured module validation.',
    conditions: [],
    queryText: '',
    assumptions: [],
  };
}

function newCondition(): SchemeModuleValidationCondition {
  return {
    id: `condition-${Math.random().toString(36).slice(2, 10)}`,
    kind: 'currentField',
    operator: 'equals',
    sourceOperator: 'equals',
  };
}

function fieldLabel(field: SchemeFieldDefinition) {
  return `${field.label} (${field.key})`;
}

function isCgpanField(field: SchemeFieldDefinition) {
  return [field.key, field.label, field.sourceColumn].some((value) => value?.trim().toLowerCase().includes('cgpan'));
}

function valueRequired(operator?: SchemeModuleValidationOperator) {
  return operator !== 'isEmpty' && operator !== 'isNotEmpty';
}

function operatorsForField(field?: SchemeFieldDefinition) {
  if (field && ['Number', 'Decimal', 'Currency', 'Percentage'].includes(field.type)) return operators;
  return operators.filter((operator) => operator.value !== 'greaterThan' && operator.value !== 'lessThan');
}

function describeCondition(condition: SchemeModuleValidationCondition, modules: ValidationModule[]) {
  if (condition.kind === 'priorApproval') {
    const source = modules.find((module) => module.id === condition.sourceModuleId);
    const currentField = modules.flatMap((module) => module.fields).find((field) => field.key === condition.currentMatchFieldKey);
    return `NCGTC-approved ${source?.flow || 'claim'} response for the same ${currentField?.label || 'CGPAN'}`;
  }
  if (condition.kind === 'priorResponse') {
    const source = modules.find((module) => module.id === condition.sourceModuleId);
    const matchField = source?.fields.find((field) => field.key === condition.sourceMatchFieldKey);
    const currentField = modules.flatMap((module) => module.fields).find((field) => field.key === condition.currentMatchFieldKey);
    const extraField = source?.fields.find((field) => field.key === condition.sourceFieldKey);
    const match = `${matchField?.label || condition.sourceMatchFieldKey || 'earlier response field'} matches ${currentField?.label || condition.currentMatchFieldKey || 'current field'}`;
    const extra = extraField ? ` and ${extraField.label} ${condition.sourceOperator || 'equals'} ${condition.sourceValue || ''}` : '';
    return `Earlier ${source?.flow || 'module'} response: ${match}${extra}`;
  }
  const field = modules.flatMap((module) => module.fields).find((item) => item.key === condition.fieldKey);
  return `${field?.label || condition.fieldKey || 'Current field'} ${condition.operator || 'equals'} ${condition.value || ''}`.trim();
}

export function ModuleValidationEditor({ scheme, fields, validations, onChange }: ModuleValidationEditorProps) {
  const modules = useMemo(() => modulesFromFields(fields), [fields]);
  const auth = useAuth();
  const [editing, setEditing] = useState<SchemeModuleValidation | null>(null);
  const [formError, setFormError] = useState('');
  const [queryPreview, setQueryPreview] = useState<{ signature: string; branchSql: string; querySql: string } | null>(null);
  const [isPreviewingQuery, setIsPreviewingQuery] = useState(false);
  const [tableCatalog, setTableCatalog] = useState<ModuleValidationTable[]>([]);
  const [tableCatalogError, setTableCatalogError] = useState('');
  const [isLoadingTableCatalog, setIsLoadingTableCatalog] = useState(false);
  const [sampleValues, setSampleValues] = useState<Record<string, string>>({});
  const [sampleFieldSearch, setSampleFieldSearch] = useState('');
  const [selectedTestCaseId, setSelectedTestCaseId] = useState('');
  const [testCaseName, setTestCaseName] = useState('');
  const [testCaseError, setTestCaseError] = useState('');
  const moduleValidationTest = useTestSchemeModuleValidation();
  const createTestCase = useCreateSchemeModuleValidationTestCase();
  const updateTestCase = useUpdateSchemeModuleValidationTestCase();
  const deleteTestCase = useDeleteSchemeModuleValidationTestCase();
  const queryClient = useQueryClient();
  const draftRule = useDraftSchemeModuleValidation();
  const [businessRule, setBusinessRule] = useState('');
  const [draftNote, setDraftNote] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const draftContextRef = useRef({
    schemeCode: scheme.code,
    editingId: editing?.id,
    moduleId: editing?.moduleId,
    queryText: editing?.queryText || '',
    failureMessage: editing?.failureMessage || '',
    assumptions: JSON.stringify(editing?.assumptions || []),
    businessRule,
  });
  draftContextRef.current = {
    schemeCode: scheme.code,
    editingId: editing?.id,
    moduleId: editing?.moduleId,
    queryText: editing?.queryText || '',
    failureMessage: editing?.failureMessage || '',
    assumptions: JSON.stringify(editing?.assumptions || []),
    businessRule,
  };
  const [moduleTestResult, setModuleTestResult] = useState<{ signature: string; result: SchemeModuleValidationTestResult | { outcome: 'error'; message: string } } | null>(null);
  const targetModule = modules.find((module) => module.id === editing?.moduleId);
  const testCaseScope = {
    schemeCode: scheme.code,
    moduleId: editing?.moduleId || '',
    ruleId: editing?.id || '',
  };
  const testCasesQuery = useListSchemeModuleValidationTestCases(testCaseScope, {
    query: {
      enabled: Boolean(editing && targetModule),
      queryKey: getListSchemeModuleValidationTestCasesQueryKey(testCaseScope),
    },
  });
  const savedTestCases = testCasesQuery.data?.cases || [];
  const isLoadingTestCases = testCasesQuery.isLoading;
  const isSavingTestCase = createTestCase.isPending || updateTestCase.isPending || deleteTestCase.isPending;
  const conditions = editing?.conditions || [];
  const queryMode = editing?.queryText !== undefined;
  const queryEditingId = queryMode ? editing?.id : undefined;
  const currentTestSignature = editing
    ? JSON.stringify([scheme.code, editing.moduleId, editing.name, editing.queryText || '', editing.conditions, editing.failureMessage, sampleValues])
    : '';

  useEffect(() => {
    if (!queryEditingId) return;
    let current = true;
    setIsLoadingTableCatalog(true);
    setTableCatalogError('');
    void fetchModuleValidationTables()
      .then((tables) => { if (current) setTableCatalog(tables); })
      .catch((error: unknown) => {
        if (current) setTableCatalogError(error instanceof Error ? error.message : 'Unable to load the MySQL table catalog.');
      })
      .finally(() => { if (current) setIsLoadingTableCatalog(false); });
    return () => { current = false; };
  }, [queryEditingId]);

  useEffect(() => {
    setSampleValues({});
    setSampleFieldSearch('');
    setModuleTestResult(null);
    setSelectedTestCaseId('');
    setTestCaseName('');
    setTestCaseError('');
    setBusinessRule('');
    setDraftNote(null);
  }, [editing?.id, editing?.moduleId, scheme.code, targetModule?.id]);

  function samplePayloadForStorage() {
    if (!targetModule) return {};
    return Object.fromEntries(Object.entries(sampleValues).map(([key, rawValue]) => {
      const field = targetModule.fields.find((item) => item.key === key);
      if (field?.type === 'Boolean') {
        return [key, rawValue === 'true' ? true : rawValue === 'false' ? false : rawValue];
      }
      if (field && ['Number', 'Decimal', 'Currency', 'Percentage'].includes(field.type) && rawValue.trim()) {
        const numericValue = Number(rawValue);
        if (Number.isFinite(numericValue)) return [key, numericValue];
      }
      return [key, rawValue];
    }));
  }

  function selectSavedTestCase(testCase: SchemeModuleValidationTestCase) {
    setSelectedTestCaseId(testCase.id);
    setTestCaseName(testCase.name);
    setSampleValues(Object.fromEntries(
      Object.entries(testCase.samplePayload).map(([key, value]) => [key, value === null ? '' : String(value)]),
    ));
    setModuleTestResult(null);
    setTestCaseError('');
  }

  async function saveCurrentTestCase(asNew = false) {
    if (!editing || !targetModule) return;
    setTestCaseError('');
    if (!testCaseName.trim()) {
      setTestCaseError('Enter a name for this reusable test case.');
      return;
    }
    try {
      const data: SchemeModuleValidationTestCaseInput = {
        schemeCode: scheme.code,
        moduleId: editing.moduleId,
        ruleId: editing.id,
        name: testCaseName.trim(),
        samplePayload: samplePayloadForStorage(),
        fieldMetadata: targetModule.fields.map((field) => ({
          key: field.key,
          label: field.label,
          sourceColumn: field.sourceColumn,
        })),
      };
      const result = asNew || !selectedTestCaseId
        ? await createTestCase.mutateAsync({ data })
        : await updateTestCase.mutateAsync({ caseId: selectedTestCaseId, data });
      await queryClient.invalidateQueries({ queryKey: getListSchemeModuleValidationTestCasesQueryKey(testCaseScope) });
      selectSavedTestCase(result.case);
    } catch (error) {
      setTestCaseError(error instanceof Error ? error.message : 'Saving this test case failed.');
    }
  }

  async function removeSelectedTestCase() {
    if (!editing || !selectedTestCaseId) return;
    setTestCaseError('');
    try {
      await deleteTestCase.mutateAsync({
        params: {
          caseId: selectedTestCaseId,
          schemeCode: scheme.code,
          moduleId: editing.moduleId,
          ruleId: editing.id,
        },
      });
      await queryClient.invalidateQueries({ queryKey: getListSchemeModuleValidationTestCasesQueryKey(testCaseScope) });
      setSelectedTestCaseId('');
      setTestCaseName('');
    } catch (error) {
      setTestCaseError(error instanceof Error ? error.message : 'Deleting this test case failed.');
    }
  }

  function updateCondition(id: string, patch: Partial<SchemeModuleValidationCondition>) {
    if (!editing) return;
    setEditing({
      ...editing,
      conditions: editing.conditions.map((condition) => condition.id === id ? { ...condition, ...patch } : condition),
    });
  }

  function removeCondition(id: string) {
    if (!editing) return;
    setEditing({ ...editing, conditions: editing.conditions.filter((condition) => condition.id !== id) });
  }

  function saveRule() {
    if (!editing) return;
    if (!editing.name.trim()) {
      setFormError('Enter a short name for this validation.');
      return;
    }
    if (!editing.moduleId || !targetModule) {
      setFormError('Choose the module this validation protects.');
      return;
    }
    if (!editing.failureMessage.trim()) {
      setFormError('Enter the message shown when the validation blocks a submission.');
      return;
    }
    if (queryMode && !editing.queryText?.trim()) {
      setFormError('Enter a read-only SELECT query. A returned row blocks the submission.');
      return;
    }
    if (queryMode && queryPreview?.signature !== queryPreviewSignature(scheme.code, editing)) {
      setFormError('Validate the query and review its generated procedure branch before saving this rule.');
      return;
    }
    if (!queryMode && !conditions.length) {
      setFormError('Add at least one condition.');
      return;
    }
    for (const condition of queryMode ? [] : conditions) {
      if (condition.kind === 'currentField') {
        if (!condition.fieldKey || !targetModule.fields.some((field) => field.key === condition.fieldKey)) {
          setFormError('Choose a current-submission field for every current-field condition.');
          return;
        }
        if (valueRequired(condition.operator) && !condition.value?.trim()) {
          setFormError('Enter a comparison value for each current-field condition.');
          return;
        }
      } else {
        const source = modules.find((module) => module.id === condition.sourceModuleId);
        if (condition.kind === 'priorApproval') {
          if (!source || source.id === targetModule.id || !source.flow.toLowerCase().includes('claim') || !source.fields.some(isCgpanField)) {
            setFormError('Choose an earlier claim module that contains a CGPAN field.');
            return;
          }
          if (!condition.currentMatchFieldKey || !targetModule.fields.some((field) => field.key === condition.currentMatchFieldKey && isCgpanField(field))) {
            setFormError('Choose the current CGPAN field to match the approved claim.');
            return;
          }
          continue;
        }
        if (!source || source.id === targetModule.id) {
          setFormError('Choose an earlier module that is different from the protected module.');
          return;
        }
        if (!condition.currentMatchFieldKey || !targetModule.fields.some((field) => field.key === condition.currentMatchFieldKey)) {
          setFormError('Choose the current field used to match the earlier response.');
          return;
        }
        if (!condition.sourceMatchFieldKey || !source.fields.some((field) => field.key === condition.sourceMatchFieldKey)) {
          setFormError('Choose the matching field from the earlier module.');
          return;
        }
        if (condition.sourceFieldKey) {
          if (!source.fields.some((field) => field.key === condition.sourceFieldKey)) {
            setFormError('Choose a valid earlier-response field to check.');
            return;
          }
          if (valueRequired(condition.sourceOperator) && !condition.sourceValue?.trim()) {
            setFormError('Enter a comparison value for the earlier-response field.');
            return;
          }
        }
      }
    }
    const cleanRule: SchemeModuleValidation = {
      ...editing,
      name: editing.name.trim(),
      failureMessage: editing.failureMessage.trim(),
      ...(queryMode ? { queryText: editing.queryText?.trim() || '' } : {}),
      assumptions: (editing.assumptions || []).map((assumption) => assumption.trim()).filter(Boolean),
      conditions: editing.conditions.map((condition) => ({
        ...condition,
        value: condition.value?.trim() || undefined,
        sourceValue: condition.sourceValue?.trim() || undefined,
      })),
    };
    onChange(validations.some((item) => item.id === cleanRule.id)
      ? validations.map((item) => item.id === cleanRule.id ? cleanRule : item)
      : [...validations, cleanRule]);
    setFormError('');
    setEditing(null);
    setQueryPreview(null);
  }

  async function previewQuery() {
    if (!editing || !editing.queryText?.trim()) {
      setFormError('Enter a read-only SELECT query before validating it.');
      return;
    }
    setIsPreviewingQuery(true);
    setFormError('');
    try {
      const moduleValidations = [...validations.filter((item) => item.id !== editing.id), editing];
      const result = await previewModuleValidation(
        { ...scheme, fields, moduleValidations },
        editing.queryText,
        editing.failureMessage,
        editing.moduleId,
      );
      setQueryPreview({
        signature: queryPreviewSignature(scheme.code, editing),
        querySql: result.querySql,
        branchSql: result.branchSql,
      });
    } catch (error) {
      setQueryPreview(null);
      setFormError(error instanceof Error ? error.message : 'Validating the module query failed.');
    } finally {
      setIsPreviewingQuery(false);
    }
  }

  async function draftFromBusinessRule() {
    if (!editing || !targetModule) return;
    if (businessRule.trim().length < 5) {
      setDraftNote({ tone: 'warn', text: 'Describe the rule first, for example which value should be rejected.' });
      return;
    }
    const requested = editing;
    const requestedContext = {
      schemeCode: scheme.code,
      editingId: requested.id,
      moduleId: requested.moduleId,
      queryText: requested.queryText || '',
      failureMessage: requested.failureMessage || '',
      assumptions: JSON.stringify(requested.assumptions || []),
      businessRule: businessRule.trim(),
    };
    setDraftNote(null);
    setFormError('');
    try {
      const data = JSON.parse(JSON.stringify({
        scheme: {
          code: scheme.code,
          fields: fields.map((field) => ({
            key: field.key,
            label: field.label,
            type: field.type,
            flow: field.flow,
            sourceColumn: field.sourceColumn,
          })),
        },
        moduleId: requested.moduleId,
        businessRule: businessRule.trim(),
      }));
      const draft = await draftRule.mutateAsync({ data });
      const latestContext = draftContextRef.current;
      if (
        latestContext.schemeCode !== requestedContext.schemeCode ||
        latestContext.editingId !== requestedContext.editingId ||
        latestContext.moduleId !== requestedContext.moduleId ||
        latestContext.queryText !== requestedContext.queryText ||
        latestContext.failureMessage !== requestedContext.failureMessage ||
        latestContext.assumptions !== requestedContext.assumptions ||
        latestContext.businessRule.trim() !== requestedContext.businessRule
      ) return;
      if (draft.status !== 'drafted') {
        const missing = draft.missingDetails.length
          ? ` Missing details: ${draft.missingDetails.join(' ')}`
          : '';
        setDraftNote({ tone: 'warn', text: `${draft.explanation}${missing}` });
        return;
      }
      // Ignore a late reply if the user closed the dialog or switched rule or module.
      setEditing((current) => current && current.id === requested.id && current.moduleId === requested.moduleId
        ? {
            ...current,
            name: current.name.trim() ? current.name : draft.ruleName || '',
            queryText: draft.queryText || '',
            failureMessage: draft.failureMessage || current.failureMessage,
            assumptions: draft.assumptions,
          }
        : current);
      const assumptions = draft.assumptions.length
        ? ` Assumptions: ${draft.assumptions.join(' ')}`
        : '';
      setDraftNote({ tone: 'ok', text: `${draft.explanation}${assumptions} Review the query, then validate and test it before saving.` });
    } catch (error) {
      const latestContext = draftContextRef.current;
      if (
        latestContext.schemeCode !== requestedContext.schemeCode ||
        latestContext.editingId !== requestedContext.editingId ||
        latestContext.moduleId !== requestedContext.moduleId ||
        latestContext.queryText !== requestedContext.queryText ||
        latestContext.failureMessage !== requestedContext.failureMessage ||
        latestContext.assumptions !== requestedContext.assumptions ||
        latestContext.businessRule.trim() !== requestedContext.businessRule
      ) return;
      const detail = (error as { data?: { error?: string } } | null)?.data?.error;
      setDraftNote({ tone: 'warn', text: detail || (error instanceof Error ? error.message : 'Drafting the query failed.') });
    }
  }

  async function runModuleRuleTest() {
    if (!editing || !targetModule) return;
    setModuleTestResult(null);
    const payload = samplePayloadForStorage();
    const draftScheme = {
      ...scheme,
      fields,
      moduleValidations: [...validations.filter((item) => item.id !== editing.id), editing],
    };
    try {
      const requestData = JSON.parse(JSON.stringify({
        scheme: draftScheme,
        moduleId: editing.moduleId,
        rule: editing,
        samplePayload: payload,
      })) as SchemeModuleValidationTestInput;
      const result = await moduleValidationTest.mutateAsync({ data: requestData });
      setModuleTestResult({ signature: currentTestSignature, result });
    } catch (error) {
      setModuleTestResult({
        signature: currentTestSignature,
        result: { outcome: 'error', message: error instanceof Error ? error.message : 'Testing the module validation failed.' },
      });
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-sm leading-6 text-indigo-950">
        <p className="font-semibold">Module-level validation rules</p>
        <p className="mt-1 text-indigo-900">
          Each module has one MySQL validation procedure, with a separate branch for every scheme code. New rules use a restricted, read-only SQL query and can inspect any table in the application database. The query is parsed against the live table and column names before the procedure is updated.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-foreground">Configured rules</h3>
          <p className="mt-1 text-xs text-muted-foreground">{validations.length} validation rule{validations.length === 1 ? '' : 's'} across {modules.length} module{modules.length === 1 ? '' : 's'}.</p>
        </div>
        <Button type="button" size="sm" className="gap-2" disabled={!modules.length} onClick={() => { setEditing(newRule(modules)); setFormError(''); setQueryPreview(null); }}>
          <Plus className="h-4 w-4" />Add module rule
        </Button>
      </div>

      {!modules.length ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Add fields and assign them to workflows before configuring module validation rules.
        </div>
      ) : validations.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No module-level rules yet. Add a read-only query to define a business check for one module.
        </div>
      ) : (
        <div className="space-y-3">
          {validations.map((rule) => {
            const module = modules.find((item) => item.id === rule.moduleId);
            return (
              <Card key={rule.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-semibold text-slate-900">{rule.name}</h4>
                      <Badge variant="secondary">{module?.flow || 'Missing module'}</Badge>
                    </div>
                    {rule.queryText !== undefined ? (
                      <pre className="mt-2 max-h-28 overflow-auto rounded-md bg-slate-950 p-3 text-xs leading-5 text-slate-100">{rule.queryText || 'Query not entered'}</pre>
                    ) : (
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-slate-600">
                        {rule.conditions.map((condition) => <li key={condition.id}>{describeCondition(condition, modules)}</li>)}
                      </ul>
                    )}
                    {rule.assumptions?.length ? (
                      <div className="mt-2 rounded-md bg-indigo-50 px-3 py-2 text-xs leading-5 text-indigo-950" data-testid={`text-module-validation-assumptions-${rule.id}`}>
                        <p className="font-semibold">AI assumptions</p>
                        <ul className="mt-1 list-disc space-y-1 pl-5">
                          {rule.assumptions.map((assumption, index) => <li key={`${rule.id}-assumption-${index}`}>{assumption}</li>)}
                        </ul>
                      </div>
                    ) : null}
                    <p className="mt-2 text-xs text-rose-700">Blocks with: {rule.failureMessage}</p>
                  </div>
                  <div className="flex gap-1">
                    <Button type="button" size="sm" variant="outline" onClick={() => { setEditing({ ...rule, conditions: rule.conditions.map((condition) => ({ ...condition })) }); setFormError(''); setQueryPreview(null); }}>Edit</Button>
                    <Button type="button" size="icon" variant="ghost" className="text-destructive" aria-label={`Delete ${rule.name}`} onClick={() => onChange(validations.filter((item) => item.id !== rule.id))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) { setEditing(null); setFormError(''); setQueryPreview(null); } }}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader><DialogTitle>{validations.some((item) => item.id === editing?.id) ? 'Edit module validation' : 'Add module validation'}</DialogTitle></DialogHeader>
          {editing && (
            <div className="space-y-5 py-2">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="module-validation-name">Rule name</Label>
                    <Input id="module-validation-name" maxLength={255} value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} placeholder="Prevent duplicate submissions" className="mt-1.5" />
                </div>
                <div>
                  <Label>Applies before this module</Label>
                  <Select value={editing.moduleId || emptyValue} onValueChange={(moduleId) => setEditing({ ...editing, moduleId: moduleId === emptyValue ? '' : moduleId })}>
                    <SelectTrigger className="mt-1.5"><SelectValue placeholder="Choose a module" /></SelectTrigger>
                    <SelectContent>
                      {modules.map((module) => <SelectItem key={module.id} value={module.id}>{module.flow}</SelectItem>)}
                      <SelectItem value={emptyValue}>Choose a module</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {queryMode ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
                    <Label htmlFor="module-validation-business-rule">Describe the rule in plain language</Label>
                    <Textarea
                      id="module-validation-business-rule"
                      maxLength={2000}
                      value={businessRule}
                      onChange={(event) => setBusinessRule(event.target.value)}
                      placeholder="Reject the application if the sanctioned loan amount is zero or less."
                      className="mt-1.5 min-h-20 bg-white"
                      data-testid="input-module-validation-business-rule"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      {auth.user?.isSuperAdmin ? (
                        <>
                          <Button type="button" size="sm" onClick={draftFromBusinessRule} disabled={!targetModule || draftRule.isPending} data-testid="button-draft-module-validation">
                            {draftRule.isPending ? 'Writing query…' : editing.queryText?.trim() ? 'Replace query with AI draft' : 'Write query with AI'}
                          </Button>
                          <p className="text-xs text-slate-600">Only the rule and relevant scheme/module field metadata are sent to OpenAI. Submission records and MLI data are not sent; do not include customer data in the rule.</p>
                        </>
                      ) : (
                        <p className="text-xs font-medium text-amber-800">AI query drafting is available to Super Admin accounts only.</p>
                      )}
                    </div>
                    {draftNote && (
                      <p role="status" data-testid="status-module-validation-draft" className={`mt-2 rounded-md px-3 py-2 text-xs leading-5 ${draftNote.tone === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{draftNote.text}</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="module-validation-query">Read-only SQL query</Label>
                    <Textarea
                      id="module-validation-query"
                      maxLength={12000}
                      value={editing.queryText || ''}
                      onChange={(event) => setEditing({ ...editing, queryText: event.target.value })}
                      placeholder={"SELECT 1\nFROM <selected module's typed values table> current_response\nWHERE current_response.id = p_stage_id\n  AND current_response.<field_column> <= 0"}
                      className="mt-1.5 min-h-48 font-mono text-xs leading-5"
                      spellCheck={false}
                    />
                    <Button type="button" size="sm" variant="outline" className="mt-2" onClick={previewQuery} disabled={isPreviewingQuery}>
                      {isPreviewingQuery ? 'Validating…' : 'Validate query and preview procedure branch'}
                    </Button>
                    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">
                      <p><strong>Rule meaning:</strong> if this query returns one or more rows, the submission is blocked.</p>
                      <p><strong>Available procedure values:</strong> <code>p_stage_id</code>, <code>p_scheme_code</code>, and <code>p_module_id</code>. Read current input from the typed values table for the selected scheme and module; the shared <code>scheme_response_values</code> table holds status and remarks.</p>
                      <p>Use one <code>SELECT 1 FROM … WHERE …</code> query. It can read application tables and join them. Writes, system schemas, comments, multiple statements, nested SELECTs, and unsafe functions are rejected.</p>
                    </div>
                    <details className="mt-2 rounded-md border border-slate-200 bg-white p-3">
                      <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                        Browse MySQL tables and fields{tableCatalog.length ? ` (${tableCatalog.length})` : ''}
                      </summary>
                      {isLoadingTableCatalog ? (
                        <p className="mt-2 text-xs text-slate-500">Loading tables…</p>
                      ) : tableCatalogError ? (
                        <p className="mt-2 text-xs text-amber-700">{tableCatalogError} Run this editor with the local MySQL app to browse tables.</p>
                      ) : (
                        <div className="mt-2 max-h-56 space-y-2 overflow-auto">
                          {tableCatalog.map((table) => (
                            <div key={table.name} className="rounded bg-slate-50 px-2 py-1.5 text-xs">
                              <p className="font-mono font-semibold text-slate-800">{table.name}</p>
                              <p className="mt-0.5 break-words font-mono leading-5 text-slate-500">{table.columns.join(', ')}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </details>
                    {queryPreview?.signature === queryPreviewSignature(scheme.code, editing) && (
                      <div className="mt-3 space-y-2">
                        <div>
                          <p className="mb-1 text-xs font-semibold text-slate-700">Validated query</p>
                          <pre className="max-h-32 overflow-auto rounded-md bg-slate-950 p-3 text-xs leading-5 text-slate-100">{queryPreview.querySql}</pre>
                        </div>
                        <div>
                          <p className="mb-1 text-xs font-semibold text-slate-700">Generated scheme branch</p>
                          <pre className="max-h-48 overflow-auto rounded-md bg-slate-950 p-3 text-xs leading-5 text-slate-100">{queryPreview.branchSql}</pre>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><h4 className="text-sm font-semibold text-slate-900">Conditions</h4><p className="mt-1 text-xs text-slate-500">Every condition must pass. Use an earlier response condition to match a key such as CGPAN across modules.</p></div>
                  <Button type="button" size="sm" variant="outline" className="gap-2" onClick={() => setEditing({ ...editing, conditions: [...editing.conditions, newCondition()] })}><Plus className="h-4 w-4" />Add condition</Button>
                </div>
                {!conditions.length && <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Add one or more conditions to define when this submission is allowed.</p>}
                {conditions.map((condition, index) => {
                  const sourceModule = modules.find((module) => module.id === condition.sourceModuleId);
                  const currentField = targetModule?.fields.find((field) => field.key === condition.fieldKey);
                  const sourceConditionField = sourceModule?.fields.find((field) => field.key === condition.sourceFieldKey);
                  const noValueOperator = condition.operator === 'isEmpty' || condition.operator === 'isNotEmpty';
                  const noSourceValueOperator = condition.sourceOperator === 'isEmpty' || condition.sourceOperator === 'isNotEmpty';
                  return (
                    <Card key={condition.id} className="space-y-4 border-slate-200 bg-slate-50/60 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Condition {index + 1}</p>
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label={`Remove condition ${index + 1}`} onClick={() => removeCondition(condition.id)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                      <div>
                        <Label>Condition checks</Label>
                        <Select value={condition.kind} onValueChange={(kind: SchemeModuleValidationCondition['kind']) => updateCondition(condition.id, { kind })}>
                          <SelectTrigger className="mt-1.5 bg-white"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="currentField">A field in this submission</SelectItem>
                            <SelectItem value="priorResponse">A matching earlier module response</SelectItem>
                            <SelectItem value="priorApproval">An NCGTC-approved claim for the same CGPAN</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {condition.kind === 'currentField' ? (
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div>
                            <Label>Current field</Label>
                            <Select value={condition.fieldKey || emptyValue} onValueChange={(fieldKey) => {
                              const selectedField = targetModule?.fields.find((field) => field.key === fieldKey);
                              const numeric = Boolean(selectedField && ['Number', 'Decimal', 'Currency', 'Percentage'].includes(selectedField.type));
                              updateCondition(condition.id, {
                                fieldKey: fieldKey === emptyValue ? undefined : fieldKey,
                                ...(!numeric && ['greaterThan', 'lessThan'].includes(condition.operator || '') ? { operator: 'equals' as const } : {}),
                              });
                            }}>
                              <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder="Choose field" /></SelectTrigger>
                              <SelectContent>{(targetModule?.fields || []).map((field) => <SelectItem key={field.id} value={field.key}>{fieldLabel(field)}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label>Condition</Label>
                            <Select value={condition.operator || 'equals'} onValueChange={(operator: SchemeModuleValidationOperator) => updateCondition(condition.id, { operator })}>
                              <SelectTrigger className="mt-1.5 bg-white"><SelectValue /></SelectTrigger>
                              <SelectContent>{operatorsForField(currentField).map((operator) => <SelectItem key={operator.value} value={operator.value}>{operator.label}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label>Expected value</Label>
                            <Input disabled={noValueOperator} value={condition.value || ''} onChange={(event) => updateCondition(condition.id, { value: event.target.value })} placeholder={noValueOperator ? 'Not needed' : 'e.g. APPROVED'} className="mt-1.5 bg-white disabled:bg-slate-100" />
                          </div>
                        </div>
                      ) : condition.kind === 'priorApproval' ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <Label>Earlier claim module</Label>
                            <Select value={condition.sourceModuleId || emptyValue} onValueChange={(sourceModuleId) => updateCondition(condition.id, { sourceModuleId: sourceModuleId === emptyValue ? undefined : sourceModuleId })}>
                              <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder="Choose a claim module" /></SelectTrigger>
                              <SelectContent>{modules.filter((module) => module.id !== editing.moduleId && module.flow.toLowerCase().includes('claim') && module.fields.some(isCgpanField)).map((module) => <SelectItem key={module.id} value={module.id}>{module.flow}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label>Current CGPAN field</Label>
                            <Select value={condition.currentMatchFieldKey || emptyValue} onValueChange={(currentMatchFieldKey) => updateCondition(condition.id, { currentMatchFieldKey: currentMatchFieldKey === emptyValue ? undefined : currentMatchFieldKey })}>
                              <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder="Choose CGPAN field" /></SelectTrigger>
                              <SelectContent>{(targetModule?.fields || []).filter(isCgpanField).map((field) => <SelectItem key={field.id} value={field.key}>{fieldLabel(field)}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                          <p className="text-xs leading-5 text-slate-500 sm:col-span-2">Only an NCGTC decision stored separately from the submitted claim can satisfy this condition.</p>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                              <Label>Earlier module</Label>
                              <Select value={condition.sourceModuleId || emptyValue} onValueChange={(sourceModuleId) => updateCondition(condition.id, { sourceModuleId: sourceModuleId === emptyValue ? undefined : sourceModuleId, sourceMatchFieldKey: undefined, sourceFieldKey: undefined })}>
                                <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder="Choose module" /></SelectTrigger>
                                <SelectContent>{modules.filter((module) => module.id !== editing.moduleId).map((module) => <SelectItem key={module.id} value={module.id}>{module.flow}</SelectItem>)}</SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>Current field to match</Label>
                              <Select value={condition.currentMatchFieldKey || emptyValue} onValueChange={(currentMatchFieldKey) => updateCondition(condition.id, { currentMatchFieldKey: currentMatchFieldKey === emptyValue ? undefined : currentMatchFieldKey })}>
                                <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder="e.g. CGPAN" /></SelectTrigger>
                                <SelectContent>{(targetModule?.fields || []).map((field) => <SelectItem key={field.id} value={field.key}>{fieldLabel(field)}</SelectItem>)}</SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>Earlier response field to match</Label>
                              <Select value={condition.sourceMatchFieldKey || emptyValue} onValueChange={(sourceMatchFieldKey) => updateCondition(condition.id, { sourceMatchFieldKey: sourceMatchFieldKey === emptyValue ? undefined : sourceMatchFieldKey })}>
                                <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder="e.g. CGPAN" /></SelectTrigger>
                                <SelectContent>{(sourceModule?.fields || []).map((field) => <SelectItem key={field.id} value={field.key}>{fieldLabel(field)}</SelectItem>)}</SelectContent>
                              </Select>
                            </div>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                              <Label>Also check this earlier field (optional)</Label>
                              <Select value={condition.sourceFieldKey || emptyValue} onValueChange={(sourceFieldKey) => updateCondition(condition.id, { sourceFieldKey: sourceFieldKey === emptyValue ? undefined : sourceFieldKey, sourceOperator: 'equals', sourceValue: '' })}>
                                <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder="Only require matching response" /></SelectTrigger>
                                <SelectContent><SelectItem value={emptyValue}>Only require matching response</SelectItem>{(sourceModule?.fields || []).map((field) => <SelectItem key={field.id} value={field.key}>{fieldLabel(field)}</SelectItem>)}</SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>Earlier field condition</Label>
                              <Select value={condition.sourceOperator || 'equals'} disabled={!condition.sourceFieldKey} onValueChange={(sourceOperator: SchemeModuleValidationOperator) => updateCondition(condition.id, { sourceOperator })}>
                                <SelectTrigger className="mt-1.5 bg-white"><SelectValue /></SelectTrigger>
                                <SelectContent>{operatorsForField(sourceConditionField).map((operator) => <SelectItem key={operator.value} value={operator.value}>{operator.label}</SelectItem>)}</SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>Expected earlier value</Label>
                              <Input disabled={!condition.sourceFieldKey || noSourceValueOperator} value={condition.sourceValue || ''} onChange={(event) => updateCondition(condition.id, { sourceValue: event.target.value })} placeholder={noSourceValueOperator ? 'Not needed' : 'e.g. APPROVED'} className="mt-1.5 bg-white disabled:bg-slate-100" />
                            </div>
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
              )}

              <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
                <div>
                  <h4 className="text-sm font-semibold text-amber-950">Test this draft rule</h4>
                  <p className="mt-1 text-xs leading-5 text-amber-900/80">
                    Enter example values used by this rule. The test reads current database records for cross-module checks, but does not submit or save this example or change the stored procedure.
                  </p>
                </div>
                <div className="space-y-3 rounded-md border border-amber-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">TEST DATA ONLY</Badge>
                    <span className="text-xs text-slate-600">Saved examples are separate from submissions and must use synthetic values only.</span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div>
                      <Label>Reuse a saved test case</Label>
                      <Select
                        value={selectedTestCaseId || emptyValue}
                        onValueChange={(id) => {
                          if (id === emptyValue) {
                            setSelectedTestCaseId('');
                            return;
                          }
                          const saved = savedTestCases.find((testCase) => testCase.id === id);
                          if (saved) selectSavedTestCase(saved);
                        }}
                      >
                        <SelectTrigger className="mt-1.5 bg-white"><SelectValue placeholder={isLoadingTestCases ? 'Loading saved cases…' : 'Choose a test case'} /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={emptyValue}>No saved case selected</SelectItem>
                          {savedTestCases.map((testCase) => <SelectItem key={testCase.id} value={testCase.id}>{testCase.name} · TEST DATA</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="module-validation-test-case-name">Test case name</Label>
                      <Input
                        id="module-validation-test-case-name"
                        maxLength={120}
                        value={testCaseName}
                        onChange={(event) => setTestCaseName(event.target.value)}
                        placeholder="e.g. Synthetic passing example"
                        className="mt-1.5 bg-white"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => saveCurrentTestCase(true)} disabled={!targetModule || isSavingTestCase || isLoadingTestCases}>
                      {isSavingTestCase ? 'Saving…' : 'Save as new test case'}
                    </Button>
                    {selectedTestCaseId && (
                      <>
                        <Button type="button" size="sm" variant="outline" onClick={() => saveCurrentTestCase()} disabled={isSavingTestCase || isLoadingTestCases}>Update selected case</Button>
                        <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={removeSelectedTestCase} disabled={isSavingTestCase}>Delete selected</Button>
                      </>
                    )}
                  </div>
                  <p className="text-xs leading-5 text-amber-900/80">
                    CGPAN fields may only use values such as <code>TEST-CGPAN-001</code>. Customer identifiers, contact details, and real CGPAN values are rejected.
                  </p>
                  {(testCaseError || (testCasesQuery.isError && testCasesQuery.error instanceof Error ? testCasesQuery.error.message : '')) && (
                    <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {testCaseError || (testCasesQuery.error instanceof Error ? testCasesQuery.error.message : 'Unable to load saved test cases.')}
                    </p>
                  )}
                </div>
                <details open className="rounded-md border border-amber-200/80 bg-white/80 p-3">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-800" data-testid="summary-module-validation-sample-values">
                    Sample values for {targetModule?.flow || 'selected module'} ({targetModule?.fields.length || 0} fields)
                  </summary>
                  <Input
                    value={sampleFieldSearch}
                    onChange={(event) => setSampleFieldSearch(event.target.value)}
                    placeholder="Find a field by name or key"
                    aria-label="Find a sample field"
                    data-testid="input-module-validation-test-search"
                    className="mt-3"
                  />
                  <div className="mt-3 grid max-h-64 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
                    {(targetModule?.fields || [])
                      .filter((field) => `${field.label} ${field.key}`.toLowerCase().includes(sampleFieldSearch.trim().toLowerCase()))
                      .map((field) => (
                        <div key={field.id} className="min-w-0">
                          <Label htmlFor={`test-value-${field.id}`} className="text-xs">{fieldLabel(field)}</Label>
                          {field.type === 'Boolean' ? (
                            <Select
                              value={sampleValues[field.key] ?? sampleNotProvided}
                              onValueChange={(value) => {
                                setSampleValues((previous) => {
                                  const next = { ...previous };
                                  if (value === sampleNotProvided) delete next[field.key];
                                  else if (value === sampleEmptyString) next[field.key] = '';
                                  else next[field.key] = value;
                                  return next;
                                });
                              }}
                            >
                              <SelectTrigger id={`test-value-${field.id}`} data-testid={`input-module-validation-sample-${field.id}`} className="mt-1.5 bg-white"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value={sampleNotProvided}>Not provided</SelectItem>
                                <SelectItem value={sampleEmptyString}>Empty string</SelectItem>
                                <SelectItem value="true">True</SelectItem>
                                <SelectItem value="false">False</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              id={`test-value-${field.id}`}
                              type={['Number', 'Decimal', 'Currency', 'Percentage'].includes(field.type) ? 'number' : field.type === 'Date' ? 'date' : field.type === 'DateTime' ? 'datetime-local' : 'text'}
                              step={['Decimal', 'Currency', 'Percentage'].includes(field.type) ? 'any' : undefined}
                              value={sampleValues[field.key] ?? ''}
                              onChange={(event) => setSampleValues((previous) => ({ ...previous, [field.key]: event.target.value }))}
                              placeholder="Not provided"
                              data-testid={`input-module-validation-sample-${field.id}`}
                              className="mt-1.5 bg-white"
                            />
                          )}
                        </div>
                      ))}
                  </div>
                  {!targetModule?.fields.length && <p className="mt-3 text-xs text-slate-500">Add fields to this module before testing its validation.</p>}
                </details>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="button" size="sm" variant="outline" onClick={runModuleRuleTest} disabled={!targetModule || moduleValidationTest.isPending} data-testid="button-test-module-validation">
                    {moduleValidationTest.isPending ? 'Testing…' : 'Run test'}
                  </Button>
                  <p className="text-xs text-slate-600">Only this draft rule is tested. A related prior response must already exist for cross-module rules to match.</p>
                </div>
                {moduleTestResult?.signature === currentTestSignature && (
                  <div
                    role="status"
                    data-testid="status-module-validation-test-result"
                    className={`rounded-md border p-3 text-sm ${moduleTestResult.result.outcome === 'pass' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : moduleTestResult.result.outcome === 'blocked' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-amber-200 bg-white text-amber-900'}`}
                  >
                    <strong>{moduleTestResult.result.outcome === 'pass' ? 'PASS' : moduleTestResult.result.outcome === 'blocked' ? 'BLOCK' : 'TEST ERROR'}</strong>
                    <span className="ml-2">{moduleTestResult.result.message}</span>
                    {moduleTestResult.result.outcome !== 'error' && moduleTestResult.result.warning && <p className="mt-2 text-xs">{moduleTestResult.result.warning}</p>}
                  </div>
                )}
              </div>

              <div>
                <Label htmlFor="module-validation-assumptions">AI assumptions</Label>
                <Textarea
                  id="module-validation-assumptions"
                  maxLength={4000}
                  value={(editing.assumptions || []).join('\n')}
                  onChange={(event) => setEditing({
                    ...editing,
                    assumptions: event.target.value.split('\n'),
                  })}
                  placeholder="One assumption per line"
                  className="mt-1.5 min-h-20"
                  data-testid="input-module-validation-assumptions"
                />
                <p className="mt-1 text-xs text-muted-foreground">Review and edit the assumptions used to draft this rule.</p>
              </div>
              <div>
                <Label htmlFor="module-validation-message">Block message</Label>
                <Textarea id="module-validation-message" maxLength={2000} value={editing.failureMessage} onChange={(event) => setEditing({ ...editing, failureMessage: event.target.value })} placeholder="This response does not meet the scheme requirement." className="mt-1.5 min-h-20" />
              </div>
              {formError && <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
            </div>
          )}
          <DialogFooter><Button type="button" variant="outline" onClick={() => { setEditing(null); setQueryPreview(null); }}>Cancel</Button><Button type="button" onClick={saveRule} disabled={isPreviewingQuery || moduleValidationTest.isPending}>Save rule</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
