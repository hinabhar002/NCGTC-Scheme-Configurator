import { Router, type IRouter } from "express";
import { requireNcgctStaff } from "../middlewares/staff-auth";
import {
  buildOpenApiDocument,
  getEndpoint,
  getSchemeApiContract,
  saveSchemeApiContract,
  type ApiCollectionConfig,
  type ApiModule,
  type SchemeApiDefinition,
  type ApiEndpoint,
} from "../lib/scheme-api";
import { authenticateMliCredentials } from "../lib/mli-credentials";

const router: IRouter = Router();

interface ApplicationRecord {
  applicationId: string;
  schemeCode: string;
  guaranteeReference: string;
  status: "submitted" | "under_review";
  receivedAt: string;
  borrower: { pan: string; fullName: string };
  loan: { sanctionedAmount: number; sanctionDate: string };
}

interface DisbursementRecord {
  disbursementId: string;
  guaranteeReference: string;
  amount: number;
  disbursedOn: string;
  status: "received" | "verified";
  receivedAt: string;
  verifiedAt?: string;
}

const applications = new Map<string, ApplicationRecord>();
const disbursements = new Map<string, DisbursementRecord>();

const routeImplementations = new Set([
  "new-cg-create",
  "new-cg-status",
  "new-cg-submit",
  "disbursement-create",
  "disbursement-status",
  "disbursement-confirm",
]);

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function endpointFor(
  schemeCode: string,
  endpointId: string,
  req: { log: { warn: (context: object, message: string) => void } },
  res: {
    status: (code: number) => { json: (body: unknown) => void };
  },
): ApiEndpoint | undefined {
  const endpoint = getEndpoint(schemeCode, endpointId);
  if (!endpoint) {
    req.log.warn({ schemeCode, endpointId }, "Unknown scheme endpoint");
    res.status(404).json({ error: "Endpoint is not registered" });
    return undefined;
  }
  if (endpoint.status !== "published") {
    res.status(409).json({
      error: "Endpoint is not published",
      status: endpoint.status,
      message: endpoint.statusReason,
    });
    return undefined;
  }
  return endpoint;
}

async function requireMliAccess(
  req: { header: (name: string) => string | undefined },
  res: {
    status: (code: number) => { json: (body: unknown) => void };
  },
  schemeCode: string,
  endpointId: string,
): Promise<boolean> {
  const authorization = req.header("authorization");
  const bearerToken = authorization?.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length).trim()
    : undefined;
  const identity = await authenticateMliCredentials(
    req.header("x-mli-api-key"),
    req.header("x-mli-api-secret"),
    bearerToken,
  );
  if (!identity) {
    res.status(401).json({
      error: "Valid MLI API key, secret, and bearer token are required",
      code: "AUTH-002",
    });
    return false;
  }

  const assignments = getSchemeApiContract(schemeCode).mliAssignments?.[identity.mliId];
  if (assignments && !assignments.includes(endpointId)) {
    res.status(403).json({
      error: "This API has not been assigned to the requesting MLI",
      code: "ACCESS-001",
      mliId: identity.mliId,
    });
    return false;
  }
  return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function positiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function validDate(value: unknown): value is string {
  return nonEmptyString(value) && !Number.isNaN(Date.parse(value));
}

function invalidRequest(
  res: { status: (code: number) => { json: (body: unknown) => void } },
  message: string,
): void {
  res.status(400).json({ error: message });
}

function routeKey(schemeCode: string, id: string): string {
  return `${schemeCode}:${id}`;
}

router.get("/schemes/:schemeCode/api-collection", (req, res): void => {
  const schemeCode = param(req.params.schemeCode).toUpperCase();
  res.json(getSchemeApiContract(schemeCode));
});

router.put("/schemes/:schemeCode/api-collection", requireNcgctStaff, (req, res): void => {
  const schemeCode = param(req.params.schemeCode).toUpperCase();
  if (!isRecord(req.body) || (!Array.isArray(req.body.modules) && !isRecord(req.body.definition) && !isRecord(req.body.mliAssignments))) {
    res.status(400).json({ error: "modules, a scheme definition, or MLI assignments are required" });
    return;
  }
  try {
    const saved = saveSchemeApiContract(schemeCode, {
      modules: req.body.modules as ApiModule[],
      publicationStatus: typeof req.body.publicationStatus === "string"
        ? req.body.publicationStatus as ApiCollectionConfig["publicationStatus"]
        : undefined,
      mliAssignments: isRecord(req.body.mliAssignments)
        ? Object.fromEntries(Object.entries(req.body.mliAssignments).map(([mliId, endpointIds]) => [mliId, Array.isArray(endpointIds) ? endpointIds.filter((endpointId): endpointId is string => typeof endpointId === "string") : []]))
        : undefined,
      definition: isRecord(req.body.definition)
        ? req.body.definition as unknown as SchemeApiDefinition
        : undefined,
    });
    res.json(saved);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Unable to save API contract",
    });
  }
});

