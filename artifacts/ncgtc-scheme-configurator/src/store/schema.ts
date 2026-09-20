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
}
