function isValidDatePart(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function mysqlDateTimeString(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error("A response field contains an invalid date-time value.");
    return value.toISOString().slice(0, 23).replace("T", " ");
  }
  if (typeof value !== "string") {
    throw new Error("A response field contains a date-time value that MySQL cannot store.");
  }

  const text = value.trim();
  const zoned = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  if (zoned) {
    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) throw new Error("A response field contains an invalid date-time value.");
    return parsed.toISOString().slice(0, 23).replace("T", " ");
  }

  const match = text.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/);
  if (!match || !isValidDatePart(match[1]!)) {
    throw new Error("A response field contains a date-time value MySQL cannot store.");
  }
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = Number(match[4] || "0");
  if (hour > 23 || minute > 59 || second > 59) {
    throw new Error("A response field contains an invalid date-time value.");
  }
  const fraction = match[5] ? `.${match[5].slice(0, 3).padEnd(3, "0")}` : "";
  return `${match[1]} ${match[2]}:${match[3]}:${String(second).padStart(2, "0")}${fraction}`;
}

export function normalizeMysqlTemporalFieldValue(value: unknown, mysqlType: string): unknown {
  if (value === null || value === undefined || value === "") return value;
  const type = mysqlType.trim().toUpperCase();

  if (type === "DATE") {
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) throw new Error("A response field contains an invalid date value.");
      return value.toISOString().slice(0, 10);
    }
    if (typeof value !== "string") {
      throw new Error("A response field contains a date value that MySQL cannot store.");
    }
    const text = value.trim();
    const datePart = text.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T ])/)?.[1] || text;
    if (!isValidDatePart(datePart)) throw new Error("A response field contains an invalid date value.");
    if (/[T ]/.test(text) && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
      const parsed = new Date(text);
      if (Number.isNaN(parsed.getTime())) throw new Error("A response field contains an invalid date value.");
      return parsed.toISOString().slice(0, 10);
    }
    return datePart;
  }

  if (type.startsWith("DATETIME")) return mysqlDateTimeString(value);
  return value;
}
