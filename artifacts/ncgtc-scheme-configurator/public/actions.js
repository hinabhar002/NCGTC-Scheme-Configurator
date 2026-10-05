import { reportCatalog, templates } from "./seed-data.js";
import {
  appHref, csvDownload, dateLabel, downloadFile, esc, helpdeskSession, mliById, money,
  persist, schemeByCode, state, today, toast, uid
} from "./state.js";

const API_EXAMPLES = [
  { id: "create-application", method: "POST", path: "/v1/schemes/{schemeCode}/applications", body: { applicationId: "APP-2026-001", borrowerName: "Asha Mehta", loanAmount: 250000 } },
  { id: "application-status", method: "GET", path: "/v1/schemes/{schemeCode}/applications/{applicationId}", body: { applicationId: "APP-2026-001" } },
  { id: "submit-application", method: "POST", path: "/v1/schemes/{schemeCode}/applications/{applicationId}/submit", body: { applicationId: "APP-2026-001" } },
  { id: "create-disbursement", method: "POST", path: "/v1/schemes/{schemeCode}/disbursements", body: { disbursementId: "DIS-2026-001", guaranteeReference: "SANDBOX-CGFEL-001", amount: 250000, disbursedOn: today() } },
  { id: "disbursement-status", method: "GET", path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}", body: { disbursementId: "DIS-2026-001" } },
  { id: "confirm-disbursement", method: "POST", path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}/confirm", body: { confirmedBy: "local-demo-user" } }
];

function values(form) {
  const output = {};
  for (const [key, value] of new FormData(form).entries()) {
    if (key === "flow" || key === "channels") {
      (output[key] ||= []).push(value);
    } else if (output[key] !== undefined) {
      output[key] = [].concat(output[key], value);
    } else {
      output[key] = value;
    }
  }
  return output;
}

function jsonArray(raw, label) {
  if (!String(raw || "").trim()) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error(`${label} must be a JSON array.`);
  return parsed;
}

function slugify(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function csvRowsFor(kind) {
  if (kind === "disbursements") return [["id", "schemeCode", "mliName", "borrowerCount", "amount", "disbursedOn", "status"], ...state.disbursements.map((x) => [x.id, x.schemeCode, x.mliName, x.borrowerCount, x.amount, x.disbursedOn, x.status])];
  if (kind === "submissions") return [["id", "schemeCode", "moduleId", "mliId", "channelType", "status", "submittedAt", "values"], ...state.submissions.map((x) => [x.id, x.schemeCode, x.moduleId, x.mliId, x.channelType, x.status, x.submittedAt, JSON.stringify(x.values)])];
  if (kind === "claims") return [["id", "claimNumber", "schemeCode", "mliName", "claimAmount", "submittedOn", "status"], ...state.claims.map((x) => [x.id, x.claimNumber, x.schemeCode, x.mliName, x.claimAmount, x.submittedOn, x.status])];
  if (kind === "npaRecords") return [["id", "schemeCode", "borrowerName", "mliName", "markedOn", "outstanding", "status", "reason"], ...state.npaRecords.map((x) => [x.id, x.schemeCode, x.borrowerName, x.mliName, x.markedOn, x.outstanding, x.status, x.reason])];
  return [["id", "referenceNumber", "schemeCode", "mliName", "type", "amount", "receivedOn", "status"], ...state.recoveries.map((x) => [x.id, x.referenceNumber, x.schemeCode, x.mliName, x.type, x.amount, x.receivedOn, x.status])];
}

function reportRows(reportKey, schemeCode, fromDate, toDate) {
  const title = reportCatalog.find((item) => item.key === reportKey)?.name || "Report";
  const dateField = (record) => record.submittedOn || record.disbursedOn || record.receivedOn || record.markedOn || record.submittedAt || "";
  let source;
  if (reportKey.includes("claim")) source = state.claims;
  else if (reportKey.includes("recovery") || reportKey.includes("refund")) source = state.recoveries;
  else if (reportKey.includes("disbursement")) source = state.disbursements;
  else if (reportKey.includes("npa") || reportKey.includes("outstanding")) source = state.npaRecords;
  else source = state.submissions;
  const selected = source.filter((record) => (!schemeCode || record.schemeCode === schemeCode)
    && (!fromDate || dateField(record).slice(0, 10) >= fromDate)
    && (!toDate || dateField(record).slice(0, 10) <= toDate));
  const dataRows = selected.map((record) => Object.values(record).map((item) => typeof item === "object" ? JSON.stringify(item) : item));
  const keys = selected[0] ? Object.keys(selected[0]) : ["id", "schemeCode", "status", "date"];
  return { title, rows: [[...keys], ...dataRows] };
}

async function fileAsData(file) {
  if (file.size > 1024 * 1024) throw new Error(`${file.name} is larger than the 1 MB local attachment limit.`);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type || "application/octet-stream", dataUrl: String(reader.result) });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((item) => item.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some((item) => item.trim())) rows.push(row);
  return rows;
}

