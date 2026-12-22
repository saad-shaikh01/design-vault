import { z } from "zod";
import { all } from "../store";
import { references } from "../generate";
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
        ? e.message.slice(0, 240)
        : "Operation unavailable. Check server configuration and dependencies.";
  return json({ error }, 400);
};
export const text = z.string().trim().min(1).max(3000);
export function state(
  message = "",
  id = "",
  results?: unknown,
  source = "Google Maps",
) {
  return json({
    leads: all(),
    references,
    ...settingsState(),
    message,
    id,
    results,
    source,
    ...usageState(),
  });
}
