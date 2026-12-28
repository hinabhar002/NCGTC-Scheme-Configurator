import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { fromMysqlIndiaDateTime } from "./mysql-system-timestamps";
import { getMysqlPool } from "./mysql-store";

export const STAFF_SESSION_COOKIE = "ncgtc_staff_sid";
export const STAFF_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export type StaffRole = "super_admin" | "staff";

export interface StaffAccount {
  id: string;
  username: string;
  displayName: string;
  role: StaffRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface StaffIdentity {
  id: string;
  username: string;
  displayName: string;
  role: StaffRole;
}

interface StaffUserRow extends RowDataPacket {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: StaffRole;
  is_active: number;
  last_login_at: Date | string | null;
  created_at: Date | string;
}

interface LoginAttemptState {
  count: number;
  windowStartedAt: number;
}

const loginAttempts = new Map<string, LoginAttemptState>();
const aiDraftAttempts = new Map<string, LoginAttemptState>();
const DUMMY_PASSWORD_HASH = `scrypt$${"0".repeat(32)}$${"0".repeat(128)}`;
const LOGIN_ATTEMPT_LIMIT = 10;
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const AI_DRAFT_LIMIT = 10;
const AI_DRAFT_WINDOW_MS = 60 * 1000;

function consumeLoginAttempt(remoteAddress: string): boolean {
  const now = Date.now();
  const attempt = loginAttempts.get(remoteAddress);
  if (!attempt || now - attempt.windowStartedAt >= LOGIN_ATTEMPT_WINDOW_MS) {
    loginAttempts.set(remoteAddress, { count: 1, windowStartedAt: now });
    return true;
  }
  if (attempt.count >= LOGIN_ATTEMPT_LIMIT) return false;
  attempt.count += 1;
  if (loginAttempts.size > 1000) {
    for (const [address, state] of loginAttempts) {
      if (now - state.windowStartedAt >= LOGIN_ATTEMPT_WINDOW_MS) loginAttempts.delete(address);
    }
  }
  return true;
}

function getPool(): Pool {
  if (process.env["DATA_STORE"] !== "mysql") {
    throw new Error("Role-based staff accounts are enabled only in local and preview MySQL mode.");
  }
  return getMysqlPool();
}

function normalizeUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const username = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._@-]{2,79}$/.test(username) ? username : null;
}

function normalizeDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 2 && name.length <= 120 ? name : null;
}

function validatePassword(value: unknown): string | null {
  return typeof value === "string" && value.length >= 12 && value.length <= 256
    ? value
    : null;
}

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, saltHex, keyHex] = encoded.split("$");
  if (algorithm !== "scrypt" || !saltHex || !keyHex || !/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(keyHex)) {
    return false;
  }
  const expected = Buffer.from(keyHex, "hex");
  if (expected.length !== 64) return false;
  const actual = await deriveKey(password, Buffer.from(saltHex, "hex"));
  return timingSafeEqual(actual, expected);
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function toAccount(row: StaffUserRow): StaffAccount {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    isActive: Boolean(row.is_active),
    lastLoginAt: row.last_login_at ? fromMysqlIndiaDateTime(row.last_login_at).toISOString() : null,
    createdAt: fromMysqlIndiaDateTime(row.created_at).toISOString(),
  };
}

function toIdentity(row: Pick<StaffUserRow, "id" | "username" | "display_name" | "role">): StaffIdentity {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
  };
}

async function countUsers(db = getPool()): Promise<number> {
  const [rows] = await db.query<(RowDataPacket & { total: number })[]>(
    "SELECT COUNT(*) AS total FROM ncgtc_staff_users",
  );
  return Number(rows[0]?.total ?? 0);
}

export async function getStaffAuthSetupStatus(): Promise<{
  setupRequired: boolean;
  bootstrapEnabled: boolean;
  bootstrapTokenRequired: boolean;
}> {
  const total = await countUsers();
  const previewRequiresToken = process.env["REPLIT_PREVIEW_MYSQL"] === "1";
  const tokenConfigured = (process.env["NCGTC_STAFF_BOOTSTRAP_TOKEN"]?.trim().length ?? 0) >= 32;
  return {
    setupRequired: total === 0,
    bootstrapEnabled: !previewRequiresToken || tokenConfigured,
    bootstrapTokenRequired: previewRequiresToken,
  };
}

export function reserveStaffAiDraft(requestKey: string): boolean {
  const now = Date.now();
  const attempt = aiDraftAttempts.get(requestKey);
  if (!attempt || now - attempt.windowStartedAt >= AI_DRAFT_WINDOW_MS) {
    aiDraftAttempts.set(requestKey, { count: 1, windowStartedAt: now });
    return true;
  }
  if (attempt.count >= AI_DRAFT_LIMIT) return false;
  attempt.count += 1;
  if (aiDraftAttempts.size > 1000) {
    for (const [key, state] of aiDraftAttempts) {
      if (now - state.windowStartedAt >= AI_DRAFT_WINDOW_MS) aiDraftAttempts.delete(key);
    }
  }
  return true;
}

