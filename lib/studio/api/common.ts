import { z } from "zod";
import { AsyncLocalStorage } from "node:async_hooks";
import { all, get } from "../store";
import { references } from "../generate";
import { redact } from "../security/redact";
import { settingsState } from "./settings";
import { usageState } from "./usage";

export const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export const fail = (e: unknown) => {
  const error =
    e instanceof z.ZodError
      ? e.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
      : e instanceof Error &&
          !/SQLITE|ENOENT|ffmpeg|fetch failed|JSON|spawn|executable|launch|database|unknown error/i.test(
            e.message,
          )
        ? redact(e.message).slice(0, 240)
        : "Operation unavailable. Check server configuration and dependencies.";
  return json({ error }, 400);
};
/**
 * Lean responses skip the full lead list (route components fetch what they need from
 * their own endpoints). Opt in with `lean: true` in the POST body or `?lean=1` on GET.
 */
export const lean = new AsyncLocalStorage<boolean>();
export const text = z.string().trim().min(1).max(3000);
export function state(
  message = "",
  id = "",
  results?: unknown,
  source = "Google Maps",
) {
  return json({
    ...(lean.getStore()
      ? { lead: id ? get(id) : undefined }
      : { leads: all() }),
    references,
    ...settingsState(),
    message,
    id,
    results,
    source,
    ...usageState(),
  });
}
