import { z } from "zod";
import { available } from "../ai";
import { db, get } from "../store";
import { usage } from "../usage";
import { bestTime } from "./besttime";
import { run, plan } from "./engine";
import { OBJECTIONS } from "./local";
import { getAssist, saveAssist } from "./settings";

const confirm = z.object({ hash: z.string().max(100).optional(), cost: z.boolean().optional() }).default({});

function state(leadId?: string) {
  const s = getAssist();
  const month = new Date().toISOString().slice(0, 7);
  const used = (db().prepare("SELECT count(*) n FROM assist_log WHERE month=? AND provider!='local' AND status!='blocked'").get(month) as { n: number }).n;
  const u = usage();
  return {
    settings: s,
    // names and models only: keys are never read into a response
    providers: available().map((p) => ({ ...p, usage: u.items.find((i) => i.service === p.id) ?? null })),
    used,
    objections: OBJECTIONS,
    bestTime: bestTime(),
    replies: leadId
      ? (
          db()
            .prepare("SELECT id,body,COALESCE(received_at,created_at) at FROM messages WHERE lead_id=? AND kind='reply' ORDER BY at DESC LIMIT 10")
            .all(get(leadId).id) as { id: string; body: string; at: string }[]
        ).map((m) => ({ id: m.id, at: m.at, text: m.body.replace(/\s+/g, " ").slice(0, 400) }))
      : [],
  };
}

export const assistGet = (q: URLSearchParams) => state(q.get("leadId") ? z.uuid().parse(q.get("leadId")) : undefined);

export async function assistPost(b: Record<string, unknown>) {
  switch (b.op) {
    case "settings":
      saveAssist(b.settings);
      return { ...state(), message: "AI assistance settings saved" };
    case "plan":
      return { plan: plan(b.request) };
    case "run":
      return { output: await run(b.request, confirm.parse(b.confirm)) };
    default:
      throw Error("Unknown action");
  }
}