function bootstrapTokenMatches(provided: unknown): boolean {
  const expected = process.env["NCGTC_STAFF_BOOTSTRAP_TOKEN"]?.trim();
  if (process.env["REPLIT_PREVIEW_MYSQL"] !== "1") return true;
  if (!expected || expected.length < 32 || typeof provided !== "string") return false;
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(provided);
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

async function insertStaffUser(
  connection: PoolConnection,
  input: { username: string; displayName: string; password: string; role: StaffRole },
): Promise<StaffIdentity> {
  const id = randomUUID();
  const passwordHash = await hashPassword(input.password);
  await connection.execute<ResultSetHeader>(
    `INSERT INTO ncgtc_staff_users (id, username, display_name, password_hash, role, is_active)
     VALUES (?, ?, ?, ?, ?, 1)`,
    [id, input.username, input.displayName, passwordHash, input.role],
  );
  return { id, username: input.username, displayName: input.displayName, role: input.role };
}

async function issueSession(identity: StaffIdentity): Promise<{ token: string; user: StaffIdentity }> {
  const token = randomBytes(32).toString("base64url");
  const db = getPool();
  await db.query("DELETE FROM ncgtc_staff_sessions WHERE expires_at <= NOW()");
  await db.execute(
    `INSERT INTO ncgtc_staff_sessions (token_hash, user_id, expires_at)
     VALUES (?, ?, DATE_ADD(NOW(3), INTERVAL 12 HOUR))`,
    [hashSessionToken(token), identity.id],
  );
  return { token, user: identity };
}

export async function bootstrapSuperAdmin(input: {
  bootstrapToken: unknown;
  username: unknown;
  displayName: unknown;
  password: unknown;
  remoteAddress: string;
}): Promise<{ token: string; user: StaffIdentity }> {
  if (!consumeLoginAttempt(input.remoteAddress)) {
    throw new Error("Too many sign-in attempts. Wait 15 minutes and try again.");
  }
  if (!bootstrapTokenMatches(input.bootstrapToken)) {
    throw new Error("The setup code is invalid.");
  }
  const username = normalizeUsername(input.username);
  const displayName = normalizeDisplayName(input.displayName);
  const password = validatePassword(input.password);
  if (!username || !displayName || !password) {
    throw new Error("Enter a valid username, name, and password of at least 12 characters.");
  }

  const connection = await getPool().getConnection();
  try {
    const [lockRows] = await connection.query<(RowDataPacket & { acquired: number | null })[]>(
      "SELECT GET_LOCK('ncgtc_staff_first_admin_bootstrap', 10) AS acquired",
    );
    if (Number(lockRows[0]?.acquired) !== 1) throw new Error("Initial account setup is busy. Try again.");
    try {
      const [countRows] = await connection.query<(RowDataPacket & { total: number })[]>(
        "SELECT COUNT(*) AS total FROM ncgtc_staff_users",
      );
      if (Number(countRows[0]?.total ?? 0) !== 0) {
        throw new Error("Initial setup has already been completed. Sign in instead.");
      }
      await connection.beginTransaction();
      const user = await insertStaffUser(connection, { username, displayName, password, role: "super_admin" });
      await connection.commit();
      const session = await issueSession(user);
      loginAttempts.delete(input.remoteAddress);
      return session;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      await connection.query("SELECT RELEASE_LOCK('ncgtc_staff_first_admin_bootstrap')");
    }
  } finally {
    connection.release();
  }
}

export async function authenticateStaff(usernameValue: unknown, passwordValue: unknown, remoteAddress: string): Promise<{ token: string; user: StaffIdentity }> {
  if (!consumeLoginAttempt(remoteAddress)) {
    throw new Error("Too many sign-in attempts. Wait 15 minutes and try again.");
  }

  const username = normalizeUsername(usernameValue);
  const password = typeof passwordValue === "string" ? passwordValue : "";
  let user: StaffUserRow | undefined;
  if (username) {
    const [rows] = await getPool().execute<StaffUserRow[]>(
        `SELECT id, username, display_name, password_hash, role, is_active, last_login_at, created_at
         FROM ncgtc_staff_users WHERE username = ? LIMIT 1`,
        [username],
      );
    user = rows[0];
  }
  const passwordMatches = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!user || !user.is_active || !passwordMatches) {
    throw new Error("Username or password is incorrect.");
  }
  loginAttempts.delete(remoteAddress);
  await getPool().execute("UPDATE ncgtc_staff_users SET last_login_at = NOW(3) WHERE id = ?", [user.id]);
  return issueSession(toIdentity(user));
}

