export const initialSchemes = [
  {
    id: "s-cgfel", code: "CGFEL", slug: "cgfel", name: "Credit Guarantee Fund for Education Loans",
    shortDescription: "Guarantees for education loans to students pursuing higher education.",
    productGroup: "Product I", status: "published", effectiveFrom: "2015-09-16", displayOrder: 1,
    objective: "To guarantee education loans provided by banks to students pursuing higher education in India and abroad, reducing the risk for lenders and increasing access to education funding.",
    mlis: ["mli-1001", "mli-1002"],
    sections: [
      { title: "Overview", description: "The CGFEL scheme was established by the Government of India to ensure that no student is denied higher education due to lack of financial resources. It provides a guarantee to Member Lending Institutions (MLIs) against defaults on education loans." },
      { title: "Key Features", items: [{ title: "Maximum Loan Amount", description: "Up to ₹7.5 Lakhs without collateral or third-party guarantee." }, { title: "Guarantee Cover", description: "75% of the default amount (Principal + Interest)." }, { title: "Processing Fee", description: "Nil processing fee for guarantee cover." }] },
      { title: "Borrower Eligibility", items: ["Must be an Indian National.", "Secured admission to a recognized course in India or abroad.", "Meets the IBA Model Education Loan Scheme criteria.", "Loan sanctioned without collateral security and third-party guarantee."] }
    ],
    fields: [], masters: [], inputChannels: []
  },
  {
    id: "s-cgse", code: "CGSE", slug: "cgse", name: "Credit Guarantee Scheme for Skill Development",
    shortDescription: "Guarantees for skill development loans bridging the skills gap.",
    productGroup: "Product I", status: "published", effectiveFrom: "2015-11-20", displayOrder: 2,
    objective: "To provide guarantee cover for loans advanced by banks to individuals for pursuing skill development courses aligned with the National Skill Qualification Framework.",
    mlis: ["mli-1001"],
    sections: [{ title: "Guarantee Coverage", items: [{ title: "Cover Percentage", description: "75% of the amount in default." }, { title: "Maximum Loan Eligible", description: "Up to ₹1.5 Lakhs." }] }],
    fields: [], masters: [], inputChannels: []
  },
  ...["ECLGS5", "SEOE", "CAECE", "CRGSS", "CGSMFI2", "CGSNPF", "MCGSMSME", "CRGFSLIH"].map((code, index) => ({
    id: `s-${code.toLowerCase()}`, code, slug: code.toLowerCase(), name: `${code} Scheme`,
    shortDescription: `Details and guarantee provisions for the ${code} scheme.`, productGroup: "Product I",
    status: index % 3 === 0 ? "draft" : "published", effectiveFrom: "2020-01-01",
    objective: `To support lending operations associated with ${code}.`, displayOrder: index + 3,
    mlis: [], sections: [], fields: [], masters: [], inputChannels: []
  })),
  ...["GSCD", "CGSS", "ECLGS", "MFI", "LGSCAS", "LGSCATSS", "CGFSI", "CGFMU", "CGFSD", "CGFF"].map((code, index) => ({
    id: `s-${code.toLowerCase()}`, code, slug: code.toLowerCase(), name: `${code} Scheme`,
    shortDescription: `Details and guarantee provisions for the ${code} scheme.`, productGroup: "Product II",
    status: index % 4 === 0 ? "archived" : "published", effectiveFrom: "2019-01-01",
    objective: `To support lending operations associated with ${code} in Product Group II.`, displayOrder: index + 1,
    mlis: [], sections: [], fields: [], masters: [], inputChannels: []
  }))
];

export const initialMlis = [
  { id: "mli-1001", mliCode: "1001", bankName: "State Bank of India", bankSector: "Public Sector Bank", status: "active", users: [
    { id: "mli-user-1001-admin", name: "SBI MLI Admin", email: "mli.admin@sbi.example", role: "Admin", status: "active" },
    { id: "mli-user-1001-maker", name: "SBI Operations Maker", email: "maker@sbi.example", role: "Maker", status: "active" }
  ] },
  { id: "mli-1002", mliCode: "1002", bankName: "Canara Bank", bankSector: "Public Sector Bank", status: "active", users: [
    { id: "mli-user-1002-admin", name: "Canara MLI Admin", email: "mli.admin@canara.example", role: "Admin", status: "active" },
    { id: "mli-user-1002-checker", name: "Canara Approver", email: "checker@canara.example", role: "Checker", status: "active" }
  ] },
  { id: "mli-1003", mliCode: "1003", bankName: "HDFC Bank", bankSector: "Private Sector Bank", status: "active", users: [
    { id: "mli-user-1003-admin", name: "HDFC MLI Admin", email: "mli.admin@hdfc.example", role: "Admin", status: "active" }
  ] }
];

