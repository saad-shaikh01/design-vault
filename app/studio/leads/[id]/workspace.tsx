"use client";
import Link from "next/link";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { score, type Lead } from "../../../../lib/studio/model";
import type { Task, TimelineItem } from "../../../../lib/studio/api/workspace";
import type { references } from "../../../../lib/studio/generate";
import type { Providers } from "../../integrations";
import {
  endpoint,
  post as postJson,
  readJson,
  type Payload,
  type Run,
  type StudioState,
} from "../../client";
import { useToast } from "../../toast";
import { useAsk } from "../../dialog";
import { ShareLink } from "../../profile-form";
import { Notes, Tags, Tasks } from "./rail";
import { CrmTab } from "./crm";
import { LeadBilling } from "../../billing/lead-billing";
import { LeadProjects } from "../../projects/lead-projects";
import type { LeadMessaging } from "./messages";
import { AssistTab } from "./assist";
import {
  AuditTab,
  Overview,
  OutreachTab,
  PitchTab,
  ProfileTab,
  ProjectTab,
  WebsiteTab,
  tabDefs,
  type Ctx,
} from "./tabs";

type Data = {
  lead: Lead;
  score?: number;
  timeline: TimelineItem[];
  tasks: Task[];
  references: typeof references;
  providers: Providers;
  sender: string;
} & LeadMessaging;
const announce = () => window.dispatchEvent(new Event("studio:changed"));
const views: Record<string, (c: Ctx) => React.ReactNode> = {
  Overview,
  Profile: ProfileTab,
  Audit: AuditTab,
  Website: WebsiteTab,
  Pitch: PitchTab,
  Outreach: OutreachTab,
  Assist: AssistTab,
  CRM: CrmTab,
  Project: ProjectTab,
};

export function Workspace() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [origin, setOrigin] = useState("");
  const [now] = useState(Date.now);
  const url = "/api/studio/leads/" + id;
  const wanted = params.get("tab") ?? "Overview";
  const tab =
    tabDefs.find((t) => t.toLowerCase() === wanted.toLowerCase()) ??
    "Overview";

  const fetchData = useCallback(
    () => fetch(url, { cache: "no-store" }).then((r) => readJson<Data>(r)),
    [url],
  );
  const load = useCallback(
    () =>
      fetchData()
        .then((d) => {
          setData(d);
          setOrigin(window.location.origin);
          setError("");
        })
        .catch((e) =>
          setError(e instanceof Error ? e.message : "Could not load this lead"),
        ),
    [fetchData],
  );
  useEffect(() => {
    let live = true;
    fetchData()
      .then((d) => {
        if (!live) return;
        setData(d);
        setOrigin(window.location.origin);
      })
      .catch(
        (e) =>
          live &&
          setError(e instanceof Error ? e.message : "Could not load this lead"),
      );
    return () => {
      live = false;
    };
  }, [fetchData]);

  const lead = data?.lead;
  const fail = (e: unknown) =>
    toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });

  const run: Run = async (op, values: Payload = {}) => {
    if (!lead) return;
    setBusy(op);
    try {
      const body: Payload = { op, id: lead.id, version: lead.version, lean: true, ...values };
      let res: Response;
      if (op === "upload") {
        const f = new FormData();
        Object.entries(body).forEach(([k, v]) =>
          f.append(k, v instanceof File ? v : String(v)),
        );
        res = await fetch(endpoint, { method: "POST", body: f });
      } else
        res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      if (op === "video" && res.ok) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await res.blob());
        a.download = "walkthrough.mp4";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        return;
      }
      const next = await readJson<StudioState>(res);
      if (op === "delete") {
        toast("Lead deleted");
        announce();
        router.push("/studio/leads");
        return next;
      }
      toast(next.message || "Saved");
      await load();
      announce();
      return next;
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  };
  // task and tag operations live on the workspace endpoint
  const work = async (_: string, body: Payload) => {
    try {
      setData({ ...(await postJson<Data>(url, body)) });
      announce();
    } catch (e) {
      fail(e);
    }
  };
  const setTab = (t: string) => {
    const next = new URLSearchParams(params.toString());
    if (t === "Overview") next.delete("tab");
    else next.set("tab", t.toLowerCase());
    const s = next.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };

  if (error)
    return (
      <div className="st-page">
        <Link className="ws-back" href="/studio/leads">
          <ArrowLeft size={16} aria-hidden="true" /> Leads
        </Link>
        <div className="st-error" role="alert">
          <strong>Could not open this lead</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  if (!data || !lead)
    return (
      <div className="st-page" aria-busy="true">
        <Link className="ws-back" href="/studio/leads">
          <ArrowLeft size={16} aria-hidden="true" /> Leads
        </Link>
        <div className="ws-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    );

  const p = lead.profile,
    s = lead.share,
    active = !!s && s.expires > now && !lead.blocked;
  const ctx: Ctx = {
    l: lead,
    run,
    origin,
    providers: data.providers,
    sender: data.sender,
    references: data.references,
    active,
    go: setTab,
    outbox: data,
    reload: () => {
      void load();
      announce();
    },
  };
  const View = views[tab];
  return (
    <div className="st-page ws" aria-busy={!!busy}>
      <Link className="ws-back" href="/studio/leads">
        <ArrowLeft size={16} aria-hidden="true" /> Leads
      </Link>
      <header className="ws-head">
        <div>
          <h1>{p.name}</h1>
          <p className="st-sub">
            {[p.industry, p.city, p.state].filter(Boolean).join(" · ")}
          </p>
        </div>
        <span className="tag">
          {lead.blocked ? "Do not contact" : lead.stage} · {data.score ?? score(lead)}/100
        </span>
      </header>
      <div className="ws-layout">
        <div className="ws-main">
          <div className="tabs" role="group" aria-label="Lead sections">
            {tabDefs.map((k) => (
              <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
                {k}
              </button>
            ))}
          </div>
          {s && (
            <section className="ws-link">
              <small>
                {active
                  ? "Private snapshot · expires " +
                    new Date(s.expires).toLocaleDateString()
                  : "Expired"}{" "}
                ·{" "}
                {s.tracking
                  ? lead.views + " pitch loads · " + lead.opens + " homepage loads"
                  : "Tracking off"}
              </small>
              {active && <ShareLink key={s.token} url={origin + "/p/" + s.token} />}
              <p>Draft edits stay private until you publish again.</p>
              <button
                onClick={async () => {
                  if (
                    await ask.confirm({
                      title: "Close this client link?",
                      body: "The private pitch page stops working immediately.",
                      confirm: "Revoke link",
                      tone: "danger",
                    })
                  )
                    void run("revoke");
                }}
              >
                Revoke link
              </button>
            </section>
          )}
          <fieldset disabled={!!busy}>
            <div key={lead.version}>
              <View {...ctx} />
            </div>
          </fieldset>
        </div>
        <div className="ws-rail" role="complementary" aria-label="Tasks, notes and activity">
          <Tasks tasks={data.tasks} post={work} />
          <Tags
            l={lead}
            save={(tags) =>
              work("", { op: "tags", version: lead.version, tags })
            }
          />
          <LeadBilling leadId={lead.id} name={lead.profile.name} />
          <LeadProjects leadId={lead.id} />
          <Notes
            leadId={data.lead.id}
            items={data.timeline}
            note={async (text) => {
              await run("note", { note: text });
            }}
          />
        </div>
      </div>
    </div>
  );
}
