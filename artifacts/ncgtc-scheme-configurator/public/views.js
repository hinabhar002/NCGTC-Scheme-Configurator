import { initialMlis, reportCatalog, templates } from "./seed-data.js";
import {
  adminNav, appHref, currentPath, dateLabel, esc, footer, helpdeskSession, isStaff,
  mliById, mliForSession, money, schemeByCode, state, statusPill, today, renderTopbar
} from "./state.js";
import { renderOperationPage } from "./views-operations.js";
import { renderApiCollection } from "./views-api.js";
import { renderHelpdesk } from "./views-helpdesk.js";

const field = (name, label, value = "", options = {}) => {
  const { type = "text", required = false, full = false, placeholder = "", min, step, hint = "" } = options;
  return `<div class="field ${full ? "full" : ""}"><label for="${esc(name)}">${esc(label)}${required ? " *" : ""}</label>
    <input id="${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${required ? "required" : ""} ${min ? `min="${esc(min)}"` : ""} ${step ? `step="${esc(step)}"` : ""} placeholder="${esc(placeholder)}">
    ${hint ? `<span class="hint">${esc(hint)}</span>` : ""}</div>`;
};
const area = (name, label, value = "", options = {}) => `<div class="field ${options.full ? "full" : ""}">
  <label for="${esc(name)}">${esc(label)}${options.required ? " *" : ""}</label>
  <textarea id="${esc(name)}" name="${esc(name)}" ${options.required ? "required" : ""} placeholder="${esc(options.placeholder || "")}">${esc(value)}</textarea>
  ${options.hint ? `<span class="hint">${esc(options.hint)}</span>` : ""}</div>`;
const select = (name, label, choices, selected = "", options = {}) => `<div class="field ${options.full ? "full" : ""}">
  <label for="${esc(name)}">${esc(label)}${options.required ? " *" : ""}</label>
  <select id="${esc(name)}" name="${esc(name)}" ${options.required ? "required" : ""}>
  ${choices.map(([value, text]) => `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(text)}</option>`).join("")}
  </select></div>`;
const schemeChoices = (selected = "") => state.schemes.map((item) => [item.code, `${item.code} — ${item.name}`]);
const mliChoices = (selected = "") => state.mlis.map((item) => [item.id, `${item.bankName} (${item.mliCode})`]);
const heading = (title, description, actions = "") => `<div class="workspace-header"><div><h1 class="page-title">${esc(title)}</h1><p>${esc(description)}</p></div>${actions}</div>`;
const card = (title, body, extra = "") => `<section class="card ${extra}"><h2>${esc(title)}</h2>${body}</section>`;

function homePage() {
  const published = state.schemes.filter((scheme) => scheme.status === "published").sort((a, b) => a.displayOrder - b.displayOrder);
  const group = window.__homeGroup || "All schemes";
  const results = group === "All schemes" ? published : published.filter((scheme) => scheme.productGroup === group);
  return `${renderTopbar()}<main>
    <section class="hero"><div class="container"><h1>Empowering India through <span>Credit Guarantees</span></h1>
      <p>Explore credit guarantee schemes and access the information you need to support lending and enterprise growth.</p>
      <div class="search"><input id="scheme-search" type="search" placeholder="Search schemes by name or code" aria-label="Search schemes"></div>
    </div></section>
    <section class="directory container">
      <div class="section-heading"><div><h2>Scheme Directory</h2><p class="hint">Browse active schemes by product group.</p></div>
        <div class="tabs">${["All schemes", "Product I", "Product II"].map((item) => `<button class="tab ${group === item ? "active" : ""}" data-action="group-filter" data-value="${esc(item)}">${esc(item)}</button>`).join("")}</div>
      </div>
      <div id="scheme-results" class="scheme-grid">${results.map((scheme) => schemeCard(scheme)).join("")}</div>
      ${results.length ? "" : `<div class="empty">No schemes match the current filters.</div>`}
    </section>
  </main>${footer()}`;
}

function schemeCard(scheme) {
  return `<a class="scheme-card" data-nav data-search="${esc(`${scheme.code} ${scheme.name} ${scheme.shortDescription}`.toLowerCase())}" href="${appHref(`/schemes/${scheme.slug}`)}">
    <span class="pill">${esc(scheme.productGroup)}</span><h3>${esc(scheme.name)}</h3><p>${esc(scheme.shortDescription)}</p>
    <div class="scheme-card-foot"><span>${esc(scheme.code)}</span><span>${(scheme.mlis || []).length} member institutions →</span></div></a>`;
}

