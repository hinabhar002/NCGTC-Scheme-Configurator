export type SchemeStatus = 'draft' | 'published' | 'archived';
export type SectionType = 'richText' | 'featureCards' | 'eligibility' | 'coverage' | 'fees' | 'timeline' | 'faq';

export interface SchemeSection {
  id: string;
  type: SectionType;
  title: string;
  description?: string;
  items?: any[]; // Flexible array for features, faqs, etc.
  displayOrder: number;
  visible: boolean;
}

export interface SchemeDocument {
  id: string;
  title: string;
  documentType: string;
  fileName: string;
  fileUrl: string;
}

export interface MLI {
  id: string;
  bankName: string;
  bankSector: string;
  status: 'active' | 'inactive';
}

export type MLIUserRole = 'Admin' | 'Maker' | 'Checker' | 'Auditor' | 'Main Auditor';
export type MLIUserStatus = 'active' | 'inactive';

export interface MLIUser {
  id: string;
  name: string;
  email: string;
  role: MLIUserRole;
  status: MLIUserStatus;
  createdAt: string;
}

export interface ManagedMLI extends MLI {
  mliCode: string;
  users: MLIUser[];
}

export type SchemeFieldType = 'Text' | 'Long Text' | 'Alphanumeric' | 'Email' | 'Phone' | 'Number' | 'Decimal' | 'Currency' | 'Percentage' | 'Date' | 'DateTime' | 'List' | 'Boolean' | 'File';
export type SchemeFieldRequirement = 'Mandatory' | 'Optional' | 'Conditional';
export type SchemeConditionOperator = 'equals' | 'notEquals' | 'notEmpty' | 'empty' | 'greaterThan' | 'lessThan' | 'contains';

export interface SchemeFieldRules {
  conditionField?: string;
  conditionOperator?: SchemeConditionOperator;
  conditionValue?: string;
  optionParentField?: string;
  optionStateField?: string;
  optionDistrictField?: string;
  calculation?: {
    type: 'dateAfterMonths' | 'amountDifference';
    minuendField?: string;
    subtrahendField?: string;
    dateField?: string;
    monthsField?: string;
  };
  min?: string;
  max?: string;
  pattern?: string;
  errorMessage?: string;
}

export interface SchemeFieldDefinition {
  id: string;
  key: string;
  label: string;
  type: SchemeFieldType;
  requirement: SchemeFieldRequirement;
  description: string;
  validation: string;
  flow: string;
  masterKey?: string;
  rules?: SchemeFieldRules;
  customValidation?: string;
  sourceTable?: string;
  sourceColumn?: string;
  sourceType?: string;
}

export interface SchemeDataTableDefinition {
  name: string;
  workflow: string;
  columns: Array<{
    name: string;
    mysqlType: string;
    primaryKey: boolean;
    autoIncrement: boolean;
  }>;
}

export type SchemeModuleValidationOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'greaterThan'
  | 'lessThan'
  | 'isEmpty'
  | 'isNotEmpty';

export interface SchemeModuleValidationCondition {
  id: string;
  kind: 'currentField' | 'priorResponse' | 'priorApproval';
  fieldKey?: string;
  operator?: SchemeModuleValidationOperator;
  value?: string;
  sourceModuleId?: string;
  currentMatchFieldKey?: string;
  sourceMatchFieldKey?: string;
  sourceFieldKey?: string;
  sourceOperator?: SchemeModuleValidationOperator;
  sourceValue?: string;
}

export interface SchemeModuleValidation {
  id: string;
  moduleId: string;
  name: string;
  failureMessage: string;
  conditions: SchemeModuleValidationCondition[];
  queryText?: string;
  assumptions?: string[];
}

export interface SchemeMasterValue {
  code: string;
  label: string;
  active: boolean;
  parentCode?: string;
  stateCode?: string;
  districtCode?: string;
  address?: string;
}

export interface SchemeMasterDefinition {
  id: string;
  key: string;
  label: string;
  description: string;
  source: string;
  versionDate: string;
  values: SchemeMasterValue[];
}

export type SchemeInputChannelType = 'form' | 'bulkExcel';
export type SchemeInputValidationMode = 'strict' | 'warn';

export interface SchemeInputChannel {
  id: string;
  type: SchemeInputChannelType;
  label: string;
  enabled: boolean;
  workflows: string;
  validationMode: SchemeInputValidationMode;
  templateFileName?: string;
  sheetName?: string;
  headerRow?: number;
  maxRows?: number;
  notes: string;
}

export type SchemeSubmissionStatus = 'submitted' | 'needs_review';

