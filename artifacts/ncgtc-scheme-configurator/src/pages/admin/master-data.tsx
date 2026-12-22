import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { AdminLayout } from '@/components/layouts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { resolveSharedMasters } from '@/data/shared-masters';
import { useStore } from '@/store';
import type { SchemeMasterDefinition, SchemeMasterValue } from '@/store/schema';
import { Database, Download, FileUp } from 'lucide-react';

const masterFileColumns = ['masterKey', 'masterLabel', 'code', 'label', 'active', 'parentCode', 'stateCode', 'districtCode', 'address'];

function normalizeHeader(value: unknown) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function rowValue(row: Record<string, unknown>, key: string) {
  const normalized = normalizeHeader(key);
  const found = Object.entries(row).find(([header]) => normalizeHeader(header) === normalized);
  return found?.[1];
}

function asString(value: unknown) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function masterToWorkbookRows(master: SchemeMasterDefinition) {
  return master.values.map((value) => ({
    masterKey: master.key,
    masterLabel: master.label,
    code: value.code,
    label: value.label,
    active: value.active,
    parentCode: value.parentCode || '',
    stateCode: value.stateCode || '',
    districtCode: value.districtCode || '',
    address: value.address || '',
  }));
}

function parseMasterWorkbook(data: ArrayBuffer, current: SchemeMasterDefinition, fileName: string): SchemeMasterDefinition {
  const workbook = XLSX.read(data, { type: 'array', raw: false });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) throw new Error('The workbook does not contain a sheet.');
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '', raw: false });
  if (!rows.length) throw new Error('The master file has no data rows.');

  const values: SchemeMasterValue[] = rows.map((row, index) => {
    const fileKey = asString(rowValue(row, 'masterKey'));
    if (fileKey && fileKey.toLowerCase() !== current.key.toLowerCase()) {
      throw new Error(`Row ${index + 2} belongs to master “${fileKey}”, not “${current.key}”.`);
    }
    const code = asString(rowValue(row, 'code'));
    const label = asString(rowValue(row, 'label'));
    if (!code || !label) throw new Error(`Row ${index + 2} must contain both code and label.`);
    const activeText = asString(rowValue(row, 'active')).toLowerCase();
    const parentCode = asString(rowValue(row, 'parentCode'));
    const stateCode = asString(rowValue(row, 'stateCode')) || (current.key === 'district' ? parentCode : '');
    const districtCode = asString(rowValue(row, 'districtCode'));
    const address = asString(rowValue(row, 'address'));
    return {
      code,
      label,
      active: !['false', '0', 'no', 'inactive'].includes(activeText),
      ...(parentCode ? { parentCode } : {}),
      ...(stateCode ? { stateCode } : {}),
      ...(districtCode ? { districtCode } : {}),
      ...(address ? { address } : {}),
    };
  });
  const uniqueCodes = new Set(values.map((value) => `${value.parentCode || ''}::${value.code.toLowerCase()}`));
  if (uniqueCodes.size !== values.length) throw new Error('The file contains duplicate codes under the same parent.');
  if (current.key === 'ifsc') {
    const invalid = values.find((value) => !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(value.code));
    if (invalid) throw new Error(`IFSC code “${invalid.code}” must be 11 characters with 0 in position five.`);
  }
  return {
    ...current,
    source: `Uploaded from ${fileName}`,
    versionDate: new Date().toISOString().slice(0, 10),
    values,
  };
}

export default function MasterDataPage() {
  const { codeMasters, sharedMasters, setSharedMasters } = useStore();
  const { toast } = useToast();
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const masters = useMemo(() => resolveSharedMasters(codeMasters, sharedMasters), [codeMasters, sharedMasters]);

  function downloadMaster(master: SchemeMasterDefinition) {
    const sheet = XLSX.utils.json_to_sheet(masterToWorkbookRows(master), { header: masterFileColumns });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'MasterData');
    XLSX.writeFile(workbook, `${master.key}-master.xlsx`);
  }

  async function uploadMaster(master: SchemeMasterDefinition, file?: File) {
    if (!file) return;
    setUploadingKey(master.key);
    try {
      const updated = parseMasterWorkbook(await file.arrayBuffer(), master, file.name);
      setSharedMasters((current) => [...current.filter((item) => item.key !== master.key), updated]);
      toast({ title: `${master.label} master updated`, description: `${updated.values.length} values loaded from ${file.name}.` });
    } catch (error) {
      toast({ title: 'Master file could not be imported', description: error instanceof Error ? error.message : 'Use the downloaded workbook format.', variant: 'destructive' });
    } finally {
      setUploadingKey(null);
    }
  }

  return (
    <AdminLayout>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Shared reference data</p>
            <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold text-slate-950"><Database className="h-6 w-6 text-primary" />Master data</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">These lists are shared across scheme forms. Download a workbook, add or update rows, then upload it to replace that master list. State, district, gender, religion, and caste begin with the official education code workbook.</p>
          </div>
          <Badge variant="outline">{masters.length} master lists</Badge>
        </header>

        <div className="grid gap-4 lg:grid-cols-2">
          {masters.map((master) => (
            <Card key={master.key} className="overflow-hidden">
              <CardHeader className="border-b bg-slate-50/70">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">{master.label}</CardTitle>
                    <p className="mt-1 text-xs text-slate-500"><code>{master.key}</code> · {master.values.filter((value) => value.active).length} active of {master.values.length}</p>
                  </div>
                  <Badge variant="outline">{master.versionDate || 'No version date'}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 p-5">
                <p className="text-sm leading-5 text-slate-600">{master.description}</p>
                <p className="text-xs text-slate-500">Source: {master.source || 'Not specified'}</p>
                {master.key === 'ifsc' && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">The bundled IFSC row is inactive sample data, not a real bank branch. Upload an approved branch list before accepting IFSC selections. Set parentCode to the MLI bank code and stateCode/districtCode to match the form address; include the branch address in address.</p>}
                <div className="flex flex-wrap gap-2 border-t pt-4">
                  <Button type="button" size="sm" variant="outline" className="gap-2" onClick={() => downloadMaster(master)}><Download className="h-4 w-4" />Download workbook</Button>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">
                    <FileUp className="h-4 w-4" />{uploadingKey === master.key ? 'Importing…' : 'Upload updated workbook'}
                    <input type="file" accept=".xlsx,.xls,.csv" disabled={uploadingKey === master.key} className="sr-only" onChange={(event) => { void uploadMaster(master, event.target.files?.[0]); event.currentTarget.value = ''; }} />
                  </label>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </AdminLayout>
  );
}