function assignedScheme(scheme, mliId, assigned) {
  const registry = mliById(mliId);
  if (!scheme || !registry) return;
  const current = scheme.mlis || [];
  scheme.mlis = assigned
    ? (current.some((item) => item.id === registry.id) ? current : [...current, { id: registry.id, bankName: registry.bankName, bankSector: registry.bankSector, status: registry.status }])
    : current.filter((item) => item.id !== registry.id);
  persist("schemes");
}

export function handleInput(input) {
  if (input.id !== "scheme-search") return;
  const query = input.value.trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll(".scheme-card[data-search]").forEach((card) => {
    const show = card.dataset.search.includes(query);
    card.classList.toggle("hidden", !show);
    if (show) visible += 1;
  });
  let empty = document.querySelector("#scheme-search-empty");
  if (visible === 0 && !empty) {
    empty = document.createElement("div");
    empty.id = "scheme-search-empty";
    empty.className = "empty";
    empty.textContent = "No schemes match your search.";
    document.querySelector("#scheme-results")?.after(empty);
  } else if (visible > 0) {
    empty?.remove();
  }
}

export function handleChange(target, { render }) {
  if (target.matches('select[name="schemeCode"]') && target.form?.dataset.form === "api-test") {
    const example = API_EXAMPLES.find((item) => item.id === target.form.querySelector('[name="endpointId"]')?.value) || API_EXAMPLES[0];
    target.form.querySelector('[name="path"]').value = example.path.replace("{schemeCode}", target.value);
    return;
  }
  if (target.matches('[data-change="scheme-access"]')) {
    const scheme = state.schemes.find((item) => item.id === target.dataset.scheme);
    assignedScheme(scheme, target.dataset.mli, target.checked);
    toast("Scheme access updated.");
    return;
  }
  if (target.matches("#mli-user-select")) {
    window.__selectedMli = target.value;
    render();
    return;
  }
  if (target.matches('[data-change="disbursement-status"]')) {
    state.disbursements = state.disbursements.map((item) => item.id === target.dataset.id ? { ...item, status: target.value } : item);
    persist("disbursements"); toast("Disbursement status updated."); return;
  }
  if (target.matches('[data-change="npa-status"]')) {
    state.npaRecords = state.npaRecords.map((item) => item.id === target.dataset.id ? { ...item, status: target.value } : item);
    persist("npaRecords"); toast("NPA status updated."); return;
  }
  if (target.matches('[data-change="claim-status"]')) {
    state.claims = state.claims.map((item) => item.id === target.dataset.id ? { ...item, status: target.value } : item);
    persist("claims"); toast("Claim status updated."); return;
  }
  if (target.matches('[data-change="recovery-status"]')) {
    state.recoveries = state.recoveries.map((item) => item.id === target.dataset.id ? { ...item, status: target.value } : item);
    persist("recoveries"); toast("Recovery status updated."); return;
  }
  if (target.matches('[data-change="ticket-status"]')) {
    state.tickets = state.tickets.map((item) => item.id === target.dataset.id ? { ...item, status: target.value, updatedAt: new Date().toISOString() } : item);
    persist("tickets"); render(); toast("Ticket status updated."); return;
  }
  if (target.matches('[data-change="api-endpoint"]') || target.matches('select[name="endpointId"]')) {
    const example = API_EXAMPLES.find((item) => item.id === target.value);
    const form = target.closest("form");
    if (!example || !form) return;
    const code = form.querySelector('[name="schemeCode"]')?.value || "CGFEL";
    form.querySelector('[name="method"]').value = example.method;
    form.querySelector('[name="path"]').value = example.path.replace("{schemeCode}", code);
    form.querySelector('[name="body"]').value = JSON.stringify(example.body, null, 2);
  }
}

