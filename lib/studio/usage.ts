import { z } from "zod";
import { db, transaction } from "./store";

const services = [
  "places",
  "pagespeed",
  "lighthouse",
  "gemini",
  "groq",
  "ollama",
  "openai",
  "apify",
] as const;
export type Service = (typeof services)[number];
const rates = z.object({
  cap: z.number().int().nonnegative().optional(),
  free: z.number().int().nonnegative().optional(),
  perThousand: z.number().nonnegative().optional(),
  inputPerMillion: z.number().nonnegative().optional(),
  outputPerMillion: z.number().nonnegative().optional(),
});
function pricing(key: Service) {
  const fallback =
    key === "places"
      ? { cap: 1000, free: 1000, perThousand: 35 }
      : ["lighthouse", "ollama", "pagespeed"].includes(key)
        ? { perThousand: 0 }
        : {};
  try {
    return {
      ...fallback,
      ...rates.parse(JSON.parse(process.env.STUDIO_RATES || "{}")[key] || {}),
    };
  } catch {
    throw Error("Invalid STUDIO_RATES configuration");
  }
}
/** Configured rates and caps for a service (used for cost estimates). */
export const rateFor = pricing;
type Row = {
  service: Service;
  attempts: number;
  completed: number;
  input: number;
  output: number;
  metered: number;
};
const period = () => new Date().toISOString().slice(0, 7);
export function usage() {
  const month = period();
  const rows = db()
    .prepare("SELECT * FROM usage_month WHERE month=?")
    .all(month) as Row[];
  return {
    month,
    items: services.map((service) => {
      const { attempts, completed, input, output, metered } = rows.find(
        (r) => r.service === service,
      ) ?? { attempts: 0, completed: 0, input: 0, output: 0, metered: 0 };
      const { cap, free, perThousand, inputPerMillion, outputPerMillion } =
        pricing(service);
      const remaining =
        free === undefined ? null : Math.max(0, free - attempts);
      const estimated =
        attempts === 0
          ? 0
          : perThousand !== undefined
            ? (Math.max(0, attempts - (free ?? 0)) * perThousand) / 1000
            : inputPerMillion !== undefined &&
                outputPerMillion !== undefined &&
                metered === attempts
              ? (input * inputPerMillion + output * outputPerMillion) / 1e6
              : null;
      return {
        service,
        attempts,
        completed,
        input,
        output,
        cap,
        remaining,
        estimated,
      };
    }),
  };
}
export function reserve(service: Service, requests = 1) {
  const month = period(),
    cap = pricing(service).cap;
  transaction(() => {
    db()
      .prepare("INSERT OR IGNORE INTO usage_month(month,service) VALUES(?,?)")
      .run(month, service);
    const updated = db()
      .prepare(
        "UPDATE usage_month SET attempts=attempts+? WHERE month=? AND service=? AND attempts+?<=?",
      )
      .run(requests, month, service, requests, cap ?? Number.MAX_SAFE_INTEGER);
    if (!updated.changes)
      throw Error("Monthly Studio limit reached for " + service);
  });
  return (input?: number, output?: number) => {
    const metered = Number.isSafeInteger(input) && Number.isSafeInteger(output);
    db()
      .prepare(
        "UPDATE usage_month SET completed=completed+1,input=input+?,output=output+?,metered=metered+? WHERE month=? AND service=?",
      )
      .run(
        metered ? input! : 0,
        metered ? output! : 0,
        +metered,
        month,
        service,
      );
  };
}
