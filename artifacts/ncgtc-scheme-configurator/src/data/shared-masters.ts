import type { ELCodeMasterCatalog, ELCodeValue, SchemeMasterDefinition } from '@/store/schema';

export const initialSharedMasters: SchemeMasterDefinition[] = [
  {
    id: 'shared-master-industry',
    key: 'industry',
    label: 'Industry',
    description: 'Sample industry choices. Replace these values with the approved NCGTC list.',
    source: 'Sample data — replace before production',
    versionDate: '2026-12-22',
    values: [
      { code: 'AGRI', label: 'Agriculture (sample)', active: true },
      { code: 'MFG', label: 'Manufacturing (sample)', active: true },
      { code: 'SERV', label: 'Services (sample)', active: true },
    ],
  },
  {
    id: 'shared-master-sector',
    key: 'sector',
    label: 'Sector',
    description: 'Sample sector choices. Replace these values with the approved NCGTC list.',
    source: 'Sample data — replace before production',
    versionDate: '2026-12-22',
    values: [
      { code: 'PUBLIC', label: 'Public sector (sample)', active: true },
      { code: 'PRIVATE', label: 'Private sector (sample)', active: true },
      { code: 'COOPERATIVE', label: 'Cooperative (sample)', active: true },
    ],
  },
  {
    id: 'shared-master-ifsc',
    key: 'ifsc',
    label: 'IFSC branches',
    description: 'Inactive sample only. Upload approved branch records before enabling IFSC selection.',
    source: 'Sample data — not a real bank branch',
    versionDate: '2026-12-22',
    values: [
      {
        code: 'TEST0000001',
        label: 'Sample branch — not a real IFSC',
        active: false,
        parentCode: 'SAMPLE',
        address: 'Sample address — replace before use',
      },
    ],
  },
];

const codeMasterLabels: Record<string, string> = {
  gender: 'Gender',
  religion: 'Religion',
  casteCategory: 'Caste category',
  state: 'State',
  district: 'District',
  course: 'Course',
  courseType: 'Course type',
  courseCategory: 'Course category',
  relationship: 'Relationship',
  occupation: 'Occupation',
  yesNo: 'Yes / No',
  npa: 'NPA status',
  closure: 'Closure reason',
};

function toMasterValues(values: ELCodeValue[]) {
  return values.map((value) => ({
    code: value.code,
    label: value.label,
    active: true,
    ...(value.stateCode ? { parentCode: value.stateCode, stateCode: value.stateCode } : {}),
  }));
}

export function resolveSharedMasters(
  codeMasters: ELCodeMasterCatalog,
  overrides: SchemeMasterDefinition[],
): SchemeMasterDefinition[] {
  const base = Object.entries(codeMasterLabels).flatMap(([key, label]) => {
    const source = key === 'state' ? codeMasters.states
      : key === 'district' ? codeMasters.districts
      : codeMasters[key as keyof ELCodeMasterCatalog];
    if (!Array.isArray(source) || !source.length) return [];
    return [{
      id: `official-${key}`,
      key,
      label,
      description: `Official ${label.toLowerCase()} master data.`,
      source: codeMasters.sourceFile,
      versionDate: codeMasters.versionDate,
      values: toMasterValues(source as ELCodeValue[]),
    } satisfies SchemeMasterDefinition];
  });
  const merged = new Map<string, SchemeMasterDefinition>(base.map((master) => [master.key, master]));
  overrides.forEach((master) => merged.set(master.key, master));
  return Array.from(merged.values()).sort((left, right) => left.label.localeCompare(right.label));
}
