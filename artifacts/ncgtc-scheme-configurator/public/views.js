import { initialMlis, reportCatalog, templates } from "./seed-data.js";
import {
  adminNav, adminNavLinks, appHref, currentPath, dateLabel, esc, footer, helpdeskSession, isStaff, ncgtcLogoUrl,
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
    <section class="hero"><div class="container"><h1>Trust &amp; Growth through <span>Guaranteed</span> Credit</h1>
      <p>Explore active guarantee schemes facilitating credit flow to priority sectors, SMEs, and educational institutions across India.</p>
      <div class="search"><svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path></svg><input id="scheme-search" type="search" placeholder="Search schemes by name, code, or keyword..." aria-label="Search schemes"></div>
    </div></section>
    <section class="directory container">
      <div class="section-heading"><h2>Active Schemes</h2>
        <div class="tabs">${["All schemes", "Product I", "Product II"].map((item) => `<button class="tab ${group === item ? "active" : ""}" data-action="group-filter" data-value="${esc(item)}">${item === "All schemes" ? "All Schemes" : esc(item)}</button>`).join("")}</div>
      </div>
      <div id="scheme-results" class="scheme-grid">${results.map((scheme) => schemeCard(scheme)).join("")}</div>
      ${results.length ? "" : `<div class="empty">No schemes match the current filters.</div>`}
    </section>
  </main>${footer()}`;
}

function schemeCard(scheme) {
  return `<a class="scheme-card" data-nav data-search="${esc(`${scheme.code} ${scheme.name} ${scheme.shortDescription}`.toLowerCase())}" href="${appHref(`/schemes/${scheme.slug}`)}">
    <div class="scheme-card-badges"><span class="pill blue">${esc(scheme.code)}</span><span class="pill scheme-group">${esc(scheme.productGroup)}</span></div>
    <h3>${esc(scheme.name)}</h3><p>${esc(scheme.shortDescription)}</p>
    <div class="scheme-card-foot"><span><svg class="mli-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-4h4v4"></path></svg>${(scheme.mlis || []).length} MLIs</span><span class="details-link">View details <span aria-hidden="true">›</span></span></div></a>`;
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
  const portalContent = {
    mli: { title: "MLI portal login", description: "Sign in to access participating MLI services and submissions." },
    "ncgtc-staff": { title: "NCGTC Staff Login", description: "Sign in to open the NCGTC internal scheme management portal." },
    "it-helpdesk": { title: "IT Helpdesk Login", description: "Sign in to manage NCGTC support requests, assignments, and scheme issues." }
  }[normalized] || { title: "NCGTC Staff Login", description: "Sign in to open the NCGTC internal scheme management portal." };
  const title = portalContent.title;
  let body = "";
  if (normalized === "mli") {
    body = `<form data-form="login-mli" class="login-form">
      <label class="login-field"><span>Portal role</span><select class="login-role-select" name="role"><option value="Creator">MLI Creator</option><option value="Approver">MLI Approver</option></select></label>
      <label class="login-field"><span>Username</span><input name="userName" autocomplete="username" value="${esc(state.mlis.find((item) => item.status === "active")?.mliCode || "1001")}" required></label>
      <label class="login-field"><span>Password</span><input name="password" type="password" autocomplete="current-password" value="123" required></label>
      <p class="login-demo">Demo access: MLI ID <strong>${esc(state.mlis.find((item) => item.status === "active")?.mliCode || "1001")}</strong> and password <strong>123</strong>.</p>
      <button class="btn primary login-submit" type="submit">Sign in</button>
    </form>`;
  } else if (normalized === "it-helpdesk") {
    body = `<form data-form="login-helpdesk" class="login-form">
      <label class="login-field"><span>Username</span><input name="displayName" autocomplete="username" value="helpdesk" required></label>
      <label class="login-field"><span>Password</span><input name="password" type="password" autocomplete="current-password" value="123" required></label>
      <input type="hidden" name="email" value="ithelpdesk@ncgtc.in">
      <p class="login-demo">Demo access: username <strong>helpdesk</strong> and password <strong>123</strong>.</p>
      <button class="btn primary login-submit" type="submit">Sign in</button>
    </form>`;
  } else {
    body = `<form data-form="login-staff" class="login-form">
      <label class="login-field"><span>Username</span><input name="displayName" autocomplete="username" value="123" required></label>
      <label class="login-field"><span>Password</span><input name="password" type="password" autocomplete="current-password" value="123" required></label>
      <p class="login-demo">Demo credentials: <strong>123</strong> username and <strong>123</strong> password.</p>
      <button class="btn primary login-submit" type="submit">Sign in</button>
    </form>`;
  }
  return `<main class="login-wrap">
    <div class="login-frame">
      <p class="login-back"><a data-nav href="${appHref("/")}">← Back to NCGTC directory</a></p>
      <section class="card login-card">
        <div class="login-logo"><img src="${ncgtcLogoUrl}" alt="NCGTC Logo"></div>
        <div class="login-heading">
          <span class="login-secure"><span class="secure-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 19 6v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Z"></path><path d="m9 12 2 2 4-4"></path></svg></span> Secure access</span>
          <h1 class="page-title">${esc(title)}</h1>
          <p class="login-description">${esc(portalContent.description)}</p>
        </div>
        ${body}
      <a class="login-forgot" href="mailto:ithelpdesk@ncgtc.in?subject=Password%20assistance">Forgot Password?</a>
      </section>
      <footer class="login-footer">
        <p>Copyright © ${new Date().getFullYear()} NCGTC Ltd.</p>
        <p>This demo portal is best viewed in a current browser.</p>
        <p class="login-helpdesk">IT Helpdesk · ithelpdesk@ncgtc.in · 0253 6636 594</p>
      </footer>
    </div>
  </main>`;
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
  const chosenId = window.__selectedMli || state.mlis[0]?.id;
  const chosen = mliById(chosenId);
  const users = chosen?.users || [];
  const userRows = users.map((user) => `<tr><td>${esc(user.name)}<br><span class="hint">${esc(user.email)}</span></td><td>${esc(user.role)}</td><td>${statusPill(user.status)}</td><td><button class="btn small" data-action="toggle-mli-user" data-mli="${esc(chosen.id)}" data-id="${esc(user.id)}">${user.status === "active" ? "Deactivate" : "Activate"}</button> <button class="btn small danger" data-action="remove-mli-user" data-mli="${esc(chosen.id)}" data-id="${esc(user.id)}">Remove</button></td></tr>`).join("");
  const activeMlis = state.mlis.filter((mli) => mli.status === "active").length;
  const activeUsers = state.mlis.reduce((sum, mli) => sum + (mli.users || []).filter((user) => user.status === "active").length, 0);
  const assignedCount = chosen ? state.schemes.filter((scheme) => (scheme.mlis || []).some((item) => item.id === chosen.id)).length : 0;
  const accessCards = chosen ? state.schemes.map((scheme) => {
    const assigned = (scheme.mlis || []).some((item) => item.id === chosen.id);
    return `<label class="scheme-access-option ${assigned ? "assigned" : ""}">
      <input type="checkbox" aria-label="${esc(chosen.bankName)} access to ${esc(scheme.code)}" data-change="scheme-access" data-scheme="${esc(scheme.id)}" data-mli="${esc(chosen.id)}" ${assigned ? "checked" : ""}>
      <span class="scheme-access-copy"><strong>${esc(scheme.name)}</strong><span>${esc(scheme.code)} · ${esc(scheme.productGroup)}</span></span>${statusPill(scheme.status)}
    </label>`;
  }).join("") : "";
  const institutionList = state.mlis.map((mli) => {
    const active = mli.id === chosen?.id;
    const count = (mli.users || []).filter((user) => user.status === "active").length;
    return `<button type="button" class="mli-choice ${active ? "selected" : ""}" data-action="select-mli" data-id="${esc(mli.id)}" aria-pressed="${active}">
      <span class="mli-choice-main"><strong>${esc(mli.bankName)}</strong><span>MLI ID ${esc(mli.mliCode)} · ${esc(mli.bankSector)}</span></span>
      <span class="mli-choice-status">${statusPill(mli.status)}</span><span class="mli-choice-count">${count} active users</span>
    </button>`;
  }).join("");
  const roleChoices = [["Admin", "Admin"], ["Maker", "Maker"], ["Checker", "Checker (Approver)"], ["Auditor", "Auditor"], ["Main Auditor", "Main Auditor"]];
  return `<div class="stat-grid mli-metrics">
      <div class="stat"><span>Total MLIs</span><strong>${state.mlis.length}</strong><small>Participating institutions</small></div>
      <div class="stat"><span>Active MLIs</span><strong>${activeMlis}</strong><small>Currently enabled</small></div>
      <div class="stat"><span>Active users</span><strong>${activeUsers}</strong><small>Across all MLI portals</small></div>
    </div>
    <div class="mli-management-layout">
      <section class="card mli-list-panel">
        <div class="card-section-heading"><div><h2>All MLIs</h2><p class="hint">Select an institution to manage its users and scheme access.</p></div><span class="pill blue">${state.mlis.length} institutions</span></div>
        <div class="mli-institution-list">${institutionList || `<div class="empty">No institutions registered yet.</div>`}</div>
        <details class="mli-add-details"><summary><span class="mli-add-mark" aria-hidden="true">+</span> Add new MLI</summary>
          <form data-form="mli-create" class="form-grid mli-form">
            ${field("bankName", "Bank / institution name", "", { required: true })}
            ${select("bankSector", "Sector", [["Public Sector Bank", "Public Sector Bank"], ["Private Sector Bank", "Private Sector Bank"], ["Regional Rural Bank", "Regional Rural Bank"], ["NBFC / Financial Institution", "NBFC / Financial Institution"], ["Small Finance Bank", "Small Finance Bank"], ["Other", "Other"]], "Public Sector Bank")}
            <div class="field full"><button class="btn primary" type="submit">Create MLI</button></div>
          </form>
          <p class="hint">A unique MLI ID will be generated automatically.</p>
        </details>
      </section>
      ${chosen ? `<section class="card mli-detail-panel">
        <div class="mli-institution-heading">
          <div><h2>${esc(chosen.bankName)}</h2><p>MLI ID <strong>${esc(chosen.mliCode)}</strong> · ${esc(chosen.bankSector)}</p></div>
          ${statusPill(chosen.status)}
          <button class="btn small" data-action="toggle-mli-status" data-id="${esc(chosen.id)}">${chosen.status === "active" ? "Deactivate MLI" : "Activate MLI"}</button>
        </div>
        <section class="mli-inner-section">
          <div class="card-section-heading"><div><h3>Registered users</h3><p class="hint">Only one active Admin can exist for this MLI.</p></div><span class="pill">${users.length} users</span></div>
          <div class="mli-user-table">${users.length ? `<div class="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>${userRows}</tbody></table></div>` : `<div class="mli-empty">No users registered <span>Add the MLI Admin first, then create Maker, Checker, and Auditor users.</span></div>`}</div>
          <details class="mli-add-details user-add-details"><summary><span class="mli-add-mark" aria-hidden="true">+</span> Add user</summary>
            <form data-form="mli-user" class="form-grid mli-form">
              ${select("mliId", "Institution", mliChoices(chosen.id), chosen.id)}
              ${field("name", "Full name", "", { required: true })}
              ${field("email", "Email", "", { type: "email", required: true })}
              ${select("role", "Role", roleChoices, "Maker")}
              <div class="field full"><button class="btn primary" type="submit">Create user</button></div>
            </form>
          </details>
          <div class="notice mli-policy"><strong>Admin roles are enforced per MLI.</strong> If a new Admin is created, the previous active Admin is deactivated after confirmation.</div>
        </section>
        <section class="mli-inner-section">
          <div class="card-section-heading"><div><h3>Scheme access</h3><p class="hint">Choose which schemes this MLI can access after login.</p></div><span class="pill blue">${assignedCount} assigned</span></div>
          <div class="scheme-access-list">${accessCards || `<div class="empty">Create a scheme first, then assign it here.</div>`}</div>
        </section>
      </section>` : `<section class="card mli-no-selection"><div class="empty"><strong>Create the first MLI</strong><span>Registered institutions will appear here with their user and scheme settings.</span></div></section>`}
    </div>`;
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
      "/admin/mli-management": ["MLI management", "Manage participating lenders, IDs, registered users, and access roles."],
      "/admin/disbursement": ["Disbursement", "Capture and verify lender disbursement files before they enter the guarantee ledger."],
      "/admin/npa-marking": ["NPA marking", "Mark borrower accounts that have crossed the scheme’s NPA threshold and keep an auditable reason."],
      "/admin/npa-standardization": ["NPA standardization", "Review NPA flags, resolve exceptions, and standardize the status sent by member lending institutions."],
      "/admin/claims": ["Claims", "Register, review, approve and track guarantee claims from submission to payment."],
      "/admin/recovery": ["Recovery / refund", "Record recovery inflows and refunds, then reconcile settled amounts against claims."],
      "/admin/reports": ["Reports", "Review scheme performance, exposure, claims movement and recovery outcomes in one place."],
      "/admin/submissions": ["Configured submissions", "Review records submitted through each scheme’s configured form and Excel channels."],
      "/admin/api-collection": ["API collection", "Explore and validate scheme API operations in a local sandbox."],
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
    return `<div class="admin-shell primary-admin-shell">${adminNav(path)}<div class="admin-main">
      <header class="admin-mobile-header">
        <a data-nav href="${appHref("/admin")}" class="admin-mobile-brand"><span class="admin-mobile-shield" aria-hidden="true">N</span><span>Admin</span></a>
        <details class="admin-mobile-menu"><summary aria-label="Open workspace navigation">Menu</summary><nav aria-label="Workspace navigation">${adminNavLinks(path)}</nav></details>
      </header>
      <main class="workspace">${heading(title, description)}${content}</main>
    </div></div>`;
  }
  return notFound();
}