export interface SchemeSubmission {
  id: string;
  schemeCode: string;
  moduleId?: string;
  mliId?: string;
  channelType: SchemeInputChannelType;
  sourceName?: string;
  rowNumber?: number;
  values: Record<string, unknown>;
  validationMessages: string[];
  status: SchemeSubmissionStatus;
  approvalDecision?: 'approved' | 'rejected' | null;
  approvalDecidedAt?: string | null;
  approvalDecidedBy?: string | null;
  submittedAt: string;
  cgpan?: string;
}

export function createDefaultSchemeInputChannels(): SchemeInputChannel[] {
  return [
    { id: 'form-entry', type: 'form', label: 'Form-based entry', enabled: true, workflows: '', validationMode: 'strict', notes: 'Capture one record at a time through a guided form.' },
    { id: 'bulk-excel', type: 'bulkExcel', label: 'Bulk Excel upload', enabled: true, workflows: '', validationMode: 'strict', templateFileName: '', sheetName: 'Sheet1', headerRow: 1, maxRows: 5000, notes: 'Upload multiple records using the scheme Excel template.' },
  ];
}

export interface Scheme {
  id: string;
  code: string;
  slug: string;
  name: string;
  shortDescription: string;
  productGroup: 'Product I' | 'Product II';
  status: SchemeStatus;
  effectiveFrom: string;
  effectiveTo?: string;
  objective: string;
  displayOrder: number;
  lastUpdated: string;
  sections: SchemeSection[];
  documents: SchemeDocument[];
  mlis: MLI[];
  fields?: SchemeFieldDefinition[];
  masters?: SchemeMasterDefinition[];
  dataTables?: SchemeDataTableDefinition[];
  internalTables?: string[];
  moduleValidations?: SchemeModuleValidation[];
  inputChannels?: SchemeInputChannel[];
}

export type ELCodeMasterKey =
  | 'gender'
  | 'religion'
  | 'casteCategory'
  | 'state'
  | 'district'
  | 'course'
  | 'courseType'
  | 'courseCategory'
  | 'relationship'
  | 'occupation'
  | 'yesNo'
  | 'npa'
  | 'closure';

export interface ELCodeValue {
  code: string;
  label: string;
  stateCode?: string;
}

export interface ELCodeMasterCatalog {
  versionDate: string;
  sourceFile: string;
  sourceUrl: string;
  states: ELCodeValue[];
  districts: ELCodeValue[];
  gender: ELCodeValue[];
  religion: ELCodeValue[];
  casteCategory: ELCodeValue[];
  course: ELCodeValue[];
  courseType: ELCodeValue[];
  courseCategory: ELCodeValue[];
  relationship: ELCodeValue[];
  occupation: ELCodeValue[];
  yesNo: ELCodeValue[];
  npa: ELCodeValue[];
  closure: ELCodeValue[];
}

export type OperationalStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected' | 'settled';

export interface Disbursement {
  id: string;
  schemeCode: string;
  mliName: string;
  borrowerCount: number;
  amount: number;
  disbursedOn: string;
  status: 'submitted' | 'verified' | 'flagged';
}

export interface NpaRecord {
  id: string;
  schemeCode: string;
  borrowerName: string;
  mliName: string;
  markedOn: string;
  outstanding: number;
  status: 'standard' | 'npa' | 'under_review';
  reason: string;
}

export interface Claim {
  id: string;
  claimNumber: string;
  schemeCode: string;
  mliName: string;
  claimAmount: number;
  submittedOn: string;
  status: 'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected' | 'paid';
}

export interface Recovery {
  id: string;
  referenceNumber: string;
  schemeCode: string;
  mliName: string;
  type: 'recovery' | 'refund';
  amount: number;
  receivedOn: string;
  status: 'initiated' | 'received' | 'settled';
}

export type ReportScheduleFrequency = 'daily' | 'weekly' | 'monthly';
export type ReportScheduleStatus = 'active' | 'paused';
export type ReportDeliveryStatus = 'sending' | 'sent' | 'failed';

export interface ReportSchedule {
  id: string;
  name: string;
  recipientEmails: string[];
  frequency: ReportScheduleFrequency;
  time: string;
  dayOfWeek?: number;
  dayOfMonth?: number;
  schemeCode: string;
  reportKey: string;
  reportName: string;
  status: ReportScheduleStatus;
  timezone: string;
  nextRunAt: string;
  createdAt: string;
  updatedAt: string;
  source?: 'browser' | 'server';
  lastRunAt?: string | null;
  lastRunStatus?: 'sent' | 'failed' | null;
  lastError?: string | null;
  recentDeliveries?: Array<{
    id: string;
    recipientEmail: string;
    status: ReportDeliveryStatus;
    attemptedAt: string;
    sentAt: string | null;
    error: string | null;
  }>;
}
