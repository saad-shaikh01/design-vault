import { z } from "zod";
import { principalOf } from "../../../../lib/studio/auth";
import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { db } from "../../../../lib/studio/store";
import { SCOPES, createKey, listKeys, revokeKey, scopeHelp } from "../../../../lib/studio/platform/apikeys";
import { EVENTS, createEndpoint, deleteEndpoint, eventHelp, listDeliveries, listEndpoints, processDeliveries, retryDelivery, rotateSecret, sendTest, updateEndpoint } from "../../../../lib/studio/platform/webhooks";
import { getOffsite, listRuns, offsiteDue, runOffsite, s3Credentials, saveOffsite } from "../../../../lib/studio/platform/offsite";

const actor = (r: Request) => {
  const p = principalOf(r)!;
  return { id: p.id, name: p.name, role: p.role };
};
const state = () => ({
  keys: listKeys(),
  scopes: SCOPES.map((s) => ({ id: s, help: scopeHelp[s] })),
  webhooks: listEndpoints(),
  events: EVENTS.map((e) => ({ id: e, help: eventHelp[e] })),
  deliveries: listDeliveries(40),
  offsite: { config: getOffsite(), runs: listRuns(10), due: offsiteDue(), s3Configured: !!s3Credentials() },
});
/** Owner only. Secrets are never part of this payload; they are returned once, in the response that creates them. */
export const GET = (r: Request) => ownerGet(r, () => state());
export const POST = (r: Request) =>
  ownerPost(r, async (b) => {
    const a = actor(r);
    const id = () => z.string().min(1).max(80).parse(b.id);
    let message = "";
    let secret: { label: string; value: string } | undefined;
    switch (b.op) {
      case "key-create": {
        const k = createKey(a, { name: String(b.name ?? ""), scopes: Array.isArray(b.scopes) ? b.scopes.map(String) : [], days: Number(b.days) || undefined });
        secret = { label: "API key", value: k.key };
        message = "Key created. Copy it now: it is not shown again.";
        break;
      }
      case "key-revoke": revokeKey(a, id()); message = "Key revoked. It stops working immediately."; break;
      case "hook-create": {
        const h = createEndpoint(a, { url: String(b.url ?? ""), events: b.events });
        secret = { label: "Signing secret", value: h.secret };
        message = "Webhook added. Copy the signing secret now: it is not shown again.";
        break;
      }
      case "hook-update": updateEndpoint(a, id(), { url: b.url === undefined ? undefined : String(b.url), events: b.events, active: typeof b.active === "boolean" ? b.active : undefined }); message = "Webhook updated"; break;
      case "hook-rotate": secret = { label: "New signing secret", value: rotateSecret(a, id()).secret }; message = "Secret rotated. The old one stops working now."; break;
      case "hook-delete": deleteEndpoint(a, id()); message = "Webhook deleted"; break;
      case "hook-test": sendTest(db(), id()); await processDeliveries(); message = "Test event sent"; break;
      case "hook-retry": retryDelivery(a, id()); await processDeliveries(); message = "Retrying"; break;
      case "hook-run": {
        const r2 = await processDeliveries();
        message = `${r2.sent} delivered, ${r2.retried} waiting to retry, ${r2.failed} failed`;
        break;
      }
      case "offsite-save": saveOffsite(a, (b.config ?? {}) as Record<string, string>); message = "Off-site backup settings saved"; break;
      case "offsite-run": {
        const run = await runOffsite({ actor: a });
        message = run.ok ? `Uploaded ${run.name} and the restore test passed (${run.detail})` : `Backup failed: ${run.detail}`;
        break;
      }
      default: throw Error("Action unavailable");
    }
    return { message, secret, ...state() };
  });
