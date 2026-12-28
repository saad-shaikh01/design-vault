"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, UserPlus } from "lucide-react";
import { post, readJson } from "../client";
import { useAsk } from "../dialog";
import { Select } from "../select";
import { useToast } from "../toast";
import { Empty, PageHead } from "../ui";
import { roleHelp } from "../../../lib/studio/team/roles";
import "../platform/platform.css";

type User = { id: string; email: string; name: string; role: "sales" | "viewer"; disabled: boolean; createdAt: string; lastLoginAt: string | null; sessions: number };
type Invitation = { id: string; email: string; role: string; createdAt: string; expiresAt: string; status: string };
type AuditRow = { id: number; ts: string; actor_id: string; actor_name: string; role: string; action: string; target: string; detail: string };
type Data = { users: User[]; invitations: Invitation[]; audit: AuditRow[]; message?: string; invite?: { link: string; expiresAt: string } };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");
const roles = [
  { value: "sales", label: "Sales" },
  { value: "viewer", label: "Viewer" },
];
const expiries = [
  { value: "24", label: "24 hours" },
  { value: "72", label: "3 days" },
  { value: "168", label: "7 days" },
];

/** Owner only: people, invitations and the audit trail. Teammates are optional; the owner login is unchanged. */
export function Team() {
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [role, setRole] = useState("sales");
  const [hours, setHours] = useState("72");
  const [link, setLink] = useState<{ link: string; expiresAt: string }>();
  const [actor, setActor] = useState("");

  const load = useCallback(
    (who = actor) =>
      fetch("/api/studio/team" + (who ? "?actor=" + encodeURIComponent(who) : ""), { cache: "no-store" })
        .then((r) => readJson<Data>(r))
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [actor],
  );
  useEffect(() => {
    void load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(name: string, body: Record<string, unknown>, ok?: string) {
    setBusy(name);
    try {
      const r = await post<Data>("/api/studio/team", body);
      setData(r);
      if (r.invite) setLink(r.invite);
      toast(ok ?? r.message ?? "Saved");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }
  function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void act("invite", { op: "invite", email: f.get("email"), role, hours: Number(hours) }).then(() => form.reset());
  }
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied");
    } catch {
      toast("Select the link and copy it by hand", { tone: "error" });
    }
  };
  async function disable(u: User) {
    if (await ask.confirm({ title: `Disable ${u.name}?`, body: <p>They are signed out at once and cannot sign in again until you enable the account.</p>, confirm: "Disable", tone: "danger" }))
      void act("disable-" + u.id, { op: "disable", id: u.id });
  }
  async function reset(u: User) {
    const pw = await ask.prompt({ title: `New password for ${u.name}`, body: <p>At least 12 characters. They are signed out everywhere. Tell them the password in person, not by email.</p>, input: { label: "New password", max: 200 }, confirm: "Change password" });
    if (pw) void act("reset-" + u.id, { op: "reset-password", id: u.id, password: pw });
  }

  return (
    <div className="st-page">
      <PageHead title="Team and audit" sub="Optional teammates with fixed roles. You stay the owner; nobody can be made an owner by invitation." />
      {error && !data ? (
        <Empty title="Team could not be loaded">{error}</Empty>
      ) : !data ? (
        <div className="mg-skeleton" aria-busy="true" aria-label="Loading team" />
      ) : (
        <>
          {link && (
            <div className="pl-secret pl-fade" role="status">
              <strong>Invitation link (shown once)</strong>
              <code>{link.link}</code>
              <p className="pl-muted">Single use. Expires {when(link.expiresAt)}. Send it privately: whoever opens it first becomes the teammate.</p>
              <div className="pl-actions">
                <button type="button" onClick={() => void copy(link.link)}>
                  <Copy size={14} aria-hidden="true" /> Copy link
                </button>
                <button type="button" onClick={() => setLink(undefined)}>
                  I have copied it
                </button>
              </div>
            </div>
          )}
          <section className="pl-card" aria-labelledby="inv-h">
            <h2 id="inv-h">Invite a teammate</h2>
            <p>Sales can work leads, messages and the inbox. Viewers can only read. Neither can reach settings, backups, integrations or this page.</p>
            <form className="pl-form" onSubmit={invite}>
              <label>
                Email
                <input name="email" type="email" required maxLength={254} autoComplete="off" placeholder="name@company.com" />
              </label>
              <div className="fs-field">
                <span className="fs-label" id="role-l">Role</span>
                <Select label="Role" valueInName className="fs-select" options={roles} value={[role]} onChange={([v]) => setRole(v)} />
              </div>
              <div className="fs-field">
                <span className="fs-label">Link expires after</span>
                <Select label="Link expires after" valueInName className="fs-select" options={expiries} value={[hours]} onChange={([v]) => setHours(v)} />
              </div>
              <button type="submit" className="primary" disabled={busy === "invite"}>
                <UserPlus size={15} aria-hidden="true" /> Create invitation
              </button>
            </form>
            <p className="pl-note">{role === "sales" ? roleHelp.sales : roleHelp.viewer}</p>
          </section>

          <section className="pl-card" aria-labelledby="ppl-h">
            <h2 id="ppl-h">People</h2>
            {data.users.length === 0 ? (
              <p className="pl-note">No teammates yet. You are working alone, and that is fine.</p>
            ) : (
              <div className="pl-table">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Last sign-in</th>
                      <th>
                        <span className="pl-sr">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="pl-rows">
                    {data.users.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <strong>{u.name}</strong>
                          <br />
                          <span className="pl-muted">{u.email}</span>
                        </td>
                        <td>
                          <Select label={`Role of ${u.name}`} valueInName className="compact" fixed options={roles} value={[u.role]} disabled={!!busy} onChange={([v]) => v !== u.role && void act("role-" + u.id, { op: "role", id: u.id, role: v })} />
                        </td>
                        <td>
                          <span className="pl-pill" data-tone={u.disabled ? "bad" : "good"}>
                            {u.disabled ? "Disabled" : "Active"}
                          </span>{" "}
                          <span className="pl-muted">{u.sessions} session{u.sessions === 1 ? "" : "s"}</span>
                        </td>
                        <td>{when(u.lastLoginAt)}</td>
                        <td>
                          <div className="pl-actions">
                            {u.disabled ? (
                              <button type="button" onClick={() => void act("enable-" + u.id, { op: "enable", id: u.id })}>
                                Enable
                              </button>
                            ) : (
                              <button type="button" className="pl-danger" onClick={() => void disable(u)}>
                                Disable
                              </button>
                            )}
                            <button type="button" disabled={!u.sessions} onClick={() => void act("end-" + u.id, { op: "end-sessions", id: u.id })}>
                              Sign out everywhere
                            </button>
                            <button type="button" onClick={() => void reset(u)}>
                              Reset password
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="pl-card" aria-labelledby="pend-h">
            <h2 id="pend-h">Invitations</h2>
            {data.invitations.length === 0 ? (
              <p className="pl-note">No invitations yet.</p>
            ) : (
              <div className="pl-table">
                <table>
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Expires</th>
                      <th>
                        <span className="pl-sr">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="pl-rows">
                    {data.invitations.map((i) => (
                      <tr key={i.id}>
                        <td>{i.email}</td>
                        <td>{i.role}</td>
                        <td>
                          <span className="pl-pill" data-tone={i.status === "pending" ? "warn" : i.status === "used" ? "good" : undefined}>
                            {i.status}
                          </span>
                        </td>
                        <td>{when(i.expiresAt)}</td>
                        <td>
                          {i.status === "pending" && (
                            <button type="button" className="pl-btn pl-danger" onClick={() => void act("rev-" + i.id, { op: "revoke-invite", id: i.id })}>
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="pl-card" aria-labelledby="aud-h">
            <h2 id="aud-h">Audit log</h2>
            <p>Every sign-in and every change request with who made it. Append-only: entries cannot be edited or deleted. No passwords, keys or message text are recorded.</p>
            <div className="pl-form" style={{ maxWidth: 320 }}>
              <div className="fs-field">
                <span className="fs-label">Person</span>
                <Select
                  label="Filter audit log by person"
                  valueInName
                  className="fs-select"
                  options={[{ value: "", label: "Everyone" }, { value: "owner", label: "Owner" }, ...data.users.map((u) => ({ value: u.id, label: u.name }))]}
                  value={[actor]}
                  onChange={([v]) => {
                    setActor(v);
                    void load(v);
                  }}
                />
              </div>
            </div>
            {data.audit.length === 0 ? (
              <p className="pl-note">Nothing recorded yet.</p>
            ) : (
              <div className="pl-table">
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Who</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Detail</th>
                    </tr>
                  </thead>
                  <tbody className="pl-rows">
                    {data.audit.map((r) => (
                      <tr key={r.id}>
                        <td className="pl-muted">{when(r.ts)}</td>
                        <td>
                          {r.actor_name || r.actor_id || "—"} {r.role && <span className="pl-pill">{r.role}</span>}
                        </td>
                        <td>
                          <code>{r.action}</code>
                        </td>
                        <td className="pl-muted">{r.target}</td>
                        <td className="pl-muted">{r.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
