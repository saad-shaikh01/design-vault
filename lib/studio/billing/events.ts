import { db } from "../store";
export function billingEvent(entity: "proposal" | "invoice" | "payment" | "package" | "recurring", id: string, action: string, detail = "", now = new Date()) {
  db()
    .prepare("INSERT INTO billing_events(ts,entity,entity_id,action,detail) VALUES(?,?,?,?,?)")
    .run(now.toISOString(), entity, id, action, detail.slice(0, 500));
}
export function eventsFor(entity: string, id: string) {
  return db()
    .prepare("SELECT ts,action,detail FROM billing_events WHERE entity=? AND entity_id=? ORDER BY id DESC LIMIT 100")
    .all(entity, id) as { ts: string; action: string; detail: string }[];
}
