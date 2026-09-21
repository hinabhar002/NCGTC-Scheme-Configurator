export interface ReportOption {
  key: string;
  name: string;
  description: string;
}

const commonReports: ReportOption[] = [
  { key: 'scheme-performance', name: 'Scheme performance summary', description: 'Disbursements, claims, NPA and recovery overview.' },
  { key: 'monthly-outstanding', name: 'Monthly outstanding report', description: 'Outstanding portfolio position at the selected reporting period.' },
];

const reportCatalog: Record<string, ReportOption[]> = {
  CGFEL: [
    ...commonReports,
    { key: 'el-new-cg', name: 'EL New CG submission report', description: 'Education loan applications received and guarantee status.' },
    { key: 'el-disbursement', name: 'EL disbursement report', description: 'Disbursement events received against approved guarantees.' },
    { key: 'el-claims-recovery', name: 'EL claims and recovery report', description: 'Claims movement, payments and post-claim recovery.' },
  ],
  CGSE: [
    ...commonReports,
    { key: 'skill-loan-portfolio', name: 'Skill loan portfolio report', description: 'Skill development loan applications and guarantee coverage.' },
    { key: 'skill-disbursement', name: 'Skill loan disbursement report', description: 'Disbursement and reconciliation activity for skill loans.' },
    { key: 'skill-claims', name: 'Skill loan claims report', description: 'Claims submitted, approved and paid for the scheme.' },
  ],
  CGFMU: [
    ...commonReports,
    { key: 'mfi-borrower-upload', name: 'MFI borrower upload report', description: 'Borrower files received, accepted and needing correction.' },
    { key: 'mfi-claims-recovery', name: 'MFI claims and recovery report', description: 'Claims and recovery movements for MFI lending.' },
  ],
  MFI: [
    ...commonReports,
    { key: 'mfi-borrower-upload', name: 'MFI borrower upload report', description: 'Borrower files received, accepted and needing correction.' },
    { key: 'mfi-portfolio', name: 'MFI portfolio report', description: 'Portfolio, disbursement and outstanding position.' },
  ],
};

const fallbackReports: ReportOption[] = [
  ...commonReports,
  { key: 'disbursement-summary', name: 'Disbursement summary', description: 'Disbursements captured for the selected scheme.' },
  { key: 'claims-status', name: 'Claims status report', description: 'Claims movement and current status.' },
  { key: 'recovery-refund', name: 'Recovery / refund statement', description: 'Recovery receipts and refunds reconciled for the scheme.' },
];

export function getReportsForScheme(schemeCode: string): ReportOption[] {
  return reportCatalog[schemeCode] ?? fallbackReports;
}