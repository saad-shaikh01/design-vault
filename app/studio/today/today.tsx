"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import type { dashboard } from "../../../lib/studio/api/dashboard";
import { readJson } from "../client";
import { Empty, PageHead } from "../ui";
import { usePlatform } from "../platform/provider";
import "../platform/platform.css";

type Data = ReturnType<typeof dashboard>;
const groups: { key: keyof Data["queue"]; title: string; href: (id: string) => string; go: string }[] = [
  { key: "replies", title: "Replies to answer", href: () => "/studio/inbox", go: "Answer" },
  { key: "followUps", title: "Follow-ups due", href: (id) => "/studio/leads/" + id, go: "Open" },
  { key: "sendNow", title: "Send now", href: () => "/studio/outbox?status=approved,scheduled", go: "Outbox" },
  { key: "approvals", title: "Drafts to approve", href: () => "/studio/outbox?status=draft", go: "Review" },
  { key: "tasks", title: "Tasks due", href: (id) => "/studio/leads/" + id, go: "Open" },
  { key: "demos", title: "Demos to finish", href: (id) => "/studio/leads/" + id, go: "Open" },
];

/** Phone-first queue: one column, large tap targets, the same data as the dashboard. */
export function TodayQueue() {
  const { install } = usePlatform();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [online, setOnline] = useState(true);
  const load = useCallback(
    () =>
      fetch("/api/studio/dashboard", { cache: "no-store" })
        .then((r) => readJson<Data>(r))
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [],
  );
  useEffect(() => {
    void load();
    const on = () => {
      setOnline(true);
      void load();
    };
    const off = () => setOnline(false);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- navigator.onLine exists only in the browser
    setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [load]);
  const total = data ? Object.values(data.queue).reduce((n, g) => n + g.total, 0) : 0;
  return (
    <div className="st-page pt-page">
      <PageHead title="Today" sub={data ? (total ? `${total} item${total === 1 ? "" : "s"} need attention` : "All clear for now") : "Loading…"} />
      {!online && (
        <p className="pl-viewer" role="status">
          <WifiOff size={14} aria-hidden="true" /> You are offline. This list refreshes when the connection returns.
        </p>
      )}
      {install && (
        <div className="pt-install">
          <span>Install Studio on your phone for one-tap access.</span>
          <button type="button" onClick={() => void install()}>
            Install
          </button>
        </div>
      )}
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load today’s queue</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="mg-skeleton" aria-busy="true" aria-label="Loading today’s queue" />
      ) : (
        <>
          <nav className="pt-chips" aria-label="Jump to a group">
            {groups.map((g) => (
              <a key={g.key} href={"#pt-" + g.key}>
                {g.title} <b>{data.queue[g.key].total}</b>
              </a>
            ))}
          </nav>
          {total === 0 && <Empty title="Nothing waiting">Replies, follow-ups and approved messages appear here as they come in.</Empty>}
          {groups.map((g) => {
            const q = data.queue[g.key];
            if (!q.total) return null;
            return (
              <section className="pt-group" key={g.key} id={"pt-" + g.key} aria-labelledby={"pt-h-" + g.key}>
                <h2 id={"pt-h-" + g.key}>
                  {g.title} · {q.total}
                </h2>
                <ul className="pt-list">
                  {q.items.map((i) => (
                    <li key={i.id}>
                      <Link className="pt-name" href={"/studio/leads/" + i.leadId}>
                        {i.name}
                      </Link>
                      <span className="pt-detail">{i.detail}</span>
                      <Link className="pt-go" href={g.href(i.leadId)} aria-label={`${g.go}: ${i.name}`}>
                        {g.go}
                      </Link>
                    </li>
                  ))}
                </ul>
                {q.total > q.items.length && <p className="pl-muted">+{q.total - q.items.length} more on the dashboard</p>}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
