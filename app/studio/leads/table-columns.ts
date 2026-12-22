import { useSyncExternalStore } from "react";

export const columnKeys = [
  "stage",
  "website",
  "score",
  "contact",
  "industry",
  "city",
  "source",
  "tags",
  "activity",
  "next",
  "created",
] as const;
export type ColumnKey = (typeof columnKeys)[number];
export const columnLabels: Record<ColumnKey, string> = {
  stage: "Stage",
  website: "Website",
  score: "Score",
  contact: "Contact",
  industry: "Industry",
  city: "City",
  source: "Source",
  tags: "Tags",
  activity: "Activity",
  next: "Next action",
  created: "Created",
};
export const defaultColumns: ColumnKey[] = [
  "stage",
  "website",
  "score",
  "contact",
  "activity",
  "next",
];
const storeKey = "studio.leads.columns";
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: ColumnKey[] } | undefined;

/** Parses a stored column list, dropping unknown keys; falls back to the defaults. */
export function parseColumns(raw: string | null): ColumnKey[] {
  try {
    const list = JSON.parse(raw ?? "null");
    if (Array.isArray(list)) {
      const keep = columnKeys.filter((k) => list.includes(k));
      if (keep.length) return keep;
    }
  } catch {
    /* ignore a corrupt value */
  }
  return defaultColumns;
}
function snapshot() {
  const raw = localStorage.getItem(storeKey);
  if (cached?.raw !== raw) cached = { raw, value: parseColumns(raw) };
  return cached.value;
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
};
export function setColumns(next: ColumnKey[]) {
  localStorage.setItem(storeKey, JSON.stringify(next));
  listeners.forEach((fn) => fn());
}
/** Visible table columns, persisted in localStorage and shared across tabs. */
export const useColumns = () =>
  useSyncExternalStore(subscribe, snapshot, () => defaultColumns);
