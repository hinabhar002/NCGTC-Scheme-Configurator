import { FormEvent, useMemo, useState } from 'react';
import { ClipboardPenLine, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useStore } from '@/store';
import {
  Scheme,
  SchemeFieldDefinition,
  SchemeInputChannel,
  SchemeInputChannelType,
  SchemeSubmission,
} from '@/store/schema';
import {
  channelIsEnabled,
  downloadSchemeTemplate,
  parseSchemeWorkbook,
  submissionId,
  validateSchemeRecord,
  SchemeValidationIssue,
} from '@/lib/scheme-validation';
import { getMliSession } from '@/lib/mli-auth';
import { saveSchemeSubmission, saveSchemeSubmissions } from '@/data/api-collection';

interface UploadReviewRow {
  rowNumber: number;
  values: Record<string, unknown>;
  issues: SchemeValidationIssue[];
}

function fieldInputType(field: SchemeFieldDefinition) {
  if (field.type === 'Number' || field.type === 'Decimal' || field.type === 'Currency' || field.type === 'Percentage') return 'number';
  if (field.type === 'Date') return 'date';
  if (field.type === 'DateTime') return 'datetime-local';
  if (field.type === 'Email') return 'email';
  if (field.type === 'Phone') return 'tel';
  if (field.type === 'File') return 'file';
  return 'text';
}

function valuesForField(scheme: Scheme, field: SchemeFieldDefinition) {
  if (field.type !== 'List' || !field.masterKey) return [];
  return scheme.masters?.find((master) => master.key === field.masterKey)?.values.filter((value) => value.active) || [];
}

function fieldsForModule(scheme: Scheme, moduleId?: string) {
  const fields = scheme.fields || [];
  if (!moduleId || !fields.length) return fields;
  const moduleTerms = moduleId.includes('disbursement')
    ? ['disbursement', 'repayment', 'reconciliation']
    : ['new cg', 'application', 'guarantee', 'intake'];
  const matchingFields = fields.filter((field) => {
    const flow = field.flow.trim().toLowerCase();
    return moduleTerms.some((term) => flow.includes(term));
  });
  return matchingFields.length ? matchingFields : fields;
}

function FieldEditor({
  scheme,
  field,
  value,
  issue,
  onChange,
}: {
  scheme: Scheme;
  field: SchemeFieldDefinition;
  value: unknown;
  issue?: string;
  onChange: (value: unknown) => void;
}) {
  const commonClass = `mt-1.5 bg-white ${issue ? 'border-rose-400 focus-visible:ring-rose-200' : ''}`;
  const stringValue = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const options = valuesForField(scheme, field);

  return (
    <div>
      <label htmlFor={`scheme-field-${field.id}`} className="text-sm font-medium text-slate-800">
        {field.label}
        {field.requirement === 'Mandatory' && <span className="ml-1 text-rose-600">*</span>}
        {field.requirement === 'Conditional' && <span className="ml-1 text-amber-600">*</span>}
      </label>
      {field.description && <p className="mt-1 text-xs leading-5 text-slate-500">{field.description}</p>}
      {field.requirement === 'Conditional' && <p className="mt-1 text-[11px] text-amber-700">Required when its condition matches.</p>}
      {field.type === 'Long Text' ? (
        <Textarea id={`scheme-field-${field.id}`} value={stringValue} onChange={(event) => onChange(event.target.value)} className={commonClass} />
      ) : field.type === 'List' && options.length > 0 ? (
        <select id={`scheme-field-${field.id}`} value={stringValue} onChange={(event) => onChange(event.target.value)} className={`h-10 w-full rounded-md border px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20 ${issue ? 'border-rose-400' : 'border-input'} mt-1.5 bg-white`}>
          <option value="">Select an option</option>
          {options.map((option) => <option key={option.code} value={option.code}>{option.code} · {option.label}</option>)}
        </select>
      ) : field.type === 'Boolean' ? (
        <select id={`scheme-field-${field.id}`} value={value === true ? 'true' : value === false ? 'false' : ''} onChange={(event) => onChange(event.target.value === '' ? '' : event.target.value === 'true')} className={`h-10 w-full rounded-md border px-3 text-sm outline-none focus:ring-2 focus:ring-primary/20 ${issue ? 'border-rose-400' : 'border-input'} mt-1.5 bg-white`}>
          <option value="">Select yes or no</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      ) : field.type === 'File' ? (
        <Input id={`scheme-field-${field.id}`} type="file" onChange={(event) => onChange(event.target.files?.[0] || '')} className={commonClass} />
      ) : (
        <Input id={`scheme-field-${field.id}`} type={fieldInputType(field)} value={stringValue} onChange={(event) => onChange(event.target.value)} step={field.type === 'Percentage' || field.type === 'Decimal' || field.type === 'Currency' ? 'any' : undefined} className={commonClass} />
      )}
      {field.validation && <p className="mt-1 text-[11px] text-slate-400">{field.validation}</p>}
      {issue && <p className="mt-1 text-xs font-medium text-rose-600">{issue}</p>}
    </div>
  );
}

