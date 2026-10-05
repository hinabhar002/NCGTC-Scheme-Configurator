import { randomUUID } from "node:crypto";
import { File, Storage } from "@google-cloud/storage";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export class HelpdeskObjectNotFoundError extends Error {
  constructor() {
    super("Helpdesk attachment not found");
    this.name = "HelpdeskObjectNotFoundError";
  }
}

function privateObjectDir(): string {
  const value = process.env.PRIVATE_OBJECT_DIR?.trim();
  if (!value) throw new Error("PRIVATE_OBJECT_DIR is not configured");
  return value.replace(/\/+$/, "");
}

function parseObjectPath(value: string) {
  const normalized = value.startsWith("/") ? value : `/${value}`;
  const parts = normalized.split("/");
  if (parts.length < 3 || !parts[1] || !parts.slice(2).join("/")) {
    throw new Error("Invalid object storage path");
  }
  return { bucketName: parts[1], objectName: parts.slice(2).join("/") };
}

function relativeObjectPath(objectPath: string): string {
  if (!objectPath.startsWith("/objects/")) throw new HelpdeskObjectNotFoundError();
  const relative = objectPath.slice("/objects/".length);
  if (!relative || relative.includes("..") || relative.startsWith("/")) {
    throw new HelpdeskObjectNotFoundError();
  }
  return relative;
}

async function signObjectUrl({
  bucketName,
  objectName,
  method,
}: {
  bucketName: string;
  objectName: string;
  method: "PUT" | "GET";
}): Promise<string> {
  const response = await fetch(`${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method,
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Failed to sign object URL (${response.status})`);
  const body = await response.json() as { signed_url?: string };
  if (!body.signed_url) throw new Error("Object storage did not return a signed URL");
  return body.signed_url;
}

export async function requestHelpdeskUpload(ticketId: string) {
  const relative = `uploads/helpdesk/${ticketId}/${randomUUID()}`;
  const { bucketName, objectName } = parseObjectPath(`${privateObjectDir()}/${relative}`);
  return {
    uploadURL: await signObjectUrl({ bucketName, objectName, method: "PUT" }),
    objectPath: `/objects/${relative}`,
  };
}

export async function getHelpdeskObject(objectPath: string): Promise<File> {
  const relative = relativeObjectPath(objectPath);
  const { bucketName, objectName } = parseObjectPath(`${privateObjectDir()}/${relative}`);
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  const [exists] = await file.exists();
  if (!exists) throw new HelpdeskObjectNotFoundError();
  return file;
}