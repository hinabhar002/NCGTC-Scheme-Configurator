export type ApiHttpMethod = 'GET' | 'POST' | 'PATCH';

export interface ApiRequestField {
  name: string;
  type: string;
  required: boolean;
  description: string;
  example: string;
}

export interface ApiEndpoint {
  id: string;
  name: string;
  summary: string;
  method: ApiHttpMethod;
  path: string;
  auth: string;
  requestFields: ApiRequestField[];
  responseStatus: string;
  responseExample: string;
  curlExample: string;
}

export interface ApiModule {
  id: string;
  name: string;
  shortName: string;
  description: string;
  version: string;
  endpoints: ApiEndpoint[];
}

export interface ApiCollectionConfig {
  schemeCode: string;
  baseUrl: string;
  apiVersion: string;
  publishedAt: string;
  modules: ApiModule[];
}

const sharedNewCgEndpoints: ApiEndpoint[] = [
  {
    id: 'new-cg-create',
    name: 'Create application',
    summary: 'Register a new education loan application for guarantee assessment.',
    method: 'POST',
    path: '/v1/schemes/{schemeCode}/applications',
    auth: 'MLI service credential',
    requestFields: [
      { name: 'applicationId', type: 'string', required: true, description: 'Unique application reference from the MLI.', example: 'SBI-EDU-2026-00418' },
      { name: 'borrower.pan', type: 'string', required: true, description: 'Permanent Account Number of the primary borrower.', example: 'ABCPK4821Q' },
      { name: 'borrower.fullName', type: 'string', required: true, description: 'Name as recorded in the loan account.', example: 'Riya Sharma' },
      { name: 'loan.sanctionedAmount', type: 'number', required: true, description: 'Sanctioned loan amount in INR.', example: '840000' },
      { name: 'loan.sanctionDate', type: 'date', required: true, description: 'Date on which the loan was sanctioned.', example: '2026-08-22' },
      { name: 'course.code', type: 'string', required: false, description: 'Code from the current EL course master.', example: 'ENG-UG' },
    ],
    responseStatus: '201 Created',
    responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "schemeCode": "CGFEL",
  "guaranteeReference": "GRT-26-008413",
  "status": "submitted",
  "receivedAt": "2026-08-22T14:12:09Z"
}`,
    curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/applications \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{
    "applicationId": "SBI-EDU-2026-00418",
    "borrower": { "pan": "ABCPK4821Q", "fullName": "Riya Sharma" },
    "loan": { "sanctionedAmount": 840000, "sanctionDate": "2026-08-22" }
  }'`,
  },
  {
    id: 'new-cg-status',
    name: 'Get application status',
    summary: 'Read the latest processing state and guarantee reference for an application.',
    method: 'GET',
    path: '/v1/schemes/{schemeCode}/applications/{applicationId}',
    auth: 'MLI service credential',
    requestFields: [
      { name: 'schemeCode', type: 'string', required: true, description: 'Published scheme identifier.', example: 'CGFEL' },
      { name: 'applicationId', type: 'string', required: true, description: 'Application reference supplied during registration.', example: 'SBI-EDU-2026-00418' },
    ],
    responseStatus: '200 OK',
    responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "guaranteeReference": "GRT-26-008413",
  "status": "approved",
  "coveragePercentage": 75,
  "lastUpdated": "2026-08-24T09:41:30Z"
}`,
    curlExample: `curl --request GET \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/applications/SBI-EDU-2026-00418 \\
  --header 'Authorization: Bearer <token>'`,
  },
  {
    id: 'new-cg-submit',
    name: 'Submit for review',
    summary: 'Move a validated application from draft intake to NCGTC review.',
    method: 'POST',
    path: '/v1/schemes/{schemeCode}/applications/{applicationId}/submit',
    auth: 'MLI service credential',
    requestFields: [
      { name: 'applicationId', type: 'string', required: true, description: 'Application reference to submit.', example: 'SBI-EDU-2026-00418' },
      { name: 'submissionNote', type: 'string', required: false, description: 'Optional note for the review desk.', example: 'All supporting documents verified.' },
    ],
    responseStatus: '202 Accepted',
    responseExample: `{
  "applicationId": "SBI-EDU-2026-00418",
  "status": "under_review",
  "submittedAt": "2026-08-24T10:03:11Z"
}`,
    curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/applications/SBI-EDU-2026-00418/submit \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{ "submissionNote": "All supporting documents verified." }'`,
  },
];

