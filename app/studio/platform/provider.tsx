"use client";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Palette } from "./palette";
import { Shortcuts } from "./shortcuts";
import "./platform.css";

export type Prefs = { theme: "light" | "dark" | "system"; density: "comfortable" | "compact" };
export type Me = { id: string; name: string; email: string; role: "owner" | "sales" | "viewer"; roleLabel: string; roleHelp: string; via: "basic" | "session"; prefs: Prefs };
type Ctx = {
  me?: Me;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  install?: () => Promise<void>;
  signOut: () => Promise<void>;
  openPalette: () => void;
  openHelp: () => void;
};
const fallback: Prefs = { theme: "light", density: "comfortable" };
const Context = createContext<Ctx>({ prefs: fallback, setPrefs() {}, async signOut() {}, openPalette() {}, openHelp() {} });
export const usePlatform = () => useContext(Context);

const CACHE = "studio-prefs";
const csrfCookie = () => /(?:^|;\s*)studio_csrf=([^;]+)/.exec(document.cookie)?.[1] ?? "";
/**
 * Teammates sign in with a cookie session, so every change request must repeat the per-session CSRF value
 * (double submit). Installed once for the whole app so the existing fetch calls keep working unchanged.
 * The owner's Basic login has no such cookie and sends nothing extra.
 */
if (typeof window !== "undefined" && !(window as unknown as { __studioCsrf?: boolean }).__studioCsrf) {
  (window as unknown as { __studioCsrf?: boolean }).__studioCsrf = true;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      const csrf = csrfCookie();
      if (csrf && url.origin === location.origin) {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (!headers.has("x-csrf-token")) headers.set("x-csrf-token", csrf);
        return original(input, { ...init, headers });
      }
    }
    return original(input, init);
  };
}

type Install = Event & { prompt: () => Promise<void> };

/** Role, saved preferences (theme, table density), installable app, keyboard shortcuts and the command palette. */
export function PlatformProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me>();
  const [prefs, setLocal] = useState<Prefs>(fallback);
  const [dark, setDark] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const deferred = useRef<Install | undefined>(undefined);
  const [canInstall, setCanInstall] = useState(false);

  useEffect(() => {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the cache is only readable in the browser, after hydration
      if (c) setLocal({ ...fallback, ...c });
    } catch {
      /* no cache */
    }
    let live = true;
    fetch("/api/studio/me", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Me>) : undefined))
      .then((m) => {
        if (!live || !m) return;
        setMe(m);
        setLocal(m.prefs);
        localStorage.setItem(CACHE, JSON.stringify(m.prefs));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // "system" follows the operating system and updates live
  useEffect(() => {
    const q = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setDark(prefs.theme === "dark" || (prefs.theme === "system" && q.matches));
    apply();
    q.addEventListener("change", apply);
    return () => q.removeEventListener("change", apply);
  }, [prefs.theme]);

  // installable app: keep the browser's prompt until the owner asks for it, register the offline shell worker
  useEffect(() => {
    const before = (e: Event) => {
      e.preventDefault();
      deferred.current = e as Install;
      setCanInstall(true);
    };
    const done = () => {
      deferred.current = undefined;
      setCanInstall(false);
    };
    window.addEventListener("beforeinstallprompt", before);
    window.addEventListener("appinstalled", done);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/studio-sw.js", { scope: "/studio" }).catch(() => {});
    return () => {
      window.removeEventListener("beforeinstallprompt", before);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setLocal((cur) => {
      const next = { ...cur, ...p };
      localStorage.setItem(CACHE, JSON.stringify(next));
      fetch("/api/studio/me", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefs: next }) }).catch(() => {});
      return next;
    });
  }, []);
  const install = useCallback(async () => {
    const e = deferred.current;
    if (!e) return;
    await e.prompt();
    deferred.current = undefined;
    setCanInstall(false);
  }, []);
  const signOut = useCallback(async () => {
    await fetch("/api/studio/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "logout" }) }).catch(() => {});
    router.push("/studio/login");
  }, [router]);
  const openPalette = useCallback(() => setPalette(true), []);
  const openHelp = useCallback(() => setHelp(true), []);

  const value = useMemo<Ctx>(
    () => ({ me, prefs, setPrefs, install: canInstall ? install : undefined, signOut, openPalette, openHelp }),
    [me, prefs, setPrefs, canInstall, install, signOut, openPalette, openHelp],
  );
  return (
    <Context.Provider value={value}>
      <div className="studio" data-theme={dark ? "dark" : "light"} data-density={prefs.density} data-role={me?.role}>
        {children}
      </div>
      <Shortcuts help={help} setHelp={setHelp} openPalette={openPalette} />
      <Palette open={palette} setOpen={setPalette} />
    </Context.Provider>
  );
}
