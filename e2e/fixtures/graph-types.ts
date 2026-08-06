const seededAt = "2026-01-01T00:00:00.000Z";

export const relationTypesTestData = [
  {
    id: "e2e-reading-order",
    name: "e2e-reading-order",
    descriptionMarkdown: "Playwright fixture relation.",
    colorMain: "#0f766e",
    sortOrder: 10,
    isSelectable: true,
    createdAt: seededAt,
    updatedAt: seededAt,
  },
] as const;

export const groupTypesTestData = [
  {
    id: "e2e-section",
    name: "e2e-section",
    descriptionMarkdown: "Playwright fixture group.",
    colorMain: "#2563eb",
    sortOrder: 10,
    isSelectable: true,
    createdAt: seededAt,
    updatedAt: seededAt,
  },
  {
    id: "e2e-cluster",
    name: "e2e-cluster",
    descriptionMarkdown: "Playwright fixture group.",
    colorMain: "#7c3aed",
    sortOrder: 20,
    isSelectable: true,
    createdAt: seededAt,
    updatedAt: seededAt,
  },
] as const;