export async function handleClick(target, { render, navigate }) {
  const action = target.dataset.action;
  if (!action) return;
  if (action === "toggle-login") {
    document.querySelector("#login-options")?.classList.toggle("hidden");
  } else if (action === "select-mli") {
    window.__selectedMli = target.dataset.id;
    render();
  } else if (action === "group-filter") {
    window.__homeGroup = target.dataset.value;
    render();
  } else if (action === "logout-staff") {
    localStorage.removeItem("ncgtc_staff_session");
    navigate("/login/ncgtc-staff");
  } else if (action === "logout-mli") {
    localStorage.removeItem("ncgtc_mli_session");
    navigate("/login/mli");
  } else if (action === "logout-helpdesk") {
    localStorage.removeItem("ncgtc_it_helpdesk_session");
    navigate("/login/it-helpdesk");
  } else if (action === "toggle-scheme-status") {
    const scheme = state.schemes.find((item) => item.code === target.dataset.code);
    if (!scheme) return;
    scheme.status = scheme.status === "published" ? "draft" : "published";
    scheme.lastUpdated = new Date().toISOString();
    persist("schemes"); render(); toast(`Scheme ${scheme.status}.`);
  } else if (action === "delete-scheme") {
    const scheme = state.schemes.find((item) => item.code === target.dataset.code);
    if (!scheme || !window.confirm(`Delete ${scheme.code} from this browser? This also removes its scheme access assignments.`)) return;
    state.schemes = state.schemes.filter((item) => item.id !== scheme.id);
    persist("schemes"); navigate("/admin"); toast("Scheme deleted.");
  } else if (action === "use-template") {
    const template = templates.find((item) => item.code === target.dataset.code);
    if (!template) return;
    const existing = state.schemes.find((item) => item.code.toLowerCase() === template.code.toLowerCase());
    if (existing) {
      navigate(`/admin/schemes/${encodeURIComponent(existing.code)}/edit`);
      toast(`${template.code} already exists. Opened its editor.`);
      return;
    }
    window.__templateDraft = template;
    navigate("/admin/new");
  } else if (action === "toggle-mli-status") {
    state.mlis = state.mlis.map((item) => item.id === target.dataset.id ? { ...item, status: item.status === "active" ? "inactive" : "active" } : item);
    persist("mlis"); render(); toast("MLI status updated.");
  } else if (action === "toggle-mli-user") {
    state.mlis = state.mlis.map((mli) => mli.id !== target.dataset.mli ? mli : { ...mli, users: mli.users.map((user) => user.id === target.dataset.id ? { ...user, status: user.status === "active" ? "inactive" : "active" } : user) });
    persist("mlis"); render(); toast("User status updated.");
  } else if (action === "remove-mli-user") {
    if (!window.confirm("Remove this MLI portal user?")) return;
    state.mlis = state.mlis.map((mli) => mli.id !== target.dataset.mli ? mli : { ...mli, users: mli.users.filter((user) => user.id !== target.dataset.id) });
    persist("mlis"); render(); toast("MLI user removed.");
  } else if (action === "toggle-schedule") {
    state.reportSchedules = state.reportSchedules.map((item) => item.id === target.dataset.id ? { ...item, status: item.status === "active" ? "paused" : "active", updatedAt: new Date().toISOString() } : item);
    persist("reportSchedules"); render(); toast("Report schedule updated.");
  } else if (action === "delete-schedule") {
    if (!window.confirm("Delete this local report schedule?")) return;
    state.reportSchedules = state.reportSchedules.filter((item) => item.id !== target.dataset.id);
    persist("reportSchedules"); render(); toast("Report schedule deleted.");
  } else if (action === "preview-schedule") {
    const schedule = state.reportSchedules.find((item) => item.id === target.dataset.id);
    if (!schedule) return;
    const report = reportRows(schedule.reportKey, schedule.schemeCode, "", "");
    csvDownload(`${schedule.reportKey}-preview.csv`, report.rows);
    state.reportSchedules = state.reportSchedules.map((item) => item.id === schedule.id ? { ...item, lastRunAt: new Date().toISOString(), lastRunStatus: "previewed" } : item);
    persist("reportSchedules"); render(); toast("Report preview downloaded. No email was sent.");
  } else if (action === "export-records") {
    const rows = csvRowsFor(target.dataset.kind);
    csvDownload(`${target.dataset.kind}-${today()}.csv`, rows);
  } else if (action === "view-submission") {
    const item = state.submissions.find((record) => record.id === target.dataset.id);
    if (item) window.alert(JSON.stringify(item, null, 2));
  } else if (action === "issue-credential") {
    // The app issues only an inert local reference; no usable token is generated or retained.
  } else if (action === "revoke-credential") {
    state.apiCredentials = state.apiCredentials.map((item) => item.mliId === target.dataset.mli ? { ...item, status: "revoked", revokedAt: new Date().toISOString() } : item);
    persist("apiCredentials"); render(); toast("Local test credential revoked.");
  } else if (action === "copy-curl") {
    const form = document.querySelector('[data-form="api-test"]');
    if (!form) return;
    const data = values(form);
    const config = state.apiContracts[data.schemeCode] || {};
    const url = config.environment === "uat"
      ? `${config.baseUrl || ""}${data.path}`
      : `${location.origin}/api/sandbox${data.path}`;
    const command = `curl -X ${data.method} '${url}' -H 'Content-Type: application/json'${data.method === "GET" ? "" : ` -d '${String(data.body || "").replace(/'/g, "'\\''")}'`}`;
    try { await navigator.clipboard.writeText(command); toast("cURL copied to clipboard."); }
    catch { window.prompt("Copy this cURL command:", command); }
  } else if (action === "new-ticket") {
    document.querySelector("#ticket-create")?.classList.remove("hidden");
  } else if (action === "cancel-ticket") {
    document.querySelector("#ticket-create")?.classList.add("hidden");
  } else if (action === "download-csv-template") {
    const scheme = state.schemes.find((item) => item.code === target.dataset.code);
    const fields = scheme?.fields?.length ? scheme.fields.map((item) => item.key) : ["applicationId", "borrowerName", "loanAmount", "loanPurpose"];
    csvDownload(`${target.dataset.code}-bulk-template.csv`, [fields, fields.map(() => "")]);
  }
}

