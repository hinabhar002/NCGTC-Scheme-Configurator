import { ManagedMLI } from './schema';

export const initialMlis: ManagedMLI[] = [
  {
    id: 'mli-1001',
    mliCode: '1001',
    bankName: 'State Bank of India',
    bankSector: 'Public Sector Bank',
    status: 'active',
    users: [
      { id: 'mli-user-1001-admin', name: 'SBI MLI Admin', email: 'mli.admin@sbi.example', role: 'Admin', status: 'active', createdAt: '2026-08-01T09:00:00.000Z' },
      { id: 'mli-user-1001-maker', name: 'SBI Operations Maker', email: 'maker@sbi.example', role: 'Maker', status: 'active', createdAt: '2026-08-01T09:15:00.000Z' },
    ],
  },
  {
    id: 'mli-1002',
    mliCode: '1002',
    bankName: 'Canara Bank',
    bankSector: 'Public Sector Bank',
    status: 'active',
    users: [
      { id: 'mli-user-1002-admin', name: 'Canara MLI Admin', email: 'mli.admin@canara.example', role: 'Admin', status: 'active', createdAt: '2026-08-02T09:00:00.000Z' },
      { id: 'mli-user-1002-checker', name: 'Canara Approver', email: 'checker@canara.example', role: 'Checker', status: 'active', createdAt: '2026-08-02T09:15:00.000Z' },
    ],
  },
  {
    id: 'mli-1003',
    mliCode: '1003',
    bankName: 'HDFC Bank',
    bankSector: 'Private Sector Bank',
    status: 'active',
    users: [
      { id: 'mli-user-1003-admin', name: 'HDFC MLI Admin', email: 'mli.admin@hdfc.example', role: 'Admin', status: 'active', createdAt: '2026-08-03T09:00:00.000Z' },
    ],
  },
];