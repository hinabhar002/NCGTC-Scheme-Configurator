import { initialMlis, initialOperations, initialSchemes, reportCatalog } from "./seed-data.js";

const stored = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : structuredClone(fallback);
  } catch {
    return structuredClone(fallback);
  }
};

function normalizeSchemes(schemes) {
  const registry = new Map(initialMlis.map((mli) => [mli.id, mli]));
  const normalized = schemes.map((scheme) => ({
    ...scheme,
    fields: Array.isArray(scheme.fields) ? scheme.fields : [],
    masters: Array.isArray(scheme.masters) ? scheme.masters : [],
    sections: Array.isArray(scheme.sections) ? scheme.sections : [],
    inputChannels: Array.isArray(scheme.inputChannels) ? scheme.inputChannels : [],
    mlis: (Array.isArray(scheme.mlis) ? scheme.mlis : []).map((item) => {
      if (typeof item !== "string") return item;
      const mli = registry.get(item);
      return mli ? { id: mli.id, bankName: mli.bankName, bankSector: mli.bankSector, status: mli.status } : { id: item, bankName: item, bankSector: "", status: "active" };
    })
  }));
  if (normalized.some((scheme) => scheme.mlis?.length)) return normalized;
  const assignments = new Map(initialSchemes.filter((scheme) => scheme.mlis.length).map((scheme) => [scheme.code, scheme.mlis]));
  return normalized.map((scheme) => assignments.has(scheme.code) ? { ...scheme, mlis: assignments.get(scheme.code) } : scheme);
}

export const state = {
  schemes: normalizeSchemes((() => {
    const saved = stored("ncgtc-schemes", initialSchemes);
    return Array.isArray(saved) && saved.length ? saved : initialSchemes;
  })()),
  mlis: stored("ncgtc-mlis", initialMlis),
  disbursements: stored("ncgtc-disbursements", initialOperations.disbursements),
  npaRecords: stored("ncgtc-npa-records", initialOperations.npaRecords),
  claims: stored("ncgtc-claims", initialOperations.claims),
  recoveries: stored("ncgtc-recoveries", initialOperations.recoveries),
  submissions: stored("ncgtc-scheme-submissions", []),
  reportSchedules: stored("ncgtc-report-schedules", []),
  tickets: stored("ncgtc-helpdesk-tickets", [
    { id: "HD-2026-0101", subject: "Sandbox API access for CGFEL", category: "API Access", priority: "high", status: "in_progress", schemeCode: "CGFEL", requesterName: "SBI MLI Admin", requesterEmail: "mli.admin@sbi.example", assignee: "Support operator", description: "Please confirm the endpoint configuration for the CGFEL application module.", comments: [], attachments: [], createdAt: "2026-08-12T09:30:00.000Z" },
    { id: "HD-2026-0102", subject: "Review scheme configuration update", category: "Scheme Configuration", priority: "medium", status: "waiting_on_requester", schemeCode: "CGFMU", requesterName: "Canara MLI Admin", requesterEmail: "mli.admin@canara.example", assignee: "Support operator", description: "Requesting a review of the current scheme fields and input channels.", comments: [], attachments: [], createdAt: "2026-08-16T11:20:00.000Z" },
    { id: "HD-2026-0103", subject: "Submission status check", category: "Submission", priority: "low", status: "open", schemeCode: "CGSE", requesterName: "HDFC MLI Admin", requesterEmail: "mli.admin@hdfc.example", assignee: "", description: "A recently uploaded record is marked for review. Please check the validation result.", comments: [], attachments: [], createdAt: "2026-08-23T14:05:00.000Z" }
  ]),
  changes: stored("ncgtc-scheme-changes", []),
  apiContracts: stored("ncgtc-api-collection-contracts", {}),
  apiCredentials: stored("ncgtc-mli-api-credentials", []),
  reportCatalog
};

const storageKeys = {
  schemes: "ncgtc-schemes",
  mlis: "ncgtc-mlis",
  disbursements: "ncgtc-disbursements",
  npaRecords: "ncgtc-npa-records",
  claims: "ncgtc-claims",
  recoveries: "ncgtc-recoveries",
  submissions: "ncgtc-scheme-submissions",
  reportSchedules: "ncgtc-report-schedules",
  tickets: "ncgtc-helpdesk-tickets",
  changes: "ncgtc-scheme-changes",
  apiContracts: "ncgtc-api-collection-contracts",
  apiCredentials: "ncgtc-mli-api-credentials"
};

export function persist(...keys) {
  for (const key of keys) {
    try {
      localStorage.setItem(storageKeys[key], JSON.stringify(state[key]));
    } catch (error) {
      console.error(`Could not save ${key} in this browser`, error);
      toast("This browser could not save the latest change. Check available storage.");
    }
  }
}

export function uid(prefix = "rec") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