export async function handleSubmit(form, { render, navigate }) {
  const kind = form.dataset.form;
  const data = values(form);
  try {
    if (kind === "login-staff") {
      localStorage.setItem("ncgtc_staff_session", "true");
      localStorage.setItem("ncgtc_staff_display_name", data.displayName.trim() || "Admin User");
      navigate("/admin"); toast("Local staff session started."); return;
    }
    if (kind === "login-mli") {
      const mli = data.mliId
        ? mliById(data.mliId)
        : state.mlis.find((item) => item.mliCode.toLowerCase() === String(data.userName || "").trim().toLowerCase());
      if (!mli || mli.status !== "active") throw new Error("Select an active member institution.");
      localStorage.setItem("ncgtc_mli_session", JSON.stringify({ mliId: mli.id, role: data.role, userName: data.userName }));
      navigate("/mli-portal"); toast(`Signed in to ${mli.bankName} local portal.`); return;
    }
    if (kind === "login-helpdesk") {
      localStorage.setItem("ncgtc_it_helpdesk_session", JSON.stringify({ displayName: data.displayName.trim(), email: data.email.trim() }));
      navigate("/it-helpdesk"); toast("Helpdesk session started."); return;
    }
    if (kind === "scheme-save") {
      const code = data.code.trim().toUpperCase();
      if (!/^[A-Z0-9-]{2,24}$/.test(code)) throw new Error("Scheme code must use 2–24 letters, numbers or hyphens.");
      const collision = state.schemes.find((item) => item.code.toLowerCase() === code.toLowerCase() && item.id !== data.id);
      if (collision) throw new Error(`Scheme code ${code} is already in use.`);
      const now = new Date().toISOString();
      const old = state.schemes.find((item) => item.id === data.id);
      const scheme = {
        ...(old || {}), id: old?.id || uid("scheme"), code, slug: slugify(code), name: data.name.trim(),
        shortDescription: data.shortDescription.trim(), objective: data.objective.trim(),
        productGroup: data.productGroup, status: data.status, effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo || "", displayOrder: old?.displayOrder || state.schemes.length + 1,
        lastUpdated: now, documents: old?.documents || [], mlis: old?.mlis || [],
        fields: jsonArray(data.fieldsJson, "Application fields"),
        masters: jsonArray(data.mastersJson, "Code masters"),
        inputChannels: jsonArray(data.channelsJson, "Input channels"),
        sections: jsonArray(data.sectionsJson, "Public sections")
      };
      state.schemes = old ? state.schemes.map((item) => item.id === old.id ? scheme : item) : [scheme, ...state.schemes];
      persist("schemes");
      window.__templateDraft = null;
      navigate(`/admin/schemes/${encodeURIComponent(code)}/edit`);
      toast(old ? "Scheme changes saved." : "Scheme created.");
      return;
    }
    if (kind === "el-generator") {
      const code = data.code.trim().toUpperCase();
      if (state.schemes.some((item) => item.code.toLowerCase() === code.toLowerCase())) throw new Error(`Scheme code ${code} already exists.`);
      const fieldGroups = {
        "Borrower details": [
          ["borrowerName", "Borrower name", "Text"], ["dateOfBirth", "Date of birth", "Date"], ["gender", "Gender", "List"], ["state", "State", "List"], ["district", "District", "List"], ["category", "Social category", "List"]
        ],
        "Loan details": [["loanAccountNumber", "Loan account number", "Alphanumeric"], ["sanctionAmount", "Sanction amount", "Currency"], ["loanPurpose", "Loan purpose", "Long Text"]],
        "Course details": [["courseName", "Course name", "List"], ["courseType", "Course type", "List"], ["institutionName", "Institution name", "Text"]],
        "Co-borrower details": [["coBorrowerName", "Co-borrower name", "Text"], ["relationship", "Relationship to borrower", "List"]],
        "Disbursement": [["disbursedAmount", "Disbursed amount", "Currency"], ["disbursementDate", "Disbursement date", "Date"]],
        "NPA and closure": [["npaDate", "NPA date", "Date"], ["closureStatus", "Closure status", "List"]]
      };
      const selectedFlows = data.flow || [];
      const fields = selectedFlows.flatMap((flow) => (fieldGroups[flow] || []).map(([key, label, type], index) => ({
        id: uid("field"), key, label, type, requirement: index < 2 ? "Mandatory" : "Optional", description: "",
        validation: "", flow, ...(type === "List" ? { masterKey: slugify(label) } : {})
      })));
      const channels = (data.channels || []).map((type) => ({
        id: uid("channel"), type, label: type === "form" ? "Form-based entry" : "Bulk Excel upload", enabled: true,
        workflows: selectedFlows.join(", "), validationMode: "strict", notes: type === "form" ? "Capture a single record through a guided form." : "Upload records using the CSV scheme template."
      }));
      const masterCatalog = {
        gender: ["Female", "Male", "Other"],
        state: ["Andhra Pradesh", "Delhi", "Karnataka", "Maharashtra", "Tamil Nadu", "Uttar Pradesh"],
        district: ["Bengaluru Urban", "Chennai", "Mumbai Suburban", "New Delhi"],
        "social-category": ["General", "OBC", "SC", "ST"],
        "course-name": ["Engineering", "Management", "Medicine", "Other"],
        "course-type": ["Diploma", "Graduate", "Postgraduate", "Professional"],
        "relationship-to-borrower": ["Father", "Mother", "Spouse", "Other"],
        "closure-status": ["Active", "Closed", "Written off"]
      };
      const masterLabels = {
        gender: "Gender", state: "State", district: "District", "social-category": "Social category",
        "course-name": "Course name", "course-type": "Course type",
        "relationship-to-borrower": "Relationship to borrower", "closure-status": "Closure status"
      };
      const requiredMasterKeys = [...new Set(fields.map((item) => item.masterKey).filter(Boolean))];
      const masters = requiredMasterKeys.map((key) => ({
        id: uid("master"), key, label: masterLabels[key] || key, description: "Local starter values; update this list for the scheme.",
        source: "Local demo values", versionDate: today(),
        values: (masterCatalog[key] || []).map((label, index) => ({ code: String(index + 1).padStart(2, "0"), label, active: true }))
      }));
      const scheme = {
        id: uid("scheme"), code, slug: slugify(code), name: data.name.trim(), shortDescription: data.shortDescription.trim(),
        objective: data.shortDescription.trim(), productGroup: data.productGroup, status: "draft", effectiveFrom: data.effectiveFrom,
        effectiveTo: "", displayOrder: state.schemes.length + 1, lastUpdated: new Date().toISOString(),
        sections: [], documents: [], mlis: [], fields, masters, inputChannels: channels
      };
      state.schemes = [scheme, ...state.schemes];
      persist("schemes"); navigate(`/admin/schemes/${encodeURIComponent(code)}/edit`);
      toast(`Generated ${fields.length} fields across ${selectedFlows.length} flows.`);
      return;
    }
    if (kind === "scheme-change") {
      state.changes.unshift({ id: uid("change"), ...data, at: new Date().toISOString() });
      persist("changes"); render(); toast("Scheme change added to the local register."); return;
    }
    if (kind === "mli-create") {
      const used = new Set(state.mlis.map((item) => Number(item.mliCode)));
      let code = 1000;
      while (used.has(code) && code <= 9999) code += 1;
      if (code > 9999) throw new Error("No four-digit MLI IDs are available.");
      const mli = { id: `mli-${code}`, mliCode: String(code), bankName: data.bankName.trim(), bankSector: data.bankSector, status: "active", users: [] };
      state.mlis.push(mli); persist("mlis"); render(); toast(`Registered ${mli.bankName} as MLI ${mli.mliCode}.`); return;
    }
    if (kind === "mli-user") {
      const mli = mliById(data.mliId);
      if (!mli) throw new Error("Select a registered MLI.");
      const user = { id: uid("mli-user"), name: data.name.trim(), email: data.email.trim(), role: data.role, status: "active", createdAt: new Date().toISOString() };
      if (user.role === "Admin") {
        mli.users = mli.users.map((item) => item.role === "Admin" && item.status === "active" ? { ...item, status: "inactive" } : item);
      }
      mli.users.push(user); persist("mlis"); render(); toast(user.role === "Admin" ? "New administrator added; previous active admin users were deactivated." : "MLI user added."); return;
    }
    if (kind === "disbursement") {
      state.disbursements.unshift({ id: uid("dis"), ...data, borrowerCount: Number(data.borrowerCount), amount: Number(data.amount) });
      persist("disbursements"); render(); toast("Disbursement record added."); return;
    }
    if (kind === "npa-record") {
      state.npaRecords.unshift({ id: uid("npa"), ...data, outstanding: Number(data.outstanding), status: "npa" });
      persist("npaRecords"); render(); toast("NPA record created."); return;
    }
    if (kind === "claim") {
      state.claims.unshift({ id: uid("claim"), ...data, claimAmount: Number(data.claimAmount) });
      persist("claims"); render(); toast("Claim added."); return;
    }
    if (kind === "recovery") {
      state.recoveries.unshift({ id: uid("recovery"), ...data, amount: Number(data.amount) });
      persist("recoveries"); render(); toast("Recovery / refund record added."); return;
    }
    if (kind === "report-download") {
      const result = reportRows(data.reportKey, data.schemeCode, data.fromDate, data.toDate);
      csvDownload(`${data.reportKey}-${today()}.csv`, result.rows);
      toast(`${result.title} downloaded as CSV.`);
      return;
    }
    if (kind === "report-schedule") {
      const emails = data.recipientEmails.split(",").map((item) => item.trim()).filter(Boolean);
      if (!emails.length || emails.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new Error("Enter one or more valid email addresses, separated by commas.");
      const report = reportCatalog.find((item) => item.key === data.reportKey);
      const next = { id: uid("schedule"), ...data, recipientEmails: emails, reportName: report?.name || data.reportKey, status: "active", timezone: "Asia/Kolkata", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), nextRunAt: "", source: "browser", lastRunAt: null, lastRunStatus: null };
      state.reportSchedules.unshift(next); persist("reportSchedules"); render(); toast("Schedule saved locally. This browser will not send email."); return;
    }
    if (kind === "api-config") {
      const contract = state.apiContracts[data.schemeCode] || {};
      state.apiContracts[data.schemeCode] = { ...contract, environment: data.environment, baseUrl: data.baseUrl.trim().replace(/\/+$/, ""), apiVersion: data.apiVersion.trim() || "v1", updatedAt: new Date().toISOString() };
      persist("apiContracts"); render(); toast("API configuration saved for this scheme."); return;
    }
    if (kind === "issue-credential") {
      const current = state.apiCredentials.find((item) => item.mliId === data.mliId && item.status !== "revoked");
      if (current) throw new Error("This MLI already has an active local test credential.");
      const record = { mliId: data.mliId, keyId: `LOCAL-${Math.floor(100000 + Math.random() * 900000)}`, issuedAt: new Date().toISOString(), status: "active" };
      state.apiCredentials = [...state.apiCredentials.filter((item) => item.mliId !== data.mliId), record];
      persist("apiCredentials"); render(); toast("Local test credential reference issued. It is not a production secret."); return;
    }
    if (kind === "api-test") {
      await sendApiRequest(form, data);
      return;
    }
    if (kind === "portal-submission") {
      const scheme = schemeByCode(data.schemeCode);
      const session = JSON.parse(localStorage.getItem("ncgtc_mli_session") || "null");
      const fields = {};
      for (const [key, value] of Object.entries(data)) {
        if (key.startsWith("field_")) fields[key.slice(6)] = value instanceof File ? value.name : value;
      }
      const validationMessages = [];
      if (!fields.applicationId && !fields.borrowerName && !fields.loanAccountNumber) validationMessages.push("Add an application or borrower identifier.");
      const submission = {
        id: uid("submission"), schemeCode: data.schemeCode, moduleId: data.moduleId, mliId: data.mliId,
        mliCode: mliById(data.mliId)?.mliCode, channelType: "form", sourceName: "", values: fields,
        validationMessages, status: validationMessages.length ? "needs_review" : "submitted", submittedAt: new Date().toISOString()
      };
      if (!scheme || !session) throw new Error("Your local MLI session or selected scheme is no longer available.");
      state.submissions.unshift(submission); persist("submissions"); render(); toast("Submission saved in this browser."); return;
    }
    if (kind === "bulk-submission") {
      const file = data.file;
      if (!file) throw new Error("Choose a CSV or XLSX file.");
      if (file.size > 5 * 1024 * 1024) throw new Error("CSV file must be under 5 MB.");
      const scheme = schemeByCode(data.schemeCode);
      const session = JSON.parse(localStorage.getItem("ncgtc_mli_session") || "null");
      if (!scheme || !session) throw new Error("Your local MLI session or selected scheme is no longer available.");
      let rows;
      if (file.name.toLowerCase().endsWith(".csv")) {
        rows = parseCsv(await file.text());
      } else if (file.name.toLowerCase().endsWith(".xlsx")) {
        const response = await fetch("/api/xlsx/parse", { method: "POST", headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }, body: file });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Could not read the XLSX workbook.");
        rows = result.rows;
      } else {
        throw new Error("Legacy .xls workbooks are not supported. Save the file as .xlsx or CSV and try again.");
      }
      if (rows.length < 2) throw new Error("CSV must include a header row and at least one record.");
      const headers = rows[0].map((item) => item.trim());
      const required = (scheme.fields || []).filter((item) => item.requirement === "Mandatory").map((item) => item.key);
      const imported = rows.slice(1).map((row, index) => {
        const record = Object.fromEntries(headers.map((header, column) => [header, row[column] || ""]));
        const errors = required.filter((key) => !String(record[key] || "").trim()).map((key) => `Missing required field: ${key}`);
        return { id: uid("submission"), schemeCode: scheme.code, moduleId: "bulk-upload", mliId: session.mliId, mliCode: mliById(session.mliId)?.mliCode, channelType: "bulkExcel", sourceName: file.name, rowNumber: index + 2, values: record, validationMessages: errors, status: errors.length ? "needs_review" : "submitted", submittedAt: new Date().toISOString() };
      });
      state.submissions = [...imported, ...state.submissions]; persist("submissions"); render();
      toast(`Imported ${imported.length} CSV rows. ${imported.filter((item) => item.status === "needs_review").length} need review.`);
      return;
    }
    if (kind === "ticket-create") {
      const files = [...(form.querySelector('[name="attachments"]')?.files || [])];
      if (files.reduce((total, file) => total + file.size, 0) > 4 * 1024 * 1024) throw new Error("Combined attachment size must be under 4 MB.");
      const attachments = await Promise.all(files.map(fileAsData));
      const ticket = {
        id: `HD-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        subject: data.subject.trim(), category: data.category, priority: data.priority, status: "open",
        schemeCode: data.schemeCode.trim(), requesterName: data.requesterName.trim(), requesterEmail: data.requesterEmail.trim(),
        assignee: data.assignee.trim(), description: data.description.trim(), attachments,
        comments: [{ id: uid("comment"), author: helpdeskSession()?.displayName || "Operator", body: data.description.trim(), createdAt: new Date().toISOString() }],
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      };
      state.tickets.unshift(ticket); persist("tickets"); navigate(`/it-helpdesk?ticket=${encodeURIComponent(ticket.id)}`); toast("Helpdesk ticket created."); return;
    }
    if (kind === "ticket-comment") {
      state.tickets = state.tickets.map((ticket) => ticket.id !== data.ticketId ? ticket : {
        ...ticket, updatedAt: new Date().toISOString(),
        comments: [...(ticket.comments || []), { id: uid("comment"), author: helpdeskSession()?.displayName || "Operator", body: data.comment.trim(), createdAt: new Date().toISOString() }]
      });
      persist("tickets"); render(); toast("Comment added to ticket."); return;
    }
  } catch (error) {
    toast(error instanceof Error ? error.message : "The change could not be saved.");
    return;
  }
}

async function sendApiRequest(form, data) {
  const button = form.querySelector('[type="submit"]');
  const output = document.querySelector("#api-output");
  const config = state.apiContracts[data.schemeCode] || {};
  const environment = config.environment || "sandbox";
  const path = data.path.replace("{schemeCode}", encodeURIComponent(data.schemeCode));
  let url;
  if (environment === "uat") {
    if (!config.baseUrl) throw new Error("Save a UAT base URL before sending the request.");
    url = `${config.baseUrl}${path}`;
  } else {
    url = `/api/sandbox${path}`;
  }
  let body;
  if (data.method !== "GET") {
    try { body = JSON.parse(data.body || "{}"); }
    catch { throw new Error("Request body must be valid JSON."); }
  }
  button.disabled = true;
  if (output) output.textContent = `Sending ${data.method} ${url} ...`;
  const started = performance.now();
  try {
    const response = await fetch(url, { method: data.method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await response.text();
    let formatted = raw;
    try { formatted = JSON.stringify(JSON.parse(raw), null, 2); } catch { /* show text response */ }
    if (output) output.textContent = `HTTP ${response.status} · ${Math.round(performance.now() - started)} ms\n\n${formatted}`;
  } catch (error) {
    if (output) output.textContent = `Request failed\n\n${error instanceof Error ? error.message : String(error)}`;
  } finally {
    button.disabled = false;
  }
}
