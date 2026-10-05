import { appHref, dateLabel, esc, state, statusPill, today } from "./state.js";

const endpoints = [
  { id: "create-application", label: "Create application", method: "POST", path: "/v1/schemes/{schemeCode}/applications", body: { applicationId: "APP-2026-001", borrowerName: "Asha Mehta", loanAmount: 250000 } },
  { id: "application-status", label: "Get application status", method: "GET", path: "/v1/schemes/{schemeCode}/applications/{applicationId}", body: { applicationId: "APP-2026-001" } },
  { id: "submit-application", label: "Submit application", method: "POST", path: "/v1/schemes/{schemeCode}/applications/{applicationId}/submit", body: { applicationId: "APP-2026-001" } },
  { id: "create-disbursement", label: "Create disbursement", method: "POST", path: "/v1/schemes/{schemeCode}/disbursements", body: { disbursementId: "DIS-2026-001", guaranteeReference: "SANDBOX-CGFEL-001", amount: 250000, disbursedOn: today() } },
  { id: "disbursement-status", label: "Get disbursement status", method: "GET", path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}", body: { disbursementId: "DIS-2026-001" } },
  { id: "confirm-disbursement", label: "Confirm disbursement", method: "POST", path: "/v1/schemes/{schemeCode}/disbursements/{disbursementId}/confirm", body: { confirmedBy: "local-demo-user" } }
];

const field = (name, label, value = "", type = "text") => `<div class="field"><label for="${esc(name)}">${esc(label)}</label><input id="${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}"></div>`;
const select = (name, label, choices, selected = "") => `<div class="field"><label for="${esc(name)}">${esc(label)}</label><select id="${esc(name)}" name="${esc(name)}">${choices.map(([value, text]) => `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></div>`;

export function renderApiCollection() {
  const query = new URLSearchParams(location.search);
  const schemeCode = query.get("scheme") || state.schemes.find((item) => item.status === "published")?.code || "";
  const config = state.apiContracts[schemeCode] || {};
  const endpointId = query.get("endpoint") || endpoints[0].id;
  const selectedEndpoint = endpoints.find((item) => item.id === endpointId) || endpoints[0];
  const credentials = state.apiCredentials || [];
  const rows = credentials.map((item) => `<tr><td>${esc(state.mlis.find((mli) => mli.id === item.mliId)?.bankName || item.mliId)}</td><td>${esc(item.keyId || "local-demo")}</td><td>${dateLabel(item.issuedAt)}</td><td>${statusPill(item.status || "active")}</td><td>${item.status === "revoked" ? "—" : `<button class="btn small danger" data-action="revoke-credential" data-mli="${esc(item.mliId)}">Revoke</button>`}</td></tr>`).join("");
  const endpointOptions = endpoints.map((item) => [item.id, item.label]);
  return `<div class="notice">Endpoint tests in <strong>Local sandbox</strong> call the Java 8 API server on this machine. UAT requests are sent to the base URL you configure.</div>
    <div class="split">
      <section class="card"><h2>Scheme API configuration</h2><form data-form="api-config" class="form-grid">
        ${select("schemeCode", "Scheme", state.schemes.map((item) => [item.code, `${item.code} — ${item.name}`]), schemeCode)}
        ${select("environment", "Environment", [["sandbox", "Local sandbox"], ["uat", "UAT"]], config.environment || "sandbox")}
        ${field("baseUrl", "UAT base URL", config.baseUrl || "https://uat-api.ncgtc.gov.in")}
        ${field("apiVersion", "API version", config.apiVersion || "v1")}
        <div class="field full"><span class="hint">The sandbox runs locally. The UAT base URL is stored in this browser profile.</span></div>
        <div class="field full"><button class="btn primary" type="submit">Save API configuration</button></div>
      </form>
      <h3 style="margin-top:24px">MLI API credentials</h3>
      <form data-form="issue-credential" class="form-grid">${select("mliId", "Member institution", state.mlis.map((item) => [item.id, `${item.bankName} (${item.mliCode})`]))}<div class="field"><label>&nbsp;</label><button class="btn" type="submit">Issue local test credential</button></div></form>
      <p class="hint">Local credentials are browser-side demo records; they are not usable production secrets.</p></section>
      <section class="card"><h2>Test an endpoint</h2><form data-form="api-test" class="form-grid">
        ${select("schemeCode", "Scheme", state.schemes.map((item) => [item.code, `${item.code} — ${item.name}`]), schemeCode)}
        ${select("endpointId", "API operation", endpointOptions, selectedEndpoint.id)}
        ${field("method", "HTTP method", selectedEndpoint.method)}
        <div class="field full"><label for="path">Request path</label><input id="path" name="path" value="${esc(selectedEndpoint.path.replace("{schemeCode}", schemeCode))}" required></div>
        <div class="field full"><label for="body">Request body (JSON)</label><textarea id="body" name="body" class="mono">${esc(JSON.stringify(selectedEndpoint.body, null, 2))}</textarea></div>
        <div class="field full button-row"><button class="btn primary" type="submit">Send request</button><button type="button" class="btn" data-action="copy-curl">Copy cURL</button><a class="btn" data-nav href="${appHref(`/mli/${encodeURIComponent(schemeCode)}/applications`)}">Open MLI module</a></div>
      </form><div id="api-output" class="pre mono" style="margin-top:14px">Response output will appear here.</div></section>
    </div>
    <section class="card"><h2>Issued local test credentials</h2><div class="table-wrap"><table><thead><tr><th>MLI</th><th>Credential reference</th><th>Issued</th><th>Status</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="empty">No test credentials have been issued.</td></tr>`}</tbody></table></div></section>
    <section class="card"><h2>Available API operations</h2><div class="module-list">${endpoints.map((item) => `<a href="#${esc(item.id)}"><strong>${esc(item.method)} · ${esc(item.label)}</strong><div class="hint mono">${esc(item.path)}</div></a>`).join("")}</div></section>`;
}
