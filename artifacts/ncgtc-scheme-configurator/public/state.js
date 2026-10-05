import { initialMlis, initialOperations, initialSchemes, reportCatalog } from "./seed-data.js";

export const ncgtcLogoUrl = new URL("./ncgtc-logo.webp", import.meta.url).href;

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
    return `<header class="topbar helpdesk-topbar" style="background:#13283d;color:#fff;border-color:#263b4e">
      <a class="brand" data-nav href="${appHref("/it-helpdesk")}"><img class="brand-logo" src="${ncgtcLogoUrl}" alt="NCGTC"><span><strong style="color:white">NCGTC IT Helpdesk</strong><small style="color:#c6d4df">Support operations</small></span></a>
      <div class="top-actions"><span>${esc(session?.displayName || "Helpdesk operator")}</span><button class="btn small" data-action="logout-helpdesk">Sign out</button></div>
      <details class="helpdesk-mobile-menu"><summary aria-label="Open helpdesk navigation">Menu</summary><nav aria-label="Helpdesk navigation">
        <a data-nav href="${appHref("/it-helpdesk")}">Ticket workspace</a>
        <a data-nav href="${appHref("/it-helpdesk?view=mine")}">My assigned tickets</a>
        <a data-nav href="${appHref("/")}">Return to directory</a>
      </nav></details>
    </header>`;
  }
  return `<header class="topbar ${dark ? "dark" : ""}">
    <a class="brand" data-nav href="${appHref("/")}"><img class="brand-logo" src="${ncgtcLogoUrl}" alt="NCGTC"><span><strong>NCGTC</strong><small>${esc(title)}</small></span></a>
    <nav class="top-actions"><a data-nav href="${appHref("/")}">Directory</a>
      <div class="login-menu"><button class="btn amber" data-action="toggle-login"><svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M12 3h6a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3h-6"/></svg>Login<svg class="nav-icon chevron-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      <div class="login-options hidden" id="login-options">
        <a data-nav href="${appHref("/login/mli")}">MLI Login</a>
        <a data-nav href="${appHref("/login/ncgtc-staff")}">NCGTC Staff Login</a>
        <a data-nav href="${appHref("/login/it-helpdesk")}">IT Helpdesk Login</a>
      </div></div>
    </nav>
  </header>`;
}

export function adminNav(path) {
  return `<aside class="sidebar"><div class="sidebar-brand"><a data-nav class="workspace-brand" href="${appHref("/")}"><img src="${ncgtcLogoUrl}" alt="NCGTC"><span><strong>NCGTC Workspace</strong><small>Scheme administration</small></span></a></div>
    <nav aria-label="Workspace navigation">${adminNavLinks(path)}</nav>
    <div class="sidebar-bottom"><strong>Admin User</strong><div class="hint">System Administrator</div><button class="btn small" data-action="logout-staff" style="margin-top:10px">Sign out</button></div>
  </aside>`;
}

const adminItems = [
  ["/admin", "Scheme catalogue", "grid"],
  ["/admin/new", "New CG scheme", "plus"],
  ["/admin/el-generator", "NCGTC Scheme Generator", "file"],
  ["/admin/template-library", "Scheme templates & changes", "layers"],
  ["/admin/mli-management", "MLI management", "building"],
  ["/admin/disbursement", "Disbursement", "wallet"],
  ["/admin/npa-marking", "NPA marking", "flag"],
  ["/admin/npa-standardization", "NPA standardization", "check"],
  ["/admin/claims", "Claims", "clipboard"],
  ["/admin/recovery", "Recovery / refund", "refresh"],
  ["/admin/reports", "Reports", "chart"],
  ["/admin/submissions", "Configured submissions", "inbox"],
  ["/admin/api-collection", "API collection", "brackets"]
];

const navIcons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 17l9 5 9-5"/>',
  building: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 21V9h6v12M7 7h.01M12 7h.01M17 7h.01M7 12h.01M17 12h.01"/>',
  wallet: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 8h18M16 14h.01"/><path d="M6 5V3h12v2"/>',
  flag: '<path d="M4 22V4"/><path d="M4 4c6-4 10 4 16 0v12c-6 4-10-4-16 0"/>',
  check: '<path d="m5 12 4 4L19 6"/><circle cx="12" cy="12" r="9"/>',
  clipboard: '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4.5V3h6v1.5M8 10h8M8 14h8M8 18h5"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/>',
  chart: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-5 5"/>',
  inbox: '<path d="M4 4h16l2 11h-6l-2 3h-4l-2-3H2L4 4Z"/><path d="M8 9h8"/>',
  brackets: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>'
};

export function adminNavLinks(path) {
  return adminItems.map(([href, label, icon]) => {
    const active = path === href || (href === "/admin/new" && path.includes("/edit"));
    return `<a data-nav href="${appHref(href)}" class="${active ? "active" : ""}"><svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${navIcons[icon]}</svg><span>${esc(label)}</span></a>`;
  }).join("");
}

export function footer() {
  return `<footer class="footer">© ${new Date().getFullYear()} National Credit Guarantee Trustee Company Ltd. All rights reserved.</footer>`;
}
