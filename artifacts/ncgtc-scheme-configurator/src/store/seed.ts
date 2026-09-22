import { Scheme } from './schema';
import { initialMlis } from './mli-seed';

function seededMli(id: string) {
  const mli = initialMlis.find((item) => item.id === id);
  if (!mli) throw new Error(`Seed MLI ${id} is not registered.`);
  return { id: mli.id, bankName: mli.bankName, bankSector: mli.bankSector, status: mli.status };
}

export const initialSchemes: Scheme[] = [
  {
    id: 's-cgfel',
    code: 'CGFEL',
    slug: 'cgfel',
    name: 'Credit Guarantee Fund for Education Loans',
    shortDescription: 'Guarantees for education loans to students pursuing higher education.',
    productGroup: 'Product I',
    status: 'published',
    effectiveFrom: '2015-09-16',
    objective: 'To guarantee education loans provided by banks to students pursuing higher education in India and abroad, reducing the risk for lenders and increasing access to education funding.',
    displayOrder: 1,
    lastUpdated: new Date().toISOString(),
    documents: [],
    mlis: [seededMli('mli-1001'), seededMli('mli-1002')],
    sections: [
      {
        id: 'sec-1',
        type: 'richText',
        title: 'Overview',
        description: 'The CGFEL scheme was established by the Government of India to ensure that no student is denied higher education due to lack of financial resources. It provides a guarantee to Member Lending Institutions (MLIs) against defaults on education loans.',
        displayOrder: 1,
        visible: true,
      },
      {
        id: 'sec-2',
        type: 'featureCards',
        title: 'Key Features',
        items: [
          { title: 'Maximum Loan Amount', description: 'Up to ₹7.5 Lakhs without collateral or third-party guarantee.' },
          { title: 'Guarantee Cover', description: '75% of the default amount (Principal + Interest).' },
          { title: 'Processing Fee', description: 'Nil processing fee for guarantee cover.' }
        ],
        displayOrder: 2,
        visible: true,
      },
      {
        id: 'sec-3',
        type: 'eligibility',
        title: 'Borrower Eligibility',
        items: [
          'Must be an Indian National.',
          'Secured admission to a recognized course in India or abroad.',
          'Meets the IBA Model Education Loan Scheme criteria.',
          'Loan sanctioned without collateral security and third-party guarantee.'
        ],
        displayOrder: 3,
        visible: true,
      }
    ]
  },
  {
    id: 's-cgse',
    code: 'CGSE',
    slug: 'cgse',
    name: 'Credit Guarantee Scheme for Skill Development',
    shortDescription: 'Guarantees for skill development loans bridging the skills gap.',
    productGroup: 'Product I',
    status: 'published',
    effectiveFrom: '2015-11-20',
    objective: 'To provide guarantee cover for loans advanced by banks to individuals for pursuing skill development courses aligned with National Skill Qualification Framework (NSQF).',
    displayOrder: 2,
    lastUpdated: new Date().toISOString(),
    documents: [],
    mlis: [seededMli('mli-1001')],
    sections: [
      {
        id: 'sec-cgse-1',
        type: 'coverage',
        title: 'Guarantee Coverage',
        items: [
          { title: 'Cover Percentage', description: '75% of the amount in default.' },
          { title: 'Maximum Loan Eligible', description: 'Up to ₹1.5 Lakhs.' }
        ],
        displayOrder: 1,
        visible: true,
      }
    ]
  },
  // Adding placeholders for the rest of Product I
  ...['ECLGS5', 'SEOE', 'CAECE', 'CRGSS', 'CGSMFI2', 'CGSNPF', 'MCGSMSME', 'CRGFSLIH'].map((code, index) => ({
    id: `s-${code.toLowerCase()}`,
    code,
    slug: code.toLowerCase(),
    name: `${code} Scheme`,
    shortDescription: `Details and guarantee provisions for the ${code} scheme.`,
    productGroup: 'Product I' as const,
    status: (index % 3 === 0 ? 'draft' : 'published') as 'draft' | 'published' | 'archived',
    effectiveFrom: '2020-01-01',
    objective: `To support lending operations associated with ${code}.`,
    displayOrder: index + 3,
    lastUpdated: new Date().toISOString(),
    sections: [],
    documents: [],
    mlis: []
  })),
  // Product II
  ...['GSCD', 'CGSS', 'ECLGS', 'MFI', 'LGSCAS', 'LGSCATSS', 'CGFSI', 'CGFMU', 'CGFSD', 'CGFF'].map((code, index) => ({
    id: `s-${code.toLowerCase()}`,
    code,
    slug: code.toLowerCase(),
    name: `${code} Scheme`,
    shortDescription: `Details and guarantee provisions for the ${code} scheme.`,
    productGroup: 'Product II' as const,
    status: (index % 4 === 0 ? 'archived' : 'published') as 'draft' | 'published' | 'archived',
    effectiveFrom: '2019-01-01',
    objective: `To support lending operations associated with ${code} in Product Group II.`,
    displayOrder: index + 1,
    lastUpdated: new Date().toISOString(),
    sections: [],
    documents: [],
    mlis: []
  }))
];