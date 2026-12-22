import type { SchemeFieldDefinition } from '@/store/schema';

export interface PlainValidationRule {
  operator: 'required' | 'min' | 'max' | 'greaterThan' | 'lessThan' | 'between';
  value?: number;
  upperValue?: number;
  measure?: 'number' | 'length';
}

export interface ParsedPlainValidation {
  rules: PlainValidationRule[];
  errors: string[];
}

const numericTypes = new Set(['Number', 'Decimal', 'Currency', 'Percentage']);

export function parsePlainValidation(text: string, fieldType: SchemeFieldDefinition['type']): ParsedPlainValidation {
  const clauses = text.split(/[;\n]+/).map((clause) => clause.trim()).filter(Boolean);
  const rules: PlainValidationRule[] = [];
  const errors: string[] = [];
  const measure = numericTypes.has(fieldType) ? 'number' : 'length';

  for (const clause of clauses) {
    const normalized = clause.toLowerCase().replace(/[.!]+$/g, '').trim();
    if (/^(required|must be provided|cannot be blank|must not be blank|cannot be empty|must not be empty)$/.test(normalized)) {
      rules.push({ operator: 'required' });
      continue;
    }

    const between = normalized.match(/^(?:must be )?between (-?\d+(?:\.\d+)?) and (-?\d+(?:\.\d+)?)(?: characters?)?$/);
    if (between) {
      const lower = Number(between[1]);
      const upper = Number(between[2]);
      if (lower > upper) errors.push(`“${clause}” has a minimum greater than its maximum.`);
      else rules.push({ operator: 'between', value: lower, upperValue: upper, measure });
      continue;
    }

    const atLeastLength = normalized.match(/^(?:must be )?(?:at least|minimum(?: of)?) (\d+) characters?$/);
    if (atLeastLength) {
      rules.push({ operator: 'min', value: Number(atLeastLength[1]), measure: 'length' });
      continue;
    }
    const atMostLength = normalized.match(/^(?:must be )?(?:at most|no more than|maximum(?: of)?) (\d+) characters?$/);
    if (atMostLength) {
      rules.push({ operator: 'max', value: Number(atMostLength[1]), measure: 'length' });
      continue;
    }

    const greaterThan = normalized.match(/^(?:must be )?greater than (-?\d+(?:\.\d+)?)$/);
    if (greaterThan) {
      if (measure !== 'number') {
        errors.push(`“${clause}” can only be used on a numeric field.`);
        continue;
      }
      rules.push({ operator: 'greaterThan', value: Number(greaterThan[1]), measure: 'number' });
      continue;
    }
    const lessThan = normalized.match(/^(?:must be )?less than (-?\d+(?:\.\d+)?)$/);
    if (lessThan) {
      if (measure !== 'number') {
        errors.push(`“${clause}” can only be used on a numeric field.`);
        continue;
      }
      rules.push({ operator: 'lessThan', value: Number(lessThan[1]), measure: 'number' });
      continue;
    }

    const minimum = normalized.match(/^(?:must be )?(?:at least|no less than|minimum(?: of)?) (-?\d+(?:\.\d+)?)$/);
    if (minimum) {
      rules.push({ operator: 'min', value: Number(minimum[1]), measure });
      continue;
    }
    const maximum = normalized.match(/^(?:must be )?(?:at most|no more than|not exceed|maximum(?: of)?) (-?\d+(?:\.\d+)?)$/);
    if (maximum) {
      rules.push({ operator: 'max', value: Number(maximum[1]), measure });
      continue;
    }
    errors.push(`“${clause}” is not in the supported rule format. Use “required”, “at least 5 characters”, “at most 10”, “greater than 0”, or “between 1 and 10”.`);
  }

  return { rules, errors };
}

export function validatePlainRules(
  field: SchemeFieldDefinition,
  value: unknown,
): string[] {
  const parsed = parsePlainValidation(field.customValidation || '', field.type);
  if (parsed.errors.length) return parsed.errors.map((message) => `${field.label}: ${message}`);
  const text = value === null || value === undefined ? '' : String(value).trim();
  const isBlank = text === '';
  const issues: string[] = [];
  for (const rule of parsed.rules) {
    if (rule.operator === 'required' && isBlank) {
      issues.push(`${field.label} is required by its custom rule.`);
      continue;
    }
    if (isBlank || rule.operator === 'required') continue;
    const numericValue = Number(text.replace(/,/g, ''));
    const actual = rule.measure === 'length' ? text.length : numericValue;
    if (rule.measure === 'number' && !Number.isFinite(numericValue)) continue;
    if (rule.operator === 'min' && actual < Number(rule.value)) issues.push(`${field.label} must be at least ${rule.value}${rule.measure === 'length' ? ' characters' : ''}.`);
    if (rule.operator === 'max' && actual > Number(rule.value)) issues.push(`${field.label} must be at most ${rule.value}${rule.measure === 'length' ? ' characters' : ''}.`);
    if (rule.operator === 'greaterThan' && actual <= Number(rule.value)) issues.push(`${field.label} must be greater than ${rule.value}.`);
    if (rule.operator === 'lessThan' && actual >= Number(rule.value)) issues.push(`${field.label} must be less than ${rule.value}.`);
    if (rule.operator === 'between' && (actual < Number(rule.value) || actual > Number(rule.upperValue))) {
      issues.push(`${field.label} must be between ${rule.value} and ${rule.upperValue}${rule.measure === 'length' ? ' characters' : ''}.`);
    }
  }
  return issues;
}
