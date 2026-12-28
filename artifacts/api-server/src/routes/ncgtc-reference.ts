import { Router, type IRouter } from "express";
import { requireNcgctStaff } from "../middlewares/staff-auth";
import {
  createReferenceSnapshot,
  listReferenceSnapshots,
  setDemoOperationsEnabled,
  validateReferenceSnapshotInput,
  type ReferenceSnapshotInput,
} from "../lib/ncgtc-reference";

const router: IRouter = Router();

function ownerKey(req: { header(name: string): string | undefined }) {
  const organizationId = req.header("x-organization-id")?.trim();
  const administratorId = req.header("x-admin-id")?.trim();
  return organizationId ? `organization:${organizationId}` : `administrator:${administratorId || "demo-administrator"}`;
}

function importedBy(req: { header(name: string): string | undefined }) {
  return req.header("x-admin-id")?.trim() || "demo-administrator";
}

router.get("/ncgtc-reference", requireNcgctStaff, async (req, res): Promise<void> => {
  try {
    const snapshots = await listReferenceSnapshots(ownerKey(req));
    res.json({ current: snapshots[0] ?? null, history: snapshots });
  } catch (error) {
    req.log.error({ err: error }, "Failed to load NCGTC reference figures");
    res.status(500).json({ error: "Failed to load NCGTC reference figures." });
  }
});

router.post("/ncgtc-reference/import", requireNcgctStaff, async (req, res): Promise<void> => {
  const input = req.body as Partial<ReferenceSnapshotInput>;
  const validationError = validateReferenceSnapshotInput(input);
  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }
  try {
    const snapshot = await createReferenceSnapshot(ownerKey(req), importedBy(req), input as ReferenceSnapshotInput);
    res.status(201).json({ current: snapshot, history: await listReferenceSnapshots(ownerKey(req)) });
  } catch (error) {
    req.log.error({ err: error }, "Failed to import NCGTC reference figures");
    res.status(500).json({ error: "Failed to import NCGTC reference figures." });
  }
});

router.patch("/ncgtc-reference/demo-operations", requireNcgctStaff, async (req, res): Promise<void> => {
  const enabled = (req.body as { enabled?: unknown } | undefined)?.enabled;
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be true or false." });
    return;
  }
  try {
    const snapshot = await setDemoOperationsEnabled(ownerKey(req), importedBy(req), enabled);
    res.json({ current: snapshot, history: await listReferenceSnapshots(ownerKey(req)) });
  } catch (error) {
    req.log.error({ err: error }, "Failed to update demo operations setting");
    res.status(500).json({ error: "Failed to update demo operations setting." });
  }
});

export default router;