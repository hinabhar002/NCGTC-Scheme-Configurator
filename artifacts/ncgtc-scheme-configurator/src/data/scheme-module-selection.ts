import type { Scheme, SchemeSection } from "../store/schema";

export interface SchemeModuleOption {
  key: string;
  flow: string;
  description: string;
}

const blankSchemeModules = [
  "New CG",
  "Continuity CG",
  "Update CG",
  "Disbursement",
  "NPA Marking",
  "NPA Standardization",
  "Claim",
  "Recovery / Refund",
  "Payment Details",
  "Extension Guarantee Details",
];

function normalizeFlow(value: unknown): string {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function moduleCategory(value: unknown): string {
  const normalized = normalizeFlow(value).replace(/^schemeworkflow/, "");
  if (normalized.includes("newcg") || normalized.includes("newguarantee")) return "newcg";
  if (normalized.includes("npa") && normalized.includes("standard")) return "npastandardization";
  if (normalized.includes("npa")) return "npa";
  if (normalized.includes("claim")) return "claim";
  if (normalized.includes("recovery") || normalized.includes("refund")) return "recoveryrefund";
  if (normalized.includes("disbursement")) return "disbursement";
  if (normalized.includes("payment")) return "payment";
  if (normalized.includes("extension")) return "extensionguarantee";
  return normalized;
}

function moduleDescription(flow: string): string {
  return `Configure fields and validation for ${flow}.`;
}

export function getSchemeModuleOptions(scheme?: Scheme): SchemeModuleOption[] {
  const flows: string[] = [];
  const addFlow = (value: unknown) => {
    const flow = String(value || "").trim();
    if (flow && !flows.some((candidate) => normalizeFlow(candidate) === normalizeFlow(flow))) flows.push(flow);
  };

  if (!scheme) {
    blankSchemeModules.forEach(addFlow);
  } else {
    for (const section of scheme.sections || []) {
      if (!section.title.toLowerCase().includes("operational workflow")) continue;
      for (const item of section.items || []) addFlow(item?.title);
    }
    for (const field of scheme.fields || []) addFlow(field.flow || "General Submission");
    for (const table of scheme.dataTables || []) addFlow(table.workflow);
    if (flows.length === 0) blankSchemeModules.forEach(addFlow);
  }

  return flows.map((flow) => ({
    key: normalizeFlow(flow),
    flow,
    description: moduleDescription(flow),
  }));
}

export function filterSchemeToModules(scheme: Scheme, selectedFlows: string[]): Scheme {
  const selected = new Set(selectedFlows.map(normalizeFlow));
  const selectedCategories = new Set(selectedFlows.map(moduleCategory));
  const sourceFlowKeys = new Set(getSchemeModuleOptions(scheme).map((option) => normalizeFlow(option.flow)));
  const selectedFlow = (value: unknown) => selected.has(normalizeFlow(value));
  const validationBelongsToSelection = (moduleId: string) => {
    const flowToken = normalizeFlow(moduleId).replace(/^schemeworkflow/, "");
    return selected.has(flowToken) || selectedCategories.has(moduleCategory(moduleId));
  };

  const sections: SchemeSection[] = (scheme.sections || []).map((section) => {
    const isWorkflowSection = section.title.toLowerCase().includes("operational workflow");
    if (isWorkflowSection) {
      return {
        ...section,
        items: (section.items || []).filter((item) => selectedFlow(item?.title)),
      };
    }
    if (section.type === "timeline" && section.items?.some((item) => sourceFlowKeys.has(normalizeFlow(item?.title)))) {
      return {
        ...section,
        items: section.items.filter((item) => !sourceFlowKeys.has(normalizeFlow(item?.title)) || selectedFlow(item?.title)),
      };
    }
    return section;
  });

  const workflowSectionIndex = sections.findIndex((section) => section.title.toLowerCase().includes("operational workflow"));
  if (workflowSectionIndex >= 0) {
    sections[workflowSectionIndex] = {
      ...sections[workflowSectionIndex],
      items: selectedFlows.map((flow) => ({ title: flow, description: `Workflow enabled for this scheme.` })),
    };
  } else if (selectedFlows.length) {
    sections.push({
      id: "section-operational-workflows",
      type: "featureCards",
      title: "Operational workflows",
      description: "Configure each transaction and servicing workflow as an independent module.",
      items: selectedFlows.map((flow) => ({ title: flow, description: "Workflow enabled for this scheme." })),
      displayOrder: Math.max(0, ...sections.map((section) => section.displayOrder)) + 1,
      visible: true,
    });
  }

  return {
    ...scheme,
    sections,
    fields: (scheme.fields || []).filter((field) => selectedFlow(field.flow || "General Submission")),
    dataTables: (scheme.dataTables || []).filter((table) => selectedFlow(table.workflow)),
    moduleValidations: (scheme.moduleValidations || []).filter((rule) => validationBelongsToSelection(rule.moduleId)),
    inputChannels: (scheme.inputChannels || []).map((channel) => ({
      ...channel,
      workflows: selectedFlows.join(", "),
    })),
  };
}