function SubmissionDialog({ scheme, channel, moduleId, open, onOpenChange }: { scheme: Scheme; channel: SchemeInputChannel; moduleId?: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { addSubmission, addSubmissions } = useStore();
  const { toast } = useToast();
  const fields = scheme.fields || [];
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [formIssues, setFormIssues] = useState<SchemeValidationIssue[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [uploadReview, setUploadReview] = useState<UploadReviewRow[]>([]);
  const [isReading, setIsReading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const issueByField = useMemo(() => new Map(formIssues.filter((issue) => issue.fieldKey).map((issue) => [issue.fieldKey, issue.message])), [formIssues]);
  const invalidUploadRows = uploadReview.filter((row) => row.issues.length > 0);

  function closeDialog(nextOpen: boolean) {
    if (!nextOpen) {
      setValues({});
      setFormIssues([]);
      setSelectedFile(null);
      setUploadErrors([]);
      setUploadReview([]);
    }
    onOpenChange(nextOpen);
  }

  async function submitForm(event: FormEvent) {
    event.preventDefault();
    if (!channelIsEnabled(scheme, 'form')) {
      toast({ title: 'Form entry is disabled', description: 'This scheme no longer accepts form submissions.', variant: 'destructive' });
      closeDialog(false);
      return;
    }
    const result = validateSchemeRecord(scheme, values);
    setFormIssues(result.issues);
    if (result.issues.length > 0 && channel.validationMode === 'strict') return;

    const submission = {
      id: submissionId(),
      schemeCode: scheme.code,
      moduleId: moduleId || 'scheme-record',
      mliId: getMliSession()?.mliId,
      channelType: 'form',
      values: result.values,
      validationMessages: result.issues.map((issue) => issue.message),
      status: result.issues.length ? 'needs_review' : 'submitted',
      submittedAt: new Date().toISOString(),
    } satisfies SchemeSubmission;
    setIsSaving(true);
    let savedCgpan: string | undefined;
    try {
      const saved = await saveSchemeSubmission(submission);
      addSubmission({ ...submission, cgpan: saved.cgpan || undefined });
      savedCgpan = saved.cgpan || undefined;
    } catch (error) {
      toast({ title: 'Entry was not saved', description: error instanceof Error ? error.message : 'The database could not save this record.', variant: 'destructive' });
      setIsSaving(false);
      return;
    }
    setIsSaving(false);
    toast({
      title: result.issues.length ? 'Entry submitted for review' : 'Entry submitted',
      description: savedCgpan
        ? `The record was saved with CGPAN ${savedCgpan}.`
        : result.issues.length ? 'The configured warn policy saved this record with validation messages.' : 'The record passed this scheme’s validation rules.',
    });
    closeDialog(false);
  }

  async function prepareUpload() {
    if (!selectedFile) {
      setUploadErrors(['Choose an Excel workbook first.']);
      return;
    }
    if (!channelIsEnabled(scheme, 'bulkExcel')) {
      toast({ title: 'Bulk upload is disabled', description: 'This scheme no longer accepts Excel submissions.', variant: 'destructive' });
      closeDialog(false);
      return;
    }
    setIsReading(true);
    setUploadErrors([]);
    setUploadReview([]);
    const parsed = await parseSchemeWorkbook(selectedFile, scheme, channel);
    const review = parsed.rows.map((row) => {
      const result = validateSchemeRecord(scheme, row.values);
      return { ...row, values: result.values, issues: result.issues };
    });
    setUploadErrors(parsed.errors);
    setUploadReview(review);
    setIsReading(false);
  }

  async function submitUpload() {
    if (!channelIsEnabled(scheme, 'bulkExcel')) {
      toast({ title: 'Bulk upload is disabled', description: 'This scheme no longer accepts Excel submissions.', variant: 'destructive' });
      closeDialog(false);
      return;
    }
    if (!uploadReview.length || uploadErrors.length || (channel.validationMode === 'strict' && invalidUploadRows.length > 0)) return;
    const now = new Date().toISOString();
    const nextSubmissions = uploadReview.map((row) => ({
      id: submissionId(),
      schemeCode: scheme.code,
      moduleId: moduleId || 'scheme-record',
      mliId: getMliSession()?.mliId,
      channelType: 'bulkExcel',
      sourceName: selectedFile?.name,
      rowNumber: row.rowNumber,
      values: row.values,
      validationMessages: row.issues.map((issue) => issue.message),
      status: row.issues.length ? 'needs_review' : 'submitted',
      submittedAt: now,
    })) satisfies SchemeSubmission[];
    setIsSaving(true);
    let cgpanCount = 0;
    try {
      const saved = await saveSchemeSubmissions(nextSubmissions);
      addSubmissions(saved.map((record, index) => ({ ...nextSubmissions[index], cgpan: record.cgpan || undefined })));
      cgpanCount = saved.filter((record) => Boolean(record.cgpan)).length;
    } catch (error) {
      toast({ title: 'Upload was not saved', description: error instanceof Error ? error.message : 'The database could not save this upload.', variant: 'destructive' });
      setIsSaving(false);
      return;
    }
    setIsSaving(false);
    toast({
      title: `${uploadReview.length} row${uploadReview.length === 1 ? '' : 's'} submitted`,
      description: cgpanCount
        ? `${cgpanCount} New CG response${cgpanCount === 1 ? '' : 's'} received unique CGPANs. ${invalidUploadRows.length ? `${invalidUploadRows.length} row${invalidUploadRows.length === 1 ? '' : 's'} require review under the warn policy.` : ''}`
        : invalidUploadRows.length ? `${invalidUploadRows.length} row${invalidUploadRows.length === 1 ? '' : 's'} require review under the warn policy.` : 'All rows passed this scheme’s validation rules.',
    });
    closeDialog(false);
  }

  return (
    open ? (
      <section data-testid="submission-workspace" className="mt-4 rounded-xl border border-slate-300 bg-white shadow-sm">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50/80 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">{channel.type === 'form' ? 'New scheme record' : 'Upload scheme records'}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-500">{channel.notes || (channel.type === 'form' ? 'Complete the configured fields to submit one record.' : 'Upload the configured workbook to validate multiple records.')}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" className="flex-none gap-1.5 text-slate-500" onClick={() => closeDialog(false)} disabled={isSaving}>
            <X className="h-4 w-4" />Close
          </Button>
        </div>
        <div className="p-5">

        {channel.type === 'form' ? (
          fields.length ? (
            <form data-testid="submission-form" onSubmit={submitForm} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                Validation mode: <strong className="text-slate-900">{channel.validationMode === 'strict' ? 'Strict — invalid entries are blocked' : 'Warn — entries with issues are saved for review'}</strong>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {fields.map((field) => <FieldEditor key={field.id} scheme={scheme} field={field} value={values[field.key]} issue={issueByField.get(field.key)} onChange={(value) => setValues((previous) => ({ ...previous, [field.key]: value }))} />)}
              </div>
              {formIssues.length > 0 && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{channel.validationMode === 'strict' ? 'Resolve these validation items before submitting.' : 'Review these validation items. The warn policy will keep the record marked for review.'}<ul className="mt-2 list-disc space-y-1 pl-5">{formIssues.map((issue, index) => <li key={`${issue.fieldKey}-${index}`}>{issue.message}</li>)}</ul></div>}
              <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end"><Button type="button" variant="outline" onClick={() => closeDialog(false)} disabled={isSaving}>Cancel</Button><Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : formIssues.length && channel.validationMode === 'warn' ? 'Submit with warnings' : 'Submit record'}</Button></div>
            </form>
          ) : (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-slate-500">This scheme has no custom fields configured yet.</div>
          )
        ) : (
          <div className="space-y-4 py-2">
            <div className="flex flex-col gap-3 rounded-lg border border-emerald-100 bg-emerald-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="text-sm font-semibold text-slate-900">Use the configured workbook</p><p className="mt-1 text-xs text-slate-600">{channel.templateFileName || `${scheme.code}_upload.xlsx`} · {channel.sheetName || 'Sheet1'} · header row {channel.headerRow || 1} · up to {channel.maxRows || 5000} rows</p></div>
               <Button type="button" variant="outline" size="sm" className="gap-2 bg-white" onClick={() => downloadSchemeTemplate(scheme, channel)} disabled={!fields.length}><Download className="h-4 w-4" />Download template</Button>
            </div>
            <div className="rounded-lg border border-slate-200 p-4">
              <label htmlFor="scheme-excel-upload" className="text-sm font-semibold text-slate-900">Excel workbook</label>
              <Input id="scheme-excel-upload" type="file" accept=".xlsx,.xls" className="mt-2 bg-white" onChange={(event) => { setSelectedFile(event.target.files?.[0] || null); setUploadErrors([]); setUploadReview([]); }} />
              {selectedFile && <p className="mt-2 text-xs text-slate-500">{selectedFile.name}</p>}
              <Button type="button" variant="outline" className="mt-3 gap-2" onClick={prepareUpload} disabled={!selectedFile || isReading}><Upload className="h-4 w-4" />{isReading ? 'Reading workbook…' : 'Validate workbook'}</Button>
            </div>
            {uploadErrors.length > 0 && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><p className="font-semibold">Upload cannot be submitted</p><ul className="mt-2 list-disc space-y-1 pl-5">{uploadErrors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
            {uploadReview.length > 0 && (
              <div className="rounded-lg border border-slate-200 p-4">
                <div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold text-slate-900">{uploadReview.length} row{uploadReview.length === 1 ? '' : 's'} ready for review</p><span className={`text-xs font-semibold ${invalidUploadRows.length ? 'text-amber-700' : 'text-emerald-700'}`}>{invalidUploadRows.length ? `${invalidUploadRows.length} with warnings` : 'All rows valid'}</span></div>
                <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">{uploadReview.map((row) => <div key={row.rowNumber} className="flex items-start justify-between gap-3 rounded-md bg-slate-50 px-3 py-2 text-xs"><span>Row {row.rowNumber}</span><span className={row.issues.length ? 'text-amber-700' : 'text-emerald-700'}>{row.issues.length ? row.issues.map((issue) => issue.message).join(' ') : 'Ready to submit'}</span></div>)}</div>
                {channel.validationMode === 'strict' && invalidUploadRows.length > 0 && <p className="mt-3 text-xs font-medium text-rose-700">Strict mode blocks this upload until every row passes.</p>}
              </div>
            )}
              <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end"><Button type="button" variant="outline" onClick={() => closeDialog(false)} disabled={isSaving}>Cancel</Button><Button type="button" onClick={submitUpload} disabled={isSaving || !uploadReview.length || uploadErrors.length > 0 || (channel.validationMode === 'strict' && invalidUploadRows.length > 0)}>{isSaving ? 'Saving…' : 'Submit upload'}</Button></div>
          </div>
        )}
        </div>
      </section>
    ) : null
  );
}

export function SchemeSubmissionPanel({ scheme, moduleId, autoOpen = false }: { scheme: Scheme; moduleId?: string; autoOpen?: boolean }) {
  const scopedScheme = moduleId ? { ...scheme, fields: fieldsForModule(scheme, moduleId) } : scheme;
  const channels = (scopedScheme.inputChannels || []).filter((channel) => channel.enabled);
  const [openType, setOpenType] = useState<SchemeInputChannelType | null>(() => autoOpen ? channels.find((channel) => channel.type === 'form')?.type ?? channels[0]?.type ?? null : null);
  const activeChannel = openType ? channels.find((channel) => channel.type === openType) : undefined;

  return (
    <>
      <div className="space-y-3">
        {channels.map((channel) => (
          <div key={channel.id} className="rounded-lg border bg-white p-3">
            <div className="flex items-start gap-3">
              {channel.type === 'form' ? <ClipboardPenLine className="mt-0.5 h-4 w-4 flex-none text-primary" /> : <FileSpreadsheet className="mt-0.5 h-4 w-4 flex-none text-emerald-600" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{channel.label}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{channel.notes}</p>
                {channel.workflows && <p className="mt-2 text-[11px] font-medium text-primary">Workflows: {channel.workflows}</p>}
                 {channel.type === 'bulkExcel' && <p className="mt-1 text-[11px] text-muted-foreground">{channel.templateFileName || 'Excel template'} · {channel.sheetName || 'Sheet1'} · up to {channel.maxRows || 5000} rows</p>}
                 {moduleId && <p className="mt-1 text-[11px] font-medium text-primary">Module-specific fields and validation</p>}
              </div>
            </div>
            <Button type="button" size="sm" variant="outline" className="mt-3 w-full gap-2" onClick={() => setOpenType(channel.type)}>{channel.type === 'form' ? <ClipboardPenLine className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}{channel.type === 'form' ? 'Open entry form' : 'Upload Excel file'}</Button>
          </div>
        ))}
        {!channels.length && <p className="text-sm text-muted-foreground">Submission options are being configured.</p>}
      </div>
       {activeChannel && <SubmissionDialog scheme={scopedScheme} channel={activeChannel} moduleId={moduleId} open={Boolean(openType)} onOpenChange={(open) => setOpenType(open ? activeChannel.type : null)} />}
    </>
  );
}