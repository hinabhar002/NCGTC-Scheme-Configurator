import * as XLSX from 'xlsx';
import { ELCodeMasterCatalog, ELCodeValue } from '@/store/schema';

export const EL_CODE_MASTER_SOURCE = {
  versionDate: '12-May-2026',
  sourceFile: 'SURGE - Code MastersEducation.xls',
  sourceUrl: 'https://surge.ncgtc.in/Downloads/SURGE%20-%20Code%20MastersEducation.xls?version=1',
} as const;

export const emptyELCodeMasters: ELCodeMasterCatalog = {
  ...EL_CODE_MASTER_SOURCE,
  states: [],
  districts: [],
  gender: [],
  religion: [],
  casteCategory: [],
  course: [],
  courseType: [],
  courseCategory: [],
  relationship: [],
  occupation: [],
  yesNo: [
    { code: 'Y', label: 'Yes' },
    { code: 'N', label: 'No' },
  ],
  npa: [
    { code: 'Y', label: 'NPA marked' },
    { code: 'N', label: 'Not NPA' },
  ],
  closure: [
    { code: 'Y', label: 'Loan closed' },
    { code: 'N', label: 'Loan open' },
  ],
};

type WorkbookRow = Array<string | number | null | undefined>;

function text(value: WorkbookRow[number]) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function unique(values: ELCodeValue[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = `${value.code}|${value.stateCode || ''}`;
    if (!value.code || !value.label || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function findHeader(rows: WorkbookRow[], codeColumn: number, labelColumn: number, codeHeader: string, labelHeader: string) {
  return rows.findIndex((row) => text(row[codeColumn]) === codeHeader && text(row[labelColumn]) === labelHeader);
}

function extractPairs(rows: WorkbookRow[], codeColumn: number, labelColumn: number, codeHeader: string, labelHeader: string) {
  const start = findHeader(rows, codeColumn, labelColumn, codeHeader, labelHeader);
  if (start < 0) return [];

  const values: ELCodeValue[] = [];
  for (let index = start + 1; index < rows.length; index += 1) {
    const code = text(rows[index][codeColumn]);
    const label = text(rows[index][labelColumn]);
    if (code && /code$/i.test(code)) break;
    if (code && label && !/^note:/i.test(code)) values.push({ code, label });
  }
  return unique(values);
}

function parseRows(rows: WorkbookRow[]): ELCodeMasterCatalog {
  const states = unique(rows.slice(1).flatMap((row) => {
    const code = text(row[0]);
    const label = text(row[1]);
    return /^\d{2}$/.test(code) && label ? [{ code, label }] : [];
  }));
  const districts = unique(rows.slice(1).flatMap((row) => {
    const stateCode = text(row[0]);
    const code = text(row[2]);
    const label = text(row[3]);
    return /^\d{2}$/.test(stateCode) && /^\d+$/.test(code) && label ? [{ code, label, stateCode }] : [];
  }));

  return {
    ...EL_CODE_MASTER_SOURCE,
    states,
    districts,
    religion: extractPairs(rows, 5, 6, 'Religion Code', 'Religion'),
    relationship: extractPairs(rows, 5, 6, 'Relationship Code', 'Values'),
    course: extractPairs(rows, 8, 9, 'Course Name Code', 'Name of Course'),
    courseType: extractPairs(rows, 8, 9, 'Course Type Code', 'Type of Course'),
    courseCategory: extractPairs(rows, 8, 9, 'Course Category Code', 'Category of Course'),
    casteCategory: extractPairs(rows, 8, 9, 'Caste Category Code', 'Caste Category'),
    gender: extractPairs(rows, 8, 9, 'Gender Code', 'Gender'),
    occupation: extractPairs(rows, 11, 12, 'Occupation Code', 'Values'),
    yesNo: emptyELCodeMasters.yesNo,
    npa: emptyELCodeMasters.npa,
    closure: emptyELCodeMasters.closure,
  };
}

export function parseELCodeMasterWorkbook(data: ArrayBuffer) {
  const workbook = XLSX.read(data, { type: 'array', raw: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<WorkbookRow>(sheet, { header: 1, defval: null, raw: false });
  return parseRows(rows);
}