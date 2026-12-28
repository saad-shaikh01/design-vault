export type Role = "owner" | "sales" | "viewer";
export const assignable = ["sales", "viewer"] as const;
export const roleLabel: Record<Role, string> = { owner: "Owner", sales: "Sales", viewer: "Viewer" };
export const roleHelp: Record<Role, string> = {
  owner: "Everything, including team, integrations, settings and backups.",
  sales: "Works leads, messages, inbox and sequences. No settings, backups, team or integrations.",
  viewer: "Read-only: dashboard, leads, analytics, inbox and outbox.",
};

/** Paths that only the owner may touch at all, read or write (secrets, people, data export). */
const ownerOnly = [
  "/api/studio/team",
  "/api/studio/integrations",
  "/api/studio/backup",
  "/api/studio/suppression",
  "/api/studio/messaging", // provider status, sender identity, test email
  // integration review of P11-P17: money, erasure/export of personal data, client files and the owner's own alert channels
  "/api/studio/billing", // proposals, invoices, payments, revenue
  "/api/studio/compliance", // erase, export, retention, do-not-contact registry
  "/api/studio/portal", // delivery projects, client files, portal links
  "/api/studio/notifications", // alert channels and the digest are the owner's
  "/studio/team",
  "/studio/integrations",
  "/studio/settings",
  "/studio/billing",
  "/studio/compliance",
  "/studio/projects",
  "/studio/notifications",
  "/studio/sources", // lead-source revenue (ROI)
];
/** Paths a viewer may read (GET only). Everything else is denied for viewers. */
const viewerRead = [
  "/api/studio/dashboard",
  "/api/studio/leads",
  "/api/studio/analytics",
  "/api/studio/inbox",
  "/api/studio/messages",
  "/api/studio/sequences",
  "/api/studio/templates",
  "/studio",
];
/** Paths every signed-in user may use (their own session and preferences). */
const self = ["/api/studio/me", "/api/studio/session"];

const under = (path: string, bases: string[]) => bases.some((b) => path === b || path.startsWith(b + "/"));
/**
 * The authorization matrix. Pure: (role, method, path) -> allowed. It is the single source of truth and is
 * enforced in `operator()` (every API route), in proxy.ts and tested exhaustively.
 */
export function allowed(role: Role, method: string, path: string): boolean {
  if (role === "owner") return true;
  const m = method.toUpperCase();
  if (under(path, self)) return true;
  if (under(path, ownerOnly)) return false;
  if (role === "sales") return true;
  // viewer: strictly read-only, and no bulk export
  if (m !== "GET" && m !== "HEAD") return false;
  return under(path, viewerRead);
}

/** Actions on the main /api/studio route that spend money or delete data: owner only. */
export const ownerOps = ["apifyRun", "apifyImport", "apifyStatus", "delete", "video"];
export const opAllowed = (role: Role, op: string) => role === "owner" || !ownerOps.includes(op);
