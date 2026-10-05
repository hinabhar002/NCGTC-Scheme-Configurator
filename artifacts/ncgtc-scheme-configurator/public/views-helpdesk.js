import { appHref, dateLabel, esc, helpdeskSession, state, statusPill, today, uid } from "./state.js";

const categories = ["API Access", "Scheme Configuration", "Submission", "Account Access", "Other"];
const priorities = ["low", "medium", "high", "urgent"];
const statuses = ["open", "in_progress", "waiting_on_requester", "resolved", "closed"];

function ticketCard(ticket) {
  return `<a class="module-list" data-nav href="${appHref(`/it-helpdesk?ticket=${encodeURIComponent(ticket.id)}`)}"><span class="scheme-card" style="min-height:0"><span class="row" style="justify-content:space-between">${statusPill(ticket.status)}<span class="pill blue">${esc(ticket.priority)}</span></span><strong style="margin-top:12px">${esc(ticket.subject)}</strong><span class="hint">${esc(ticket.id)} · ${esc(ticket.category)} · ${dateLabel(ticket.createdAt)}</span><span class="hint">${esc(ticket.requesterEmail || "No requester email")}</span></span></a>`;
}

export function renderHelpdesk() {
  const session = helpdeskSession();
  const params = new URLSearchParams(location.search);
  const view = params.get("view");
  const selectedId = params.get("ticket");
  let tickets = [...state.tickets].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  if (view === "mine") tickets = tickets.filter((ticket) => (ticket.assignee || "").toLowerCase() === String(session?.displayName || "").toLowerCase());
  const selected = tickets.find((ticket) => ticket.id === selectedId) || (selectedId ? state.tickets.find((ticket) => ticket.id === selectedId) : null);
  const selectedView = selected ? `<section class="card"><div class="workspace-header"><div><span class="pill blue">${esc(selected.id)}</span><h2 style="margin:12px 0 5px">${esc(selected.subject)}</h2><p>${esc(selected.category)} · ${esc(selected.priority)} · ${dateLabel(selected.createdAt)}</p></div>
      <select data-change="ticket-status" data-id="${esc(selected.id)}">${statuses.map((status) => `<option value="${status}" ${selected.status === status ? "selected" : ""}>${status.replaceAll("_", " ")}</option>`).join("")}</select>
    </div><div class="detail-grid"><div><h3>Request details</h3><p>${esc(selected.description || "")}</p><div class="detail-list">
      <div><span class="hint">Requester</span><br><strong>${esc(selected.requesterName || "—")}</strong> · ${esc(selected.requesterEmail || "—")}</div>
      <div><span class="hint">Scheme</span><br><strong>${esc(selected.schemeCode || "—")}</strong></div>
      <div><span class="hint">Assigned to</span><br><strong>${esc(selected.assignee || "Unassigned")}</strong></div>
      <div><span class="hint">Attachments</span><br>${(selected.attachments || []).map((file) => file.dataUrl ? `<a href="${file.dataUrl}" download="${esc(file.name)}">${esc(file.name)}</a>` : esc(file.name)).join(", ") || "None"}</div>
    </div><form data-form="ticket-comment" class="form-grid" style="margin-top:16px"><input type="hidden" name="ticketId" value="${esc(selected.id)}"><div class="field full"><label for="comment">Add a comment</label><textarea id="comment" name="comment" required></textarea></div><div class="field full"><button class="btn primary" type="submit">Add comment</button></div></form>
      </div><aside><h3>Conversation</h3>${(selected.comments || []).length ? `<div class="detail-list">${selected.comments.map((comment) => `<div><strong>${esc(comment.author || session?.displayName || "Operator")}</strong><span class="hint"> · ${dateLabel(comment.createdAt)}</span><p>${esc(comment.body)}</p></div>`).join("")}</div>` : `<p class="hint">No comments yet.</p>`}</aside></div>
    </section>` : `<section class="card"><h2>Ticket queue</h2><p class="hint">${view === "mine" ? "Tickets assigned to you." : "Select a ticket to review, or create a new support request."}</p>${tickets.length ? `<div class="scheme-grid">${tickets.map(ticketCard).join("")}</div>` : `<div class="empty">No tickets in this view.</div>`}</section>`;
  const queueStats = [
    ["Open", state.tickets.filter((ticket) => ticket.status === "open").length, "New requests"],
    ["In progress", state.tickets.filter((ticket) => ticket.status === "in_progress").length, "Being worked on"],
    ["Waiting", state.tickets.filter((ticket) => ticket.status === "waiting_on_requester").length, "Requester response"],
    ["Resolved", state.tickets.filter((ticket) => ticket.status === "resolved" || ticket.status === "closed").length, "Completed tickets"]
  ];
  return `<div class="admin-shell helpdesk-shell" style="grid-template-columns:230px minmax(0,1fr);min-height:calc(100vh - 64px)">
    <aside class="sidebar helpdesk-sidebar"><div class="sidebar-brand"><strong>Support operations</strong></div><nav aria-label="Support workspace">
      <a data-nav href="${appHref("/it-helpdesk")}" class="${!view ? "active" : ""}">Ticket workspace</a>
      <a data-nav href="${appHref("/it-helpdesk?view=mine")}" class="${view === "mine" ? "active" : ""}">My assigned tickets</a>
      <a data-nav href="${appHref("/")}">Return to directory</a>
    </nav><div class="sidebar-bottom"><span class="hint">Support queue</span><p class="hint">Track issues from intake to resolution and keep scheme owners informed.</p></div></aside>
    <main class="workspace"><div class="workspace-header"><div><p class="helpdesk-eyebrow">SUPPORT OPERATIONS</p><h1 class="page-title">IT Helpdesk</h1><p>${esc(session?.displayName || "Helpdesk operator")} · Support workspace</p></div><button class="btn primary" data-action="new-ticket">Create ticket</button></div>
      <div class="stat-grid helpdesk-stats">${queueStats.map(([label, value, detail]) => `<div class="stat"><span>${esc(label)}</span><strong>${value}</strong><small>${esc(detail)}</small></div>`).join("")}</div>
      <div id="ticket-create" class="card hidden"><h2>New support ticket</h2><form data-form="ticket-create" class="form-grid">
        <div class="field full"><label for="subject">Subject *</label><input id="subject" name="subject" required></div>
        <div class="field"><label for="category">Category</label><select id="category" name="category">${categories.map((item) => `<option>${esc(item)}</option>`).join("")}</select></div>
        <div class="field"><label for="priority">Priority</label><select id="priority" name="priority">${priorities.map((item) => `<option value="${item}" ${item === "medium" ? "selected" : ""}>${item}</option>`).join("")}</select></div>
        <div class="field"><label for="requesterName">Requester name</label><input id="requesterName" name="requesterName" value="${esc(session?.displayName || "")}"></div>
        <div class="field"><label for="requesterEmail">Requester email</label><input id="requesterEmail" name="requesterEmail" type="email"></div>
        <div class="field"><label for="schemeCode">Scheme code</label><input id="schemeCode" name="schemeCode"></div>
        <div class="field"><label for="assignee">Assigned to</label><input id="assignee" name="assignee" value="${esc(session?.displayName || "")}"></div>
        <div class="field full"><label for="description">Description *</label><textarea id="description" name="description" required></textarea></div>
        <div class="field full"><label for="attachments">Attachments</label><input id="attachments" name="attachments" type="file" multiple><span class="hint">Files are stored in this browser only.</span></div>
        <div class="field full button-row"><button class="btn primary" type="submit">Create ticket</button><button class="btn" type="button" data-action="cancel-ticket">Cancel</button></div>
      </form></div>
      ${selectedView}
    </main>
  </div>`;
}
