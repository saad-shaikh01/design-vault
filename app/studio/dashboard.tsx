"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  Check,
  FileUp,
  Info,
  MessageSquareReply,
  PenLine,
  Plus,
  Send,
  Sparkles,
} from "lucide-react";
import type { dashboard, QueueGroup, QueueItem } from "../../lib/studio/api/dashboard";
import { endpoint, post, readJson } from "./client";
import { useToast } from "./toast";
import { useSendMode } from "./mode";
import { Empty, PageHead } from "./ui";

type Data = ReturnType<typeof dashboard>;
const announce = () => window.dispatchEvent(new Event("studio:changed"));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const addDays = (date: string, n: number) =>
  new Date(Date.parse(date + "T00:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);

type Group = {
  key: keyof Data["queue"];
  title: string;
  icon: typeof Send;
  empty: string;
  /** target for the whole group */
  href?: string;
  more: string;
};
const groups: Group[] = [
  {
    key: "approvals",
    title: "Drafts to approve",
    icon: PenLine,
    empty: "No drafts are waiting. Create drafts from a lead or generate them for selected leads.",
    href: "/studio/outbox?status=draft",
    more: "Open drafts",
  },
  {
    key: "sendNow",
    title: "Send now",
    icon: Send,
    empty: "Nothing approved and due. Approve a draft and it appears here.",
    href: "/studio/outbox?status=approved,scheduled",
    more: "Open outbox",
  },
  {
    key: "followUps",
    title: "Follow-ups due",
    icon: CalendarClock,
    empty: "No follow-ups are due. Set a follow-up date on a lead to see it here.",
    href: "/studio/leads?due=overdue,today&sort=next:asc",
    more: "All follow-ups",
  },
  {
    key: "replies",
    title: "Replies to answer",
    icon: MessageSquareReply,
    empty: "No replies waiting. Replies you log or receive will queue here.",
    href: "/studio/inbox",
    more: "Open inbox",
  },
  {
    key: "demos",
    title: "Demos to finish",
    icon: Sparkles,
    empty: "Every new or qualified lead has a website draft.",
    href: "/studio/leads?stage=New,Qualified&sort=score:desc",
    more: "Open leads",
  },
  {
    key: "tasks",
    title: "Tasks due",
    icon: Check,
    empty: "No tasks due today. Add tasks from a lead workspace.",
    more: "",
  },
];

function Row({
  group,
  item,
  today,
  act,
}: {
  group: Group["key"];
  item: QueueItem;
  today: string;
  act: (fn: () => Promise<void>) => void;
}) {
  const toast = useToast();
  const mode = useSendMode();
  const lead = "/studio/leads/" + item.leadId;
  return (
    <li className="dq-row">
      <div className="dq-text">
        <Link href={lead} className="dq-name">
          {item.name}
        </Link>
        <span className={item.due && item.due < today ? "dq-detail late" : "dq-detail"}>
          {item.detail}
        </span>
      </div>
      <div className="dq-actions">
        {group === "followUps" && (
          <>
            <button
              type="button"
              aria-label={`Snooze ${item.name} for 3 days`}
              onClick={() =>
                act(async () => {
                  const date = addDays(today, 3);
                  await post("/api/studio/leads", {
                    op: "bulk",
                    action: "follow",
                    ids: [item.leadId],
                    date,
                  });
                  toast(`${item.name} follow-up moved to ${date}`, {
                    action: {
                      label: "Undo",
                      run: () =>
                        act(async () => {
                          await post("/api/studio/leads", {
                            op: "bulk",
                            action: "follow",
                            ids: [item.leadId],
                            date: item.due ?? "",
                          });
                        }),
                    },
                  });
                })
              }
            >
              Snooze 3 days
            </button>
            <Link className="dq-primary" href={lead}>
              Open <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </>
        )}
        {group === "tasks" && item.id.startsWith("seqmsg-") && (
          <>
            <Link
              className="dq-primary"
              href={"/studio/outbox?status=approved,scheduled&lead=" + item.leadId}
              aria-label={`Open the WhatsApp message for ${item.name}`}
            >
              Open message <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
            <Link href={lead}>Open lead</Link>
          </>
        )}
        {group === "tasks" && !item.id.startsWith("seqmsg-") && (
          <>
            <button
              type="button"
              className="dq-primary"
              aria-label={`Mark task done: ${item.detail}`}
              onClick={() =>
                act(async () => {
                  await post("/api/studio/leads/" + item.leadId, {
                    op: "toggleTask",
                    taskId: item.id,
                    done: true,
                  });
                  toast("Task done · " + item.detail, {
                    action: {
                      label: "Undo",
                      run: () =>
                        act(async () => {
                          await post("/api/studio/leads/" + item.leadId, {
                            op: "toggleTask",
                            taskId: item.id,
                            done: false,
                          });
                        }),
                    },
                  });
                })
              }
            >
              <Check size={14} aria-hidden="true" /> Done
            </button>
            <Link href={lead}>Open</Link>
          </>
        )}
        {group === "demos" && (
          <Link className="dq-primary" href={lead + "?tab=website"}>
            Build draft <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        )}
        {group === "approvals" && (
          <>
            <button
              type="button"
              className="dq-primary"
              aria-label={`Approve draft for ${item.name}`}
              onClick={() =>
                act(async () => {
                  await post("/api/studio/messages", { op: "approve", ids: [item.id] });
                  toast(`Draft for ${item.name} approved`);
                })
              }
            >
              <Check size={14} aria-hidden="true" /> Approve
            </button>
            <Link href="/studio/outbox?status=draft">Review</Link>
          </>
        )}
        {group === "sendNow" && (
          <>
            <button
              type="button"
              className="dq-primary"
              aria-label={`Send message to ${item.name} (${mode === "live" ? "live provider" : "mock provider"})`}
              onClick={() =>
                act(async () => {
                  const r = await post<{ result: { ok: boolean; reason?: string } }>("/api/studio/messages", {
                    op: "send",
                    id: item.id,
                  });
                  if (r.result.ok) toast(mode === "live" ? `Email to ${item.name} sent` : `Message to ${item.name} sent to the mock outbox`);
                  else toast(r.result.reason ?? "Not sent", { tone: "error" });
                })
              }
            >
              <Send size={14} aria-hidden="true" /> Send
            </button>
            <Link href="/studio/outbox?status=approved,scheduled">Open</Link>
          </>
        )}
        {group === "replies" && (
          <Link className="dq-primary" href={`/studio/inbox?reply=${item.id}`} aria-label={`Answer ${item.name}`}>
            Answer
          </Link>
        )}
      </div>
    </li>
  );
}

function QueueCard({
  g,
  data,
  today,
  act,
}: {
  g: Group;
  data: QueueGroup;
  today: string;
  act: (fn: () => Promise<void>) => void;
}) {
  const id = "q-" + g.key;
  return (
    <section className="dq-card" aria-labelledby={id}>
      <header>
        <g.icon size={18} aria-hidden="true" />
        <h2 id={id}>{g.title}</h2>
        <span className="dq-count" data-zero={data.total === 0}>
          {data.total}
        </span>
      </header>
      {data.items.length ? (
        <>
          <ul>
            {data.items.map((i) => (
              <Row key={g.key + i.id} group={g.key} item={i} today={today} act={act} />
            ))}
          </ul>
          {data.total > data.items.length && g.href && (
            <Link className="dq-more" href={g.href}>
              {g.more} · {data.total - data.items.length} more
            </Link>
          )}
        </>
      ) : (
        <p className="dq-empty">{g.empty}</p>
      )}
    </section>
  );
}
function Funnel({ data }: { data: Data["cards"] }) {
  const max = Math.max(1, ...data.funnel.map((f) => f.count));
  return (
    <section className="dc-card dc-funnel" aria-labelledby="c-funnel">
      <h2 id="c-funnel">Leads by stage</h2>
      <p className="dc-note">{data.total.toLocaleString()} leads in total</p>
      <ol>
        {data.funnel.map((f) => (
          <li key={f.stage}>
            <Link href={"/studio/leads?stage=" + encodeURIComponent(f.stage)}>
              <span>{f.stage}</span>
              <span className="dc-bar" aria-hidden="true">
                <i style={{ width: `${(f.count / max) * 100}%` }} />
              </span>
              <b>{f.count.toLocaleString()}</b>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

const pct = (r: number | null) => (r === null ? "—" : Math.round(r * 100) + "%");

function Cards({ data }: { data: Data["cards"] }) {
  const cap = (c: "email" | "whatsapp") =>
    data.caps[c] === null ? "no cap set" : `of ${data.caps[c]} today`;
  return (
    <div className="dc-grid">
      <Funnel data={data} />
      <section className="dc-card" aria-labelledby="c-sent">
        <h2 id="c-sent">Sent today</h2>
        <dl className="dc-pairs">
          <div>
            <dt>Email</dt>
            <dd>
              {data.sentToday.email} <small>{cap("email")}</small>
            </dd>
          </div>
          <div>
            <dt>WhatsApp</dt>
            <dd>
              {data.sentToday.whatsapp} <small>{cap("whatsapp")}</small>
            </dd>
          </div>
        </dl>
        <p className="dc-note">Caps and the send window are set in <Link href="/studio/settings">Settings</Link>.</p>
      </section>
      <section className="dc-card" aria-labelledby="c-reply">
        <h2 id="c-reply">Reply rate</h2>
        <dl className="dc-pairs">
          <div>
            <dt>Last 7 days</dt>
            <dd>
              {pct(data.reply7.rate)} <small>{data.reply7.replied}/{data.reply7.sent} sent</small>
            </dd>
          </div>
          <div>
            <dt>Last 30 days</dt>
            <dd>
              {pct(data.reply30.rate)} <small>{data.reply30.replied}/{data.reply30.sent} sent</small>
            </dd>
          </div>
        </dl>
        {data.reply30.sent === 0 && (
          <p className="dc-note">No tracked sends yet, so there is no rate to show.</p>
        )}
      </section>
      <section className="dc-card" aria-labelledby="c-deals">
        <h2 id="c-deals">Deals</h2>
        <dl className="dc-pairs three">
          <div>
            <dt>Meetings</dt>
            <dd>{data.meetings}</dd>
          </div>
          <div>
            <dt>Proposals</dt>
            <dd>{data.proposals}</dd>
          </div>
          <div>
            <dt>Won</dt>
            <dd>{data.won}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

function QuickAdd({ done }: { done: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      const r = await post<{ id: string; message: string }>(endpoint, {
        op: "create",
        lean: true,
        ...v,
      });
      form.reset();
      toast(r.message, {
        action: r.id
          ? { label: "Open lead", run: () => router.push("/studio/leads/" + r.id) }
          : undefined,
      });
      done();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not add", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="dc-card dc-quick" aria-labelledby="c-quick">
      <h2 id="c-quick">Quick add</h2>
      <form onSubmit={submit}>
        <label>
          Business name
          <input name="name" required maxLength={140} />
        </label>
        <label>
          Industry
          <input name="industry" />
        </label>
        <label>
          City
          <input name="city" />
        </label>
        <label>
          Website
          <input name="website" type="url" placeholder="https://" />
        </label>
        <button className="primary" disabled={busy}>
          <Plus size={16} aria-hidden="true" /> Add lead
        </button>
      </form>
      <Link className="dc-link" href="/studio/add">
        <FileUp size={15} aria-hidden="true" /> Import a CSV or add full details
      </Link>
    </section>
  );
}

export function Dashboard() {
  const toast = useToast();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fetchData = () =>
    fetch("/api/studio/dashboard", { cache: "no-store" }).then((r) =>
      readJson<Data>(r),
    );
  const load = useCallback(
    () =>
      fetchData()
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [],
  );
  useEffect(() => {
    let live = true;
    fetchData()
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load"));
    return () => {
      live = false;
    };
  }, []);
  const act = (fn: () => Promise<void>) => {
    setBusy(true);
    fn()
      .then(async () => {
        await load();
        announce();
      })
      .catch((e) =>
        toast(e instanceof Error ? e.message : "Could not save", { tone: "error" }),
      )
      .finally(() => setBusy(false));
  };
  const open = data
    ? Object.values(data.queue).reduce((n, g) => n + g.total, 0)
    : 0;
  return (
    <div className="st-page" aria-busy={busy || !data}>
      <PageHead
        title="Today"
        sub={
          data
            ? open
              ? `${plural(open, "item")} need attention · ${new Date(data.today + "T00:00:00Z").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}`
              : "Nothing is waiting. Add leads or build drafts to fill the queue."
            : "Loading…"
        }
      >
        <Link className="lv-button" href="/studio/add">
          <PenLine size={15} aria-hidden="true" /> Add leads
        </Link>
        <Link className="lv-button" href="/studio/leads">
          All leads
        </Link>
      </PageHead>

      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load the dashboard</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="dq-grid" aria-hidden="true">
          {groups.map((g) => (
            <div className="dq-card dq-skeleton" key={g.key}>
              <span />
              <span />
              <span />
            </div>
          ))}
        </div>
      ) : (
        <>
          {data.warnings.length > 0 && (
            <ul className="dw-list" aria-label="Warnings">
              {data.warnings.map((w) => (
                <li key={w.id} data-level={w.level}>
                  {w.level === "warn" ? (
                    <AlertTriangle size={16} aria-hidden="true" />
                  ) : (
                    <Info size={16} aria-hidden="true" />
                  )}
                  <span>{w.text}</span>
                  {w.href && <Link href={w.href}>Review</Link>}
                </li>
              ))}
            </ul>
          )}
          <h2 className="st-section">Today queue</h2>
          <div className="dq-grid">
            {groups.map((g) => (
              <QueueCard
                key={g.key}
                g={g}
                data={data.queue[g.key]}
                today={data.today}
                act={act}
              />
            ))}
          </div>
          <h2 className="st-section">Pipeline</h2>
          <Cards data={data.cards} />
          <QuickAdd
            done={() => {
              void load();
              announce();
            }}
          />
        </>
      )}
      {data && data.cards.total === 0 && (
        <Empty title="No leads yet">
          Add your first business above, discover businesses on the map or import a CSV.
        </Empty>
      )}
    </div>
  );
}