const sharedDisbursementEndpoints: ApiEndpoint[] = [
  {
    id: 'disbursement-create',
    name: 'Record disbursement',
    summary: 'Send a disbursement event against an approved guarantee account.',
    method: 'POST',
    path: '/v1/schemes/{schemeCode}/disbursements',
    auth: 'MLI service credential',
    requestFields: [
      { name: 'disbursementId', type: 'string', required: true, description: 'Idempotent disbursement reference from the MLI.', example: 'SBI-DIS-2026-01984' },
      { name: 'guaranteeReference', type: 'string', required: true, description: 'NCGTC reference returned at application approval.', example: 'GRT-26-008413' },
      { name: 'amount', type: 'number', required: true, description: 'Amount disbursed in INR.', example: '420000' },
      { name: 'disbursedOn', type: 'date', required: true, description: 'Value date of the disbursement.', example: '2026-08-25' },
      { name: 'installmentNumber', type: 'integer', required: false, description: 'Sequence number where disbursement is staged.', example: '1' },
    ],
    responseStatus: '201 Created',
    responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "guaranteeReference": "GRT-26-008413",
  "status": "received",
  "receivedAt": "2026-08-25T16:20:44Z"
}`,
    curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/disbursements \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{
    "disbursementId": "SBI-DIS-2026-01984",
    "guaranteeReference": "GRT-26-008413",
    "amount": 420000,
    "disbursedOn": "2026-08-25"
  }'`,
  },
  {
    id: 'disbursement-status',
    name: 'Get disbursement status',
    summary: 'Retrieve the receipt and reconciliation state of a disbursement.',
    method: 'GET',
    path: '/v1/schemes/{schemeCode}/disbursements/{disbursementId}',
    auth: 'MLI service credential',
    requestFields: [
      { name: 'schemeCode', type: 'string', required: true, description: 'Published scheme identifier.', example: 'CGFEL' },
      { name: 'disbursementId', type: 'string', required: true, description: 'Disbursement reference supplied by the MLI.', example: 'SBI-DIS-2026-01984' },
    ],
    responseStatus: '200 OK',
    responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "amount": 420000,
  "status": "verified",
  "verifiedAt": "2026-08-26T11:18:06Z",
  "exceptions": []
}`,
    curlExample: `curl --request GET \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/disbursements/SBI-DIS-2026-01984 \\
  --header 'Authorization: Bearer <token>'`,
  },
  {
    id: 'disbursement-confirm',
    name: 'Confirm reconciliation',
    summary: 'Confirm that the lender has reconciled the received disbursement.',
    method: 'POST',
    path: '/v1/schemes/{schemeCode}/disbursements/{disbursementId}/confirm',
    auth: 'MLI service credential',
    requestFields: [
      { name: 'disbursementId', type: 'string', required: true, description: 'Disbursement reference to confirm.', example: 'SBI-DIS-2026-01984' },
      { name: 'confirmedBy', type: 'string', required: true, description: 'Operator or service identity confirming the record.', example: 'sbi-recon-service' },
      { name: 'confirmationNote', type: 'string', required: false, description: 'Optional reconciliation note.', example: 'Matched with core banking ledger.' },
    ],
    responseStatus: '200 OK',
    responseExample: `{
  "disbursementId": "SBI-DIS-2026-01984",
  "status": "verified",
  "confirmedAt": "2026-08-26T11:18:06Z"
}`,
    curlExample: `curl --request POST \\
  --url https://uat-api.ncgtc.gov.in/v1/schemes/CGFEL/disbursements/SBI-DIS-2026-01984/confirm \\
  --header 'Authorization: Bearer <token>' \\
  --header 'Content-Type: application/json' \\
  --data '{ "confirmedBy": "sbi-recon-service" }'`,
  },
];

function createConfig(schemeCode: string): ApiCollectionConfig {
  const replaceSchemeCode = (endpoint: ApiEndpoint): ApiEndpoint => ({
    ...endpoint,
    curlExample: endpoint.curlExample.replaceAll('CGFEL', schemeCode),
  });

  return {
    schemeCode,
    baseUrl: 'https://uat-api.ncgtc.gov.in',
    apiVersion: '2026.08',
    publishedAt: '26 Aug 2026, 18:40 IST',
    modules: [
      {
        id: 'el-new-cg',
        name: 'EL New CG',
        shortName: 'New CG',
        description: 'Application intake, validation and guarantee review.',
        version: 'v1.4',
        endpoints: sharedNewCgEndpoints.map(replaceSchemeCode),
      },
      {
        id: 'el-disbursement',
        name: 'EL Disbursement',
        shortName: 'Disbursement',
        description: 'Disbursement capture and reconciliation lifecycle.',
        version: 'v1.2',
        endpoints: sharedDisbursementEndpoints.map(replaceSchemeCode),
      },
    ],
  };
}

export const apiCollectionConfigs: Record<string, ApiCollectionConfig> = {
  CGFEL: createConfig('CGFEL'),
  CGSE: createConfig('CGSE'),
};

export function getApiCollectionConfig(schemeCode: string): ApiCollectionConfig {
  return apiCollectionConfigs[schemeCode] ?? createConfig(schemeCode);
}