export const initialOperations = {
  disbursements: [
    { id: "dis-1", schemeCode: "CGFEL", mliName: "State Bank of India", borrowerCount: 128, amount: 18400000, disbursedOn: "2026-08-18", status: "verified" },
    { id: "dis-2", schemeCode: "CGFMU", mliName: "Canara Bank", borrowerCount: 96, amount: 7800000, disbursedOn: "2026-08-21", status: "submitted" },
    { id: "dis-3", schemeCode: "CGSE", mliName: "HDFC Bank", borrowerCount: 44, amount: 12600000, disbursedOn: "2026-08-24", status: "flagged" }
  ],
  npaRecords: [
    { id: "npa-1", schemeCode: "CGFEL", borrowerName: "Riya Sharma", mliName: "State Bank of India", markedOn: "2026-08-12", outstanding: 420000, status: "npa", reason: "90+ days overdue" },
    { id: "npa-2", schemeCode: "CGFMU", borrowerName: "Metro Tools & Co.", mliName: "Canara Bank", markedOn: "2026-08-19", outstanding: 180000, status: "under_review", reason: "Repayment variance" },
    { id: "npa-3", schemeCode: "CGSE", borrowerName: "Bharat Exports LLP", mliName: "HDFC Bank", markedOn: "2026-08-26", outstanding: 860000, status: "standard", reason: "Standard account" }
  ],
  claims: [
    { id: "clm-1", claimNumber: "CLM-2026-0412", schemeCode: "CGFEL", mliName: "State Bank of India", claimAmount: 320000, submittedOn: "2026-08-15", status: "under_review" },
    { id: "clm-2", claimNumber: "CLM-2026-0405", schemeCode: "CGFMU", mliName: "Canara Bank", claimAmount: 125000, submittedOn: "2026-08-09", status: "approved" },
    { id: "clm-3", claimNumber: "CLM-2026-0398", schemeCode: "CGSE", mliName: "HDFC Bank", claimAmount: 610000, submittedOn: "2026-07-28", status: "paid" }
  ],
  recoveries: [
    { id: "rec-1", referenceNumber: "REC-2026-0121", schemeCode: "CGFEL", mliName: "State Bank of India", type: "recovery", amount: 92000, receivedOn: "2026-08-20", status: "received" },
    { id: "rec-2", referenceNumber: "REF-2026-0067", schemeCode: "CGFMU", mliName: "Canara Bank", type: "refund", amount: 28000, receivedOn: "2026-08-17", status: "settled" }
  ]
};

export const reportCatalog = [
  ["scheme-performance", "Scheme performance summary"], ["monthly-outstanding", "Monthly outstanding report"],
  ["el-new-cg", "EL New CG submission report"], ["el-disbursement", "EL disbursement report"],
  ["el-claims-recovery", "EL claims and recovery report"], ["skill-loan-portfolio", "Skill loan portfolio report"],
  ["skill-disbursement", "Skill loan disbursement report"], ["skill-claims", "Skill loan claims report"],
  ["mfi-borrower-upload", "MFI borrower upload report"], ["mfi-claims-recovery", "MFI claims and recovery report"],
  ["mfi-portfolio", "MFI portfolio report"], ["disbursement-summary", "Disbursement summary"],
  ["claims-status", "Claims status report"], ["recovery-refund", "Recovery / refund statement"]
].map(([key, name]) => ({ key, name }));

export const templates = [
  ["CGFEL", "Credit Guarantee Fund Scheme for Education Loans"], ["CGFSD", "Credit Guarantee Fund Scheme for Skill Development Loans"],
  ["CGFMU", "Credit Guarantee Fund for Micro Units"], ["CGSSI", "Credit Guarantee Scheme for Stand Up India"],
  ["LGSCAS", "Loan Book Guarantee Scheme for Covid Affected Sectors"], ["CGSMFI", "Credit Guarantee Fund for Microfinance Institute"],
  ["CGSMFI2", "Credit Guarantee Fund for Microfinance Institute 2"], ["CGSST", "Credit Guarantee Scheme for Startups - Transaction Based"],
  ["LIH", "Credit Guarantee Scheme for Housing Loan"], ["CGS-NPF", "Credit Guarantee Scheme for e-NWR Based Pledge Financing"],
  ["CGSSU", "Credit Guarantee Scheme for Startups - Umbrella Based"], ["MCGS-MSME", "Mutual Credit Guarantee Scheme for MSMEs"],
  ["CGSE", "Credit Guarantee Scheme for Exporters"], ["CRGSS", "Credit Repayment Guarantee Sub-Scheme under UCF"]
].map(([code, name]) => ({ code, name }));