export function money(value) {
  const amount = Number(value || 0);
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

export function dateLabel(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? esc(value) : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function appPrefix() {
  const base = document.querySelector("base")?.getAttribute("href") || "/";
  try {
    const path = new URL(base, location.origin).pathname;
    return path === "/" ? "" : path.replace(/\/$/, "");
  } catch {
    return "";
  }
}

export function appHref(path) {
  return `${appPrefix()}${path.startsWith("/") ? path : `/${path}`}` || "/";
}

export function currentPath() {
  const prefix = appPrefix();
  const path = location.pathname.startsWith(prefix) ? location.pathname.slice(prefix.length) : location.pathname;
  return path || "/";
}

export function toast(message) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  window.clearTimeout(toast.timeout);
  toast.timeout = window.setTimeout(() => el.classList.remove("show"), 3200);
}

export function downloadFile(name, contents, type = "text/plain;charset=utf-8") {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function csvDownload(name, rows) {
  const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const csv = rows.map((row) => row.map(quote).join(",")).join("\r\n");
  downloadFile(name, `\uFEFF${csv}`, "text/csv;charset=utf-8");
}

export function statusPill(status) {
  const value = String(status || "unknown");
  const kind = /active|published|approved|verified|received|paid|settled|standard|sent/i.test(value) ? "green"
    : /draft|review|submitted|progress|flagged|paused|waiting/i.test(value) ? "blue"
    : /rejected|inactive|closed|archived|failed/i.test(value) ? "red" : "";
  return `<span class="pill ${kind}">${esc(value.replaceAll("_", " "))}</span>`;
}

export function schemeByCode(code) {
  return state.schemes.find((item) => item.code.toLowerCase() === String(code || "").toLowerCase());
}

export function mliById(id) {
  return state.mlis.find((item) => item.id === id);
}

export function mliForSession() {
  try {
    const session = JSON.parse(localStorage.getItem("ncgtc_mli_session") || "null");
    return session ? { ...session, mli: mliById(session.mliId) } : null;
  } catch {
    return null;
  }
}

export function isStaff() {
  return localStorage.getItem("ncgtc_staff_session") === "true";
}

export function helpdeskSession() {
  try {
    return JSON.parse(localStorage.getItem("ncgtc_it_helpdesk_session") || "null");
  } catch {
    return null;
  }
}

export function renderTopbar({ dark = false, title = "Scheme Directory", helpdesk = false } = {}) {
  if (helpdesk) {
    const session = helpdeskSession();
    return `<header class="topbar" style="background:#13283d;color:#fff;border-color:#263b4e">
      <a class="brand" data-nav href="${appHref("/it-helpdesk")}"><img class="brand-logo" src="${appHref("/ncgtc-logo.webp")}" alt="NCGTC"><span><strong style="color:white">NCGTC IT Helpdesk</strong><small style="color:#c6d4df">Support operations</small></span></a>
      <div class="top-actions"><span>${esc(session?.displayName || "Helpdesk operator")}</span><button class="btn small" data-action="logout-helpdesk">Sign out</button></div>
    </header>`;
  }
  return `<header class="topbar ${dark ? "dark" : ""}">
    <a class="brand" data-nav href="${appHref("/")}"><img class="brand-logo" src="${appHref("/ncgtc-logo.webp")}" alt="NCGTC"><span><strong>NCGTC</strong><small>${esc(title)}</small></span></a>
    <nav class="top-actions"><a data-nav href="${appHref("/")}">Directory</a>
      <div class="login-menu"><button class="btn amber" data-action="toggle-login">Login</button>
      <div class="login-options hidden" id="login-options">
        <a data-nav href="${appHref("/login/mli")}">MLI Login</a>
        <a data-nav href="${appHref("/login/ncgtc-staff")}">NCGTC Staff Login</a>
        <a data-nav href="${appHref("/login/it-helpdesk")}">IT Helpdesk Login</a>
      </div></div>
    </nav>
  </header>`;
}

export function adminNav(path) {
  const items = [
    ["/admin", "Scheme catalogue"], ["/admin/new", "New CG scheme"], ["/admin/el-generator", "NCGTC Scheme Generator"],
    ["/admin/template-library", "Scheme templates & changes"], ["/admin/mli-management", "MLI management"],
    ["/admin/disbursement", "Disbursement"], ["/admin/npa-marking", "NPA marking"], ["/admin/npa-standardization", "NPA standardization"],
    ["/admin/claims", "Claims"], ["/admin/recovery", "Recovery / refund"], ["/admin/reports", "Reports"],
    ["/admin/submissions", "Configured submissions"], ["/admin/api-collection", "API collection"]
  ];
  return `<aside class="sidebar"><div class="sidebar-brand"><a data-nav class="workspace-brand" href="${appHref("/")}"><img src="${appHref("/ncgtc-logo.webp")}" alt="NCGTC"><span><strong>NCGTC Workspace</strong><small>Scheme administration</small></span></a></div>
    <nav>${items.map(([href, label]) => `<a data-nav href="${appHref(href)}" class="${path === href || (href === "/admin/new" && path.includes("/edit")) ? "active" : ""}">${esc(label)}</a>`).join("")}</nav>
    <div class="sidebar-bottom"><strong>Admin User</strong><div class="hint">System Administrator</div><button class="btn small" data-action="logout-staff" style="margin-top:10px">Sign out</button></div>
  </aside>`;
}

export function footer() {
  return `<footer class="footer">© ${new Date().getFullYear()} National Credit Guarantee Trustee Company Ltd. All rights reserved.</footer>`;
}
