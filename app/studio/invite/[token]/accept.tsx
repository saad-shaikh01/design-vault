"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Layers } from "lucide-react";
import "../../platform/platform.css";

type Info = { email: string; role: string };
/** Public page for an invitation link. The link is single use and expires; the role comes from the invitation, not from this form. */
export function Accept({ token }: { token: string }) {
  const router = useRouter();
  const [info, setInfo] = useState<Info | null | undefined>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/studio/invite?token=" + encodeURIComponent(token), { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Info>) : null))
      .then((v) => live && setInfo(v))
      .catch(() => live && setInfo(null));
    return () => {
      live = false;
    };
  }, [token]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("again")) return setError("The two passwords are not the same.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/studio/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name: f.get("name"), password: f.get("password") }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw Error(body.error || "Could not accept the invitation");
      router.push("/studio/today");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept the invitation");
      setBusy(false);
    }
  }
  return (
    <section className="pl-auth" aria-labelledby="invite-title">
      <h1 id="invite-title">
        <Layers size={22} aria-hidden="true" /> Join Client Studio
      </h1>
      {info === undefined && <p className="pl-note">Checking your invitation…</p>}
      {info === null && (
        <>
          <p className="pl-err" role="alert">
            This invitation link is not valid or has expired.
          </p>
          <p className="pl-foot">Invitation links work once. Ask the owner for a new one.</p>
        </>
      )}
      {info && (
        <>
          <p className="pl-note">
            You were invited as <strong>{info.role}</strong> with <strong>{info.email}</strong>. Choose your name and a password of at least 12 characters.
          </p>
          <form className="pl-form" onSubmit={submit} aria-busy={busy}>
            <label>
              Your name
              <input name="name" type="text" autoComplete="name" required maxLength={80} autoFocus />
            </label>
            <label>
              Password
              <input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} />
            </label>
            <label>
              Repeat password
              <input name="again" type="password" autoComplete="new-password" required minLength={12} maxLength={200} />
            </label>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? "Creating account…" : "Create account"}
            </button>
          </form>
          {error && (
            <p className="pl-err" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
