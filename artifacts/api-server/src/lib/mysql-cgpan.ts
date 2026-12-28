export function isCanonicalCgpanField(field: Record<string, unknown>): boolean {
  const sourceColumn = String(field["sourceColumn"] ?? "").trim().toLowerCase();
  if (sourceColumn) return sourceColumn === "cgpan";

  const key = String(field["key"] ?? "").trim().toLowerCase();
  if (key) return key === "cgpan" || key.endsWith("__cgpan");

  return String(field["label"] ?? "").trim().toLowerCase() === "cgpan";
}

export function formatGeneratedCgpan(
  schemeCode: string,
  year: number,
  sequence: number,
  maxLength?: number,
): string {
  const code = schemeCode.trim().toUpperCase();
  const yearText = String(year);
  const sequenceText = String(sequence);
  const standard = `CGPAN-${code}-${yearText}-${sequenceText.padStart(6, "0")}`;
  if (maxLength === undefined || standard.length <= maxLength) return standard;

  const compactCode = code.replace(/[^A-Z0-9]/g, "");
  const sequenceWidth = maxLength - compactCode.length - yearText.length;
  if (
    !compactCode ||
    !/^\d+$/.test(sequenceText) ||
    sequenceWidth < 1 ||
    sequenceText.length > sequenceWidth
  ) {
    throw new Error(
      `The generated CGPAN cannot fit the scheme's ${maxLength}-character CGPAN column.`,
    );
  }

  return `${compactCode}${yearText}${sequenceText.padStart(sequenceWidth, "0")}`;
}
