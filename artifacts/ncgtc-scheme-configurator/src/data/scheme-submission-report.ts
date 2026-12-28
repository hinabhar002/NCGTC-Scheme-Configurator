import * as XLSX from "xlsx";
import type { ManagedMLI, Scheme } from "@/store/schema";
import type { StoredSchemeSubmission } from "@/data/api-collection";

const EXCEL_MAX_DATA_ROWS = 1_048_575;

export function submissionReportModuleKey(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/^scheme-workflow-/, "")
    .replace(/[^a-z0-9]/g, "");
  if (normalized.includes("newcg") || normalized.includes("newguarantee")) return "newcg";
  if (normalized.includes("npa") && normalized.includes("standard")) return "npa_standardization";
  if (normalized.includes("npa")) return "npa";
  if (normalized.includes("claim")) return "claim";
  if (normalized.includes("recovery") || normalized.includes("refund")) return "recovery_refund";
  if (normalized.includes("disbursement")) return "disbursement";
  return normalized;
}

function spreadsheetValue(value: unknown): string | number | boolean {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map((item) => String(item ?? "")).join(", ");
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function indiaTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function buildMliSchemeSubmissionWorkbook(
  scheme: Scheme,
  mlis: ManagedMLI[],
  records: StoredSchemeSubmission[],
  exportedAt = new Date(),
  moduleFilter?: { key: string; label: string },
): XLSX.WorkBook {
  const fields = (scheme.fields || []).filter((field) =>
    !moduleFilter || submissionReportModuleKey(field.flow || "General Submission") === moduleFilter.key,
  );
  const fieldByKey = new Map(fields.map((field) => [field.key, field]));
  const fieldKeys = new Set<string>(fieldByKey.keys());
  records.forEach((record) => Object.keys(record.values || {}).forEach((key) => fieldKeys.add(key)));
  const fieldColumns = Array.from(fieldKeys, (key) => {
    const field = fieldByKey.get(key);
    const header = field
      ? `${field.flow || "General"} — ${field.label || key}`
      : key;
    return { key, header };
  });

  const headers = [
    "Response ID",
    "Generated CGPAN",
    "Scheme code",
    "Scheme name",
    "MLI",
    "MLI ID",
    "Module",
    "Input channel",
    "Uploaded workbook",
    "Source row",
    "Submission status",
    "Validation messages",
    "Approval decision",
    "Approval decided at (India time)",
    "Approval decided by",
    "Submitted at (India time)",
    ...fieldColumns.map((field) => field.header),
  ];
  const rows = records.map((record) => [
    record.id,
    record.cgpan || "",
    record.schemeCode,
    scheme.name,
    mlis.find((mli) => mli.id === record.mliId)?.bankName || record.mliId || "",
    record.mliId || "",
    record.moduleId,
    record.channelType === "bulkExcel" ? "Bulk Excel" : "Form entry",
    record.sourceName || "",
    record.rowNumber ?? "",
    record.status,
    (record.validationMessages || []).join("; "),
    record.approvalDecision || "",
    record.approvalDecidedAt ? indiaTimestamp(record.approvalDecidedAt) : "",
    record.approvalDecidedBy || "",
    indiaTimestamp(record.submittedAt),
    ...fieldColumns.map((field) => spreadsheetValue(record.values?.[field.key])),
  ]);

  const workbook = XLSX.utils.book_new();
  for (let start = 0, sheetIndex = 1; start < rows.length; start += EXCEL_MAX_DATA_ROWS, sheetIndex += 1) {
    const pageRows = rows.slice(start, start + EXCEL_MAX_DATA_ROWS);
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...pageRows]);
    sheet["!cols"] = headers.map((header) => ({ wch: Math.min(48, Math.max(14, header.length + 2)) }));
    XLSX.utils.book_append_sheet(workbook, sheet, sheetIndex === 1 ? "Submissions" : `Submissions ${sheetIndex}`);
  }

  const metadata = XLSX.utils.aoa_to_sheet([
    ["Scheme submission report"],
    ["Scheme", scheme.name],
    ["Scheme code", scheme.code],
    ["Module", moduleFilter?.label || "All modules"],
    ["MLI submissions included", records.length],
    ["Generated at (India time)", indiaTimestamp(exportedAt.toISOString())],
    ["Included data", "Committed response records with an MLI ID, including all saved response fields."],
    ["Excluded data", "Failed or unsubmitted staged uploads."],
  ]);
  metadata["!cols"] = [{ wch: 28 }, { wch: 88 }];
  XLSX.utils.book_append_sheet(workbook, metadata, "Report info");
  return workbook;
}

export async function downloadMliSchemeSubmissionReport(
  scheme: Scheme,
  mlis: ManagedMLI[],
  moduleFilter?: { key: string; label: string },
): Promise<number> {
  const { fetchAllMliSchemeSubmissions } = await import("@/data/api-collection");
  const allRecords = await fetchAllMliSchemeSubmissions(scheme.code);
  const records = moduleFilter
    ? allRecords.filter((record) => submissionReportModuleKey(record.moduleId) === moduleFilter.key)
    : allRecords;
  if (!records.length) return 0;
  const now = new Date();
  const workbook = buildMliSchemeSubmissionWorkbook(scheme, mlis, records, now, moduleFilter);
  const safeCode = scheme.code.trim().replace(/[^a-z0-9_-]+/gi, "_") || "scheme";
  const safeModule = moduleFilter
    ? `_${moduleFilter.key.replace(/[^a-z0-9_-]+/gi, "_")}`
    : "";
  const dateStamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
  XLSX.writeFile(workbook, `${safeCode}${safeModule}_mli_submissions_${dateStamp}.xlsx`);
  return records.length;
}
