export interface SchemeSubmissionRecord {
  id: string;
  cgpan: string | null;
  schemeCode: string;
  moduleId: string;
  mliId: string | null;
  channelType: string;
  sourceName: string | null;
  rowNumber: number | null;
  values: Record<string, unknown>;
  validationMessages: string[];
  status: string;
  approvalDecision?: "approved" | "rejected" | null;
  approvalDecidedAt?: Date | null;
  approvalDecidedBy?: string | null;
  submittedAt: Date;
  createdAt: Date;
}

export interface HelpdeskAttachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
  objectPath: string;
  createdAt: string;
}

export interface HelpdeskComment {
  id: string;
  authorName: string;
  authorRole: string;
  message: string;
  attachments?: HelpdeskAttachment[];
  createdAt: string;
}

export interface HelpdeskTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  schemeCode: string;
  requesterName: string;
  requesterEmail: string;
  assigneeId: string | null;
  assigneeName: string | null;
  slaDueAt: Date | null;
  attachments: HelpdeskAttachment[];
  comments: HelpdeskComment[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ReportDeliveryRecord {
  id: string;
  scheduleId: string;
  recipientEmail: string;
  status: string;
  attemptedAt: Date;
  sentAt: Date | null;
  providerMessageId: string | null;
  error: string | null;
}

export interface StoredReportSchedule {
  id: string;
  ownerKey: string;
  name: string;
  recipientEmails: string[];
  frequency: string;
  time: string;
  timezone: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  schemeCode: string;
  reportKey: string;
  reportName: string;
  reportSnapshot: {
    schemeName?: string;
    generatedAt?: string;
    disbursements: Array<Record<string, unknown>>;
    npaRecords: Array<Record<string, unknown>>;
    claims: Array<Record<string, unknown>>;
    recoveries: Array<Record<string, unknown>>;
    submissions: Array<Record<string, unknown>>;
  };
  status: string;
  nextRunAt: Date;
  createdAt: Date;
  updatedAt: Date;
  lastRunAt: Date | null;
  lastRunStatus: string | null;
  lastError: string | null;
}

export interface NCGTCReferenceProgram {
  code: string;
  label: string;
  guarantees: number;
  amountCrore: number;
  asOf: string;
  note: string;
}

export interface NCGTCReferenceFigures {
  trustCount: number;
  committedCorpusCrore: number;
  corpusAsOf: string;
  eclgsCombinedGuarantees: number;
  eclgsCombinedAmountCrore: number;
  educationGuarantees: number;
  educationAmountCrore: number;
  programs: NCGTCReferenceProgram[];
}

export interface NCGTCDemoOperation {
  code: string;
  disbursementCrore: number;
  claimsCrore: number;
  recoveryCrore: number;
  borrowers: number;
}

export interface NCGTCReferencePayload {
  figures: NCGTCReferenceFigures;
  demoOperations: NCGTCDemoOperation[];
}

export interface NCGTCReferenceSnapshotRecord {
  id: string;
  ownerKey: string;
  source: string;
  sourceUrl: string | null;
  reportingDate: string;
  effectiveFrom: string;
  notes: string | null;
  payload: NCGTCReferencePayload;
  demoOperationsEnabled: boolean;
  importedAt: Date;
  importedBy: string;
}

export interface MliApiCredentialRecord {
  mliId: string;
  apiKey: string;
  secretHash: string;
  tokenHash: string;
  createdAt: Date;
  rotatedAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
}

export const schemeSubmissions: SchemeSubmissionRecord[] = [];
export const helpdeskTickets: HelpdeskTicket[] = [];
export const reportSchedules: StoredReportSchedule[] = [];
export const reportDeliveries: ReportDeliveryRecord[] = [];
export const ncgtcReferenceSnapshots: NCGTCReferenceSnapshotRecord[] = [];
export const mliApiCredentials: MliApiCredentialRecord[] = [];
