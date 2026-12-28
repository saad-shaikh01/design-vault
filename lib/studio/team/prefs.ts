import { db } from "../store";
import type { Principal } from "../auth";

export type Prefs = { theme: "light" | "dark" | "system"; density: "comfortable" | "compact" };
export const defaultPrefs: Prefs = { theme: "light", density: "comfortable" };
export function cleanPrefs(raw: unknown, base: Prefs = defaultPrefs): Prefs {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    theme: o.theme === "dark" || o.theme === "light" || o.theme === "system" ? o.theme : base.theme,
    density: o.density === "compact" || o.density === "comfortable" ? o.density : base.density,
  };
}
const OWNER_KEY = "owner_prefs";
export function getPrefs(p: Principal): Prefs {
  try {
    if (p.via === "basic") {
      const r = db().prepare("SELECT value FROM studio_settings WHERE name=?").get(OWNER_KEY) as { value: string } | undefined;
      return cleanPrefs(r ? JSON.parse(r.value) : {});
    }
    const r = db().prepare("SELECT prefs FROM users WHERE id=?").get(p.id) as { prefs: string } | undefined;
    return cleanPrefs(r ? JSON.parse(r.prefs) : {});
  } catch {
    return defaultPrefs;
  }
}
export function setPrefs(p: Principal, raw: unknown): Prefs {
  const next = cleanPrefs(raw, getPrefs(p));
  if (p.via === "basic")
    db().prepare("INSERT INTO studio_settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(OWNER_KEY, JSON.stringify(next));
  else db().prepare("UPDATE users SET prefs=? WHERE id=?").run(JSON.stringify(next), p.id);
  return next;
}