function schemeDetail(slug) {
  const scheme = state.schemes.find((item) => item.slug.toLowerCase() === slug.toLowerCase());
  if (!scheme) return notFound();
  const sections = (scheme.sections || []).filter((section) => section.visible !== false);
  const details = sections.map((section) => {
    const items = (section.items || []).map((item) => typeof item === "string"
      ? `<li>${esc(item)}</li>`
      : `<li><strong>${esc(item.title || item.label || "")}</strong>${item.description ? ` — ${esc(item.description)}` : ""}</li>`).join("");
    return `<section class="card"><h2>${esc(section.title)}</h2>${section.description ? `<p>${esc(section.description)}</p>` : ""}${items ? `<ul>${items}</ul>` : ""}</section>`;
  }).join("");
  const bankList = (scheme.mlis || []).map((item) => {
    const registry = mliById(item.id);
    const bank = registry || item;
    return `<li>${esc(bank.bankName)} <span class="hint">(${esc(bank.bankSector || "Member Lending Institution")})</span></li>`;
  }).join("");
  return `${renderTopbar()}<main class="container workspace">
    <p><a data-nav href="${appHref("/")}">← Scheme directory</a></p>
    <div class="workspace-header"><div><span class="pill">${esc(scheme.productGroup)}</span><h1 class="page-title" style="margin-top:12px">${esc(scheme.name)}</h1><p>${esc(scheme.code)} · Effective ${dateLabel(scheme.effectiveFrom)}</p></div></div>
    <div class="detail-grid"><div>
      ${card("Scheme objective", `<p>${esc(scheme.objective || scheme.shortDescription)}</p>`)}
      ${details || card("Scheme details", `<p>${esc(scheme.shortDescription)}</p>`)}
      ${scheme.fields?.length ? card("Configured application fields", `<div class="detail-list">${scheme.fields.map((item) => `<div><strong>${esc(item.label || item.key)}</strong><div class="hint">${esc(item.type || "Text")} · ${esc(item.requirement || "Optional")}</div></div>`).join("")}</div>`) : ""}
    </div>
    <aside><section class="card"><h2>Scheme at a glance</h2><div class="detail-list">
      <div><span class="hint">Product group</span><br><strong>${esc(scheme.productGroup)}</strong></div>
      <div><span class="hint">Effective from</span><br><strong>${dateLabel(scheme.effectiveFrom)}</strong></div>
      <div><span class="hint">Member institutions</span><br><strong>${(scheme.mlis || []).length}</strong></div>
    </div><a class="btn primary" style="margin-top:16px" data-nav href="${appHref(`/mli/${encodeURIComponent(scheme.code)}/applications`)}">MLI scheme access</a></section>
    <section class="card"><h2>Member Lending Institutions</h2>${bankList ? `<ul>${bankList}</ul>` : `<p class="hint">Member institution details are not yet published.</p>`}</section></aside></div>
  </main>${footer()}`;
}

function loginPage(portal) {
  const normalized = portal === "staff" ? "ncgtc-staff" : portal;
  const title = normalized === "mli" ? "MLI portal login" : normalized === "it-helpdesk" ? "IT Helpdesk login" : "NCGTC staff login";
  let body = "";
  if (normalized === "mli") {
    body = `<form data-form="login-mli" class="form-grid">
      ${select("mliId", "Member Lending Institution", mliChoices(), state.mlis[0]?.id, { required: true, full: true })}
      ${select("role", "Portal role", [["Admin", "Admin"], ["Maker", "Maker"], ["Checker", "Checker"], ["Auditor", "Auditor"], ["Main Auditor", "Main Auditor"]], "Admin", { full: true })}
      ${field("userName", "User name", "Local demo user", { full: true, required: true })}
      <div class="field full"><button class="btn primary" type="submit">Continue to MLI portal</button></div>
    </form>`;
  } else if (normalized === "it-helpdesk") {
    body = `<form data-form="login-helpdesk" class="form-grid">${field("displayName", "Display name", "", { required: true, full: true, placeholder: "Helpdesk operator" })}${field("email", "Work email", "", { type: "email", required: true, full: true })}<div class="field full"><button class="btn primary" type="submit">Open support workspace</button></div></form>`;
  } else {
    body = `<form data-form="login-staff" class="form-grid">${field("displayName", "Staff name", "Admin User", { required: true, full: true })}<div class="field full"><div class="notice warn">This is a local demo session. It does not authenticate against a live identity provider.</div></div><div class="field full"><button class="btn primary" type="submit">Continue to staff workspace</button></div></form>`;
  }
  return `${renderTopbar()}<main class="login-wrap"><section class="card login-card"><p class="login-back"><a data-nav href="${appHref("/")}">← Return to NCGTC directory</a></p><div class="login-brand"><img src="${appHref("/ncgtc-logo.webp")}" alt="National Credit Guarantee Trustee Company"><span class="pill blue">Secure access</span></div><h1 class="page-title">${esc(title)}</h1><p class="login-description">Local browser session for the NCGTC application.</p>${body}<p class="login-footnote">Copyright © ${new Date().getFullYear()} NCGTC Ltd. · IT Helpdesk · ithelpdesk@ncgtc.in · 0253 6636 594</p></section></main>${footer()}`;
}

