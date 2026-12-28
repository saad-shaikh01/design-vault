"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Layers } from "lucide-react";
import "../platform/platform.css";

/** Teammate sign-in. The owner keeps the browser's own sign-in prompt (HTTP Basic), which is unchanged. */
export function Login() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/studio/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "login", email: f.get("email"), password: f.get("password") }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw Error(res.status === 429 ? "Too many attempts. Wait a few minutes and try again." : body.error || "Sign-in failed");
      router.push("/studio/today");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setBusy(false);
    }
  }
  return (
    <section className="pl-auth" aria-labelledby="login-title">
      <p className="pl-sr">Client Studio</p>
      <h1 id="login-title">
        <Layers size={22} aria-hidden="true" /> Sign in
      </h1>
      <p className="pl-note">Use the email and password you chose when you accepted your invitation.</p>
      <form className="pl-form" onSubmit={submit} aria-busy={busy}>
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required maxLength={254} autoFocus />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required maxLength={200} />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      {error && (
        <p className="pl-err" role="alert">
          {error}
        </p>
      )}
      <p className="pl-foot">You are the owner? Open Studio directly and use the browser sign-in with the user name “owner”.</p>
    </section>
  );
}
