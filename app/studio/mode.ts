"use client";
import { useEffect, useState } from "react";

export type SendMode = "mock" | "live";
let cached: Promise<SendMode> | null = null;
const load = () =>
  (cached ??= fetch("/api/studio/messaging", { cache: "no-store" })
    .then((r) => r.json())
    .then((d: { mode?: SendMode }) => (d.mode === "live" ? "live" : "mock") as SendMode)
    .catch(() => "mock" as SendMode));

/** Whether email goes to a real provider ("live") or only to the local test outbox ("mock"). */
export function useSendMode(): SendMode {
  const [mode, setMode] = useState<SendMode>("mock");
  useEffect(() => {
    let on = true;
    const refresh = () => {
      cached = null;
      void load().then((m) => on && setMode(m));
    };
    refresh();
    window.addEventListener("studio:changed", refresh);
    return () => {
      on = false;
      window.removeEventListener("studio:changed", refresh);
    };
  }, []);
  return mode;
}
