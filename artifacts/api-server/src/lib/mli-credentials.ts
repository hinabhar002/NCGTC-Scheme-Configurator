import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  db,
  mliApiCredentialsTable,
  type MliApiCredentials,
} from "@workspace/db";

export interface MliApiCredentialSummary {
  mliId: string;
  apiKey: string;
  createdAt: string;
  rotatedAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  active: boolean;
}

export interface IssuedMliApiCredentials extends MliApiCredentialSummary {
  secret: string;
  token: string;
}

export interface AuthenticatedMli {
  mliId: string;
  apiKey: string;
}

function randomCredential(prefix: string, bytes = 32): string {
  return `${prefix}_${randomBytes(bytes).toString("base64url")}`;
}

function hashCredential(value: string): string {
  const salt = randomBytes(16);
  const digest = scryptSync(value, salt, 64);
  return `${salt.toString("hex")}:${digest.toString("hex")}`;
}

function matchesCredential(value: string, storedHash: string): boolean {
  const [saltHex, digestHex] = storedHash.split(":");
  if (!saltHex || !digestHex) return false;
  try {
    const expected = Buffer.from(digestHex, "hex");
    const actual = scryptSync(value, Buffer.from(saltHex, "hex"), expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function serialize(record: MliApiCredentials): MliApiCredentialSummary {
  return {
    mliId: record.mliId,
    apiKey: record.apiKey,
    createdAt: record.createdAt.toISOString(),
    rotatedAt: record.rotatedAt.toISOString(),
    revokedAt: record.revokedAt?.toISOString() || null,
    lastUsedAt: record.lastUsedAt?.toISOString() || null,
    active: !record.revokedAt,
  };
}

export async function listMliApiCredentials(): Promise<MliApiCredentialSummary[]> {
  const records = await db.select().from(mliApiCredentialsTable);
  return records.map(serialize);
}

export async function rotateMliApiCredentials(mliId: string): Promise<IssuedMliApiCredentials> {
  const normalizedMliId = mliId.trim();
  if (!normalizedMliId) throw new Error("MLI ID is required");

  const secret = randomCredential("ncgtc_secret");
  const token = randomCredential("ncgtc_token");
  const apiKey = randomCredential("ncgtc_key", 18);
  const now = new Date();
  const existing = await db.select().from(mliApiCredentialsTable).where(eq(mliApiCredentialsTable.mliId, normalizedMliId));

  let record: MliApiCredentials;
  if (existing[0]) {
    const [updated] = await db.update(mliApiCredentialsTable)
      .set({
        apiKey,
        secretHash: hashCredential(secret),
        tokenHash: hashCredential(token),
        rotatedAt: now,
        revokedAt: null,
        lastUsedAt: null,
      })
      .where(eq(mliApiCredentialsTable.mliId, normalizedMliId))
      .returning();
    record = updated;
  } else {
    const [created] = await db.insert(mliApiCredentialsTable).values({
      mliId: normalizedMliId,
      apiKey,
      secretHash: hashCredential(secret),
      tokenHash: hashCredential(token),
      rotatedAt: now,
    }).returning();
    record = created;
  }

  return { ...serialize(record), secret, token };
}

export async function revokeMliApiCredentials(mliId: string): Promise<MliApiCredentialSummary | null> {
  const [updated] = await db.update(mliApiCredentialsTable)
    .set({ revokedAt: new Date() })
    .where(eq(mliApiCredentialsTable.mliId, mliId.trim()))
    .returning();
  return updated ? serialize(updated) : null;
}

export async function authenticateMliCredentials(
  apiKey: string | undefined,
  secret: string | undefined,
  token: string | undefined,
): Promise<AuthenticatedMli | null> {
  if (!apiKey || !secret || !token) return null;
  const [record] = await db.select().from(mliApiCredentialsTable)
    .where(eq(mliApiCredentialsTable.apiKey, apiKey));
  if (!record || record.revokedAt) return null;
  if (!matchesCredential(secret, record.secretHash) || !matchesCredential(token, record.tokenHash)) return null;

  await db.update(mliApiCredentialsTable)
    .set({ lastUsedAt: new Date() })
    .where(eq(mliApiCredentialsTable.mliId, record.mliId));
  return { mliId: record.mliId, apiKey: record.apiKey };
}