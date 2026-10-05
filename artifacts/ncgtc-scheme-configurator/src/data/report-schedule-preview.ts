import type { ReportSchedule } from '@/store/schema';

export interface LocalReportSnapshot {
  schemeName?: string;
  generatedAt: string;
  disbursements: Array<Record<string, unknown>>;
  npaRecords: Array<Record<string, unknown>>;
  claims: Array<Record<string, unknown>>;
  recoveries: Array<Record<string, unknown>>;
  submissions: Array<Record<string, unknown>>;
}

function escapeHtml(value: unknown): string {
  const text = value === null || value === undefined
    ? ''
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

function renderTable(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '<p class="empty">No records in this section.</p>';
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return `<div class="table-wrap"><table><thead><tr>${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${columns.map((column) => `<td>${escapeHtml(row[column])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

export function downloadReportSchedulePreview(schedule: ReportSchedule, snapshot: LocalReportSnapshot) {
  const allSections: Record<string, [string, Array<Record<string, unknown>>]> = {
    disbursements: ['Disbursements', snapshot.disbursements],
    npaRecords: ['NPA records', snapshot.npaRecords],
    claims: ['Claims', snapshot.claims],
    recoveries: ['Recoveries', snapshot.recoveries],
    submissions: ['Submissions', snapshot.submissions],
  };
  const reportSections: Record<string, string[]> = {
    'scheme-performance': ['disbursements', 'npaRecords', 'claims', 'recoveries'],
    'monthly-outstanding': ['disbursements', 'npaRecords', 'recoveries'],
    'el-new-cg': ['submissions'],
    'el-disbursement': ['disbursements'],
    'el-claims-recovery': ['claims', 'recoveries'],
    'skill-loan-portfolio': ['submissions', 'disbursements'],
    'skill-disbursement': ['disbursements'],
    'skill-claims': ['claims'],
    'mfi-borrower-upload': ['submissions'],
    'mfi-claims-recovery': ['claims', 'recoveries'],
    'mfi-portfolio': ['submissions', 'disbursements', 'recoveries'],
    'disbursement-summary': ['disbursements'],
    'claims-status': ['claims'],
    'recovery-refund': ['recoveries'],
  };
  const selectedSections = reportSections[schedule.reportKey] ?? Object.keys(allSections);
  const sections = selectedSections.map((key) => allSections[key]).filter(Boolean);
  const generatedAt = new Date(snapshot.generatedAt).toLocaleString();
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(schedule.reportName)} preview</title>
<style>
  body{font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#172033;margin:0;padding:32px;background:#f5f7fa}
  main{max-width:1200px;margin:auto;background:white;padding:32px;border:1px solid #dce3eb;border-radius:12px}
  h1{font-size:24px;margin:0 0 6px}h2{font-size:17px;margin:30px 0 10px}
  .muted{color:#667085}.notice{padding:12px 14px;background:#fff8e8;border:1px solid #f1d8a5;border-radius:8px;color:#704c00;margin:18px 0}
  .meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-top:22px}
  .meta div{padding:12px;border:1px solid #e3e8ef;border-radius:8px}.label{font-size:11px;color:#667085;text-transform:uppercase;letter-spacing:.06em}
  .value{margin-top:4px;font-weight:600;overflow-wrap:anywhere}
  .table-wrap{overflow:auto;border:1px solid #e3e8ef;border-radius:8px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{text-align:left;padding:9px 11px;border-bottom:1px solid #e8edf2;vertical-align:top}
  th{background:#f4f7fa;white-space:nowrap}tr:last-child td{border-bottom:0}.empty{color:#667085;font-style:italic}
  @media print{body{padding:0;background:#fff}main{border:0;padding:0}.table-wrap{overflow:visible}}
</style></head><body><main>
  <p class="muted">NCGTC · Local report preview</p>
  <h1>${escapeHtml(schedule.reportName)}</h1>
  <p class="muted">${escapeHtml(snapshot.schemeName || schedule.schemeCode)} · ${escapeHtml(schedule.schemeCode)}</p>
  <div class="notice">This preview was generated from data stored in this browser. It was not emailed to the listed recipients.</div>
  <div class="meta">
    <div><div class="label">Schedule</div><div class="value">${escapeHtml(schedule.name)}</div></div>
    <div><div class="label">Generated</div><div class="value">${escapeHtml(generatedAt)}</div></div>
    <div><div class="label">Intended recipients</div><div class="value">${escapeHtml(schedule.recipientEmails.join(', '))}</div></div>
    <div><div class="label">Repeat plan</div><div class="value">${escapeHtml(schedule.frequency)} at ${escapeHtml(schedule.time)} (${escapeHtml(schedule.timezone)})</div></div>
  </div>
  ${sections.map(([title, rows]) => `<section><h2>${escapeHtml(title)} <span class="muted">(${rows.length})</span></h2>${renderTable(rows)}</section>`).join('')}
</main></body></html>`;
  const safeName = `${schedule.name}-${schedule.schemeCode}-preview`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const objectUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${safeName || 'report'}-${new Date().toISOString().slice(0, 10)}.html`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
