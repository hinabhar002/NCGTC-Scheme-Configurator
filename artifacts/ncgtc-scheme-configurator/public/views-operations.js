import { appHref, csvDownload, dateLabel, esc, money, schemeByCode, state, statusPill, today } from "./state.js";
import { reportCatalog } from "./seed-data.js";

const field = (name, label, value = "", type = "text", required = false) => `<div class="field"><label for="${esc(name)}">${esc(label)}${required ? " *" : ""}</label><input id="${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${required ? "required" : ""} ${type === "number" ? 'step="any"' : ""}></div>`;
const select = (name, label, choices, selected = "") => `<div class="field"><label for="${esc(name)}">${esc(label)}</label><select id="${esc(name)}" name="${esc(name)}">${choices.map(([value, text]) => `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></div>`;
const schemeSelect = (selected = "") => select("schemeCode", "Scheme", state.schemes.map((s) => [s.code, `${s.code} — ${s.name}`]), selected);
const mliSelect = (selected = "") => select("mliName", "Member institution", state.mlis.map((mli) => [mli.bankName, mli.bankName]), selected);
const table = (headers, rows) => `<div class="table-wrap"><table><thead><tr>${headers.map((item) => `<th>${item}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty">No records to show.</td></tr>`}</tbody></table></div>`;

function disbursements() {
  const rows = state.disbursements.map((item) => `<tr><td><strong>${esc(item.id)}</strong><br>${esc(item.schemeCode)}</td><td>${esc(item.mliName)}</td><td>${Number(item.borrowerCount || 0)}</td><td>${money(item.amount)}</td><td>${dateLabel(item.disbursedOn)}</td><td><select data-change="disbursement-status" data-id="${esc(item.id)}">${["submitted", "verified", "flagged"].map((status) => `<option ${item.status === status ? "selected" : ""}>${status}</option>`).join("")}</select></td></tr>`).join("");
  return `<section class="card"><h2>Record a disbursement</h2><form data-form="disbursement" class="form-grid">
    ${schemeSelect()}${mliSelect()}${field("borrowerCount", "Borrower count", "1", "number", true)}${field("amount", "Disbursed amount (INR)", "", "number", true)}
    ${field("disbursedOn", "Disbursement date", today(), "date", true)}<div class="field"><label for="status">Status</label><select name="status"><option>submitted</option><option>verified</option><option>flagged</option></select></div>
    <div class="field full"><button class="btn primary" type="submit">Add disbursement record</button></div></form></section>
    <section class="card"><h2>Disbursement register</h2><div class="button-row" style="margin-bottom:12px"><button class="btn" data-action="export-records" data-kind="disbursements">Export CSV</button></div>${table(["Record / scheme", "Institution", "Borrowers", "Amount", "Date", "Status"], rows)}</section>`;
}

function npaMarking() {
  const rows = state.npaRecords.map((item) => `<tr><td><strong>${esc(item.borrowerName)}</strong><br>${esc(item.id)}</td><td>${esc(item.schemeCode)}</td><td>${esc(item.mliName)}</td><td>${money(item.outstanding)}</td><td>${dateLabel(item.markedOn)}</td><td>${statusPill(item.status)}</td><td>${esc(item.reason)}</td></tr>`).join("");
  return `<section class="card"><h2>Mark an account as NPA</h2><form data-form="npa-record" class="form-grid">
    ${field("borrowerName", "Borrower / account name", "", "text", true)}${schemeSelect()}${mliSelect()}
    ${field("outstanding", "Outstanding amount (INR)", "", "number", true)}${field("markedOn", "Marking date", today(), "date", true)}
    ${field("reason", "Reason", "", "text", true)}<div class="field full"><button class="btn primary" type="submit">Create NPA record</button></div>
  </form></section><section class="card"><h2>NPA accounts</h2>${table(["Borrower / reference", "Scheme", "Institution", "Outstanding", "Marked on", "Status", "Reason"], rows)}</section>`;
}

function npaStandardization() {
  const rows = state.npaRecords.map((item) => `<tr><td><strong>${esc(item.borrowerName)}</strong><br>${esc(item.id)}</td><td>${esc(item.schemeCode)}</td><td>${esc(item.mliName)}</td><td>${money(item.outstanding)}</td><td>${dateLabel(item.markedOn)}</td><td><select data-change="npa-status" data-id="${esc(item.id)}">${["npa", "under_review", "standard"].map((status) => `<option value="${status}" ${item.status === status ? "selected" : ""}>${status.replaceAll("_", " ")}</option>`).join("")}</select></td><td>${esc(item.reason)}</td></tr>`).join("");
  return `<section class="card"><h2>Standardize account status</h2><p class="hint">Update each account after review of repayment history and applicable NPA rules.</p>${table(["Borrower / reference", "Scheme", "Institution", "Outstanding", "Marked on", "Standardized status", "Reason"], rows)}</section>`;
}

function claims() {
  const rows = state.claims.map((item) => `<tr><td><strong>${esc(item.claimNumber)}</strong><br>${esc(item.id)}</td><td>${esc(item.schemeCode)}</td><td>${esc(item.mliName)}</td><td>${money(item.claimAmount)}</td><td>${dateLabel(item.submittedOn)}</td><td><select data-change="claim-status" data-id="${esc(item.id)}">${["draft", "submitted", "under_review", "approved", "rejected", "paid"].map((status) => `<option value="${status}" ${item.status === status ? "selected" : ""}>${status.replaceAll("_", " ")}</option>`).join("")}</select></td></tr>`).join("");
  return `<section class="card"><h2>Register a claim</h2><form data-form="claim" class="form-grid">
    ${field("claimNumber", "Claim number", "", "text", true)}${schemeSelect()}${mliSelect()}
    ${field("claimAmount", "Claim amount (INR)", "", "number", true)}${field("submittedOn", "Submitted on", today(), "date", true)}
    <div class="field"><label>Status</label><select name="status"><option>draft</option><option>submitted</option><option selected>under_review</option></select></div>
    <div class="field full"><button class="btn primary" type="submit">Add claim</button></div>
  </form></section><section class="card"><h2>Claim register</h2>${table(["Claim reference", "Scheme", "Institution", "Amount", "Submitted", "Status"], rows)}</section>`;
}

function recovery() {
  const rows = state.recoveries.map((item) => `<tr><td><strong>${esc(item.referenceNumber)}</strong><br>${esc(item.id)}</td><td>${esc(item.schemeCode)}</td><td>${esc(item.mliName)}</td><td>${esc(item.type)}</td><td>${money(item.amount)}</td><td>${dateLabel(item.receivedOn)}</td><td><select data-change="recovery-status" data-id="${esc(item.id)}">${["initiated", "received", "settled"].map((status) => `<option value="${status}" ${item.status === status ? "selected" : ""}>${status}</option>`).join("")}</select></td></tr>`).join("");
  return `<section class="card"><h2>Record a recovery or refund</h2><form data-form="recovery" class="form-grid">
    ${field("referenceNumber", "Reference number", "", "text", true)}${schemeSelect()}${mliSelect()}
    ${select("type", "Transaction type", [["recovery", "Recovery"], ["refund", "Refund"]])}${field("amount", "Amount (INR)", "", "number", true)}
    ${field("receivedOn", "Transaction date", today(), "date", true)}${select("status", "Status", [["initiated", "Initiated"], ["received", "Received"], ["settled", "Settled"]])}
    <div class="field full"><button class="btn primary" type="submit">Add transaction</button></div>
  </form></section><section class="card"><h2>Recovery / refund register</h2>${table(["Reference", "Scheme", "Institution", "Type", "Amount", "Date", "Status"], rows)}</section>`;
}

function reports() {
  const schedules = [...state.reportSchedules].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const rows = schedules.map((item) => `<tr><td><strong>${esc(item.name)}</strong><br><span class="hint">${esc(item.reportName)}</span></td><td>${esc(item.schemeCode)}</td><td>${esc(item.recipientEmails?.join(", "))}</td><td>${esc(item.frequency)} · ${esc(item.time)}</td><td>${statusPill(item.status)}</td><td><div class="button-row"><button class="btn small" data-action="toggle-schedule" data-id="${esc(item.id)}">${item.status === "active" ? "Pause" : "Resume"}</button><button class="btn small" data-action="preview-schedule" data-id="${esc(item.id)}">Preview</button><button class="btn small danger" data-action="delete-schedule" data-id="${esc(item.id)}">Delete</button></div></td></tr>`).join("");
  return `<div class="split"><section class="card"><h2>Build a report</h2><form data-form="report-download" class="form-grid">
    ${select("reportKey", "Report", reportCatalog.map((report) => [report.key, report.name]))}${schemeSelect()}
    ${field("fromDate", "From date", "", "date")}${field("toDate", "To date", today(), "date")}
    <div class="field full"><button class="btn primary" type="submit">Download report CSV</button></div>
  </form></section><section class="card"><h2>Report schedule</h2><form data-form="report-schedule" class="form-grid">
    ${field("name", "Schedule name", "", "text", true)}${select("reportKey", "Report", reportCatalog.map((report) => [report.key, report.name]))}
    ${schemeSelect()}${select("frequency", "Frequency", [["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]])}
    ${field("time", "Delivery time", "09:00", "time", true)}${field("recipientEmails", "Recipient emails", "", "text", true)}
    <div class="field full"><span class="hint">Separate recipients with commas. Schedules are stored locally; this browser does not send email.</span></div>
    <div class="field full"><button class="btn primary" type="submit">Save schedule</button></div>
  </form></section></div>
  <section class="card"><h2>Saved schedules</h2>${table(["Schedule", "Scheme", "Recipients", "Cadence", "Status", "Actions"], rows)}</section>`;
}

function submissions() {
  const sorted = [...state.submissions].sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")));
  const rows = sorted.map((item) => `<tr><td><strong>${esc(item.id)}</strong></td><td>${esc(item.schemeCode)}</td><td>${esc(item.moduleId || "—")}</td><td>${esc(item.mliCode || item.mliId || "—")}</td><td>${esc(item.channelType || "form")}</td><td>${dateLabel(item.submittedAt)}</td><td>${statusPill(item.status)}</td><td><button class="btn small" data-action="view-submission" data-id="${esc(item.id)}">View</button></td></tr>`).join("");
  return `<section class="card"><div class="button-row" style="justify-content:space-between;margin-bottom:12px"><div><h2 style="margin:0">Configured submissions</h2><p class="hint">Submissions created by the local MLI portal or CSV import.</p></div><button class="btn" data-action="export-records" data-kind="submissions">Export CSV</button></div>${table(["Submission", "Scheme", "Module", "MLI", "Channel", "Submitted", "Status", ""], rows)}</section>`;
}

function operationMetrics(path) {
  const total = (items, key) => items.reduce((sum, item) => sum + Number(item[key] || 0), 0);
  const metrics = {
    "/admin/disbursement": [
      ["Reported this cycle", money(total(state.disbursements, "amount")), `${state.disbursements.length} lender files`],
      ["Borrowers covered", total(state.disbursements, "borrowerCount").toLocaleString("en-IN"), "Across submitted files"],
      ["Needs attention", String(state.disbursements.filter((item) => item.status === "flagged").length), "Flagged for review"]
    ],
    "/admin/npa-marking": [
      ["Marked accounts", String(state.npaRecords.length), "Recorded in this workspace"],
      ["Outstanding value", money(total(state.npaRecords, "outstanding")), "Across marked accounts"],
      ["Under review", String(state.npaRecords.filter((item) => item.status === "under_review").length), "Awaiting standardization"]
    ],
    "/admin/npa-standardization": [
      ["Needs review", String(state.npaRecords.filter((item) => item.status === "under_review").length), "Awaiting a status decision"],
      ["NPA", String(state.npaRecords.filter((item) => item.status === "npa").length), "Currently marked NPA"],
      ["Standard", String(state.npaRecords.filter((item) => item.status === "standard").length), "Regularized accounts"]
    ],
    "/admin/claims": [
      ["Total claims", String(state.claims.length), "Across participating schemes"],
      ["Under review", String(state.claims.filter((item) => item.status === "under_review").length), "Pending assessment"],
      ["Claim value", money(total(state.claims, "claimAmount")), "Registered claim amount"]
    ],
    "/admin/recovery": [
      ["Transactions", String(state.recoveries.length), "Recovery and refund records"],
      ["Amounts recorded", money(total(state.recoveries, "amount")), "Across all transactions"],
      ["Open", String(state.recoveries.filter((item) => item.status !== "settled").length), "Awaiting settlement"]
    ],
    "/admin/reports": [
      ["Saved schedules", String(state.reportSchedules.length), "Configured in this browser"],
      ["Active schedules", String(state.reportSchedules.filter((item) => item.status === "active").length), "Ready for preview"],
      ["Available reports", String(reportCatalog.length), "Downloadable report types"]
    ],
    "/admin/submissions": [
      ["Total submissions", String(state.submissions.length), "Form and bulk-upload records"],
      ["Awaiting review", String(state.submissions.filter((item) => ["submitted", "pending", "under_review"].includes(item.status)).length), "Require administrator attention"],
      ["Schemes represented", String(new Set(state.submissions.map((item) => item.schemeCode)).size), "With submitted records"]
    ]
  }[path];
  return metrics ? `<div class="stat-grid operation-metrics">${metrics.map(([label, value, detail]) => `<div class="stat"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(detail)}</small></div>`).join("")}</div>` : "";
}

export function renderOperationPage(path) {
  const metrics = operationMetrics(path);
  if (path === "/admin/disbursement") return `${metrics}${disbursements()}`;
  if (path === "/admin/npa-marking") return `${metrics}${npaMarking()}`;
  if (path === "/admin/npa-standardization") return `${metrics}${npaStandardization()}`;
  if (path === "/admin/claims") return `${metrics}${claims()}`;
  if (path === "/admin/recovery") return `${metrics}${recovery()}`;
  if (path === "/admin/reports") return `${metrics}${reports()}`;
  if (path === "/admin/submissions") return `${metrics}${submissions()}`;
  return `<section class="card"><div class="empty">This operation screen is not available.</div></section>`;
}