router.get("/schemes/:schemeCode/openapi", (req, res): void => {
  const schemeCode = param(req.params.schemeCode).toUpperCase();
  const contract = getSchemeApiContract(schemeCode);
  res.json(buildOpenApiDocument(contract));
});

router.get(
  "/schemes/:schemeCode/modules/:moduleId/openapi",
  (req, res): void => {
    const schemeCode = param(req.params.schemeCode).toUpperCase();
    const moduleId = param(req.params.moduleId);
    const contract = getSchemeApiContract(schemeCode);
    if (!contract.modules.some((module) => module.id === moduleId)) {
      res.status(404).json({ error: "Scheme module is not registered" });
      return;
    }
    res.json(buildOpenApiDocument(contract, moduleId));
  },
);

router.get("/schemes/:schemeCode/contract-check", (req, res): void => {
  const schemeCode = param(req.params.schemeCode).toUpperCase();
  const contract = getSchemeApiContract(schemeCode);
  const routes = contract.modules.flatMap((module) =>
    module.endpoints.map((endpoint) => ({
      id: endpoint.id,
      method: endpoint.method,
      path: endpoint.path.replaceAll("{schemeCode}", schemeCode),
      status: endpoint.status,
      implementation:
        endpoint.status === "published" &&
        routeImplementations.has(endpoint.id)
          ? "live"
          : endpoint.status,
    })),
  );
  const hasMismatch = routes.some(
    (route) =>
      (route.status === "published" && route.implementation !== "live") ||
      (route.status !== "published" && route.implementation === "live"),
  );
  res.status(hasMismatch ? 503 : 200).json({
    schemeCode,
    contractStatus: contract.publicationStatus,
    checkedAt: new Date().toISOString(),
    valid: !hasMismatch,
    routes,
  });
});

router.post(
  "/v1/schemes/:schemeCode/applications",
  async (req, res): Promise<void> => {
    const schemeCode = param(req.params.schemeCode).toUpperCase();
    if (!endpointFor(schemeCode, "new-cg-create", req, res)) return;
    if (!(await requireMliAccess(req, res, schemeCode, "new-cg-create"))) return;
    if (!isRecord(req.body)) {
      invalidRequest(res, "A JSON request body is required");
      return;
    }
    const borrower = req.body.borrower;
    const loan = req.body.loan;
    if (
      !nonEmptyString(req.body.applicationId) ||
      !isRecord(borrower) ||
      !nonEmptyString(borrower.pan) ||
      !nonEmptyString(borrower.fullName) ||
      !isRecord(loan) ||
      !positiveNumber(loan.sanctionedAmount) ||
      !validDate(loan.sanctionDate)
    ) {
      invalidRequest(
        res,
        "applicationId, borrower.pan, borrower.fullName, loan.sanctionedAmount and loan.sanctionDate are required",
      );
      return;
    }
    const applicationId = req.body.applicationId;
    const key = routeKey(schemeCode, applicationId);
    if (applications.has(key)) {
      res.status(409).json({ error: "Application already exists" });
      return;
    }
    const record: ApplicationRecord = {
      applicationId,
      schemeCode,
      guaranteeReference: `GRT-${new Date().getUTCFullYear().toString().slice(-2)}-${String(applications.size + 8413).padStart(6, "0")}`,
      status: "submitted",
      receivedAt: new Date().toISOString(),
      borrower: {
        pan: borrower.pan,
        fullName: borrower.fullName,
      },
      loan: {
        sanctionedAmount: loan.sanctionedAmount,
        sanctionDate: loan.sanctionDate,
      },
    };
    applications.set(key, record);
    res.status(201).json({
      applicationId: record.applicationId,
      schemeCode: record.schemeCode,
      guaranteeReference: record.guaranteeReference,
      status: record.status,
      receivedAt: record.receivedAt,
    });
  },
);

