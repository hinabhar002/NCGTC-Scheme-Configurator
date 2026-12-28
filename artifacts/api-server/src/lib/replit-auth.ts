import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import * as oidc from "openid-client";
import type { Request, Response } from "express";

export const SESSION_COOKIE = "sid";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface ReplitAuthUser {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
  role?: "super_admin" | "staff";
}

export interface ReplitAuthSession {
  user: ReplitAuthUser;
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
}

let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;
let oidcConfig: Promise<oidc.Configuration> | null = null;

function getPool(): Pool {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) throw new Error("Replit sign-in requires the configured DATABASE_URL.");
  pool ??= new Pool({ connectionString, max: 5 });
  return pool;
}

async function ensureAuthSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const db = getPool();
      await db.query(`
        CREATE TABLE IF NOT EXISTS replit_auth_users (
          id TEXT PRIMARY KEY,
          email TEXT,
          first_name TEXT,
          last_name TEXT,
          profile_image_url TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await db.query(`
        CREATE TABLE IF NOT EXISTS replit_auth_sessions (
          sid TEXT PRIMARY KEY,
          sess JSONB NOT NULL,
          expire TIMESTAMPTZ NOT NULL
        )
      `);
      await db.query(`
        CREATE INDEX IF NOT EXISTS replit_auth_sessions_expire_idx
        ON replit_auth_sessions (expire)
      `);
      await db.query(`
        CREATE TABLE IF NOT EXISTS replit_auth_draft_limits (
          user_id TEXT PRIMARY KEY,
          window_started_at TIMESTAMPTZ NOT NULL,
          request_count INTEGER NOT NULL
        )
      `);
    })().catch((error: unknown) => {
      schemaReady = null;
      throw error;
    });
  }
  await schemaReady;
}

export async function initializeReplitAuthStore(): Promise<void> {
  await ensureAuthSchema();
}

export async function getOidcConfig(): Promise<oidc.Configuration> {
  if (!oidcConfig) {
    const clientId = process.env["REPL_ID"];
    if (!clientId) throw new Error("Replit sign-in requires the runtime REPL_ID.");
    oidcConfig = oidc.discovery(new URL("https://replit.com/oidc"), clientId)
      .catch((error: unknown) => {
        oidcConfig = null;
        throw error;
      });
  }
  return oidcConfig;
}

export function getRequestOrigin(req: Request): string {
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = forwardedHost || req.get("host")?.trim();
  if (!hostHeader) throw new Error("The sign-in request has no host.");

  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProto || req.protocol;
  if (protocol !== "https" && protocol !== "http") {
    throw new Error("The sign-in request has an invalid protocol.");
  }
  if (process.env["NODE_ENV"] === "production" && protocol !== "https") {
    throw new Error("Replit sign-in requires HTTPS in production.");
  }

  let parsed: URL;
  try {
    parsed = new URL(`${protocol}://${hostHeader}`);
  } catch {
    throw new Error("The sign-in request has an invalid host.");
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("The sign-in request has an invalid host.");
  }

  const allowedHosts = [
    ...(process.env["REPLIT_DOMAINS"] || "").split(","),
    process.env["REPLIT_DEV_DOMAIN"] || "",
  ]
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      try {
        return new URL(item.includes("://") ? item : `https://${item}`).hostname.toLowerCase();
      } catch {
        return "";
      }
    })
    .filter(Boolean);

  const hostname = parsed.hostname.toLowerCase();
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  if (!allowedHosts.includes(hostname) && !(localHost && process.env["NODE_ENV"] !== "production")) {
    throw new Error("The sign-in request host is not a configured Replit app domain.");
  }
  return parsed.origin;
}

export function safeReturnTo(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return "/";
  }
  return value;
}