function adminDashboard() {
  const published = state.schemes.filter((item) => item.status === "published").length;
  const drafts = state.schemes.filter((item) => item.status === "draft").length;
  const pendingClaims = state.claims.filter((item) => ["submitted", "under_review"].includes(item.status)).length;
  const recent = [...state.schemes].sort((a, b) => String(b.lastUpdated || "").localeCompare(String(a.lastUpdated || ""))).slice(0, 8);
  const rows = recent.map((scheme) => `<tr><td><strong>${esc(scheme.code)}</strong><br>${esc(scheme.name)}</td><td>${esc(scheme.productGroup)}</td><td>${statusPill(scheme.status)}</td><td>${dateLabel(scheme.effectiveFrom)}</td><td><a class="btn small" data-nav href="${appHref(`/admin/schemes/${encodeURIComponent(scheme.code)}/edit`)}">Edit</a></td></tr>`).join("");
  return `<div class="stat-grid"><div class="stat"><span>Total schemes</span><strong>${state.schemes.length}</strong></div><div class="stat"><span>Published schemes</span><strong>${published}</strong></div><div class="stat"><span>Draft schemes</span><strong>${drafts}</strong></div><div class="stat"><span>Claims in review</span><strong>${pendingClaims}</strong></div></div>
    ${card("Scheme catalogue", `<div class="button-row" style="margin-bottom:14px"><a class="btn primary" data-nav href="${appHref("/admin/new")}">Create scheme</a><a class="btn" data-nav href="${appHref("/admin/el-generator")}">Generate EL scheme</a></div><div class="table-wrap"><table><thead><tr><th>Scheme</th><th>Product group</th><th>Status</th><th>Effective date</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`)}`;
}

function schemeConfigurator(path) {
  const code = path.match(/^\/admin\/schemes\/([^/]+)\/edit$/)?.[1];
  const scheme = code ? state.schemes.find((item) => item.code.toLowerCase() === decodeURIComponent(code).toLowerCase()) : null;
  if (code && !scheme) return notFound();
  const template = scheme ? null : window.__templateDraft;
  const draft = scheme || template;
  const title = scheme ? `Edit ${scheme.code}` : template ? `Create from ${template.code} template` : "Create a scheme";
  const advanced = (key) => JSON.stringify(scheme?.[key] || [], null, 2);
  return `${heading(title, scheme ? "Update scheme details and configurable input." : "Create and publish a credit guarantee scheme.", scheme ? statusPill(scheme.status) : "")}
    ${scheme ? `<div class="button-row" style="margin-bottom:14px"><button class="btn" data-action="toggle-scheme-status" data-code="${esc(scheme.code)}">${scheme.status === "published" ? "Move to draft" : "Publish scheme"}</button><button class="btn danger" data-action="delete-scheme" data-code="${esc(scheme.code)}">Delete scheme</button></div>` : ""}
    <form data-form="scheme-save" class="card form-grid">
      <input type="hidden" name="id" value="${esc(scheme?.id || "")}">
      ${field("code", "Scheme code", draft?.code || "", { required: true })}
      ${field("name", "Scheme name", scheme?.name || template?.name || "", { required: true })}
      ${select("productGroup", "Product group", [["Product I", "Product I"], ["Product II", "Product II"]], scheme?.productGroup || "Product I", { required: true })}
      ${select("status", "Publication status", [["draft", "Draft"], ["published", "Published"], ["archived", "Archived"]], scheme?.status || "draft")}
      ${field("effectiveFrom", "Effective from", scheme?.effectiveFrom || today(), { type: "date", required: true })}
      ${field("effectiveTo", "Effective to", scheme?.effectiveTo || "", { type: "date" })}
      ${area("shortDescription", "Directory description", scheme?.shortDescription || (template ? `Guarantee provisions for ${template.name}.` : ""), { full: true, required: true })}
      ${area("objective", "Scheme objective", scheme?.objective || "", { full: true, required: true })}
      <details class="field full"><summary><strong>Advanced scheme configuration</strong></summary><p class="hint">Edit the JSON arrays to configure dynamic fields, code masters, input channels and public page sections. Use double quotes and valid JSON.</p>
        ${area("fieldsJson", "Application fields (JSON)", advanced("fields"), { full: true })}
        ${area("mastersJson", "Code masters (JSON)", advanced("masters"), { full: true })}
        ${area("channelsJson", "Input channels (JSON)", advanced("inputChannels"), { full: true })}
        ${area("sectionsJson", "Public page sections (JSON)", advanced("sections"), { full: true })}
      </details>
      <div class="field full button-row"><button class="btn primary" type="submit">${scheme ? "Save changes" : "Create scheme"}</button><a class="btn" data-nav href="${appHref("/admin")}">Cancel</a></div>
    </form>`;
}

