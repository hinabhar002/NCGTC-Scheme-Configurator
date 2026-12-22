import type { SchemeDataTableDefinition, SchemeFieldDefinition } from '@/store/schema';
import { createEclgsOldFields, eclgsOldDataTables, eclgsOldInternalTables, eclgsOldWorkflows } from '@/data/eclgs-old-schema';

export type TemplateFormat = 'Excel' | 'XLS' | 'XML' | 'CSV' | 'TXT' | 'PDF' | 'DOCX';

export interface SchemeTemplateProfile {
  id: string;
  code: string;
  name: string;
  sourcePage: string;
  sourceLabel: string;
  assetCount: number;
  lastReviewed: string;
  formats: TemplateFormat[];
  workflows: string[];
  governance: string[];
  notes: string;
  sourceUrl?: string;
  fields?: SchemeFieldDefinition[];
  dataTables?: SchemeDataTableDefinition[];
  internalTables?: string[];
}

const SOURCE = 'https://surge.ncgtc.in/helptopics.html#nbb';

export const officialSchemeTemplates: SchemeTemplateProfile[] = [
  {
    id: 'cgfel', code: 'CGFEL', name: 'Credit Guarantee Fund Scheme for Education Loans',
    sourcePage: 'educationdownloadtemplates.html', sourceLabel: 'Credit Guarantee Fund For Education',
    assetCount: 11, lastReviewed: '12-May-2026', formats: ['XML', 'Excel', 'XLS', 'PDF'],
    workflows: ['New CG', 'Continuity CG', 'Update CG', 'First Claim', 'Post-Claim Recovery', 'Final Claim'],
    governance: ['Code master', 'Field-level mandatory rules', 'Conditional NPA and closure fields', 'Scheme version date'],
    notes: 'The education baseline uses borrower XML for New CG and separate XML layouts for continuity, update, claims and recovery.',
  },
  {
    id: 'cgfsd', code: 'CGFSD', name: 'Credit Guarantee Fund Scheme for Skill Development Loans',
    sourcePage: 'skilldownloadtemplates.html', sourceLabel: 'Credit Guarantee Fund For Skill',
    assetCount: 7, lastReviewed: '07-Oct-2020', formats: ['XML', 'Excel', 'XLS'],
    workflows: ['New CG', 'Continuity CG', 'Disbursement', 'Claim', 'Post-Claim Recovery'],
    governance: ['Code master', 'Disbursement contract', 'Co-lending fields', 'Recovery notification'],
    notes: 'Skill Development extends the education-style borrower model with disbursement and co-lending fields.',
  },
  {
    id: 'eclgs-old', code: 'ECLGSOLD', name: 'ECLGS OLD',
    sourcePage: '', sourceLabel: 'User-provided legacy table definition',
    assetCount: 1, lastReviewed: 'User-provided', formats: ['TXT'],
    workflows: eclgsOldWorkflows,
    governance: [
      'Six operational tables mapped to separate response modules',
      'Generated auto-increment primary keys are excluded from user forms',
      'VARCHAR maximum lengths become safe field-level validation rules',
      'Custom plain-language rules compile into scheme/module MySQL procedures',
      'Nullability and business-required rules need review before publishing',
    ],
    notes: 'A reusable legacy ECLGS model from the uploaded table definitions. Bank and member reference tables are retained as internal-table notes; user authentication columns are never exposed as MLI form fields.',
    fields: createEclgsOldFields(),
    dataTables: eclgsOldDataTables,
    internalTables: eclgsOldInternalTables,
  },
  {
    id: 'cgfmu', code: 'CGFMU', name: 'Credit Guarantee Fund for Micro Units',
    sourcePage: 'MudraDownloadTemplates.html', sourceLabel: 'Credit Guarantee Fund for Micro Units',
    assetCount: 10, lastReviewed: '2026', formats: ['XML', 'Excel', 'XLS', 'PDF'],
    workflows: ['New CG', 'Update CG', 'Claim', 'Post-Claim Recovery'],
    governance: ['Code master', 'MUDRA SOP', 'Eligibility checks', 'File upload processing'],
    notes: 'The MUDRA documentation adds eligibility checks and end-to-end file processing guidance around the core flows.',
  },
  {
    id: 'cgssi', code: 'CGSSI', name: 'Credit Guarantee Scheme for Stand Up India',
    sourcePage: 'StandupDownloadTemplates.html', sourceLabel: 'Credit Guarantee Fund For Standup India',
    assetCount: 7, lastReviewed: '2026', formats: ['XML', 'Excel', 'XLS', 'PDF'],
    workflows: ['New CG', 'Continuity CG', 'Post-Claim Recovery', 'First / Final Claim'],
    governance: ['Code master', 'Recovery claim amount module', 'First and final claim process'],
    notes: 'Stand Up India follows borrower XML contracts with recovery and first/final claim operating guidance.',
  },
  {
    id: 'lgscas', code: 'LGSCAS', name: 'Loan Book Guarantee Scheme for Covid Affected Sectors',
    sourcePage: 'LGSCASDownloadTemplates.html', sourceLabel: 'Credit Line B Guarantee',
    assetCount: 15, lastReviewed: '2026', formats: ['XML', 'Excel', 'XLS', 'PDF', 'DOCX'],
    workflows: ['New CG', 'Partial Disbursement', 'Update CG', 'Interim Claim', 'Final Claim', 'Recovery', 'Search / View'],
    governance: ['Code master', 'Partial disbursement rules', 'Interim and final claims', 'Recovery reports', 'Search and view'],
    notes: 'LGSCAS is the strongest reusable model for schemes that need partial disbursement and interim/final claim states.',
  },
  {
    id: 'cgsmfi', code: 'CGSMFI', name: 'Credit Guarantee Fund for Microfinance Institute',
    sourcePage: 'MFIDownloadTemplates.html', sourceLabel: 'Credit Guarantee Fund for Microfinance Institute',
    assetCount: 18, lastReviewed: '2026', formats: ['XML', 'CSV', 'TXT', 'Excel', 'XLS', 'PDF'],
    workflows: ['MFI Data Upload', 'Borrower Bulk Upload', 'Disbursement', 'Update CG', 'Outstanding Report', 'Final Claim', 'Recovery', 'Search / View'],
    governance: ['Code master', 'Bulk upload formats', 'Outstanding reporting', 'Claim and recovery reports'],
    notes: 'MFI is the bulk-data model: one scheme supports XML, CSV and TXT uploads alongside reports and servicing workflows.',
  },
  {
    id: 'cgsmfi2', code: 'CGSMFI2', name: 'Credit Guarantee Fund for Microfinance Institute 2',
    sourcePage: 'MFI2DownloadTemplates.html', sourceLabel: 'Credit Guarantee Fund for Microfinance Institute 2',
    assetCount: 4, lastReviewed: '2026', formats: ['PDF', 'CSV'],
    workflows: ['New CG', 'Disbursement', 'Quarterly Data Upload'],
    governance: ['Quarterly upload instructions', 'Disbursement module'],
    notes: 'CGSMFI2 is a lighter operating model focused on new guarantees, disbursement and quarterly portfolio uploads.',
  },
  {
    id: 'cgsst', code: 'CGSST', name: 'Credit Guarantee Scheme for Startups - Transaction Based',
    sourcePage: 'SSTDownloadTemplates.html', sourceLabel: 'Credit Guarantee Scheme for Startups',
    assetCount: 9, lastReviewed: '2026', formats: ['XML', 'Excel', 'XLS', 'PDF'],
    workflows: ['New CG', 'Disbursement', 'Continuity CG', 'Update CG', 'Recovery'],
    governance: ['Code master', 'File processing and payment flow', 'Continuity rules'],
    notes: 'The transaction-based startup model separates new guarantee, disbursement, continuity, update and recovery contracts.',
  },
  {
    id: 'lih', code: 'LIH', name: 'Credit Guarantee Scheme for Housing Loan',
    sourcePage: 'HousingLoan.html', sourceLabel: 'Housing Loan',
    assetCount: 11, lastReviewed: '2026', formats: ['Excel', 'XLS', 'PDF'],
    workflows: ['New CG', 'Disbursement', 'Monthly Outstanding', 'CG Update', 'NPA', 'Claim', 'Recovery'],
    governance: ['NPA code master', 'General code master', 'Monthly outstanding report', 'Claim and recovery modules'],
    notes: 'Housing Loan explicitly separates NPA input, monthly outstanding, claim and recovery modules.',
  },
  {
    id: 'cgs-npf', code: 'CGS-NPF', name: 'Credit Guarantee Scheme for e-NWR Based Pledge Financing',
    sourcePage: 'NPFLoan.html', sourceLabel: 'e-NWR Based Pledge Financing',
    assetCount: 5, lastReviewed: '2026', formats: ['Excel', 'PDF'],
    workflows: ['New CG', 'Continuity CG', 'Interim Claim', 'Recovery'],
    governance: ['Code master', 'Interim/final claim manual', 'Recovery manual'],
    notes: 'NPF is a compact pledge-finance model with continuity, interim/final claim guidance and recovery.',
  },
  {
    id: 'cgssu', code: 'CGSSU', name: 'Credit Guarantee Scheme for Startups - Umbrella Based',
    sourcePage: 'SSUDownloadTemplates.html', sourceLabel: 'Startup Umbrella Based Scheme',
    assetCount: 6, lastReviewed: '2026', formats: ['XML', 'Excel', 'XLS', 'PDF'],
    workflows: ['VDF Application', 'Fund Details', 'New CG', 'CG Update'],
    governance: ['Code master', 'VDF application manual', 'Fund details manual'],
    notes: 'Umbrella-based startups require fund vehicle/application data in addition to the guarantee record.',
  },
  {
    id: 'mcgs-msme', code: 'MCGS-MSME', name: 'Mutual Credit Guarantee Scheme for MSMEs',
    sourcePage: 'MSMEDownloadTemplates.html', sourceLabel: 'Mutual Credit Guarantee Scheme for MSMEs',
    assetCount: 8, lastReviewed: '2026', formats: ['Excel', 'XLS', 'PDF'],
    workflows: ['New CG', 'Disbursement', 'Continuity CG', 'Update CG'],
    governance: ['Code master', 'New CG validation', 'Disbursement validation', 'Payment flow'],
    notes: 'The MSME model is a structured Excel flow with separate New CG, disbursement, continuity and update layouts.',
  },
  {
    id: 'cgse', code: 'CGSE', name: 'Credit Guarantee Scheme for Exporters',
    sourcePage: 'EXPODownloadTemplates.html', sourceLabel: 'Credit Guarantee Scheme for Exporters',
    assetCount: 7, lastReviewed: '2026', formats: ['Excel', 'PDF'],
    workflows: ['New CG', 'Disbursement', 'Update CG', 'Reports'],
    governance: ['Exporter code master', 'New CG validation', 'Update CG validation', 'File processing'],
    notes: 'Exporter workflows add exporter-specific code values and a combined new CG, disbursement and reporting manual.',
  },
  {
    id: 'crgss', code: 'CRGSS', name: 'Credit Repayment Guarantee Sub-Scheme under UCF',
    sourcePage: 'CRGSS.html', sourceLabel: 'Credit Repayment Guarantee Sub-Scheme',
    assetCount: 9, lastReviewed: '12-Mar-2026', formats: ['Excel', 'DOCX'],
    workflows: ['New CG', 'Disbursement', 'CG Update', 'Monthly Outstanding Report'],
    governance: ['ULB master list', 'City and project masters', 'Maker-checker manuals', 'Monthly reporting'],
    notes: 'CRGSS adds ULB/project master data and explicit maker-checker manuals for file approval.',
  },
];

export const helpTopicsSource = SOURCE;