export function isNcgctStaffAccount(userId: string): boolean {
  const allowedIds = new Set(
    (process.env["NCGTC_STAFF_REPLIT_USER_IDS"] || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
  return allowedIds.has(userId);
}

export async function reserveDraftRequest(userId: string): Promise<boolean> {
  await ensureAuthSchema();
  const result = await getPool().query<{ request_count: number }>(
    `INSERT INTO replit_auth_draft_limits (user_id, window_started_at, request_count)
     VALUES ($1, NOW(), 1)
     ON CONFLICT (user_id) DO UPDATE SET
       window_started_at = CASE
         WHEN replit_auth_draft_limits.window_started_at <= NOW() - INTERVAL '60 seconds'
           THEN NOW()
         ELSE replit_auth_draft_limits.window_started_at
       END,
       request_count = CASE
         WHEN replit_auth_draft_limits.window_started_at <= NOW() - INTERVAL '60 seconds'
           THEN 1
         ELSE LEAST(replit_auth_draft_limits.request_count + 1, 11)
       END
     RETURNING request_count`,
    [userId],
  );
  return Number(result.rows[0]?.request_count) <= 10;
}

export function setSessionCookie(res: Response, sid: string, secure: boolean): void {
  res.cookie(SESSION_COOKIE, sid, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookies(res: Response): void {
  for (const name of [SESSION_COOKIE, "code_verifier", "nonce", "state", "return_to"]) {
    res.clearCookie(name, { path: "/" });
  }
}

export function createSessionId(): string {
  return randomBytes(32).toString("hex");
}

export async function saveReplitAuthUser(user: ReplitAuthUser): Promise<void> {
  await ensureAuthSchema();
  await getPool().query(
    `INSERT INTO replit_auth_users (id, email, first_name, last_name, profile_image_url, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (id) DO UPDATE SET
       email = EXCLUDED.email,
       first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name,
       profile_image_url = EXCLUDED.profile_image_url,
       updated_at = NOW()`,
    [user.id, user.email, user.firstName, user.lastName, user.profileImageUrl],
  );
}

export async function createReplitAuthSession(
  sid: string,
  session: ReplitAuthSession,
): Promise<void> {
  await ensureAuthSchema();
  await getPool().query("DELETE FROM replit_auth_sessions WHERE expire <= NOW()");
  await getPool().query(
    `INSERT INTO replit_auth_sessions (sid, sess, expire)
     VALUES ($1, $2::jsonb, NOW() + INTERVAL '7 days')`,
    [sid, JSON.stringify(session)],
  );
}

export async function readReplitAuthSession(sid: string): Promise<ReplitAuthSession | null> {
  await ensureAuthSchema();
  const result = await getPool().query<{ sess: ReplitAuthSession }>(
    "SELECT sess FROM replit_auth_sessions WHERE sid = $1 AND expire > NOW()",
    [sid],
  );
  if (!result.rows[0]) {
    await getPool().query("DELETE FROM replit_auth_sessions WHERE sid = $1", [sid]);
    return null;
  }
  return result.rows[0].sess;
}

export async function updateReplitAuthSession(
  sid: string,
  session: ReplitAuthSession,
): Promise<void> {
  await ensureAuthSchema();
  await getPool().query(
    `UPDATE replit_auth_sessions
     SET sess = $2::jsonb, expire = NOW() + INTERVAL '7 days'
     WHERE sid = $1`,
    [sid, JSON.stringify(session)],
  );
}

export async function deleteReplitAuthSession(sid: string): Promise<void> {
  await ensureAuthSchema();
  await getPool().query("DELETE FROM replit_auth_sessions WHERE sid = $1", [sid]);
}

export async function refreshReplitAuthSession(
  sid: string,
  session: ReplitAuthSession,
): Promise<ReplitAuthSession | null> {
  const now = Math.floor(Date.now() / 1000);
  if (!session.expires_at || now <= session.expires_at) return session;
  if (!session.refresh_token) return null;

  try {
    const config = await getOidcConfig();
    const tokens = await oidc.refreshTokenGrant(config, session.refresh_token);
    session.access_token = tokens.access_token;
    session.refresh_token = tokens.refresh_token ?? session.refresh_token;
    session.expires_at = tokens.expiresIn()
      ? now + tokens.expiresIn()!
      : session.expires_at;
    await updateReplitAuthSession(sid, session);
    return session;
  } catch {
    return null;
  }
}