function elGenerator() {
  const flowNames = ["Borrower details", "Loan details", "Course details", "Co-borrower details", "Disbursement", "NPA and closure"];
  return `${heading("NCGTC Scheme Generator", "Generate a new education-loan scheme form using reusable field and code-master groups.")}
    <div class="split"><section class="card"><h2>Scheme details</h2><form data-form="el-generator" class="form-grid">
      ${field("code", "New scheme code", "", { required: true, placeholder: "e.g. CGFELX" })}
      ${field("name", "Scheme name", "", { required: true })}
      ${select("productGroup", "Product group", [["Product I", "Product I"], ["Product II", "Product II"]], "Product I")}
      ${field("effectiveFrom", "Effective from", today(), { type: "date", required: true })}
      ${area("shortDescription", "Directory description", "", { full: true, required: true })}
      <div class="field full"><label>Form flows</label><div class="checkbox-row">${flowNames.map((item, i) => `<label><input type="checkbox" name="flow" value="${esc(item)}" ${i < 4 ? "checked" : ""}>${esc(item)}</label>`).join("")}</div></div>
      <div class="field full"><label>Input channels</label><div class="checkbox-row"><label><input type="checkbox" name="channels" value="form" checked> Form-based entry</label><label><input type="checkbox" name="channels" value="bulkExcel" checked> Bulk spreadsheet upload</label></div><span class="hint">The local vanilla app accepts CSV files for bulk entry.</span></div>
      <div class="field full"><button class="btn primary" type="submit">Generate scheme</button></div>
    </form></section><aside class="card"><h2>Included field groups</h2><div class="detail-list">${flowNames.map((name, i) => `<div><strong>${esc(name)}</strong><div class="hint">${i < 4 ? "Borrower and loan application fields" : "Operational tracking fields"}</div></div>`).join("")}</div><p class="hint">The generated form can be edited later in Scheme catalogue. Code-master and field definitions are stored in the browser.</p></aside></div>`;
}

function templateLibrary() {
  const rows = templates.map((template) => `<tr><td><strong>${esc(template.code)}</strong></td><td>${esc(template.name)}</td><td><button class="btn small" data-action="use-template" data-code="${esc(template.code)}">Use template</button></td></tr>`).join("");
  const changes = [...state.changes].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return `${heading("Scheme templates & changes", "Start from a scheme family template and review the local change register.")}
    ${card("Scheme family templates", `<div class="table-wrap"><table><thead><tr><th>Code</th><th>Template</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`)}
    <div class="split" style="margin-top:16px"><section class="card"><h2>Record a scheme change</h2><form data-form="scheme-change" class="form-grid">
      ${select("schemeCode", "Scheme", schemeChoices())}${field("changeTitle", "Change title", "", { required: true })}
      ${area("changeDescription", "Summary", "", { full: true, required: true })}
      ${field("effectiveDate", "Effective date", today(), { type: "date" })}
      <div class="field full"><button class="btn primary" type="submit">Add change record</button></div>
    </form></section><section class="card"><h2>Change register</h2>
      ${changes.length ? `<div class="detail-list">${changes.map((item) => `<div><strong>${esc(item.changeTitle)}</strong><div class="hint">${esc(item.schemeCode)} · ${dateLabel(item.effectiveDate)} · ${dateLabel(item.at)}</div><p>${esc(item.changeDescription)}</p></div>`).join("")}</div>` : `<div class="empty">No changes recorded yet.</div>`}
    </section></div>`;
}