export async function getStaffIdentityBySession(token: string): Promise<StaffIdentity | null> {
  const [rows] = await getPool().execute<StaffUserRow[]>(
    `SELECT u.id, u.username, u.display_name, u.password_hash, u.role, u.is_active, u.last_login_at, u.created_at
     FROM ncgtc_staff_sessions s
     JOIN ncgtc_staff_users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > NOW(3) AND u.is_active = 1
     LIMIT 1`,
    [hashSessionToken(token)],
  );
  return rows[0] ? toIdentity(rows[0]) : null;
}

export async function deleteStaffSession(token: string): Promise<void> {
  await getPool().execute("DELETE FROM ncgtc_staff_sessions WHERE token_hash = ?", [hashSessionToken(token)]);
}

export async function listStaffAccounts(): Promise<StaffAccount[]> {
  const [rows] = await getPool().query<StaffUserRow[]>(
    `SELECT id, username, display_name, password_hash, role, is_active, last_login_at, created_at
     FROM ncgtc_staff_users ORDER BY created_at DESC`,
  );
  return rows.map(toAccount);
}

export async function createStaffAccount(input: {
  username: unknown;
  displayName: unknown;
  password: unknown;
  role: unknown;
}): Promise<StaffAccount> {
  const username = normalizeUsername(input.username);
  const displayName = normalizeDisplayName(input.displayName);
  const password = validatePassword(input.password);
  if (!username || !displayName || !password || (input.role !== "staff" && input.role !== "super_admin")) {
    throw new Error("Enter a valid username, name, role, and password of at least 12 characters.");
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const user = await insertStaffUser(connection, { username, displayName, password, role: input.role });
    await connection.commit();
    const [rows] = await getPool().execute<StaffUserRow[]>(
      `SELECT id, username, display_name, password_hash, role, is_active, last_login_at, created_at
       FROM ncgtc_staff_users WHERE id = ?`,
      [user.id],
    );
    return toAccount(rows[0]);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateStaffAccount(id: string, input: {
  displayName?: unknown;
  password?: unknown;
  role?: unknown;
  isActive?: unknown;
}): Promise<StaffAccount | null> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [activeAdmins] = await connection.query<(RowDataPacket & { id: string })[]>(
      "SELECT id FROM ncgtc_staff_users WHERE role = 'super_admin' AND is_active = 1 FOR UPDATE",
    );
    const [existingRows] = await connection.execute<StaffUserRow[]>(
      `SELECT id, username, display_name, password_hash, role, is_active, last_login_at, created_at
       FROM ncgtc_staff_users WHERE id = ? LIMIT 1 FOR UPDATE`,
      [id],
    );
    const existing = existingRows[0];
    if (!existing) {
      await connection.commit();
      return null;
    }

    const updates: string[] = [];
    const values: Array<string | number> = [];
    if (input.displayName !== undefined) {
      const displayName = normalizeDisplayName(input.displayName);
      if (!displayName) throw new Error("Name must contain 2 to 120 characters.");
      updates.push("display_name = ?");
      values.push(displayName);
    }
    let resetPassword = false;
    if (input.password !== undefined) {
      const password = validatePassword(input.password);
      if (!password) throw new Error("Password must contain 12 to 256 characters.");
      updates.push("password_hash = ?");
      values.push(await hashPassword(password));
      resetPassword = true;
    }
    const nextRole = input.role === undefined ? existing.role : input.role;
    if (nextRole !== "staff" && nextRole !== "super_admin") throw new Error("Role must be Staff or Super Admin.");
    if (input.role !== undefined) {
      updates.push("role = ?");
      values.push(nextRole);
    }
    const nextActive = input.isActive === undefined ? Boolean(existing.is_active) : input.isActive;
    if (typeof nextActive !== "boolean") throw new Error("isActive must be true or false.");
    if (input.isActive !== undefined) {
      updates.push("is_active = ?");
      values.push(nextActive ? 1 : 0);
    }
    if (existing.role === "super_admin" && existing.is_active && (nextRole !== "super_admin" || !nextActive)) {
      if (activeAdmins.length <= 1) throw new Error("Keep at least one active Super Admin account.");
    }
    if (updates.length) {
      values.push(id);
      await connection.execute(`UPDATE ncgtc_staff_users SET ${updates.join(", ")} WHERE id = ?`, values);
    }
    if (resetPassword || !nextActive) {
      await connection.execute("DELETE FROM ncgtc_staff_sessions WHERE user_id = ?", [id]);
    }
    const [updatedRows] = await connection.execute<StaffUserRow[]>(
      `SELECT id, username, display_name, password_hash, role, is_active, last_login_at, created_at
       FROM ncgtc_staff_users WHERE id = ?`,
      [id],
    );
    await connection.commit();
    return updatedRows[0] ? toAccount(updatedRows[0]) : null;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

