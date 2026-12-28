"use client";
import { useEffect, useState } from "react";

export type SendMode = "mock" | "live";
export type WhatsappMode = "mock" | "assisted" | "cloud";
type Status = { mode: SendMode; whatsapp: WhatsappMode };
let cached: Promise<Status> | null = null;
const load = () =>
  (cached ??= fetch("/api/studio/messaging", { cache: "no-store" })
    .then((r) => r.json())
    .then(
      (d: { mode?: SendMode; whatsapp?: { mode?: WhatsappMode } }): Status => ({
        mode: d.mode === "live" ? "live" : "mock",
        whatsapp: d.whatsapp?.mode === "cloud" || d.whatsapp?.mode === "assisted" ? d.whatsapp.mode : "mock",
      }),
    )
    .catch((): Status => ({ mode: "mock", whatsapp: "mock" })));

function useStatus(): Status {
  const [status, setStatus] = useState<Status>({ mode: "mock", whatsapp: "mock" });
  useEffect(() => {
    let on = true;
    const refresh = () => {
      cached = null;
      void load().then((m) => on && setStatus(m));
    };
    refresh();
    window.addEventListener("studio:changed", refresh);
    return () => {
      on = false;
      window.removeEventListener("studio:changed", refresh);
    };
  }, []);
  return status;
}

/** Whether email goes to a real provider ("live") or only to the local test outbox ("mock"). */
export const useSendMode = (): SendMode => useStatus().mode;
/** How WhatsApp works right now: "mock" (nothing delivered), "assisted" (owner presses Send in WhatsApp) or "cloud" (live API). */
export const useWhatsappMode = (): WhatsappMode => useStatus().whatsapp;
