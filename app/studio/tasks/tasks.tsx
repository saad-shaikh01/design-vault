"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CrmTask } from "../../../lib/studio/crm/tasks";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { Empty, PageHead } from "../ui";
import "../crm/crm.css";

type Cal = { month: string; days: { date: string; inMonth: boolean; tasks: CrmTask[] }[] };
const todayIso = () => new Date().toISOString().slice(0, 10);
const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const heads = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const announce = () => window.dispatchEvent(new Event("studio:changed"));

export function Tasks() {
  const toast = useToast();
  const [view, setView] = useState<"list" | "calendar">("list");
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [list, setList] = useState<CrmTask[]>();
  const [cal, setCal] = useState<Cal>();
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([
        fetch("/api/studio/crm?part=tasks" + (showDone ? "" : "&done=0"), { cache: "no-store" }).then((r) => readJson<{ tasks: CrmTask[] }>(r)),
        fetch("/api/studio/crm?part=calendar&month=" + month, { cache: "no-store" }).then((r) => readJson<Cal>(r)),
      ]);
      setList(t.tasks);
      setCal(c);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load tasks");
    }
  }, [month, showDone]);
  useEffect(() => {
    // a load settles state after the request, never synchronously inside the effect
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const toggle = async (k: CrmTask, done: boolean) => {
    setList((l) => l?.map((x) => (x.id === k.id ? { ...x, done: +done } : x)));
    try {
      await post("/api/studio/crm/leads/" + k.lead_id, { op: "task.toggle", taskId: k.id, done });
      announce();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update", { tone: "error" });
    }
    await load();
  };
  const move = async (k: CrmTask, due: string, time: string) => {
    if (!due) return;
    try {
      await post("/api/studio/crm", { op: "task.reschedule", taskId: k.id, due, time });
      toast("Rescheduled");
      announce();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not reschedule", { tone: "error" });
    }
    await load();
  };

  const t = todayIso();
  const [y, m] = month.split("-").map(Number);
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <div className="st-page">
      <PageHead title="Tasks" sub="Tasks and reminders from every lead, as a list or a month calendar." />
      <div className="tk-bar">
        <div className="mg-tabs" role="group" aria-label="View" style={{ margin: 0 }}>
          {(["list", "calendar"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
              {v === "list" ? "List" : "Calendar"}
            </button>
          ))}
        </div>
        {view === "list" ? (
          <label className="check">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show completed
          </label>
        ) : (
          <>
            <button type="button" aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="tk-month" aria-live="polite">
              {title}
            </span>
            <button type="button" aria-label="Next month" onClick={() => setMonth(shift(month, 1))}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setMonth(t.slice(0, 7))}>
              Today
            </button>
          </>
        )}
      </div>
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load tasks</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : view === "list" ? (
        !list ? (
          <div className="mg-skeleton" aria-busy="true" aria-label="Loading tasks">
            <span />
            <span />
          </div>
        ) : list.length === 0 ? (
          <Empty title="No open tasks">Add tasks and reminders from a lead&apos;s workspace.</Empty>
        ) : (
          <ul className="tk-list" aria-label="Tasks">
            {list.map((k) => (
              <li key={k.id} data-done={!!k.done}>
                <input type="checkbox" aria-label={`Done: ${k.title}`} checked={!!k.done} onChange={(e) => void toggle(k, e.target.checked)} />
                <span className="tk-title">
                  {k.title}{" "}
                  <small>
                    {k.kind === "reminder" ? "Reminder · " : ""}
                    <Link href={"/studio/leads/" + k.lead_id}>{k.lead_name}</Link>
                  </small>
                </span>
                <small className={!k.done && k.due_at && k.due_at < t ? "late" : ""}>{k.due_at ? k.due_at + (k.due_time ? " " + k.due_time : "") : "No date"}</small>
                <input
                  type="date"
                  aria-label={`Reschedule ${k.title}`}
                  value={k.due_at}
                  onChange={(e) => void move(k, e.target.value, k.due_time)}
                />
              </li>
            ))}
          </ul>
        )
      ) : !cal ? (
        <div className="mg-skeleton" aria-busy="true" aria-label="Loading calendar">
          <span />
          <span />
        </div>
      ) : (
        <div className="tk-cal" role="grid" aria-label={`Calendar for ${title}`}>
          {heads.map((h) => (
            <div key={h} className="tk-head" role="columnheader">
              {h}
            </div>
          ))}
          {cal.days.map((d) => (
            <div key={d.date} role="gridcell" className={(d.inMonth ? "" : "tk-out ") + (d.date === t ? "tk-today" : "")} aria-current={d.date === t ? "date" : undefined}>
              <time dateTime={d.date}>{Number(d.date.slice(8))}</time>
              {d.tasks.length > 0 && (
                <ul aria-label={`Tasks on ${d.date}`}>
                  {d.tasks.map((k) => (
                    <li key={k.id} data-done={!!k.done} data-kind={k.kind}>
                      <Link href={"/studio/leads/" + k.lead_id} title={`${k.title} · ${k.lead_name}`}>
                        {k.due_time ? k.due_time + " " : ""}
                        {k.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