function mliManagement() {
  const rows = state.mlis.map((mli) => `<tr><td><strong>${esc(mli.bankName)}</strong><br><span class="hint">MLI ${esc(mli.mliCode)}</span></td><td>${esc(mli.bankSector)}</td><td>${statusPill(mli.status)}</td><td>${(mli.users || []).length}</td><td><button class="btn small" data-action="toggle-mli-status" data-id="${esc(mli.id)}">${mli.status === "active" ? "Deactivate" : "Activate"}</button></td></tr>`).join("");
  const chosenId = window.__selectedMli || state.mlis[0]?.id;
  const chosen = mliById(chosenId);
  const users = chosen?.users || [];
  const userRows = users.map((user) => `<tr><td>${esc(user.name)}<br><span class="hint">${esc(user.email)}</span></td><td>${esc(user.role)}</td><td>${statusPill(user.status)}</td><td><button class="btn small" data-action="toggle-mli-user" data-mli="${esc(chosen.id)}" data-id="${esc(user.id)}">${user.status === "active" ? "Deactivate" : "Activate"}</button> <button class="btn small danger" data-action="remove-mli-user" data-mli="${esc(chosen.id)}" data-id="${esc(user.id)}">Remove</button></td></tr>`).join("");
  const accessRows = state.schemes.map((scheme) => `<tr><td><strong>${esc(scheme.code)}</strong> ${esc(scheme.name)}</td>${state.mlis.map((mli) => `<td><input type="checkbox" aria-label="${esc(mli.bankName)} access to ${esc(scheme.code)}" data-change="scheme-access" data-scheme="${esc(scheme.id)}" data-mli="${esc(mli.id)}" ${(scheme.mlis || []).some((item) => item.id === mli.id) ? "checked" : ""}></td>`).join("")}</tr>`).join("");
  return `${heading("MLI management", "Manage member institutions, portal users and scheme-level access.")}
    ${card("Member Lending Institutions", `<div class="table-wrap"><table><thead><tr><th>Institution</th><th>Sector</th><th>Status</th><th>Users</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`)}
    <div class="split" style="margin-top:16px">
      <section class="card"><h2>Register an institution</h2><form data-form="mli-create" class="form-grid">
        ${field("bankName", "Institution name", "", { required: true })}${select("bankSector", "Institution sector", [["Public Sector Bank", "Public Sector Bank"], ["Private Sector Bank", "Private Sector Bank"], ["Small Finance Bank", "Small Finance Bank"], ["NBFC", "NBFC"], ["Regional Rural Bank", "Regional Rural Bank"], ["Other", "Other"]], "Public Sector Bank")}
        <div class="field full"><button class="btn primary" type="submit">Register MLI</button></div></form></section>
      <section class="card"><h2>Add portal user</h2><form data-form="mli-user" class="form-grid">
        ${select("mliId", "Institution", mliChoices())}${field("name", "Full name", "", { required: true })}
        ${field("email", "Email", "", { type: "email", required: true })}${select("role", "Role", [["Admin", "Admin"], ["Maker", "Maker"], ["Checker", "Checker"], ["Auditor", "Auditor"], ["Main Auditor", "Main Auditor"]], "Maker")}
        <div class="field full"><button class="btn primary" type="submit">Add user</button></div></form></section>
    </div>
    <section class="card" style="margin-top:16px"><h2>Portal users</h2>${select("mli-user-select", "Institution", mliChoices(), chosenId)}
      <div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>${userRows || `<tr><td colspan="4">No users registered.</td></tr>`}</tbody></table></div>
    </section>
    <section class="card" style="margin-top:16px"><h2>Scheme access</h2><p class="hint">MLIs only see assigned, published schemes in their portal. Select access by institution.</p>
      <div class="table-wrap"><table><thead><tr><th>Scheme</th>${state.mlis.map((mli) => `<th>${esc(mli.bankName)}</th>`).join("")}</tr></thead><tbody>${accessRows}</tbody></table></div>
    </section>`;
}

