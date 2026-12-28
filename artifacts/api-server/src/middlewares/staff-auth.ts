import type { NextFunction, Request, Response } from "express";
import { STAFF_SESSION_COOKIE, getStaffIdentityBySession } from "../lib/mysql-staff-auth";
import { isNcgctStaffAccount } from "../lib/replit-auth";
import { replitAuthMiddleware } from "./replit-auth";

export async function staffAuthMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (process.env["DATA_STORE"] !== "mysql") {
    await replitAuthMiddleware(req, res, next);
    return;
  }

  req.isAuthenticated = function (this: Request): this is Express.AuthenticatedRequest {
    return this.user !== undefined;
  };

  const token: unknown = req.cookies?.[STAFF_SESSION_COOKIE];
  if (typeof token !== "string" || !token) {
    next();
    return;
  }

  try {
    const identity = await getStaffIdentityBySession(token);
    if (!identity) {
      res.clearCookie(STAFF_SESSION_COOKIE, { path: "/" });
      next();
      return;
    }
    req.user = {
      id: identity.id,
      email: identity.username.includes("@") ? identity.username : null,
      firstName: identity.displayName,
      lastName: null,
      profileImageUrl: null,
      role: identity.role,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireNcgctStaff(req: Request, res: Response, next: NextFunction): void {
  const isApprovedMysqlStaff = process.env["DATA_STORE"] === "mysql" &&
    req.isAuthenticated() && Boolean(req.user?.role);
  const isApprovedReplitStaff = process.env["DATA_STORE"] !== "mysql" &&
    req.isAuthenticated() && Boolean(req.user && isNcgctStaffAccount(req.user.id));
  if (isApprovedMysqlStaff || isApprovedReplitStaff) {
    next();
    return;
  }
  res.status(401).json({ error: "Sign in with an active NCGTC staff account." });
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (process.env["DATA_STORE"] === "mysql") {
    if (req.isAuthenticated() && req.user?.role === "super_admin") {
      next();
      return;
    }
    res.status(403).json({ error: "Super Admin access is required for this action." });
    return;
  }

  if (req.isAuthenticated() && req.user && req.user.role === "super_admin") {
    next();
    return;
  }
  res.status(403).json({ error: "Super Admin access is required for this action." });
}
