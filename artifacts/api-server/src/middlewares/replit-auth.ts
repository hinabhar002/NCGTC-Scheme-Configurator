import type { NextFunction, Request, Response } from "express";
import {
  clearSessionCookies,
  deleteReplitAuthSession,
  isNcgctStaffAccount,
  readReplitAuthSession,
  refreshReplitAuthSession,
  SESSION_COOKIE,
  type ReplitAuthUser,
} from "../lib/replit-auth";

declare global {
  namespace Express {
    interface Request {
      user?: ReplitAuthUser;
      isAuthenticated(): this is AuthenticatedRequest;
    }

    interface AuthenticatedRequest extends Request {
      user: ReplitAuthUser;
    }
  }
}

export async function replitAuthMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  req.isAuthenticated = function (this: Request): this is Express.AuthenticatedRequest {
    return this.user !== undefined;
  };

  const rawSid: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof rawSid !== "string" || !rawSid) {
    next();
    return;
  }

  const session = await readReplitAuthSession(rawSid);
  if (!session?.user?.id) {
    clearSessionCookies(res);
    next();
    return;
  }

  const refreshed = await refreshReplitAuthSession(rawSid, session);
  if (!refreshed) {
    await deleteReplitAuthSession(rawSid);
    clearSessionCookies(res);
    next();
    return;
  }

  req.user = refreshed.user;
  if (isNcgctStaffAccount(refreshed.user.id)) {
    req.user.role = "super_admin";
  }
  next();
}