function mliModule(schemeCode, moduleId) {
  const scheme = schemeByCode(schemeCode);
  const modules = [
    ["applications", "Application registration", "Create and submit a guarantee application."],
    ["application-status", "Application status", "Check the status of a submitted application."],
    ["disbursements", "Disbursement reporting", "Report and confirm loan disbursements."],
    ["claims", "Claim submission", "Submit guarantee claims and supporting information."],
    ["recovery", "Recovery and refund", "Record amounts recovered after claim settlement."],
    ["bulk-upload", "Bulk upload", "Submit a file containing multiple scheme records."]
  ];
  const active = modules.find(([id]) => id === moduleId) || modules[0];
  const assigned = mliForSession();
  const permitted = assigned?.mli && scheme?.status === "published" && (scheme.mlis || []).some((item) => item.id === assigned.mli.id);
  const body = permitted ? `<div class="notice">Local MLI session: ${esc(assigned.mli.bankName)} · ${esc(assigned.role)}.</div>
    <p>${esc(active[2])}</p><div class="button-row"><a class="btn primary" data-nav href="${appHref(`/mli-portal/${encodeURIComponent(scheme.code)}/${active[0]}`)}">Open in MLI portal</a><a class="btn" data-nav href="${appHref("/admin/api-collection")}">Open API collection</a></div>
    <h3 style="margin-top:22px">API endpoint</h3><div class="pre mono">${active[0] === "applications" ? "POST" : "GET"} /v1/schemes/${esc(scheme.code)}/${active[0]}</div>`
    : `<div class="notice warn">This scheme is not assigned to the current MLI session, or it is not published. Ask an administrator to enable access.</div><a class="btn primary" data-nav href="${appHref("/login/mli")}">Choose an MLI demo session</a>`;
  return `${renderTopbar()}<main class="container workspace"><p><a data-nav href="${appHref("/")}">← Scheme directory</a></p>
    <div class="workspace-header"><div><span class="pill blue">${esc(scheme?.code || schemeCode)}</span><h1 class="page-title" style="margin-top:12px">${esc(active[1])}</h1><p>${esc(scheme?.name || "Scheme module")}</p></div></div>
    <div class="detail-grid"><section class="card"><h2>Module access</h2>${body}</section><aside class="card"><h2>Scheme modules</h2><div class="module-list">${modules.map(([id, label]) => `<a data-nav href="${appHref(`/mli/${encodeURIComponent(scheme?.code || schemeCode)}/${id}`)}"><strong>${esc(label)}</strong><div class="hint">${id === moduleId ? "Selected module" : "Open module"}</div></a>`).join("")}</div></aside></div>
  </main>${footer()}`;
}

function mliPortal(path) {
  const session = mliForSession();
  if (!session?.mli) return loginPage("mli");
  if (session.mli.status !== "active") return `${renderTopbar({ title: "MLI Portal" })}<main class="container workspace"><div class="notice error">This MLI is inactive. Contact NCGTC staff to restore access.</div></main>`;
  const route = path.match(/^\/mli-portal\/([^/]+)\/([^/]+)$/);
  const scheme = route ? schemeByCode(decodeURIComponent(route[1])) : null;
  const moduleId = route?.[2] || "";
  const assignedSchemes = state.schemes.filter((item) => item.status === "published" && (item.mlis || []).some((mli) => mli.id === session.mli.id));
  const selectedScheme = scheme || assignedSchemes[0];
  const modules = [["applications", "Applications"], ["application-status", "Application status"], ["disbursements", "Disbursements"], ["claims", "Claims"], ["recovery", "Recovery / refund"], ["bulk-upload", "Bulk upload"]];
  const records = state.submissions.filter((item) => item.mliId === session.mli.id || item.mliCode === session.mli.mliCode);
  const selected = selectedScheme && moduleId;
  const modulePage = selected ? portalModuleForm(selectedScheme, moduleId, session, modules) : "";
  return `${renderTopbar({ title: "MLI Portal" })}<main class="container workspace">
    <div class="workspace-header"><div><span class="pill blue">${esc(session.mli.mliCode)} · ${esc(session.role)}</span><h1 class="page-title" style="margin-top:10px">${esc(session.mli.bankName)} portal</h1><p>Submit and track scheme records for your institution.</p></div><button class="btn" data-action="logout-mli">Sign out</button></div>
    ${assignedSchemes.length ? `<div class="split"><section class="card"><h2>Available schemes</h2><div class="module-list">${assignedSchemes.map((item) => `<a data-nav href="${appHref(`/mli-portal/${encodeURIComponent(item.code)}/applications`)}"><strong>${esc(item.code)} — ${esc(item.name)}</strong><div class="hint">${esc(item.productGroup)} · ${(item.mlis || []).length} assigned institutions</div></a>`).join("")}</div></section>
      <section class="card"><h2>Recent submissions</h2>${records.length ? `<div class="detail-list">${records.slice(0, 6).map((item) => `<div><strong>${esc(item.schemeCode)} · ${esc(item.id)}</strong><div class="hint">${statusPill(item.status)} · ${dateLabel(item.submittedAt)}</div></div>`).join("")}</div>` : `<div class="empty">No submissions yet.</div>`}</section></div>${modulePage}`
      : `<section class="card"><div class="notice warn">No published schemes are assigned to ${esc(session.mli.bankName)}. Ask an administrator to enable scheme access.</div></section>`}
  </main>${footer()}`;
}

