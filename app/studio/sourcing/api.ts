"use client";
import { post, readJson } from "../client";
import type { sourcingGet, sourcingPost } from "../../../lib/studio/sourcing/api";

export const endpoint = "/api/studio/sourcing";
type Section = "review" | "searches" | "duplicates" | "settings" | "lead";
type Get = ReturnType<typeof sourcingGet>;
export type ReviewData = Extract<Get, { rows: unknown }>;
export type SearchesData = Extract<Get, { searches: unknown }>;
export type DuplicatesData = Extract<Get, { groups: unknown }>;
export type SettingsData = Extract<Get, { weights: unknown }>;
export type LeadInsightData = Extract<Get, { enrichment: unknown }>;
export type Result<T extends string> = Awaited<ReturnType<typeof sourcingPost>> & { op?: T };

/** GET one section of the sourcing API. */
export async function load<T>(section: Section, query: Record<string, string | number> = {}, signal?: AbortSignal) {
  const q = new URLSearchParams({ section, ...Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)])) });
  return readJson<T>(await fetch(`${endpoint}?${q}`, { cache: "no-store", signal }));
}
export const act = <T = { message: string }>(body: Record<string, unknown>) => post<T>(endpoint, body);

export const download = (name: string, text: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
};
export const safeHref = (v: string) => (/^https?:\/\//i.test(v) ? v : undefined);
