export const helpdeskCategories = [
  "API Access",
  "Scheme Configuration",
  "Submission",
  "Disbursement",
  "Claims & Recovery",
  "Account & Access",
  "Technical Issue",
  "Other",
] as const;

export const helpdeskPriorities = ["low", "medium", "high", "urgent"] as const;
export const helpdeskStatuses = ["open", "in_progress", "waiting_on_requester", "resolved", "closed"] as const;

export const helpdeskAgents = [
  { id: "agent-001", name: "Anita Rao", email: "anita.rao@ncgtc.in", role: "Platform support" },
  { id: "agent-002", name: "Rahul Menon", email: "rahul.menon@ncgtc.in", role: "Scheme operations" },
  { id: "agent-003", name: "Priya Shah", email: "priya.shah@ncgtc.in", role: "API and integrations" },
  { id: "agent-004", name: "Vikram Singh", email: "vikram.singh@ncgtc.in", role: "Claims and disbursement" },
] as const;

export function helpdeskAgent(agentId: string | null | undefined) {
  return helpdeskAgents.find((agent) => agent.id === agentId);
}