function portalModuleForm(scheme, moduleId, session, modules) {
  const nav = `<div class="tabs">${modules.map(([id, label]) => `<a class="tab ${moduleId === id ? "active" : ""}" data-nav href="${appHref(`/mli-portal/${encodeURIComponent(scheme.code)}/${id}`)}">${esc(label)}</a>`).join("")}</div>`;
  if (moduleId === "bulk-upload") return `<section class="card" style="margin-top:16px"><h2>Bulk upload · ${esc(scheme.code)}</h2><p class="hint">Upload CSV or XLSX data with a header row in the first worksheet. Legacy .xls files should be saved as XLSX or CSV first.</p><form data-form="bulk-submission">${nav}<input type="hidden" name="schemeCode" value="${esc(scheme.code)}"><div class="field" style="margin-top:14px"><label>CSV or XLSX file</label><input type="file" name="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required></div><div class="button-row" style="margin-top:14px"><button class="btn primary" type="submit">Import file</button><button class="btn" type="button" data-action="download-csv-template" data-code="${esc(scheme.code)}">Download CSV template</button></div></form></section>`;
  const configured = (scheme.fields || []).length ? scheme.fields : [
    { key: "applicationId", label: "Application ID", type: "Text", requirement: "Mandatory" },
    { key: "borrowerName", label: "Borrower name", type: "Text", requirement: "Mandatory" },
    { key: "loanAmount", label: "Loan amount (INR)", type: "Currency", requirement: "Mandatory" },
    { key: "loanPurpose", label: "Loan purpose", type: "Long Text", requirement: "Optional" }
  ];
  const fields = configured.map((item) => {
    const name = `field_${item.key}`;
    const required = item.requirement === "Mandatory";
    const label = `${esc(item.label || item.key)}${required ? " *" : ""}`;
    if (item.type === "List" || item.type === "Boolean") {
      const master = (scheme.masters || []).find((entry) => entry.key === item.masterKey);
      const values = item.type === "Boolean" ? [{ code: "true", label: "Yes" }, { code: "false", label: "No" }] : (master?.values || []);
      return `<div class="field"><label for="${esc(name)}">${label}</label><select id="${esc(name)}" name="${esc(name)}" ${required ? "required" : ""}><option value="">Select...</option>${values.filter((entry) => entry.active !== false).map((entry) => `<option value="${esc(entry.code)}">${esc(entry.label)}</option>`).join("")}</select></div>`;
    }
    const type = item.type === "File" ? "file" : /date/i.test(item.type) ? "date" : /number|currency|decimal|percentage/i.test(item.type) ? "number" : /email/i.test(item.type) ? "email" : "text";
    if (item.type === "Long Text") return `<div class="field full"><label for="${esc(name)}">${label}</label><textarea id="${esc(name)}" name="${esc(name)}" ${required ? "required" : ""} placeholder="${esc(item.description || "")}"></textarea></div>`;
    return `<div class="field"><label for="${esc(name)}">${label}</label><input id="${esc(name)}" name="${esc(name)}" type="${type}" ${type === "number" ? 'step="any"' : ""} ${required ? "required" : ""} placeholder="${esc(item.description || "")}"></div>`;
  }).join("");
  const title = modules.find(([id]) => id === moduleId)?.[1] || "Applications";
  return `<section class="card" style="margin-top:16px"><h2>${esc(title)} · ${esc(scheme.code)}</h2>${nav}
    <form data-form="portal-submission" class="form-grid" style="margin-top:14px"><input type="hidden" name="schemeCode" value="${esc(scheme.code)}"><input type="hidden" name="moduleId" value="${esc(moduleId)}"><input type="hidden" name="mliId" value="${esc(session.mli.id)}">
      ${fields}<div class="field full"><button class="btn primary" type="submit">Save local submission</button></div></form>
  </section>`;
}

