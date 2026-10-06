import { randomUUID } from "node:crypto";

const helpdeskObjects = new Map<string, Buffer>();

export class HelpdeskObjectNotFoundError extends Error {
  constructor() {
    super("Helpdesk attachment not found");
    this.name = "HelpdeskObjectNotFoundError";
  }
}

export function storeHelpdeskObject(contents: Buffer): string {
  const objectPath = `/local-objects/${randomUUID()}`;
  helpdeskObjects.set(objectPath, Buffer.from(contents));
  return objectPath;
}

export function getHelpdeskObject(objectPath: string): Buffer {
  const contents = helpdeskObjects.get(objectPath);
  if (!contents) throw new HelpdeskObjectNotFoundError();
  return Buffer.from(contents);
}