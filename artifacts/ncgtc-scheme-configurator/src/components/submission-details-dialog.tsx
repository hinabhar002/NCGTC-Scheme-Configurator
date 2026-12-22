import { useMemo } from 'react';
import type { Scheme, SchemeSubmission } from '@/store/schema';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

export function SubmissionDetailsDialog({
  submission,
  scheme,
  mliName,
  onOpenChange,
}: {
  submission: SchemeSubmission | null;
  scheme?: Scheme;
  mliName?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const fields = useMemo(() => {
    const labels = new Map((scheme?.fields || []).map((field) => [field.key, field.label]));
    return Object.entries(submission?.values || {}).map(([key, value]) => ({
      key,
      label: labels.get(key) || key,
      value: displayValue(value),
    }));
  }, [scheme?.fields, submission?.values]);

  return (
    <Dialog open={Boolean(submission)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        {submission && (
          <>
            <DialogHeader>
              <DialogTitle>Submitted response details</DialogTitle>
              <DialogDescription>Review the saved response values and submission metadata.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <p><span className="text-slate-500">Scheme</span><strong className="mt-1 block text-slate-900">{submission.schemeCode} · {scheme?.name || 'Scheme'}</strong></p>
              <p><span className="text-slate-500">Module</span><strong className="mt-1 block break-all text-slate-900">{submission.moduleId}</strong></p>
              <p><span className="text-slate-500">CGPAN</span><strong className="mt-1 block text-slate-900">{submission.cgpan || 'Not assigned'}</strong></p>
              <p><span className="text-slate-500">MLI</span><strong className="mt-1 block text-slate-900">{mliName || submission.mliId || 'NCGTC entry'}</strong></p>
              <p><span className="text-slate-500">Channel</span><strong className="mt-1 block capitalize text-slate-900">{submission.channelType === 'bulkExcel' ? 'Bulk Excel' : 'Form entry'}</strong></p>
              <p><span className="text-slate-500">Submitted</span><strong className="mt-1 block text-slate-900">{new Date(submission.submittedAt).toLocaleString('en-IN')}</strong></p>
              <p><span className="text-slate-500">Status</span><strong className="mt-1 block capitalize text-slate-900">{submission.status.replaceAll('_', ' ')}</strong></p>
              {submission.sourceName && <p><span className="text-slate-500">Source</span><strong className="mt-1 block text-slate-900">{submission.sourceName}{submission.rowNumber ? ` · row ${submission.rowNumber}` : ''}</strong></p>}
            </div>
            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Response fields</h3>
              {fields.length ? (
                <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {fields.map((field) => (
                    <div key={field.key} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(150px,0.7fr)_1.3fr] sm:gap-4">
                      <dt className="text-xs font-semibold text-slate-500">{field.label}</dt>
                      <dd className="break-words text-sm text-slate-900">{field.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="rounded-lg border border-dashed border-slate-300 p-5 text-sm text-slate-500">This response has no field values.</p>}
            </section>
            {submission.validationMessages.length > 0 && (
              <section className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <h3 className="text-sm font-semibold text-amber-900">Validation messages</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
                  {submission.validationMessages.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}
                </ul>
              </section>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
