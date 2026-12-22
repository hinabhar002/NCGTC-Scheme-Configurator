import { FormEvent, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { createDefaultSchemeInputChannels, ELCodeMasterCatalog, ELCodeMasterKey, ELCodeValue, Scheme, SchemeFieldDefinition, SchemeSection } from '@/store/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clipboard,
  Download,
  FileCode2,
  FileSpreadsheet,
  GraduationCap,
  Info,
  LayoutTemplate,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';

type FlowKey = 'newCg' | 'continuity' | 'update' | 'firstClaim' | 'recovery' | 'finalClaim';
type Requirement = 'Mandatory' | 'Optional' | 'Conditional';
type FieldType = 'Text' | 'Long Text' | 'Alphanumeric' | 'Email' | 'Phone' | 'Number' | 'Decimal' | 'Currency' | 'Percentage' | 'Date' | 'DateTime' | 'List' | 'Boolean' | 'File';
type ConditionOperator = 'equals' | 'notEquals' | 'notEmpty' | 'empty' | 'greaterThan' | 'lessThan' | 'contains';

interface ELField {
  id: string;
  tag: string;
  label: string;
  description: string;
  type: FieldType;
  requirement: Requirement;
  validation: string;
  category: string;
  catalogKey?: ELCodeMasterKey;
  conditionField?: string;
  conditionOperator?: ConditionOperator;
  conditionValue?: string;
  min?: string;
  max?: string;
  pattern?: string;
  errorMessage?: string;
}

interface ELFlow {
  key: FlowKey;
  label: string;
  shortLabel: string;
  description: string;
  root: string;
  record: string;
  versionDate: string;
  fields: ELField[];
}

const f = (tag: string, label: string, description: string, type: FieldType, requirement: Requirement, validation: string, category: string): ELField => ({
  id: tag, tag, label, description, type, requirement, validation, category,
});

const fieldCatalogByTag: Partial<Record<string, ELCodeMasterKey>> = {
  gender: 'gender',
  rlgn: 'religion',
  cstcat: 'casteCategory',
  prsntdist: 'district',
  prsntstate: 'state',
  prmntdist: 'district',
  prmntstate: 'state',
  fgdist: 'district',
  fgstate: 'state',
  fgrltn: 'relationship',
  fgocc: 'occupation',
  course: 'course',
  coursetype: 'courseType',
  courseabrd: 'yesNo',
  coursecat: 'courseCategory',
  csis: 'yesNo',
  acctnpa: 'npa',
  loanclose: 'closure',
};

type ConditionalState = 'required' | 'optional' | 'empty';

function getCatalogKey(field: ELField) {
  return field.catalogKey || fieldCatalogByTag[field.tag];
}

function getCatalogValues(catalog: ELCodeMasterCatalog, key?: ELCodeMasterKey): ELCodeValue[] {
  if (!key) return [];
  if (key === 'state') return catalog.states;
  if (key === 'district') return catalog.districts;
  const values = catalog[key];
  return Array.isArray(values) ? values : [];
}

function getConditionalState(field: ELField, values: Record<string, string>): ConditionalState {
  if (field.requirement !== 'Conditional') return field.requirement === 'Mandatory' ? 'required' : 'optional';
  if (field.conditionField) {
    const current = values[field.conditionField] || '';
    const expected = field.conditionValue || '';
    const matches = field.conditionOperator === 'notEquals'
      ? current !== expected
      : field.conditionOperator === 'notEmpty'
        ? Boolean(current)
        : field.conditionOperator === 'empty'
          ? !current
          : field.conditionOperator === 'greaterThan'
            ? Number(current) > Number(expected)
            : field.conditionOperator === 'lessThan'
              ? Number(current) < Number(expected)
              : field.conditionOperator === 'contains'
                ? current.includes(expected)
                : current === expected;
    return matches ? 'required' : 'empty';
  }
  if (field.tag === 'psprt') return values.courseabrd === 'Y' ? 'required' : 'empty';
  if (field.tag === 'npadt') return values.acctnpa === 'Y' ? 'required' : 'empty';
  if (field.tag === 'loanclosedt') return values.loanclose === 'Y' ? 'required' : 'empty';
  if (['studentnameasonadhr', 'institutename', 'aishecode', 'vidyalaxmiportalid', 'studentappid', 'bankcd', 'ifsccd'].includes(field.tag)) {
    return values.sancdt && values.sancdt >= '2026-04-01' ? 'required' : 'empty';
  }
  return 'optional';
}

function getConditionDescription(field: ELField, state: ConditionalState) {
  if (state !== 'empty') return state === 'required' ? 'Required by the current selection' : 'Optional';
  if (field.conditionField) return `Empty unless ${field.conditionField} ${field.conditionOperator || 'equals'} ${field.conditionValue || 'the configured value'}`;
  if (field.tag === 'psprt') return 'Empty unless Course abroad is Y';
  if (field.tag === 'npadt') return 'Empty unless Loan Account NPA is Y';
  if (field.tag === 'loanclosedt') return 'Empty unless Loan Closed is Y';
  return 'Empty unless sanction date is on or after 01-Apr-2026';
}

function getDistrictStateTag(districtTag: string) {
  return `${districtTag.replace(/dist$/, '')}state`;
}

function getFieldCatalogOptions(field: ELField, values: Record<string, string>, catalog: ELCodeMasterCatalog) {
  const options = getCatalogValues(catalog, getCatalogKey(field));
  if (getCatalogKey(field) !== 'district') return options;
  const state = values[getDistrictStateTag(field.tag)];
  return state ? options.filter((option) => option.stateCode === state) : options;
}

function validateFlow(fields: ELField[], values: Record<string, string>, catalog: ELCodeMasterCatalog) {
  const errors: string[] = [];
  fields.forEach((field) => {
    const value = values[field.tag]?.trim() || '';
    const state = getConditionalState(field, values);
    if (state === 'empty' && value) {
      errors.push(field.errorMessage || `${field.label} must be empty for the current selections.`);
      return;
    }
    if (state === 'required' && !value) {
      errors.push(field.errorMessage || `${field.label} is required.`);
      return;
    }
    if (!value) return;
    if (field.type === 'List') {
      const options = getFieldCatalogOptions(field, values, catalog);
      if (!options.some((option) => option.code === value)) {
        errors.push(field.errorMessage || `${field.label} must use a value from the official code master.`);
      }
    }
    if (field.pattern) {
      try {
        if (!new RegExp(field.pattern).test(value)) errors.push(field.errorMessage || `${field.label} does not match the configured pattern.`);
      } catch {
        errors.push(`${field.label} has an invalid validation pattern.`);
      }
    }
    const numericType = ['Number', 'Decimal', 'Currency', 'Percentage'].includes(field.type);
    if (field.min && (numericType ? Number(value) < Number(field.min) : value.length < Number(field.min))) {
      errors.push(field.errorMessage || `${field.label} is below the configured minimum.`);
    }
    if (field.max && (numericType ? Number(value) > Number(field.max) : value.length > Number(field.max))) {
      errors.push(field.errorMessage || `${field.label} is above the configured maximum.`);
    }
  });
  return errors;
}

const newCgFields: ELField[] = [
  f('name', 'Applicant’s Name', 'Borrower name who has availed the loan under this scheme.', 'Text', 'Mandatory', 'First, middle and last name; space separated.', 'Borrower'),
  f('cborwname', 'Co-Borrowers Name', 'Co-borrower name who has availed the loan under this scheme.', 'Text', 'Optional', 'First, middle and last name; space separated.', 'Borrower'),
  f('gender', 'Gender', 'Borrower gender.', 'List', 'Mandatory', 'Gender code master.', 'Borrower'),
  f('dob', 'Date of Birth', 'Borrower date of birth.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Borrower'),
  f('eml', 'Email Id of Borrower', 'Email id of borrower.', 'Alphanumeric', 'Optional', '@ and period are required.', 'Borrower'),
  f('mbl', 'Mobile No.', 'Mobile number of the borrower.', 'Number', 'Optional', 'Up to 12 digits.', 'Borrower'),
  f('adhr', 'Adhaar No.', 'Aadhaar number of the borrower.', 'Number', 'Optional', 'Up to 12 digits.', 'Identity'),
  f('pan', 'Pan No.', 'PAN number of the borrower.', 'Alphanumeric', 'Optional', 'Alphanumeric.', 'Identity'),
  f('vtrid', 'Voter ID No.', 'Voter ID number of the borrower.', 'Alphanumeric', 'Optional', 'Alphanumeric.', 'Identity'),
  f('psprt', 'Passport No.', 'Passport number for students studying abroad.', 'Alphanumeric', 'Conditional', 'Mandatory when course abroad is Y.', 'Identity'),
  f('drvng', 'Driving License No.', 'Driving license number of the borrower.', 'Alphanumeric', 'Optional', 'Alphanumeric.', 'Identity'),
  f('rlgn', 'Religion', 'Borrower religion.', 'List', 'Mandatory', 'Religion code master.', 'Identity'),
  f('cstcat', 'Caste Category', 'Borrower caste category.', 'List', 'Mandatory', 'Caste category code master.', 'Identity'),
  f('prsntadd', 'Present - Address Line', 'Present residential address, room and building.', 'Alphanumeric', 'Mandatory', 'Allowed alphanumeric characters.', 'Present address'),
  f('prsnttwn', 'Present - City/Town/Village', 'Present city, town or village.', 'Alphanumeric', 'Mandatory', 'Allowed alphanumeric characters.', 'Present address'),
  f('prsntdist', 'Present - District', 'Present district.', 'List', 'Mandatory', 'District code master.', 'Present address'),
  f('prsntstate', 'Present - State', 'Present state.', 'List', 'Mandatory', 'State code master.', 'Present address'),
  f('prsntpin', 'Present - Pin Code', 'Present address PIN code.', 'Number', 'Mandatory', 'Up to 6 digits.', 'Present address'),
  f('prmntadd', 'Permanent - Address Line', 'Permanent residential address, room and building.', 'Alphanumeric', 'Mandatory', 'Allowed alphanumeric characters.', 'Permanent address'),
  f('prmnttwn', 'Permanent - City/Town/Village', 'Permanent city, town or village.', 'Alphanumeric', 'Mandatory', 'Allowed alphanumeric characters.', 'Permanent address'),
  f('prmntdist', 'Permanent - District', 'Permanent district.', 'List', 'Mandatory', 'District code master.', 'Permanent address'),
  f('prmntstate', 'Permanent – State', 'Permanent state.', 'List', 'Mandatory', 'State code master.', 'Permanent address'),
  f('prmntpin', 'Permanent - Pin Code', 'Permanent address PIN code.', 'Number', 'Mandatory', 'Up to 6 digits.', 'Permanent address'),
  f('ifscode', 'IFSC Code', 'MLI IFSC code disbursing the loan amount.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Loan'),
  f('custid', 'Customer ID', 'Unique customer ID issued by the MLI or bank.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Loan'),
  f('acctno', 'Loan Account Number', 'Unique loan account number allotted by the MLI.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Loan'),
  f('sancamt', 'Sanctioned Loan Amount', 'Loan amount sanctioned by MLI.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Loan'),
  f('sancdt', 'Sanctioned Loan Date', 'Date of loan sanction by MLI.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Loan'),
  f('tenure', 'Loan Tenure', 'Loan duration in months.', 'Number', 'Optional', '0-9.', 'Loan'),
  f('enddt', 'Loan End Date', 'End date as per loan amortization schedule.', 'Date', 'Mandatory', 'MM-YYYY.', 'Loan'),
  f('frstdisamt', 'Loan Amount – First Disbursement', 'Amount of first disbursement.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Disbursement'),
  f('frstdisdt', 'Date of First Disbursement', 'Date of first disbursement.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Disbursement'),
  f('outamt', 'Outstanding Loan Amount', 'Principal and accrued interest outstanding.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Loan'),
  f('moraenddt', 'Loan Moratorium End Date', 'Moratorium end date agreed by MLI and borrower.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Loan'),
  f('acctnpa', 'Loan Account NPA', 'NPA status of the loan account marked by MLI.', 'List', 'Mandatory', 'Y if marked as NPA.', 'Portfolio'),
  f('npadt', 'Date of NPA', 'Date of NPA marking by MLI.', 'Date', 'Conditional', 'DD-MM-YYYY; empty when not NPA.', 'Portfolio'),
  f('fgname', 'Father/Guardian’s Name', 'Father or guardian name.', 'Text', 'Optional', 'First, middle and last name; space separated.', 'Guardian'),
  f('fgage', 'Present Age of Father/Guardian’s', 'Present age of father or guardian.', 'Number', 'Optional', '0-9.', 'Guardian'),
  f('fgrltn', 'Borrowers Relationship with Father/Guardian’s', 'Borrower relationship with father or guardian.', 'List', 'Optional', 'Relationship code master.', 'Guardian'),
  f('fgocc', 'Father/Guardian’s Occupation', 'Father or guardian occupation.', 'List', 'Optional', 'Occupation code master.', 'Guardian'),
  f('fgaddr', 'Father/Guardian’s Room no. & Building', 'Father or guardian address line.', 'Alphanumeric', 'Optional', 'Allowed alphanumeric characters.', 'Guardian'),
  f('fgtwn', 'Father/Guardian’s City/Town/Village', 'Father or guardian city, town or village.', 'Alphanumeric', 'Optional', 'Allowed alphanumeric characters.', 'Guardian'),
  f('fgdist', 'Father/Guardian’s District', 'Father or guardian district.', 'List', 'Optional', 'District code master.', 'Guardian'),
  f('fgstate', 'Father/Guardian’s State', 'Father or guardian state.', 'List', 'Optional', 'State code master.', 'Guardian'),
  f('fgpin', 'Father/Guardian’s Pin Code', 'Father or guardian PIN code.', 'Number', 'Optional', 'Up to 6 digits.', 'Guardian'),
  f('fgincome', 'Annual Income of Father/Guardian’s', 'Annual income of father or guardian.', 'Decimal', 'Optional', 'Number with 2 decimals.', 'Guardian'),
  f('course', 'Name of the course', 'Name of the education course.', 'List', 'Mandatory', 'Course name code master.', 'Education'),
  f('coursetype', 'Type of course', 'Type of education course.', 'List', 'Mandatory', 'Course type code master.', 'Education'),
  f('courseabrd', 'If Course is for abroad studies', 'Whether course is for abroad studies.', 'List', 'Mandatory', 'Y if abroad.', 'Education'),
  f('coursecat', 'Course Category', 'Category of the education course.', 'List', 'Optional', 'Course category code master.', 'Education'),
  f('margin', 'Margin', 'Margin percentage; may be zero.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Education'),
  f('familyincome', 'Family Income', 'Family income of borrower.', 'Decimal', 'Mandatory', 'Number with up to 2 decimals.', 'Education'),
  f('csis', 'CSIS', 'Whether CSIS applies.', 'List', 'Mandatory', 'Y or N.', 'Education'),
  f('eblr', 'MLI Present EBLR Rate', 'MLI present EBLR rate.', 'Decimal', 'Mandatory', 'Number with up to 2 decimals.', 'Pricing'),
  f('intrate', 'Interest Rate', 'Interest rate, EBLR plus 2 percent.', 'Decimal', 'Mandatory', 'Number with up to 2 decimals.', 'Pricing'),
  f('studentnameasonadhr', 'Student Name as on Aadhaar', 'Student name as on Aadhaar.', 'Alphanumeric', 'Conditional', 'Required for sanction date on or after 1 April 2026.', 'Education'),
  f('institutename', 'Institute Name', 'Name of the education institute.', 'Alphanumeric', 'Conditional', 'Required for sanction date on or after 1 April 2026.', 'Education'),
  f('aishecode', 'AISHE Code', 'AISHE institute code.', 'Alphanumeric', 'Conditional', 'Example: C-12345.', 'Education'),
  f('vidyalaxmiportalid', 'Vidya Lakshmi Portal ID', 'Valid ID on Vidya Lakshmi portal.', 'Alphanumeric', 'Conditional', 'Alphanumeric; valid portal ID.', 'Education'),
  f('studentappid', 'Student App ID', 'Student application ID.', 'Alphanumeric', 'Conditional', 'Alphanumeric.', 'Education'),
  f('bankcd', 'Bank Code', 'Bank code.', 'Alphanumeric', 'Conditional', 'Alphanumeric.', 'Education'),
  f('ifsccd', 'IFSC Code (Education)', 'IFSC code for the education record.', 'Alphanumeric', 'Conditional', 'Alphanumeric.', 'Education'),
];

const continuationFields: ELField[] = [
  f('custid', 'Customer ID', 'Unique customer ID issued by the MLI or bank.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Loan'),
  f('acctno', 'Loan Account Number', 'Unique loan account number allotted by MLI.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Loan'),
  f('tenure', 'Loan Tenure', 'Loan duration in months.', 'Number', 'Optional', '0-9.', 'Loan'),
  f('enddt', 'Loan End Date', 'End date as per loan amortization schedule.', 'Date', 'Mandatory', 'MM-YYYY.', 'Loan'),
  f('outamt', 'Outstanding Loan Amount', 'Principal and accrued interest outstanding.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Loan'),
  f('acctnpa', 'Loan Account NPA', 'NPA status of the loan account marked by MLI.', 'List', 'Mandatory', 'Y if marked as NPA.', 'Portfolio'),
  f('npadt', 'Date of NPA', 'Date of NPA marking by MLI.', 'Date', 'Conditional', 'DD-MM-YYYY; empty when not NPA.', 'Portfolio'),
  f('loanclose', 'Loan Closed', 'Whether the loan account is closed.', 'List', 'Mandatory', 'Y if loan is closed.', 'Portfolio'),
  f('loanclosedt', 'Date of Loan Closure', 'Date when the loan was closed.', 'Date', 'Conditional', 'DD-MM-YYYY; empty when open.', 'Portfolio'),
  f('moraenddt', 'Loan Moratorium End Date', 'Moratorium end date agreed by MLI and borrower.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Loan'),
  f('margin', 'Margin', 'Margin percentage; may be zero.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Education'),
  f('familyincome', 'Family Income', 'Family income of borrower.', 'Decimal', 'Mandatory', 'Number with up to 2 decimals.', 'Education'),
  f('csis', 'CSIS', 'Whether CSIS applies.', 'List', 'Mandatory', 'Y or N.', 'Education'),
  f('eblr', 'MLI Present EBLR Rate', 'MLI present EBLR rate.', 'Decimal', 'Mandatory', 'Number with up to 2 decimals.', 'Pricing'),
  f('intrate', 'Interest Rate', 'Interest rate, EBLR plus 2 percent.', 'Decimal', 'Mandatory', 'Number with up to 2 decimals.', 'Pricing'),
];

const updateFields = continuationFields.slice(0, 10);

const claimFields: ELField[] = [
  f('custid', 'Customer ID', 'Unique customer ID issued by MLI or bank.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Claim'),
  f('acctno', 'Loan Account Number', 'Unique loan account number allotted by MLI.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Claim'),
  f('totalduesasonnpa', 'Total Dues Outstanding as on Date of NPA', 'Principal and interest outstanding as on NPA date.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Claim'),
  f('totalduesasonclaim', 'Total Dues Outstanding as on Date of Claim Lodgment', 'Principal and interest outstanding as on claim date.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Claim'),
  f('dtofrecall', 'Date of Recall', 'Date on which the credit facility was recalled by MLI.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Claim'),
  f('dtofrcvryproceedings', 'Date of Recovery Proceedings', 'Suit filing or recovery proceedings initiation date.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Claim'),
];

const recoveryFields: ELField[] = [
  f('custid', 'Customer ID', 'Unique customer ID issued by MLI or bank.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Recovery'),
  f('acctno', 'Loan Account Number', 'Unique loan account number allotted by MLI.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Recovery'),
  f('rcvryamt', 'Recovered Amount', 'Recoveries from NPA date until present claim lodgment.', 'Decimal', 'Mandatory', 'Number with 2 decimals.', 'Recovery'),
  f('dtofrcvry', 'Date of Recovery', 'Date when recovery was received by MLI.', 'Date', 'Mandatory', 'DD-MM-YYYY.', 'Recovery'),
];

const finalClaimFields: ELField[] = [
  f('custid', 'Customer ID', 'Unique customer ID issued by MLI or bank.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Claim'),
  f('acctno', 'Loan Account Number', 'Unique loan account number allotted by MLI.', 'Alphanumeric', 'Mandatory', 'Alphanumeric.', 'Claim'),
];

const flows: ELFlow[] = [
  { key: 'newCg', label: 'New Credit Guarantee', shortLabel: 'New CG', description: 'Borrower, identity, address, loan, course, pricing and education portal fields.', root: 'edu-borrowers', record: 'borrower', versionDate: '09-Jan-2026', fields: newCgFields },
  { key: 'continuity', label: 'Continuity Credit Guarantee', shortLabel: 'Continuity CG', description: 'Periodic continuity data for active education loans, NPA, closure, margin and pricing.', root: 'edu-borrowers', record: 'borrower', versionDate: '07-Oct-2020', fields: continuationFields },
  { key: 'update', label: 'Update Credit Guarantee', shortLabel: 'Update CG', description: 'Loan balance, NPA, closure and moratorium changes for an existing guarantee.', root: 'edu-borrowers', record: 'borrower', versionDate: '20-Feb-2023', fields: updateFields },
  { key: 'firstClaim', label: 'First Claim', shortLabel: 'First Claim', description: 'Dues, recall and recovery proceedings needed to invoke a first claim.', root: 'edu-first-claims', record: 'claim', versionDate: '07-Oct-2020', fields: claimFields },
  { key: 'recovery', label: 'Post-Claim Recovery', shortLabel: 'Recovery', description: 'Recovery amount and recovery date reported after a claim.', root: 'edu-recoverys', record: 'recovery', versionDate: '07-Oct-2020', fields: recoveryFields },
  { key: 'finalClaim', label: 'Final Claim', shortLabel: 'Final Claim', description: 'Customer and loan account reference used for final claim request.', root: 'edu-final-claims', record: 'claim', versionDate: '07-Oct-2020', fields: finalClaimFields },
];

const defaultForm = {
  code: 'CGELX',
  name: 'Credit Guarantee Fund for Education Loans - Custom',
  shortDescription: 'A configurable education loan credit guarantee scheme based on the NCGTC EL transaction layouts.',
  objective: 'Enable eligible education loan accounts to receive credit guarantee support through standardized New CG, continuity, update, claim and recovery submissions.',
  effectiveFrom: new Date().toISOString().slice(0, 10),
  productGroup: 'Product I' as Scheme['productGroup'],
};

type GeneratorMode = 'chooser' | 'new' | 'copy';

function cloneBaselineFlows() {
  return flows.map((flow) => ({ ...flow, fields: flow.fields.map((field) => ({ ...field })) }));
}

function baselineEnabledFields() {
  return Object.fromEntries(flows.map((flow) => [flow.key, flow.fields.map((field) => field.tag)])) as Record<FlowKey, string[]>;
}

function schemeFieldToELField(field: SchemeFieldDefinition): ELField {
  return {
    id: field.id || field.key,
    tag: field.key,
    label: field.label,
    description: field.description,
    type: field.type,
    requirement: field.requirement,
    validation: field.validation,
    category: field.flow || 'Copied scheme field',
    catalogKey: field.masterKey as ELCodeMasterKey | undefined,
    conditionField: field.rules?.conditionField,
    conditionOperator: field.rules?.conditionOperator,
    conditionValue: field.rules?.conditionValue,
    min: field.rules?.min,
    max: field.rules?.max,
    pattern: field.rules?.pattern,
    errorMessage: field.rules?.errorMessage,
  };
}

function fieldsForCopiedFlow(source: Scheme, flow: ELFlow) {
  const sourceFields = source.fields || [];
  const flowTerms = [flow.key, flow.shortLabel, flow.label].map((term) => term.toLowerCase());
  const matchingFields = sourceFields.filter((field) => {
    const sourceFlow = field.flow.toLowerCase();
    return flowTerms.some((term) => sourceFlow.includes(term) || term.includes(sourceFlow));
  });
  return matchingFields.length ? matchingFields.map(schemeFieldToELField) : flow.fields.map((field) => ({ ...field }));
}

function escapeXml(value: string) {
  return value.replace(/[<>&'"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[character] || character));
}

function buildXml(flow: ELFlow, fields: ELField[], schemeName: string, schemeCode: string, values: Record<string, string>) {
  const body = fields.map((field) => {
    const value = getConditionalState(field, values) === 'empty' ? '' : values[field.tag] || '';
    return `\t\t<${field.tag}>${escapeXml(value)}</${field.tag}>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!--\n  Generated EL scheme layout\n  Scheme: ${escapeXml(schemeName)} (${escapeXml(schemeCode)})\n  Transaction: ${flow.label}\n  Based on NCGTC Education Scheme layout version date: ${flow.versionDate}\n-->\n<${flow.root}>\n\t<${flow.record}>\n${body}\n\t</${flow.record}>\n</${flow.root}>\n`;
}

function downloadText(filename: string, content: string, mime = 'application/xml') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function FieldRequirement({ value }: { value: Requirement }) {
  return <Badge variant={value === 'Mandatory' ? 'destructive' : value === 'Conditional' ? 'warning' : 'secondary'} className="text-[10px]">{value}</Badge>;
}

function ELValueEditor({
  field,
  values,
  catalog,
  codeMasterStatus,
  onChange,
}: {
  field: ELField;
  values: Record<string, string>;
  catalog: ELCodeMasterCatalog;
  codeMasterStatus: 'loading' | 'ready' | 'error';
  onChange: (value: string) => void;
}) {
  const state = getConditionalState(field, values);
  const value = state === 'empty' ? '' : values[field.tag] || '';
  const options = getFieldCatalogOptions(field, values, catalog);
  const disabled = state === 'empty' || (field.type === 'List' && codeMasterStatus !== 'ready');
  const inputClass = 'h-9 w-full rounded-md border border-input bg-white px-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400';
  const inputType = field.type === 'Email' ? 'email' : field.type === 'Date' ? 'date' : field.type === 'DateTime' ? 'datetime-local' : ['Number', 'Decimal', 'Currency', 'Percentage'].includes(field.type) ? 'number' : 'text';

  return (
    <label className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-3">
      <span className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">{field.label}</span>
        <span className={`text-[10px] font-medium ${state === 'required' ? 'text-rose-600' : state === 'empty' ? 'text-slate-400' : 'text-slate-500'}`}>{getConditionDescription(field, state)}</span>
      </span>
      {field.type === 'List' ? (
        <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={inputClass}>
          <option value="">{codeMasterStatus === 'loading' ? 'Loading official values…' : codeMasterStatus === 'error' ? 'Code master unavailable' : 'Select a value'}</option>
          {options.map((option) => <option key={`${option.stateCode || ''}-${option.code}`} value={option.code}>{option.code} — {option.label}</option>)}
        </select>
      ) : field.type === 'Boolean' ? (
        <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={inputClass}>
          <option value="">Select a value</option>
          <option value="true">True</option>
          <option value="false">False</option>
        </select>
      ) : field.type === 'Long Text' ? (
        <Textarea value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} placeholder={field.validation} className="min-h-20 resize-none text-sm" />
      ) : (
        <Input type={inputType} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} placeholder={field.validation} className={inputClass} />
      )}
      <span className="block text-[10px] leading-4 text-slate-400"><code>&lt;{field.tag}&gt;</code> · {field.validation}</span>
    </label>
  );
}

export default function ELGenerator() {
  const { schemes, addScheme, codeMasters, codeMasterStatus } = useStore();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [generatorMode, setGeneratorMode] = useState<GeneratorMode>('chooser');
  const [copySourceCode, setCopySourceCode] = useState('');
  const [form, setForm] = useState(defaultForm);
  const [activeFlow, setActiveFlow] = useState<FlowKey>('newCg');
  const [activeStep, setActiveStep] = useState<'identity' | 'fields' | 'preview'>('identity');
  const [search, setSearch] = useState('');
  const [editableFlows, setEditableFlows] = useState<ELFlow[]>(cloneBaselineFlows);
  const [editingField, setEditingField] = useState<ELField | null>(null);
  const [isFieldDialogOpen, setIsFieldDialogOpen] = useState(false);
  const [enabledFields, setEnabledFields] = useState<Record<FlowKey, string[]>>(baselineEnabledFields);
  const [fieldValues, setFieldValues] = useState<Record<FlowKey, Record<string, string>>>(() =>
    Object.fromEntries(flows.map((flow) => [flow.key, {}])) as Record<FlowKey, Record<string, string>>
  );
  const [copiedMasters, setCopiedMasters] = useState<Scheme['masters']>([]);
  const [copiedMlis, setCopiedMlis] = useState<Scheme['mlis']>([]);

  const currentFlow = editableFlows.find((flow) => flow.key === activeFlow) || editableFlows[0];
  const selectedTags = enabledFields[activeFlow] || [];
  const visibleFields = currentFlow.fields.filter((field) => field.label.toLowerCase().includes(search.toLowerCase()) || field.tag.includes(search.toLowerCase()));
  const selectedFields = currentFlow.fields.filter((field) => selectedTags.includes(field.tag));
  const currentValues = fieldValues[activeFlow] || {};
  const currentValidationErrors = validateFlow(selectedFields, currentValues, codeMasters);
  const totalFields = Object.values(enabledFields).reduce((total, fields) => total + fields.length, 0);
  const existingCodes = useMemo(() => new Set(schemes.map((scheme) => scheme.code.toLowerCase())), [schemes]);
  const copySource = schemes.find((scheme) => scheme.code === copySourceCode);

  function resetToBaseline(nextMode: Exclude<GeneratorMode, 'chooser'> = 'new') {
    setGeneratorMode(nextMode);
    setForm({ ...defaultForm });
    setEditableFlows(cloneBaselineFlows());
    setEnabledFields(baselineEnabledFields());
    setFieldValues(Object.fromEntries(flows.map((flow) => [flow.key, {}])) as Record<FlowKey, Record<string, string>>);
    setCopiedMasters([]);
    setCopiedMlis([]);
    setActiveFlow('newCg');
    setActiveStep('identity');
    setSearch('');
    setCopySourceCode('');
  }

  function startCopy(source: Scheme) {
    const copiedFlows = flows.map((flow) => ({ ...flow, fields: fieldsForCopiedFlow(source, flow) }));
    let copiedCode = `${source.code}COPY`;
    let copyNumber = 2;
    while (existingCodes.has(copiedCode.toLowerCase())) {
      copiedCode = `${source.code}COPY${copyNumber}`;
      copyNumber += 1;
    }
    setGeneratorMode('copy');
    setCopySourceCode(source.code);
    setForm({
      code: copiedCode,
      name: `${source.name} - Copy`,
      shortDescription: source.shortDescription,
      objective: source.objective,
      effectiveFrom: source.effectiveFrom,
      productGroup: source.productGroup,
    });
    setEditableFlows(copiedFlows);
    setEnabledFields(Object.fromEntries(copiedFlows.map((flow) => [flow.key, flow.fields.map((field) => field.tag)])) as Record<FlowKey, string[]>);
    setFieldValues(Object.fromEntries(flows.map((flow) => [flow.key, {}])) as Record<FlowKey, Record<string, string>>);
    setCopiedMasters(source.masters ? structuredClone(source.masters) : []);
    setCopiedMlis(source.mlis ? structuredClone(source.mlis) : []);
    setActiveFlow('newCg');
    setActiveStep('identity');
    setSearch('');
  }

  function toggleField(tag: string) {
    setEnabledFields((previous) => ({
      ...previous,
      [activeFlow]: previous[activeFlow].includes(tag) ? previous[activeFlow].filter((item) => item !== tag) : [...previous[activeFlow], tag],
    }));
  }

  function resetFields() {
    setEnabledFields((previous) => ({ ...previous, [activeFlow]: currentFlow.fields.map((field) => field.tag) }));
  }

  function openAddField() {
    setEditingField({
      id: `custom-${Date.now()}`,
      tag: '',
      label: '',
      description: '',
      type: 'Text',
      requirement: 'Optional',
      validation: '',
      category: 'Custom',
    });
    setIsFieldDialogOpen(true);
  }

  function openEditField(field: ELField) {
    setEditingField({ ...field });
    setIsFieldDialogOpen(true);
  }

  function updateEditingField(patch: Partial<ELField>) {
    setEditingField((previous) => previous ? { ...previous, ...patch } : previous);
  }

  function saveFieldDefinition() {
    if (!editingField?.tag.trim() || !editingField.label.trim()) {
      toast({ title: 'Complete the field definition', description: 'A field name and XML tag are required.', variant: 'destructive' });
      return;
    }
    const tag = editingField.tag.trim().replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
    if (!tag) {
      toast({ title: 'Invalid XML tag', description: 'Use letters, numbers, or underscores for the XML tag.', variant: 'destructive' });
      return;
    }
    const duplicate = currentFlow.fields.some((field) => field.id !== editingField.id && field.tag.toLowerCase() === tag);
    if (duplicate) {
      toast({ title: 'XML tag already exists', description: 'Use a unique tag within this transaction layout.', variant: 'destructive' });
      return;
    }
    const nextField = { ...editingField, tag, id: editingField.id || tag, label: editingField.label.trim(), category: editingField.category.trim() || 'Custom' };
    setEditableFlows((previous) => previous.map((flow) => flow.key !== activeFlow ? flow : {
      ...flow,
      fields: flow.fields.some((field) => field.id === nextField.id) ? flow.fields.map((field) => field.id === nextField.id ? nextField : field) : [...flow.fields, nextField],
    }));
    if (!currentFlow.fields.some((field) => field.id === nextField.id)) {
      setEnabledFields((previous) => ({ ...previous, [activeFlow]: [...previous[activeFlow], nextField.tag] }));
    } else if (editingField.tag !== nextField.tag) {
      setEnabledFields((previous) => ({ ...previous, [activeFlow]: previous[activeFlow].map((item) => item === editingField.tag ? nextField.tag : item) }));
    }
    setIsFieldDialogOpen(false);
    setEditingField(null);
  }

  function deleteField(field: ELField) {
    if (!confirm(`Remove ${field.label} from the ${currentFlow.shortLabel} layout?`)) return;
    setEditableFlows((previous) => previous.map((flow) => flow.key !== activeFlow ? flow : { ...flow, fields: flow.fields.filter((item) => item.id !== field.id) }));
    setEnabledFields((previous) => ({ ...previous, [activeFlow]: previous[activeFlow].filter((tag) => tag !== field.tag) }));
  }

  function setFieldValue(tag: string, value: string) {
    setFieldValues((previous) => ({
      ...previous,
      [activeFlow]: { ...previous[activeFlow], [tag]: value },
    }));
  }

  function saveScheme(event: FormEvent) {
    event.preventDefault();
    const code = form.code.trim().toUpperCase();
    if (!code || !form.name.trim()) {
      toast({ title: 'Complete the scheme identity', description: 'Scheme code and name are required.', variant: 'destructive' });
      setActiveStep('identity');
      return;
    }
    if (existingCodes.has(code.toLowerCase())) {
      toast({ title: 'Scheme code already exists', description: `Use a new code instead of ${code}.`, variant: 'destructive' });
      return;
    }

    const section = (id: string, title: string, type: SchemeSection['type'], description: string, items: any[]): SchemeSection => ({
      id, title, type, description, items, displayOrder: Number(id), visible: true,
    });
    const generatedSections: SchemeSection[] = [
      section('1', 'Education loan guarantee overview', 'richText', form.objective, []),
      section('2', 'Transaction layouts', 'featureCards', 'Use the same configured contract for every operational stage of the scheme.', editableFlows.map((flow) => ({ title: flow.label, description: `${enabledFields[flow.key].length} enabled fields · ${flow.versionDate}` }))),
      section('3', 'New CG borrower and loan fields', 'eligibility', 'Fields based on the official NCGTC Education Scheme New CG input layout.', currentFlow.key === 'newCg' ? currentFlow.fields.filter((field) => enabledFields.newCg.includes(field.tag)).map((field) => ({ description: `${field.label} — ${field.requirement}. ${field.validation}` })) : []),
      section('4', 'Claims and post-claim recovery', 'timeline', 'The generated scheme includes first claim, recovery and final claim transaction contracts.', editableFlows.filter((flow) => ['firstClaim', 'recovery', 'finalClaim'].includes(flow.key)).map((flow) => ({ title: flow.shortLabel, description: flow.description }))),
    ];
    const newScheme: Scheme = {
      id: `s-${Date.now()}`,
      code,
      slug: code.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: form.name.trim(),
      shortDescription: form.shortDescription.trim(),
      productGroup: form.productGroup,
      status: 'draft',
      effectiveFrom: form.effectiveFrom,
      objective: form.objective.trim(),
      displayOrder: schemes.length + 1,
      lastUpdated: new Date().toISOString(),
      sections: generatedSections,
      documents: editableFlows.map((flow) => ({ id: `doc-${flow.key}`, title: `${flow.label} XML template`, documentType: 'XML Layout', fileName: `${code}-${flow.key}.xml`, fileUrl: '' })),
       mlis: copiedMlis,
      fields: editableFlows.flatMap((flow) => flow.fields.map((field): SchemeFieldDefinition => ({
        id: `${flow.key}-${field.id}`,
        key: field.tag,
        label: field.label,
        type: field.type,
        requirement: field.requirement,
        description: field.description,
        validation: field.validation,
        flow: flow.shortLabel,
        masterKey: getCatalogKey(field),
        rules: {
          conditionField: field.conditionField,
          conditionOperator: field.conditionOperator,
          conditionValue: field.conditionValue,
          min: field.min,
          max: field.max,
          pattern: field.pattern,
          errorMessage: field.errorMessage,
        },
      }))),
       masters: copiedMasters,
      inputChannels: createDefaultSchemeInputChannels(),
    };
    addScheme(newScheme);
     toast({ title: 'NCGTC scheme generated', description: `${code} was created as a draft with six transaction layouts.` });
    setLocation(`/admin/schemes/${code}/edit`);
  }

  function downloadCurrent() {
    if (codeMasterStatus !== 'ready') {
      toast({ title: 'Official code master is not ready', description: 'Wait for the bundled SURGE workbook to finish loading before downloading.', variant: 'destructive' });
      return;
    }
    if (currentValidationErrors.length > 0) {
      toast({ title: 'Complete the XML values', description: currentValidationErrors[0], variant: 'destructive' });
      return;
    }
    downloadText(`${form.code.toUpperCase()}-${currentFlow.key}.xml`, buildXml(currentFlow, selectedFields, form.name, form.code, currentValues));
    toast({ title: 'XML template downloaded', description: `${currentFlow.shortLabel} layout includes ${selectedFields.length} fields.` });
  }

  function copyCurrent() {
    navigator.clipboard?.writeText(buildXml(currentFlow, selectedFields, form.name, form.code, currentValues));
    toast({ title: 'XML copied', description: 'The selected transaction layout is on your clipboard.' });
  }

  if (generatorMode === 'chooser') {
    return (
      <AdminLayout>
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3">
            <Button variant="ghost" size="icon" onClick={() => setLocation('/admin')} className="mt-1 text-muted-foreground"><ArrowLeft className="h-5 w-5" /></Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Scheme builder / NCGTC official baseline</p>
                <Badge variant="outline" className="gap-1 text-[10px]"><ShieldCheck className="h-3 w-3" />Source mapped</Badge>
              </div>
              <h1 className="mt-2 flex items-center gap-3 text-3xl font-bold tracking-tight text-slate-950"><GraduationCap className="hidden h-8 w-8 text-primary sm:block" />NCGTC Scheme Generator</h1>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">Create a new NCGTC scheme from the official Education Loan baseline, or copy an existing scheme and refine its identity, fields, code masters and transaction layouts.</p>
            </div>
          </div>
          <a href="https://surge.ncgtc.in/educationdownloadtemplates.html#nbb" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"><Info className="h-4 w-4" />Open official source page</a>
        </div>

        <div className={`mb-6 flex flex-col gap-2 rounded-xl border p-4 text-sm sm:flex-row sm:items-center sm:justify-between ${codeMasterStatus === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          <div><p className="font-semibold">Official SURGE code master {codeMasterStatus === 'loading' ? 'loading' : codeMasterStatus === 'ready' ? 'loaded' : 'unavailable'}</p><p className="mt-1 text-xs opacity-80">Version date: {codeMasters.versionDate} · {codeMasters.sourceFile}</p></div>
          <a href={codeMasters.sourceUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold underline">View workbook source</a>
        </div>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="border-b bg-slate-50/70">
            <CardTitle className="flex items-center gap-2 text-base"><LayoutTemplate className="h-4 w-4 text-primary" />Start a scheme</CardTitle>
            <p className="text-sm leading-6 text-slate-500">Choose how to begin. Both options open the same NCGTC generator with editable identity, transaction fields, XML preview and validation.</p>
          </CardHeader>
          <CardContent className="space-y-6 p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <button type="button" onClick={() => resetToBaseline('new')} className="group rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-primary/50 hover:bg-primary/[0.03]">
                <div className="flex items-start justify-between gap-4"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary"><Plus className="h-5 w-5" /></span><span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Recommended for a new product</span></div>
                <h2 className="mt-5 text-lg font-bold text-slate-900">Create new scheme</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">Start with the official NCGTC Education Loan transaction layouts and define a new scheme code, name, objective and field contract.</p>
                <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary group-hover:underline">Start from official baseline <Check className="h-4 w-4" /></span>
              </button>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-4"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700"><Clipboard className="h-5 w-5" /></span><span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Preserves configured work</span></div>
                <h2 className="mt-5 text-lg font-bold text-slate-900">Copy existing scheme</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">Bring an existing scheme’s identity, fields, master data and participating MLIs into the generator, then change the copy before saving it as a new draft.</p>
                {schemes.length > 0 ? (
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <select value={copySourceCode} onChange={(event) => setCopySourceCode(event.target.value)} className="h-10 min-w-0 flex-1 rounded-md border border-input bg-white px-3 text-sm">
                      <option value="">Select a scheme to copy</option>
                      {schemes.map((scheme) => <option key={scheme.code} value={scheme.code}>{scheme.code} · {scheme.name}</option>)}
                    </select>
                    <Button type="button" onClick={() => copySource && startCopy(copySource)} disabled={!copySource} className="gap-2"><Clipboard className="h-4 w-4" />Copy scheme</Button>
                  </div>
                ) : (
                  <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">No existing schemes are available yet. Create the first scheme from the official baseline.</p>
                )}
              </div>
            </div>
            <div className="grid gap-3 rounded-lg border border-blue-100 bg-blue-50/60 p-4 text-xs leading-5 text-blue-900 sm:grid-cols-3">
              <div><strong className="block text-blue-950">Official layouts</strong>New CG, continuity, update, first claim, recovery and final claim.</div>
              <div><strong className="block text-blue-950">Safe copying</strong>The source scheme is not changed. A new code is required before saving.</div>
              <div><strong className="block text-blue-950">Review before publish</strong>Every generated scheme opens as a draft for admin review.</div>
            </div>
          </CardContent>
        </Card>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="icon" onClick={() => setLocation('/admin')} className="mt-1 text-muted-foreground"><ArrowLeft className="h-5 w-5" /></Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Scheme builder / NCGTC official baseline</p>
              <Badge variant="outline" className="gap-1 text-[10px]"><ShieldCheck className="h-3 w-3" />Source mapped</Badge>
            </div>
            <h1 className="mt-2 flex items-center gap-3 text-3xl font-bold tracking-tight text-slate-950"><GraduationCap className="hidden h-8 w-8 text-primary sm:block" />NCGTC Scheme Generator</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{generatorMode === 'copy' && copySource ? `Copying ${copySource.code} · ${copySource.name}. Review and customize the copy before saving it as a new draft.` : 'Create the official Education Loan guarantee structure with a new scheme identity, editable transaction layouts and a validated XML contract.'}</p>
          </div>
        </div>
        <a href="https://surge.ncgtc.in/educationdownloadtemplates.html#nbb" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"><Info className="h-4 w-4" />Open official source page</a>
      </div>

      {generatorMode === 'copy' && copySource && <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><div><span className="font-semibold">Copy source:</span> {copySource.code} · {copySource.name}<span className="ml-2 text-xs text-amber-700">Identity, fields, masters and MLI assignments have been brought into this draft.</span></div><Button type="button" variant="outline" size="sm" onClick={() => resetToBaseline('new')} className="gap-2 border-amber-300 bg-white text-amber-900 hover:bg-amber-100"><Plus className="h-3.5 w-3.5" />Start a new scheme instead</Button></div>}

      <div className={`mb-6 flex flex-col gap-2 rounded-xl border p-4 text-sm sm:flex-row sm:items-center sm:justify-between ${codeMasterStatus === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
        <div><p className="font-semibold">Official SURGE code master {codeMasterStatus === 'loading' ? 'loading' : codeMasterStatus === 'ready' ? 'loaded' : 'unavailable'}</p><p className="mt-1 text-xs opacity-80">Version date: {codeMasters.versionDate} · {codeMasters.sourceFile}</p></div>
        <a href={codeMasters.sourceUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold underline">View workbook source</a>
      </div>

      <div className="mb-6 grid gap-3 md:grid-cols-3">
        {[
          { key: 'identity', label: '1. Scheme identity', icon: Settings2, detail: `${form.code || 'New code'} · ${form.name || 'New name'}` },
          { key: 'fields', label: '2. Transaction fields', icon: FileSpreadsheet, detail: `${totalFields} enabled fields across ${editableFlows.length} layouts` },
          { key: 'preview', label: '3. Preview & generate', icon: FileCode2, detail: `${currentFlow.shortLabel} XML template ready` },
        ].map((step) => {
          const Icon = step.icon;
          return <button key={step.key} onClick={() => setActiveStep(step.key as typeof activeStep)} className={`rounded-xl border p-4 text-left transition-colors ${activeStep === step.key ? 'border-primary bg-primary/5 shadow-sm' : 'border-slate-200 bg-white hover:border-primary/40'}`}><div className="flex items-center gap-3"><span className={`rounded-lg p-2 ${activeStep === step.key ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600'}`}><Icon className="h-4 w-4" /></span><span className="text-sm font-semibold text-slate-800">{step.label}</span></div><p className="mt-3 truncate text-xs text-slate-500">{step.detail}</p></button>;
        })}
      </div>

      {activeStep === 'identity' && (
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="border-b bg-slate-50/70"><CardTitle className="flex items-center gap-2 text-base"><LayoutTemplate className="h-4 w-4 text-primary" />{generatorMode === 'copy' ? 'Review copied scheme identity' : 'Define the new scheme'}</CardTitle><p className="text-sm text-slate-500">These values become the public scheme identity. The operational XML field contracts remain based on the official NCGTC layout unless you change the field selection in the next step.</p></CardHeader>
          <CardContent>
            <form onSubmit={(event) => { event.preventDefault(); setActiveStep('fields'); }} className="grid max-w-5xl gap-6 py-2 md:grid-cols-2">
              <div className="space-y-4">
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">New scheme code</span><Input value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="e.g. CGELX" /><span className="text-[11px] text-slate-400">Use a unique short code. This becomes the XML scheme prefix and public slug.</span></label>
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">New scheme name</span><Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Credit Guarantee Fund for Skill Education" /></label>
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Effective from</span><Input type="date" value={form.effectiveFrom} onChange={(event) => setForm({ ...form, effectiveFrom: event.target.value })} /></label>
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Product group</span><select value={form.productGroup} onChange={(event) => setForm({ ...form, productGroup: event.target.value as Scheme['productGroup'] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option>Product I</option><option>Product II</option></select></label>
              </div>
              <div className="space-y-4">
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Directory description</span><Textarea value={form.shortDescription} onChange={(event) => setForm({ ...form, shortDescription: event.target.value })} className="min-h-[92px] resize-none" placeholder="Short description shown in the public directory." /></label>
                <label className="block space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Scheme objective</span><Textarea value={form.objective} onChange={(event) => setForm({ ...form, objective: event.target.value })} className="min-h-[132px] resize-none" placeholder="Explain what the scheme guarantees and who it serves." /></label>
              </div>
              <div className="flex flex-wrap gap-3 border-t pt-5 md:col-span-2"><Button type="submit" className="gap-2">Continue to fields <Check className="h-4 w-4" /></Button><Button type="button" variant="outline" onClick={() => resetToBaseline('new')} className="gap-2"><RotateCcw className="h-4 w-4" />Reset to official baseline</Button></div>
            </form>
          </CardContent>
        </Card>
      )}

      {activeStep === 'fields' && (
        <div className="grid gap-6 xl:grid-cols-[270px_1fr]">
          <Card className="h-fit border-slate-200 shadow-sm">
            <CardHeader><CardTitle className="text-base">Transaction layouts</CardTitle><p className="text-xs leading-5 text-slate-500">The official source provides six separate XML contracts.</p></CardHeader>
            <CardContent className="space-y-1">
              {editableFlows.map((flow) => <button key={flow.key} onClick={() => { setActiveFlow(flow.key); setSearch(''); }} className={`w-full rounded-lg px-3 py-3 text-left ${activeFlow === flow.key ? 'bg-primary text-white' : 'hover:bg-slate-50'}`}><div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{flow.shortLabel}</span><span className={`text-xs ${activeFlow === flow.key ? 'text-white/75' : 'text-slate-400'}`}>{enabledFields[flow.key].length}/{flow.fields.length}</span></div><p className={`mt-1 text-xs leading-4 ${activeFlow === flow.key ? 'text-white/75' : 'text-slate-500'}`}>{flow.description}</p></button>)}
            </CardContent>
          </Card>
          <Card className="overflow-hidden border-slate-200 shadow-sm">
            <CardHeader className="border-b bg-slate-50/70"><div className="flex flex-col justify-between gap-3 md:flex-row md:items-start"><div><CardTitle className="text-base">{currentFlow.label}</CardTitle><p className="mt-1 max-w-2xl text-sm text-slate-500">{currentFlow.description}</p><p className="mt-2 text-xs text-slate-400">Official layout version date: {currentFlow.versionDate} · Root: <code>&lt;{currentFlow.root}&gt;</code></p></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={resetFields} className="gap-2"><RotateCcw className="h-3.5 w-3.5" />Reset fields</Button><Button size="sm" onClick={() => setActiveStep('preview')} className="gap-2">Preview XML <FileCode2 className="h-3.5 w-3.5" /></Button></div></div></CardHeader>
            <CardContent className="p-0">
              <div className="flex flex-col gap-3 border-b bg-white p-4 sm:flex-row sm:items-center sm:justify-between"><div className="text-sm text-slate-600"><span className="font-semibold text-slate-900">{selectedTags.length}</span> of {currentFlow.fields.length} fields included</div><div className="flex gap-2"><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter fields by name or XML tag..." className="max-w-sm" /><Button size="sm" onClick={openAddField} className="shrink-0 gap-2"><Plus className="h-4 w-4" />Add field</Button></div></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-[0.08em] text-slate-500"><tr><th className="w-16 px-5 py-3">Use</th><th className="px-5 py-3">Field</th><th className="px-5 py-3">XML tag</th><th className="px-5 py-3">Type</th><th className="px-5 py-3">Rule</th><th className="px-5 py-3">Code values</th><th className="px-5 py-3">Validation</th><th className="px-5 py-3">Actions</th></tr></thead><tbody>{visibleFields.map((field) => <tr key={field.id} className="border-t border-slate-100 align-top"><td className="px-5 py-4"><input type="checkbox" checked={selectedTags.includes(field.tag)} onChange={() => toggleField(field.tag)} className="h-4 w-4 accent-primary" /></td><td className="px-5 py-4"><p className="font-semibold text-slate-800">{field.label}</p><p className="mt-1 max-w-md text-xs leading-5 text-slate-500">{field.description}</p></td><td className="px-5 py-4"><code className="rounded bg-slate-100 px-2 py-1 text-xs text-primary">{`<${field.tag}>`}</code></td><td className="px-5 py-4 text-xs text-slate-600">{field.type}</td><td className="px-5 py-4"><FieldRequirement value={field.requirement} /></td><td className="px-5 py-4 text-xs text-slate-500">{getCatalogKey(field) ? <Badge variant="outline" className="text-[10px]">Selectable</Badge> : '—'}</td><td className="px-5 py-4 text-xs text-slate-500">{field.validation}</td><td className="px-5 py-4"><div className="flex gap-1"><Button variant="ghost" size="icon" onClick={() => openEditField(field)} aria-label={`Edit ${field.label}`}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" className="text-destructive" onClick={() => deleteField(field)} aria-label={`Delete ${field.label}`}><Trash2 className="h-4 w-4" /></Button></div></td></tr>)}</tbody></table></div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeStep === 'preview' && (
        <div className="space-y-6">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="border-b bg-slate-50/70"><CardTitle className="text-base">Populate selected XML values</CardTitle><p className="text-sm leading-6 text-slate-500">List fields use the official code master. Conditional fields become required or stay empty as the related selections change.</p></CardHeader>
            <CardContent className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
              {selectedFields.length > 0 ? selectedFields.map((field) => <ELValueEditor key={field.tag} field={field} values={currentValues} catalog={codeMasters} codeMasterStatus={codeMasterStatus} onChange={(value) => setFieldValue(field.tag, value)} />) : <p className="text-sm text-slate-500">No fields are enabled for this transaction.</p>}
            </CardContent>
          </Card>
          <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
          <Card className="h-fit border-slate-200 shadow-sm">
            <CardHeader><CardTitle className="text-base">Generate this scheme</CardTitle><p className="text-sm leading-6 text-slate-500">Review the generated structure, save it into the scheme catalogue, or download a layout for the selected transaction.</p></CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl border border-primary/15 bg-primary/5 p-4"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">New scheme</p><p className="mt-2 text-lg font-bold text-slate-950">{form.name || 'Unnamed scheme'}</p><p className="mt-1 text-sm text-slate-500">{form.code || 'NO-CODE'} · {form.productGroup} · Effective {form.effectiveFrom}</p></div>
              <div className="grid grid-cols-2 gap-3">{editableFlows.map((flow) => <div key={flow.key} className="rounded-lg border border-slate-200 p-3"><p className="text-xs font-semibold text-slate-700">{flow.shortLabel}</p><p className="mt-1 text-lg font-bold text-primary">{enabledFields[flow.key].length}</p><p className="text-[11px] text-slate-500">enabled fields</p></div>)}</div>
              <div className={`rounded-lg border p-3 text-xs leading-5 ${currentValidationErrors.length > 0 ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}><Info className="mr-1 inline h-3.5 w-3.5" />{currentValidationErrors.length > 0 ? `${currentValidationErrors.length} validation item${currentValidationErrors.length === 1 ? '' : 's'} must be resolved before download. ${currentValidationErrors[0]}` : 'The selected values pass the official code-master and conditional-field checks.'}</div>
              <form onSubmit={saveScheme} className="space-y-3"><Button type="submit" className="w-full gap-2"><Save className="h-4 w-4" />Save generated scheme as draft</Button><Button type="button" variant="outline" className="w-full gap-2" onClick={downloadCurrent}><Download className="h-4 w-4" />Download {currentFlow.shortLabel} XML</Button></form>
            </CardContent>
          </Card>
          <Card className="overflow-hidden border-slate-200 shadow-sm">
            <CardHeader className="border-b bg-slate-50/70"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><CardTitle className="text-base">XML layout preview</CardTitle><p className="mt-1 text-xs text-slate-500">Preview for the selected transaction flow.</p></div><div className="flex gap-2"><select value={activeFlow} onChange={(event) => setActiveFlow(event.target.value as FlowKey)} className="h-9 rounded-md border border-input bg-white px-2 text-xs"><option value="newCg">New CG</option><option value="continuity">Continuity CG</option><option value="update">Update CG</option><option value="firstClaim">First Claim</option><option value="recovery">Recovery</option><option value="finalClaim">Final Claim</option></select><Button variant="outline" size="sm" onClick={copyCurrent} className="gap-2"><Clipboard className="h-3.5 w-3.5" />Copy</Button></div></div></CardHeader>
             <CardContent className="p-0"><pre className="max-h-[640px] overflow-auto bg-slate-950 p-5 text-xs leading-6 text-slate-200"><code>{buildXml(currentFlow, selectedFields, form.name, form.code, currentValues)}</code></pre></CardContent>
          </Card>
          </div>
        </div>
      )}

      <Dialog open={isFieldDialogOpen} onOpenChange={(open) => { setIsFieldDialogOpen(open); if (!open) setEditingField(null); }}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingField && currentFlow.fields.some((field) => field.id === editingField.id) ? 'Edit transaction field' : 'Add custom transaction field'}</DialogTitle>
          </DialogHeader>
          {editingField && (
            <div className="grid gap-5 py-2">
              <div className="rounded-lg border border-blue-100 bg-blue-50/60 p-3 text-sm leading-5 text-blue-900">
                Change the field label, XML tag, type, rule, code values, and validation. New fields are added to the selected transaction layout and can be included or excluded with the Use checkbox.
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Field name</span><Input value={editingField.label} onChange={(event) => updateEditingField({ label: event.target.value })} placeholder="Applicant's Name" /></label>
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">XML tag / new field name</span><Input value={editingField.tag} onChange={(event) => updateEditingField({ tag: event.target.value })} placeholder="applicant_name" /><span className="text-[11px] text-slate-400">Letters, numbers, and underscores only.</span></label>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Data type</span><select value={editingField.type} onChange={(event) => updateEditingField({ type: event.target.value as FieldType })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm">{['Text', 'Long Text', 'Alphanumeric', 'Email', 'Phone', 'Number', 'Decimal', 'Currency', 'Percentage', 'Date', 'DateTime', 'List', 'Boolean', 'File'].map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Rule</span><select value={editingField.requirement} onChange={(event) => updateEditingField({ requirement: event.target.value as Requirement })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="Mandatory">Mandatory</option><option value="Optional">Optional</option><option value="Conditional">Conditional</option></select></label>
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Category</span><Input value={editingField.category} onChange={(event) => updateEditingField({ category: event.target.value })} placeholder="Borrower, Loan, Custom" /></label>
              </div>
              {editingField.requirement === 'Conditional' && (
                <div className="grid gap-4 rounded-lg border border-amber-200 bg-amber-50/50 p-4 md:grid-cols-3">
                  <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Depends on field</span><select value={editingField.conditionField || ''} onChange={(event) => updateEditingField({ conditionField: event.target.value })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="">Select a field</option>{currentFlow.fields.filter((field) => field.id !== editingField.id).map((field) => <option key={field.id} value={field.tag}>{field.label} ({field.tag})</option>)}</select></label>
                  <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Condition</span><select value={editingField.conditionOperator || 'equals'} onChange={(event) => updateEditingField({ conditionOperator: event.target.value as ConditionOperator })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="equals">Equals</option><option value="notEquals">Does not equal</option><option value="notEmpty">Is not empty</option><option value="empty">Is empty</option><option value="greaterThan">Greater than</option><option value="lessThan">Less than</option><option value="contains">Contains</option></select></label>
                  <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Dependent value</span><Input value={editingField.conditionValue || ''} onChange={(event) => updateEditingField({ conditionValue: event.target.value })} placeholder="Y or configured value" /></label>
                </div>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Description</span><Textarea value={editingField.description} onChange={(event) => updateEditingField({ description: event.target.value })} placeholder="Explain what this field captures." className="min-h-24 resize-none" /></label>
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Validation note</span><Textarea value={editingField.validation} onChange={(event) => updateEditingField({ validation: event.target.value })} placeholder="Example: Up to 12 digits." className="min-h-24 resize-none" /></label>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Code master</span><select value={editingField.catalogKey || fieldCatalogByTag[editingField.tag] || ''} onChange={(event) => updateEditingField({ catalogKey: event.target.value ? event.target.value as ELCodeMasterKey : undefined })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="">None / custom values</option>{(['gender', 'religion', 'casteCategory', 'state', 'district', 'course', 'courseType', 'courseCategory', 'relationship', 'occupation', 'yesNo', 'npa', 'closure'] as ELCodeMasterKey[]).map((key) => <option key={key} value={key}>{key}</option>)}</select></label>
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Minimum</span><Input value={editingField.min || ''} onChange={(event) => updateEditingField({ min: event.target.value })} placeholder="Number or text length" /></label>
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Maximum</span><Input value={editingField.max || ''} onChange={(event) => updateEditingField({ max: event.target.value })} placeholder="Number or text length" /></label>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Regex pattern</span><Input value={editingField.pattern || ''} onChange={(event) => updateEditingField({ pattern: event.target.value })} placeholder="^[A-Z0-9]+$" /></label>
                <label className="space-y-1.5"><span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Custom error message</span><Input value={editingField.errorMessage || ''} onChange={(event) => updateEditingField({ errorMessage: event.target.value })} placeholder="Enter a helpful validation message." /></label>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setIsFieldDialogOpen(false); setEditingField(null); }}>Cancel</Button>
            <Button onClick={saveFieldDefinition} className="gap-2"><Save className="h-4 w-4" />Save field</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="mt-6 flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-500"><CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-emerald-600" /><p><strong className="text-slate-700">Official code values connected.</strong> The generator parses the bundled SURGE workbook dated {codeMasters.versionDate} for selectable gender, religion, caste, state, district, course, relationship and occupation values, and validates CSIS, NPA and closure selections before download.</p></div>
    </AdminLayout>
  );
}