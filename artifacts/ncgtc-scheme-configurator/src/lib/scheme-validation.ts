import * as XLSX from 'xlsx';
import {
  Scheme,
  SchemeFieldDefinition,
  SchemeInputChannel,
  SchemeInputChannelType,
} from '@/store/schema';
import { validatePlainRules } from './plain-validation';

export interface SchemeValidationIssue {
  fieldKey?: string;
  message: string;
}

export interface SchemeValidationResult {
  values: Record<string, unknown>;
  issues: SchemeValidationIssue[];
}

export interface SchemeUploadResult {
  rows: Array<{ values: Record<string, unknown>; rowNumber: number }>;
  errors: string[];
}

function datePlusMonths(value: unknown, monthsValue: unknown) {
  const dateText = asText(value);
  const months = parseNumber(monthsValue);
  if (!dateText || months === null || !Number.isInteger(months) || months < 0) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, 1));
  const check = new Date(Date.UTC(year, month, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day) return '';
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

function calculationValue(field: SchemeFieldDefinition, values: Record<string, unknown>) {
  const calculation = field.rules?.calculation;
  if (!calculation) return undefined;
  if (calculation.type === 'dateAfterMonths') {
    if (isBlank(values[calculation.dateField || '']) || isBlank(values[calculation.monthsField || ''])) return undefined;
    return datePlusMonths(values[calculation.dateField || ''], values[calculation.monthsField || '']);
  }
  if (calculation.type === 'amountDifference') {
    const minuend = parseNumber(values[calculation.minuendField || '']);
    const subtrahend = parseNumber(values[calculation.subtrahendField || '']);
    if (minuend === null || subtrahend === null) return undefined;
    return Number((minuend - subtrahend).toFixed(2));
  }
  return undefined;
}

export function applyCalculatedFieldValues(scheme: Scheme, input: Record<string, unknown>) {
  const values = { ...input };
  (scheme.fields || []).forEach((field) => {
    const derived = calculationValue(field, values);
    if (derived !== undefined) values[field.key] = derived;
  });
  return values;
}

const numericTypes = new Set(['Number', 'Decimal', 'Currency', 'Percentage']);
const stringTypes = new Set(['Text', 'Long Text', 'Alphanumeric', 'Email', 'Phone']);

function isFileValue(value: unknown): value is File {
  return typeof File !== 'undefined' && value instanceof File;
}

function isBlank(value: unknown) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function asText(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
}

function parseNumber(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number(asText(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function conditionMatches(field: SchemeFieldDefinition, values: Record<string, unknown>) {
  if (field.requirement !== 'Conditional') return false;
  const rules = field.rules;
  if (!rules?.conditionField) return false;

  const actual = values[rules.conditionField];
  const expected = rules.conditionValue ?? '';
  const actualText = asText(actual).toLowerCase();
  const expectedText = expected.trim().toLowerCase();
  switch (rules.conditionOperator || 'equals') {
    case 'notEquals':
      return actualText !== expectedText;
    case 'notEmpty':
      return !isBlank(actual);
    case 'empty':
      return isBlank(actual);
    case 'greaterThan': {
      const actualNumber = parseNumber(actual);
      const expectedNumber = parseNumber(expected);
      if (actualNumber !== null && expectedNumber !== null) return actualNumber > expectedNumber;
      const actualDate = Date.parse(asText(actual));
      const expectedDate = Date.parse(asText(expected));
      return !Number.isNaN(actualDate) && !Number.isNaN(expectedDate) && actualDate > expectedDate;
    }
    case 'lessThan': {
      const actualNumber = parseNumber(actual);
      const expectedNumber = parseNumber(expected);
      if (actualNumber !== null && expectedNumber !== null) return actualNumber < expectedNumber;
      const actualDate = Date.parse(asText(actual));
      const expectedDate = Date.parse(asText(expected));
      return !Number.isNaN(actualDate) && !Number.isNaN(expectedDate) && actualDate < expectedDate;
    }
    case 'contains':
      return actualText.includes(expectedText);
    case 'equals':
    default:
      return actualText === expectedText;
  }
}

function normalizeValue(field: SchemeFieldDefinition, value: unknown) {
  if (isBlank(value)) return '';
  if (field.type === 'Boolean') {
    if (typeof value === 'boolean') return value;
    const normalized = asText(value).toLowerCase();
    if (['true', 'yes', 'y', '1'].includes(normalized)) return true;
    if (['false', 'no', 'n', '0'].includes(normalized)) return false;
  }
  if (numericTypes.has(field.type)) {
    const parsed = parseNumber(value);
    return parsed === null ? value : parsed;
  }
  return isFileValue(value) ? value.name : asText(value);
}

function validateType(field: SchemeFieldDefinition, value: unknown) {
  const text = asText(value);
  switch (field.type) {
    case 'Text':
    case 'Long Text':
      return typeof value === 'string' ? '' : `${field.label} must be text.`;
    case 'Alphanumeric':
      return /^[a-z0-9 _-]+$/i.test(text) ? '' : `${field.label} may contain only letters, numbers, spaces, underscores, and hyphens.`;
    case 'Email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? '' : `${field.label} must be a valid email address.`;
    case 'Phone':
      return /^[+()\d\s-]{7,20}$/.test(text) && /\d{7,}/.test(text.replace(/\D/g, '')) ? '' : `${field.label} must be a valid phone number.`;
    case 'Number': {
      const number = parseNumber(value);
      return number !== null && Number.isInteger(number) ? '' : `${field.label} must be a whole number.`;
    }
    case 'Decimal':
    case 'Currency':
    case 'Percentage':
      return parseNumber(value) !== null ? '' : `${field.label} must be a number.`;
    case 'Date':
      return !Number.isNaN(Date.parse(asText(value))) ? '' : `${field.label} must be a valid date.`;
    case 'DateTime':
      return !Number.isNaN(Date.parse(asText(value))) ? '' : `${field.label} must be a valid date and time.`;
    case 'Boolean':
      return typeof normalizeValue(field, value) === 'boolean' ? '' : `${field.label} must be yes or no.`;
    case 'List':
      return typeof value === 'string' ? '' : `${field.label} must use one of the available values.`;
    case 'File':
      return typeof value === 'string' || isFileValue(value) ? '' : `${field.label} must be a file.`;
    default:
      return '';
  }
}

function validateLimits(field: SchemeFieldDefinition, value: unknown) {
  const rules = field.rules || {};
  if (isBlank(value)) return '';
  if (numericTypes.has(field.type)) {
    const number = parseNumber(value);
    if (number === null) return '';
    if (rules.min !== undefined && rules.min !== '' && number < Number(rules.min)) return `${field.label} must be at least ${rules.min}.`;
    if (rules.max !== undefined && rules.max !== '' && number > Number(rules.max)) return `${field.label} must be at most ${rules.max}.`;
    if (field.type === 'Percentage' && (number < 0 || number > 100)) return `${field.label} must be between 0 and 100.`;
    return '';
  }
  if (field.type === 'Date' || field.type === 'DateTime') {
    const timestamp = Date.parse(asText(value));
    if (rules.min && timestamp < Date.parse(rules.min)) return `${field.label} must be on or after ${rules.min}.`;
    if (rules.max && timestamp > Date.parse(rules.max)) return `${field.label} must be on or before ${rules.max}.`;
    return '';
  }
  if (stringTypes.has(field.type) && typeof value === 'string') {
    if (rules.min !== undefined && rules.min !== '' && value.length < Number(rules.min)) return `${field.label} must be at least ${rules.min} characters.`;
    if (rules.max !== undefined && rules.max !== '' && value.length > Number(rules.max)) return `${field.label} must be at most ${rules.max} characters.`;
  }
  return '';
}

export function validateSchemeRecord(scheme: Scheme, input: Record<string, unknown>): SchemeValidationResult {
  const values: Record<string, unknown> = {};
  const issues: SchemeValidationIssue[] = [];
  const fields = scheme.fields || [];
  const calculatedInput = applyCalculatedFieldValues(scheme, input);

  fields.forEach((field) => {
    const normalized = normalizeValue(field, calculatedInput[field.key]);
    values[field.key] = normalized;
    const required = field.requirement === 'Mandatory' || (field.requirement === 'Conditional' && conditionMatches(field, calculatedInput));
    if (required && isBlank(normalized)) {
      issues.push({ fieldKey: field.key, message: field.rules?.errorMessage || `${field.label} is required.` });
      return;
    }
    if (isBlank(normalized)) return;

    const typeError = validateType(field, normalized);
    if (typeError) {
      issues.push({ fieldKey: field.key, message: field.rules?.errorMessage || typeError });
      return;
    }
    const limitError = validateLimits(field, normalized);
    if (limitError) {
      issues.push({ fieldKey: field.key, message: field.rules?.errorMessage || limitError });
      return;
    }
    if (field.rules?.pattern) {
      try {
        if (!new RegExp(field.rules.pattern).test(asText(normalized))) {
          issues.push({ fieldKey: field.key, message: field.rules.errorMessage || `${field.label} does not match the required pattern.` });
          return;
        }
      } catch {
        issues.push({ fieldKey: field.key, message: `${field.label} has an invalid validation pattern.` });
        return;
      }
    }
    if (field.type === 'List' && field.masterKey) {
      const master = (scheme.masters || []).find((item) => item.key === field.masterKey);
      const parentField = field.rules?.optionParentField;
      const parentCode = parentField ? asText(calculatedInput[parentField]).toLowerCase() : '';
      const stateField = field.rules?.optionStateField;
      const stateCode = stateField ? asText(calculatedInput[stateField]).toLowerCase() : '';
      const districtField = field.rules?.optionDistrictField;
      const districtCode = districtField ? asText(calculatedInput[districtField]).toLowerCase() : '';
      const allowed = master?.values
        .filter((item) =>
          item.active &&
          (!parentField || (parentCode && item.parentCode?.toLowerCase() === parentCode)) &&
          (!stateCode || item.stateCode?.toLowerCase() === stateCode) &&
          (!districtCode || item.districtCode?.toLowerCase() === districtCode),
        )
        .map((item) => [item.code.toLowerCase(), item.label.toLowerCase()]) || [];
      if (!master || !allowed.some(([code, label]) => code === asText(normalized).toLowerCase() || label === asText(normalized).toLowerCase())) {
        issues.push({ fieldKey: field.key, message: field.rules?.errorMessage || `${field.label} must match an active value in ${master?.label || 'the selected master'}.` });
      }
    }
    validatePlainRules(field, normalized).forEach((message) => issues.push({ fieldKey: field.key, message }));
  });

  return { values, issues };
}

function normalizeHeader(value: unknown) {
  return asText(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function parseSchemeWorkbook(file: File, scheme: Scheme, channel: SchemeInputChannel): Promise<SchemeUploadResult> {
  const errors: string[] = [];
  const expectedFileName = channel.templateFileName?.trim();
  if (expectedFileName && file.name.toLowerCase() !== expectedFileName.toLowerCase()) {
    errors.push(`This scheme requires the template file “${expectedFileName}”.`);
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  } catch {
    return { rows: [], errors: ['The selected file is not a readable Excel workbook.'] };
  }

  const sheetName = channel.sheetName?.trim() || 'Sheet1';
  if (!workbook.SheetNames.includes(sheetName)) {
    return { rows: [], errors: [...errors, `The workbook must contain a sheet named “${sheetName}”.`] };
  }

  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
  const headerRow = Math.max(1, channel.headerRow || 1);
  const header = matrix[headerRow - 1] || [];
  const fields = scheme.fields || [];
  if (!fields.length) errors.push('This scheme has no custom fields configured for upload.');

  const headerIndexes = new Map<string, number>();
  header.forEach((value, index) => {
    const normalized = normalizeHeader(value);
    if (normalized) headerIndexes.set(normalized, index);
  });
  const fieldIndexes = fields.map((field) => {
    const index = headerIndexes.get(normalizeHeader(field.key)) ?? headerIndexes.get(normalizeHeader(field.label));
    if (index === undefined) errors.push(`The upload is missing the “${field.key}” column.`);
    return { field, index };
  });

  const dataRows = matrix.slice(headerRow).filter((row) => row.some((value) => !isBlank(value)));
  const maxRows = Math.max(1, channel.maxRows || 5000);
  if (dataRows.length > maxRows) errors.push(`This upload contains ${dataRows.length} rows; the limit is ${maxRows}.`);

  const rows = dataRows.slice(0, maxRows).map((row, index) => ({
    rowNumber: headerRow + index + 1,
    values: Object.fromEntries(fieldIndexes.map(({ field, index: columnIndex }) => [field.key, columnIndex === undefined ? '' : row[columnIndex]])),
  }));
  return { rows, errors };
}

export function downloadSchemeTemplate(scheme: Scheme, channel: SchemeInputChannel) {
  const fields = scheme.fields || [];
  const headerRow = Math.max(1, channel.headerRow || 1);
  const matrix: unknown[][] = Array.from({ length: headerRow - 1 }, () => []);
  // Use the configured display labels in the user-facing workbook. The parser
  // accepts both these labels and the internal keys for older templates.
  matrix.push(fields.map((field) => field.label));
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  const workbook = XLSX.utils.book_new();
  const sheetName = channel.sheetName?.trim() || 'Sheet1';
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  const instructions = [
    ['Scheme code', scheme.code],
    ['Template', channel.templateFileName?.trim() || `${scheme.code}_upload.xlsx`],
    ['Instructions', 'Keep the header names unchanged. Enter one EL record per row. Remove this instructions sheet only if your upload process requires a single sheet.'],
    [],
    ['Internal field key', 'MLI column name', 'Type', 'Requirement', 'Description', 'Validation'],
    ...fields.map((field) => [field.key, field.label, field.type, field.requirement, field.description, field.validation]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(instructions), 'Instructions');
  XLSX.writeFile(workbook, channel.templateFileName?.trim() || `${scheme.code}_upload.xlsx`);
}

export function validationMessages(issues: SchemeValidationIssue[]) {
  return issues.map((issue) => issue.message);
}

export function submissionId() {
  return `submission-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function channelIsEnabled(scheme: Scheme, type: SchemeInputChannelType) {
  return (scheme.inputChannels || []).some((channel) => channel.type === type && channel.enabled);
}