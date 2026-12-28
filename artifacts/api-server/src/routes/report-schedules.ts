import { Router, type IRouter } from "express";
import { requireNcgctStaff } from "../middlewares/staff-auth";
import {
  createSchedule,
  deleteSchedule,
  getSchedule,
  listSchedules,
  processDueSchedules,
  runSchedule,
  updateSchedule,
  validateScheduleInput,
  type ScheduleInput,
} from "../lib/report-schedules";

const router: IRouter = Router();

function ownerKey(req: { header(name: string): string | undefined }) {
  const organizationId = req.header("x-organization-id")?.trim();
  const administratorId = req.header("x-admin-id")?.trim();
  return organizationId ? `organization:${organizationId}` : `administrator:${administratorId || "demo-administrator"}`;
}

function bodyInput(body: unknown): Partial<ScheduleInput> {
  if (!body || typeof body !== "object") return {};
  return body as Partial<ScheduleInput>;
}

router.get("/report-schedules", requireNcgctStaff, async (req, res): Promise<void> => {
  try {
    res.json({ schedules: await listSchedules(ownerKey(req)) });
  } catch (error) {
    req.log.error({ err: error }, "Failed to list report schedules");
    res.status(500).json({ error: "Failed to load scheduled reports." });
  }
});

router.post("/report-schedules", requireNcgctStaff, async (req, res): Promise<void> => {
  const input = bodyInput(req.body);
  const validationError = validateScheduleInput(input);
  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }
  try {
    const schedule = await createSchedule(ownerKey(req), input as ScheduleInput);
    res.status(201).json({ schedule: (await listSchedules(ownerKey(req))).find((item) => item.id === schedule.id) });
  } catch (error) {
    req.log.error({ err: error }, "Failed to create report schedule");
    res.status(500).json({ error: "Failed to save scheduled report." });
  }
});

router.patch("/report-schedules/:id", requireNcgctStaff, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const status = (req.body as { status?: unknown } | undefined)?.status;
  if (status !== "active" && status !== "paused") {
    res.status(400).json({ error: "Status must be active or paused." });
    return;
  }
  try {
    const schedule = await updateSchedule(ownerKey(req), id, status);
    if (!schedule) {
      res.status(404).json({ error: "Scheduled report not found." });
      return;
    }
    res.json({ schedule: (await listSchedules(ownerKey(req))).find((item) => item.id === schedule.id) });
  } catch (error) {
    req.log.error({ err: error }, "Failed to update report schedule");
    res.status(500).json({ error: "Failed to update scheduled report." });
  }
});

router.delete("/report-schedules/:id", requireNcgctStaff, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const schedule = await deleteSchedule(ownerKey(req), id);
    if (!schedule) {
      res.status(404).json({ error: "Scheduled report not found." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    req.log.error({ err: error }, "Failed to delete report schedule");
    res.status(500).json({ error: "Failed to delete scheduled report." });
  }
});

router.post("/report-schedules/:id/run", requireNcgctStaff, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const schedule = await getSchedule(ownerKey(req), id);
    if (!schedule) {
      res.status(404).json({ error: "Scheduled report not found." });
      return;
    }
    await runSchedule(schedule);
    res.json({ schedules: await listSchedules(ownerKey(req)) });
  } catch (error) {
    req.log.error({ err: error }, "Failed to run report schedule");
    res.status(500).json({ error: "Failed to run scheduled report." });
  }
});

export { processDueSchedules };
export default router;