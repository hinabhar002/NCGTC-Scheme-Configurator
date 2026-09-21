export interface NCGTCReferenceProgram {
  code: string;
  label: string;
  guarantees: number;
  amountCrore: number;
  asOf: string;
  note: string;
}

export interface NCGTCReferenceSource {
  source: string;
  sourceUrl?: string;
  reportingDate: string;
  effectiveFrom: string;
  notes: string;
}

export interface DemoSchemeOperation {
  code: string;
  disbursementCrore: number;
  claimsCrore: number;
  recoveryCrore: number;
  borrowers: number;
}

export const ncgtcReference = {
  trustCount: 20,
  committedCorpusCrore: 97777.5,
  corpusAsOf: '31 Mar 2026',
  eclgsCombinedGuarantees: 12626694,
  eclgsCombinedAmountCrore: 618132,
  educationGuarantees: 1465102,
  educationAmountCrore: 59814.79,
};

export const ncgtcReferenceSource: NCGTCReferenceSource = {
  source: 'Government of India / Department of Financial Services (DFS) reference figures supplied for the NCGTC dashboard',
  reportingDate: '20 Aug 2026',
  effectiveFrom: '2026-08-20',
  notes: 'Programme-level as-of dates are retained below where the supplied figures use different reporting cut-offs. Corpus is reported separately from guarantees issued.',
};

export const ncgtcReferencePrograms: NCGTCReferenceProgram[] = [
  {
    code: 'ECLGS 1–4',
    label: 'ECLGS 1.0–4.0',
    guarantees: 11952715,
    amountCrore: 368108,
    asOf: 'Government update',
    note: 'Guarantees issued',
  },
  {
    code: 'ECLGS 5',
    label: 'ECLGS 5.0',
    guarantees: 673979,
    amountCrore: 250024,
    asOf: '20 Aug 2026',
    note: 'Guarantees issued',
  },
  {
    code: 'CGFEL',
    label: 'Education loans',
    guarantees: 1465102,
    amountCrore: 59814.79,
    asOf: '30 Jun 2026',
    note: 'Guarantees issued',
  },
];

// Demonstration-only operating figures used to populate the GUI charts.
// They are intentionally separate from official reference figures above.
export const demoSchemeOperations: DemoSchemeOperation[] = [
  { code: 'CGFEL', disbursementCrore: 12500, claimsCrore: 430, recoveryCrore: 118, borrowers: 1465102 },
  { code: 'CGSE', disbursementCrore: 8400, claimsCrore: 295, recoveryCrore: 86, borrowers: 812400 },
  { code: 'CGFMU', disbursementCrore: 6200, claimsCrore: 220, recoveryCrore: 64, borrowers: 584200 },
  { code: 'ECLGS', disbursementCrore: 5200, claimsCrore: 185, recoveryCrore: 51, borrowers: 268900 },
  { code: 'ECLGS5', disbursementCrore: 4800, claimsCrore: 160, recoveryCrore: 44, borrowers: 221300 },
  { code: 'CGFSD', disbursementCrore: 2900, claimsCrore: 112, recoveryCrore: 32, borrowers: 178600 },
  { code: 'CGSS', disbursementCrore: 2400, claimsCrore: 84, recoveryCrore: 21, borrowers: 94200 },
  { code: 'CGFF', disbursementCrore: 1800, claimsCrore: 67, recoveryCrore: 19, borrowers: 75300 },
  { code: 'CGFSI', disbursementCrore: 1500, claimsCrore: 55, recoveryCrore: 16, borrowers: 68100 },
  { code: 'CGSMFI', disbursementCrore: 1300, claimsCrore: 48, recoveryCrore: 14, borrowers: 59400 },
  { code: 'CGSMFI2', disbursementCrore: 1150, claimsCrore: 42, recoveryCrore: 12, borrowers: 52100 },
  { code: 'GSCD', disbursementCrore: 980, claimsCrore: 36, recoveryCrore: 10, borrowers: 31800 },
  { code: 'LGSCAS', disbursementCrore: 760, claimsCrore: 28, recoveryCrore: 8, borrowers: 26500 },
  { code: 'LGSCATSS', disbursementCrore: 690, claimsCrore: 24, recoveryCrore: 7, borrowers: 22100 },
  { code: 'MCGSMSME', disbursementCrore: 620, claimsCrore: 23, recoveryCrore: 6, borrowers: 18400 },
  { code: 'CGSNPF', disbursementCrore: 540, claimsCrore: 18, recoveryCrore: 5, borrowers: 14200 },
  { code: 'CRGFSLIH', disbursementCrore: 460, claimsCrore: 16, recoveryCrore: 4, borrowers: 11900 },
  { code: 'CRGSS', disbursementCrore: 340, claimsCrore: 12, recoveryCrore: 3, borrowers: 8200 },
  { code: 'CAECE', disbursementCrore: 260, claimsCrore: 9, recoveryCrore: 2, borrowers: 6300 },
  { code: 'SEOE', disbursementCrore: 180, claimsCrore: 6, recoveryCrore: 1, borrowers: 4100 },
];