router.get(
  "/v1/schemes/:schemeCode/applications/:applicationId",
  async (req, res): Promise<void> => {
    const schemeCode = param(req.params.schemeCode).toUpperCase();
    if (!endpointFor(schemeCode, "new-cg-status", req, res)) return;
    if (!(await requireMliAccess(req, res, schemeCode, "new-cg-status"))) return;
    const applicationId = param(req.params.applicationId);
    const application = applications.get(routeKey(schemeCode, applicationId));
    if (!application) {
      res.status(404).json({ error: "Application not found" });
      return;
    }
    res.json({
      applicationId: application.applicationId,
      guaranteeReference: application.guaranteeReference,
      status: application.status,
      coveragePercentage: 75,
      lastUpdated: application.receivedAt,
    });
  },
);

router.post(
  "/v1/schemes/:schemeCode/applications/:applicationId/submit",
  async (req, res): Promise<void> => {
    const schemeCode = param(req.params.schemeCode).toUpperCase();
    if (!endpointFor(schemeCode, "new-cg-submit", req, res)) return;
    if (!(await requireMliAccess(req, res, schemeCode, "new-cg-submit"))) return;
    const applicationId = param(req.params.applicationId);
    const application = applications.get(routeKey(schemeCode, applicationId));
    if (!application) {
      res.status(404).json({ error: "Application not found" });
      return;
    }
    application.status = "under_review";
    res.status(202).json({
      applicationId,
      status: application.status,
      submittedAt: new Date().toISOString(),
    });
  },
);

router.post(
  "/v1/schemes/:schemeCode/disbursements",
  async (req, res): Promise<void> => {
    const schemeCode = param(req.params.schemeCode).toUpperCase();
    if (!endpointFor(schemeCode, "disbursement-create", req, res)) return;
    if (!(await requireMliAccess(req, res, schemeCode, "disbursement-create"))) return;
    if (
      !isRecord(req.body) ||
      !nonEmptyString(req.body.disbursementId) ||
      !nonEmptyString(req.body.guaranteeReference) ||
      !positiveNumber(req.body.amount) ||
      !validDate(req.body.disbursedOn)
    ) {
      invalidRequest(
        res,
        "disbursementId, guaranteeReference, amount and disbursedOn are required",
      );
      return;
    }
    const disbursementId = req.body.disbursementId;
    const key = routeKey(schemeCode, disbursementId);
    if (disbursements.has(key)) {
      res.status(409).json({ error: "Disbursement already exists" });
      return;
    }
    const record: DisbursementRecord = {
      disbursementId,
      guaranteeReference: req.body.guaranteeReference,
      amount: req.body.amount,
      disbursedOn: req.body.disbursedOn,
      status: "received",
      receivedAt: new Date().toISOString(),
    };
    disbursements.set(key, record);
    res.status(201).json({
      disbursementId: record.disbursementId,
      guaranteeReference: record.guaranteeReference,
      amount: record.amount,
      status: record.status,
      receivedAt: record.receivedAt,
    });
  },
);

router.get(
  "/v1/schemes/:schemeCode/disbursements/:disbursementId",
  async (req, res): Promise<void> => {
    const schemeCode = param(req.params.schemeCode).toUpperCase();
    if (!endpointFor(schemeCode, "disbursement-status", req, res)) return;
    if (!(await requireMliAccess(req, res, schemeCode, "disbursement-status"))) return;
    const disbursementId = param(req.params.disbursementId);
    const disbursement = disbursements.get(
      routeKey(schemeCode, disbursementId),
    );
    if (!disbursement) {
      res.status(404).json({ error: "Disbursement not found" });
      return;
    }
    res.json({
      disbursementId: disbursement.disbursementId,
      amount: disbursement.amount,
      status: disbursement.status,
      ...(disbursement.verifiedAt
        ? { verifiedAt: disbursement.verifiedAt }
        : {}),
      exceptions: [],
    });
  },
);

router.post(
  "/v1/schemes/:schemeCode/disbursements/:disbursementId/confirm",
  async (req, res): Promise<void> => {
    const schemeCode = param(req.params.schemeCode).toUpperCase();
    if (!endpointFor(schemeCode, "disbursement-confirm", req, res)) return;
    if (!(await requireMliAccess(req, res, schemeCode, "disbursement-confirm"))) return;
    const disbursementId = param(req.params.disbursementId);
    const disbursement = disbursements.get(
      routeKey(schemeCode, disbursementId),
    );
    if (!disbursement) {
      res.status(404).json({ error: "Disbursement not found" });
      return;
    }
    if (!isRecord(req.body) || !nonEmptyString(req.body.confirmedBy)) {
      invalidRequest(res, "confirmedBy is required");
      return;
    }
    disbursement.status = "verified";
    disbursement.verifiedAt = new Date().toISOString();
    res.json({
      disbursementId,
      status: disbursement.status,
      confirmedAt: disbursement.verifiedAt,
    });
  },
);

export default router;