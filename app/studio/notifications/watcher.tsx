"use client";
import { useEffect, useState } from "react";

const POLL_MS = 45_000;
/**
 * Unread count for the sidebar badge. While a Studio tab is open it also shows alerts the owner switched on for
 * "Browser" with the Notification API (only if the browser permission was granted; titles are fixed words).
 */
export function useUnread(enabled = true) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!enabled) return; // teammates have no access to the owner's alert feed
    let live = true;
    const load = () =>
      fetch("/api/studio/notifications?feed=1", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { unread: number; alerts: { id: string; title: string; body: string; link: string }[] } | null) => {
          if (!live || !d) return;
          setUnread(d.unread);
          if (typeof Notification !== "undefined" && Notification.permission === "granted")
            for (const a of d.alerts) {
              const n = new Notification(a.title, { body: a.body, tag: a.id });
              n.onclick = () => {
                window.focus();
                window.location.href = a.link;
              };
            }
        })
        .catch(() => {});
    load();
    const t = window.setInterval(load, POLL_MS);
    window.addEventListener("studio:changed", load);
    window.addEventListener("studio:notifications", load);
    return () => {
      live = false;
      window.clearInterval(t);
      window.removeEventListener("studio:changed", load);
      window.removeEventListener("studio:notifications", load);
    };
  }, [enabled]);
  return enabled ? unread : 0;
}