function notFound() {
  return `${renderTopbar()}<main class="login-wrap"><section class="card login-card"><h1 class="page-title">Page not found</h1><p class="hint">The requested route does not exist.</p><a class="btn primary" data-nav href="${appHref("/")}">Return to directory</a></section></main>${footer()}`;
}

export function renderView(path) {
  if (path === "/") return homePage();
  if (path.startsWith("/schemes/")) return schemeDetail(decodeURIComponent(path.split("/")[2] || ""));
  if (path.startsWith("/login/")) return loginPage(path.split("/")[2] || "ncgtc-staff");
  if (path === "/mli-portal" || path.startsWith("/mli-portal/")) return mliPortal(path);
  if (path === "/it-helpdesk") return helpdeskSession() ? `${renderTopbar({ title: "Support operations", helpdesk: true })}${renderHelpdesk()}` : loginPage("it-helpdesk");
  if (path.startsWith("/mli/")) {
    const [, , code, moduleId] = path.split("/");
    return mliModule(decodeURIComponent(code || ""), decodeURIComponent(moduleId || "applications"));
  }
  if (path.startsWith("/admin")) {
    if (!isStaff()) return loginPage("ncgtc-staff");
    const labels = {
      "/admin": ["Scheme catalogue", "Manage scheme records and public visibility."],
      "/admin/new": ["New CG scheme", "Create a scheme using configurable fields and section data."],
      "/admin/el-generator": ["NCGTC Scheme Generator", "Generate a new education loan scheme form."],
      "/admin/template-library": ["Scheme templates & changes", "Reuse a scheme template and record changes."],
      "/admin/mli-management": ["MLI management", "Manage member institutions, users and scheme permissions."],
      "/admin/disbursement": ["Disbursement", "Review scheme loan disbursement records."],
      "/admin/npa-marking": ["NPA marking", "Mark borrower accounts as non-performing assets."],
      "/admin/npa-standardization": ["NPA standardization", "Review and standardize NPA account status."],
      "/admin/claims": ["Claims", "Track and update guarantee claims."],
      "/admin/recovery": ["Recovery / refund", "Record and track recovery and refund transactions."],
      "/admin/reports": ["Reports", "Build downloadable reports and local schedules."],
      "/admin/submissions": ["Configured submissions", "Review form and bulk-upload submissions."],
      "/admin/api-collection": ["API collection", "Configure and test scheme API endpoints."],
      "/admin/schemes": ["Edit scheme", "Update a scheme record."]
    };
    const routeKey = path.match(/^\/admin\/schemes\/[^/]+\/edit$/) ? "/admin/schemes" : path;
    const [title, description] = labels[routeKey] || ["Admin workspace", "Manage NCGTC scheme and operations data."];
    let content;
    if (path === "/admin") content = adminDashboard();
    else if (path === "/admin/new" || path.match(/^\/admin\/schemes\/[^/]+\/edit$/)) content = schemeConfigurator(path);
    else if (path === "/admin/el-generator") content = elGenerator();
    else if (path === "/admin/template-library") content = templateLibrary();
    else if (path === "/admin/mli-management") content = mliManagement();
    else if (path === "/admin/api-collection") content = renderApiCollection();
    else if (["/admin/disbursement", "/admin/npa-marking", "/admin/npa-standardization", "/admin/claims", "/admin/recovery", "/admin/reports", "/admin/submissions"].includes(path)) content = renderOperationPage(path);
    else return notFound();
    return `${renderTopbar({ title: "Workspace" })}<div class="admin-shell">${adminNav(path)}<main class="workspace">${heading(title, description)}${content}</main></div>`;
  }
  return notFound();
}
