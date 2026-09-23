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

const slaHoursByPriority: Record<string, number> = {
  low: 120,
  medium: 72,
  high: 48,
  urgent: 24,
};

const slaCapHoursByCategory: Record<string, number> = {
  "API Access": 48,
  "Technical Issue": 48,
  Submission: 72,
  Disbursement: 72,
  "Claims & Recovery": 72,
  "Account & Access": 72,
  "Scheme Configuration": 72,
  Other: 120,
};

export function helpdeskSlaHours(priority: string, category: string): number {
  return Math.min(slaHoursByPriority[priority] ?? slaHoursByPriority.medium, slaCapHoursByCategory[category] ?? Number.POSITIVE_INFINITY);
}

export function calculateHelpdeskSlaDueAt(createdAt: Date, priority: string, category: string): Date {
  return new Date(createdAt.getTime() + helpdeskSlaHours(priority, category) * 60 * 60 * 1000);
}

export const helpdeskAgents = [
  { id: "agent-001", name: "Anita Rao", email: "anita.rao@ncgtc.in", role: "Platform support" },
  { id: "agent-002", name: "Rahul Menon", email: "rahul.menon@ncgtc.in", role: "Scheme operations" },
  { id: "agent-003", name: "Priya Shah", email: "priya.shah@ncgtc.in", role: "API and integrations" },
  { id: "agent-004", name: "Vikram Singh", email: "vikram.singh@ncgtc.in", role: "Claims and disbursement" },
] as const;

export function helpdeskAgent(agentId: string | null | undefined) {
  return helpdeskAgents.find((agent) => agent.id === agentId);
}