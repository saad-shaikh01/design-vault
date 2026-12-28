"use client";
import { useSyncExternalStore } from "react";
import "./crm.css";

/** Tag colour names come from a fixed palette on the server; the chip only reads them as a data attribute. */
export const palette = ["slate", "red", "orange", "amber", "green", "teal", "blue", "violet", "pink"] as const;
export type Colour = (typeof palette)[number];

let colours: Record<string, Colour> = {};
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Loads tag colours once per page load; `refreshTagColours` re-reads after a change. */
export function refreshTagColours() {
  return fetch("/api/studio/crm?part=tags", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { tags: [] }))
    .then((d: { tags: { name: string; colour: Colour }[] }) => {
      colours = Object.fromEntries(d.tags.map((t) => [t.name.toLowerCase(), t.colour]));
      emit();
    })
    .catch(() => {});
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  if (!started) {
    started = true;
    void refreshTagColours();
  }
  return () => void listeners.delete(l);
};
const snapshot = () => colours;
const server = () => ({}) as Record<string, Colour>;

export function useTagColours() {
  return useSyncExternalStore(subscribe, snapshot, server);
}
export function colourOf(map: Record<string, Colour>, name: string): Colour {
  return map[name.toLowerCase()] ?? "slate";
}

export function TagChip({ name, className = "" }: { name: string; className?: string }) {
  const map = useTagColours();
  return (
    <span className={"crm-chip " + className} data-colour={colourOf(map, name)}>
      {name}
    </span>
  );
}
