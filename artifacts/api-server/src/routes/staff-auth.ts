import { Router, type IRouter, type Request, type Response } from "express";
import {
  BootstrapFirstSuperAdminBody,
  BootstrapFirstSuperAdminResponse,
  CreateStaffAccountBody,
  CreateStaffAccountResponse,
  ListStaffAccountsResponse,
  SignInStaffAccountBody,
  SignInStaffAccountResponse,
  UpdateStaffAccountBody,
  UpdateStaffAccountResponse,
  UpdateStaffAccountParams,
} from "@workspace/api-zod";
import {
  authenticateStaff,
  bootstrapSuperAdmin,
  createStaffAccount,
  deleteStaffSession,
  listStaffAccounts,
  STAFF_SESSION_COOKIE,
  STAFF_SESSION_TTL_MS,
  updateStaffAccount,
} from "../lib/mysql-staff-auth";
import { requireSuperAdmin } from "../middlewares/staff-auth";

const router: IRouter = Router();

function localRolesEnabled(): boolean {
  return process.env["DATA_STORE"] === "mysql";
}

function setStaffCookie(req: Request, res: Response, token: string): void {
  res.cookie(STAFF_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: req.secure || req.get("x-forwarded-proto") === "https",
    sameSite: "lax",
    path: "/",
    maxAge: STAFF_SESSION_TTL_MS,
  });
}

function clearStaffCookie(res: Response): void {
  res.clearCookie(STAFF_SESSION_COOKIE, { path: "/" });
}

function safeIdentity(user: { id: string; username: string; displayName: string; role: string }) {
  return { id: user.id, username: user.username, displayName: user.displayName, role: user.role };
}

router.post("/staff-auth/bootstrap", async (req, res): Promise<void> => {
  if (!localRolesEnabled()) {
    res.status(404).json({ error: "Local staff setup is not available in this environment." });
    return;
  }
  try {
    const parsed = BootstrapFirstSuperAdminBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a valid username, name, and password of at least 12 characters." });
      return;
    }
    const result = await bootstrapSuperAdmin({
      bootstrapToken: parsed.data.bootstrapToken,
      username: parsed.data.username,
      displayName: parsed.data.displayName,
      password: parsed.data.password,
      remoteAddress: req.ip || "unknown",
    });
    setStaffCookie(req, res, result.token);
    res.status(201).json(BootstrapFirstSuperAdminResponse.parse({ user: safeIdentity(result.user) }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Initial Super Admin setup failed.";
    const status = message.startsWith("Too many")
      ? 429
      : message.includes("setup has already")
        ? 409
        : message.includes("invalid")
          ? 401
          : 400;
    res.status(status).json({ error: message });
  }
});

router.post("/staff-auth/login", async (req, res): Promise<void> => {
  if (!localRolesEnabled()) {
    res.status(404).json({ error: "Role-based staff login is not available in this environment." });
    return;
  }
  try {
    const parsed = SignInStaffAccountBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a valid username and password." });
      return;
    }
    const result = await authenticateStaff(parsed.data.username, parsed.data.password, req.ip || "unknown");
    setStaffCookie(req, res, result.token);
    res.json(SignInStaffAccountResponse.parse({ user: safeIdentity(result.user) }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Staff sign-in failed.";
    res.status(message.startsWith("Too many") ? 429 : 401).json({ error: message });
  }
});

router.post("/staff-auth/logout", async (req, res): Promise<void> => {
  if (localRolesEnabled()) {
    const token: unknown = req.cookies?.[STAFF_SESSION_COOKIE];
    if (typeof token === "string" && token) {
      await deleteStaffSession(token).catch((error: unknown) => {
        req.log.warn({ err: error }, "Could not remove the staff session during sign-out");
      });
    }
  }
  clearStaffCookie(res);
  res.json({ success: true });
});

router.get("/staff-auth/accounts", requireSuperAdmin, async (_req, res): Promise<void> => {
  if (!localRolesEnabled()) {
    res.status(404).json({ error: "Staff account management is available in local and preview mode only." });
    return;
  }
  try {
    res.json(ListStaffAccountsResponse.parse({ accounts: await listStaffAccounts() }));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Could not load staff accounts." });
  }
});

router.post("/staff-auth/accounts", requireSuperAdmin, async (req, res): Promise<void> => {
  if (!localRolesEnabled()) {
    res.status(404).json({ error: "Staff account management is available in local and preview mode only." });
    return;
  }
  try {
    const parsed = CreateStaffAccountBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter valid account details and a password of at least 12 characters." });
      return;
    }
    const account = await createStaffAccount({
      username: parsed.data.username,
      displayName: parsed.data.displayName,
      password: parsed.data.password,
      role: parsed.data.role,
    });
    res.status(201).json(CreateStaffAccountResponse.parse({ account }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the staff account.";
    res.status(message.includes("Duplicate") ? 409 : 400).json({ error: message });
  }
});

router.patch("/staff-auth/accounts/:id", requireSuperAdmin, async (req, res): Promise<void> => {
  if (!localRolesEnabled()) {
    res.status(404).json({ error: "Staff account management is available in local and preview mode only." });
    return;
  }
  const params = UpdateStaffAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "A valid account ID is required." });
    return;
  }
  const parsed = UpdateStaffAccountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Account update values are invalid." });
    return;
  }
  try {
    const account = await updateStaffAccount(params.data.id, parsed.data);
    if (!account) {
      res.status(404).json({ error: "Staff account not found." });
      return;
    }
    res.json(UpdateStaffAccountResponse.parse({ account }));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Could not update the staff account." });
  }
});

export default router;
