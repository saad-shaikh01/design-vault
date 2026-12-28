import { z } from "zod";
import { db } from "../store";
import { listTemplates } from "../messaging/templates";
import { messagingStatus } from "../messaging/api";
import { logReply } from "../messaging/reply";
import {
  counts,
  deleteSequence,
  duplicateSequence,
  getSequence,
  listSequences,
  saveSequence,
} from "./model";
import { requireChecklist } from "../compliance/checklist";
import { approvalPlan, approveBatch, enroll, listEnrollments } from "./enroll";
import { stopLeadSequences } from "./stop";
import { setPaused, tick, workerStatus } from "./worker";
import { resolveIds } from "../api/bulk";

export function sequencesGet(q: URLSearchParams) {
  const sequences = listSequences().map((s) => ({ ...s, counts: counts(s.id) }));
  const picked = q.get("sequence") ?? "";
  const out: Record<string, unknown> = {
    sequences,
    templates: listTemplates()
      .filter((t) => t.active)
      .map((t) => ({ id: t.id, name: t.name, channel: t.channel, kind: t.kind })),
    worker: workerStatus(),
    messaging: lite(),
  };
  if (picked && sequences.some((s) => s.id === picked))
    out.enrollments = listEnrollments(picked, Number(q.get("page")) || 1, Number(q.get("size")) || 25, q.get("status") ?? "");
  return out as {
    sequences: typeof sequences;
    templates: { id: string; name: string; channel: "email" | "whatsapp"; kind: string }[];
    worker: ReturnType<typeof workerStatus>;
    messaging: ReturnType<typeof lite>;
    enrollments?: ReturnType<typeof listEnrollments>;
  };
}
function lite() {
  const m = messagingStatus();
  return { mode: m.mode, ready: m.ready, caps: m.caps, whatsappMode: m.whatsapp.mode };
}
const noun = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export async function sequencesPost(b: Record<string, unknown>, origin: string) {
  const op = z.string().parse(b.op);
  const id = () => z.string().min(1).max(80).parse(b.sequenceId ?? b.id);
  let message = "";
  if (op === "save") {
    const s = saveSequence(b);
    message = `Sequence “${s.name}” saved`;
    return { message, id: s.id, ...sequencesGet(new URLSearchParams({ sequence: s.id })) };
  }
  if (op === "duplicate") {
    const s = duplicateSequence(id());
    return { message: `Copy created as “${s.name}”. It is switched off.`, id: s.id, ...sequencesGet(new URLSearchParams({ sequence: s.id })) };
  }
  if (op === "toggle") {
    const s = getSequence(id());
    const on = z.boolean().parse(b.active);
    db().prepare("UPDATE sequences SET active=? WHERE id=?").run(+on, s.id);
    message = on ? `“${s.name}” is on` : `“${s.name}” is off. Running leads wait until you turn it on.`;
  } else if (op === "delete") {
    deleteSequence(id());
    message = "Sequence deleted";
  } else if (op === "enroll") {
    const ids = resolveIds({
      ids: Array.isArray(b.ids) ? (b.ids as string[]) : undefined,
      query: typeof b.query === "string" ? b.query : undefined,
    });
    const r = enroll(id(), ids);
    message = `${noun(r.changed, "lead")} added, waiting for your approval${r.skipped ? ` · ${r.skipped} skipped` : ""}`;
    return { message, result: r, ...sequencesGet(new URLSearchParams({ sequence: id() })) };
  } else if (op === "plan") return approvalPlan(id());
  else if (op === "approve") {
    requireChecklist(id(), b.checklist);
    const r = approveBatch(id(), new Date(), Array.isArray(b.leadIds) ? (b.leadIds as string[]) : undefined);
    message = `${noun(r.approved, "lead")} approved: the first steps are scheduled by the worker${r.stopped ? ` · ${r.stopped} stopped (no longer eligible)` : ""}`;
  } else if (op === "stop") {
    const n = stopLeadSequences(z.string().min(1).parse(b.leadId), "stopped by owner", new Date(), id());
    message = n ? "Lead removed from the sequence. Its unsent messages were cancelled." : "That lead is not running this sequence";
  } else if (op === "pause" || op === "resume") {
    setPaused(op === "pause");
    message = op === "pause" ? "Automatic sending paused" : "Automatic sending resumed";
  } else if (op === "run") {
    const r = await tick({ origin });
    message = r.skipped === "paused" ? "Paused: nothing was processed" : r.skipped === "locked" ? "The worker is busy. Try again in a moment." : `Checked now · ${r.scheduled} scheduled, ${r.tasks} WhatsApp tasks, ${r.sent} sent, ${r.stopped} stopped`;
    return { message, result: r, ...sequencesGet(new URLSearchParams(typeof b.sequence === "string" ? { sequence: b.sequence } : {})) };
  } else if (op === "log-reply") {
    const r = logReply(b);
    message = r.stopped ? "Reply logged. The sequence was stopped." : "Reply logged";
  } else throw Error("Action unavailable");
  return { message, ...sequencesGet(new URLSearchParams(typeof b.sequence === "string" ? { sequence: b.sequence } : typeof b.sequenceId === "string" ? { sequence: b.sequenceId } : {})) };
}
