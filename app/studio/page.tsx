"use client";
import {
  UsagePanel,
  Engine,
  Apify,
  Review,
  type Usage,
  type Providers,
} from "./integrations";
import Link from "next/link";
import { useState, useEffect, type FormEvent } from "react";
import {
  Layers,
  Users,
  Plus,
  Search,
  ChartNoAxesCombined,
  ArrowLeft,
  ArrowUpRight,
  RefreshCw,
  CalendarClock,
  Compass,
  Filter,
  FileUp,
  Gauge,
} from "lucide-react";
import {
  score,
  stages,
  states,
  today,
  type Lead,
  type Profile,
} from "../../lib/studio/model";
import { channels, draft } from "../../lib/studio/outreach";
import type { references } from "../../lib/studio/generate";
import "./studio.css";
type Result = Profile & { map: string; address: string };
type Data = {
  leads: Lead[];
  providers: Providers;
  usage: Usage;
  source: string;
  references: typeof references;
  sender: string;
  results?: Result[];
  message: string;
  id?: string;
};
const endpoint = "/api/studio";
const sections = [
  "Pipeline",
  "Discover",
  "Add leads",
  "Follow-ups",
  "Analytics",
  "API usage",
];
const tabs = ["Profile", "Audit", "Website", "Pitch", "Outreach", "Project"];
const fields = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};
type Payload = Record<string, unknown>;
type Run = (op: string, values?: Payload) => Promise<void>;
function Field({
  name,
  label,
  value = "",
  type = "text",
  required = false,
  placeholder = "",
}: {
  name: string;
  label: string;
  value?: string | number;
  type?: string;
  required?: boolean;
  placeholder?: string;
}) {
  const props = { name, required, defaultValue: value, placeholder };
  return (
    <label className={type === "area" ? "full" : ""}>
      {label}
      {type === "area" ? (
        <textarea {...props} />
      ) : (
        <input
          {...props}
          type={type}
          step={type === "number" ? "any" : undefined}
        />
      )}
    </label>
  );
}
function Select({
  name,
  items,
  label,
  value = "",
}: {
  name: string;
  items: readonly string[];
  label: string;
  value?: string;
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        {items.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
    </label>
  );
}
function ProfileForm({
  p,
  run,
  editing = false,
}: {
  p?: Partial<Profile>;
  run: Run;
  editing?: boolean;
}) {
  return (
    <form
      className="split"
      onSubmit={(e) => run(editing ? "profile" : "create", fields(e))}
    >
      <Field name="name" label="Business name" value={p?.name} required />
      <Field name="industry" label="Industry" value={p?.industry} />
      <Field name="city" label="City / Service area" value={p?.city} />
      <Field name="contact" label="Contact person" value={p?.contact} />
      <Field
        name="website"
        type="url"
        label="Website URL"
        value={p?.website}
        placeholder="https://"
      />
      <Select
        name="state"
        label="Website status"
        items={states}
        value={p?.state}
      />
      <Field
        name="email"
        type="email"
        label="Business email"
        value={p?.email}
      />
      <Field name="phone" label="Business phone" value={p?.phone} />
      <Field name="rating" type="number" label="Rating" value={p?.rating} />
      <Field
        name="reviews"
        type="number"
        label="Review count"
        value={p?.reviews}
      />
      <Field
        name="social"
        label="Social profile URL"
        type="url"
        value={p?.social}
      />
      <Field name="hours" label="Opening hours" value={p?.hours} />
      <Field
        name="services"
        type="area"
        label="Services · separate with commas"
        value={p?.services}
      />
      <Field
        name="about"
        label="Verified business description"
        type="area"
        value={p?.about}
      />
      <Field name="source" label="Source" value={p?.source} />
      <input type="hidden" name="placeId" value={p?.placeId || ""} />
      <button className="primary">
        {editing ? "Save profile" : "Add business"}
      </button>
    </form>
  );
}
function Metrics({ leads }: { leads: Lead[] }) {
  return (
    <div className="metrics">
      {[
        ["Businesses", leads.length],
        ["Demos", leads.filter((l) => l.demo).length],
        ["Pitches sent", leads.reduce((n, l) => n + l.sent, 0)],
        [
          "Won",
          leads.filter((l) => ["Won", "Delivered"].includes(l.stage)).length,
        ],
      ].map(([label, n]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>{n}</strong>
        </div>
      ))}
    </div>
  );
}
function Analytics({ leads }: { leads: Lead[] }) {
  return (
    <>
      <Metrics leads={leads} />
      <div className="split">
        {["Industry", "Reference", "Channel", "City"].map((group) => {
          const buckets = new Map<string, Lead[]>();
          for (const l of leads) {
            const k =
              (group === "Industry"
                ? l.profile.industry
                : group === "Reference"
                  ? l.share?.demo.reference || l.demo?.reference
                  : group === "Channel"
                    ? l.channel
                    : l.profile.city) || "Unassigned";
            buckets.set(k, [...(buckets.get(k) || []), l]);
          }
          return (
            <section key={group}>
              <h2>{group}</h2>
              <p>Leads / Contacted / Won</p>
              {[...buckets].map(([k, v]) => (
                <div className="line" key={k}>
                  <b>{k}</b>
                  <span>
                    {v.length} / {v.filter((l) => l.sent).length} /{" "}
                    {
                      v.filter((l) => ["Won", "Delivered"].includes(l.stage))
                        .length
                    }
                  </span>
                </div>
              ))}
            </section>
          );
        })}
      </div>
      <section>
        <h2>Current published proposals</h2>
        <p>
          Recorded payments · USD{" "}
          {leads
            .reduce(
              (n, l) => n + (l.paid && l.share ? l.share.offer.price : 0),
              0,
            )
            .toLocaleString()}{" "}
          · Pitch loads {leads.reduce((n, l) => n + l.views, 0)} · Homepage
          loads including embeds {leads.reduce((n, l) => n + l.opens, 0)}
        </p>
      </section>
    </>
  );
}
function Inbox({
  leads,
  open,
  run,
  due,
}: {
  leads: Lead[];
  open: (id: string) => void;
  run: Run;
  due: boolean;
}) {
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState(""),
    [stage, setStage] = useState(""),
    [selection, select] = useState<string[]>([]);
  const rows = leads
    .filter(
      (l) =>
        (!due || (l.follow && !l.blocked)) &&
        (!filter || l.profile.state === filter) &&
        (!stage || l.stage === stage) &&
        [l.profile.name, l.profile.industry, l.profile.city]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      due ? a.follow.localeCompare(b.follow) : score(b) - score(a),
    );
  const ids = rows.filter((l) => selection.includes(l.id)).map((l) => l.id);
  return (
    <>
      {!due && <Metrics leads={leads} />}
      <section>
        <div className="toolbar">
          <label className="search">
            <Search size={17} />
            <input
              placeholder="Search business, industry or city"
              aria-label="Search leads"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select
            aria-label="Website filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All websites</option>
            {states.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            aria-label="Stage filter"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
          >
            <option value="">All stages</option>
            {stages.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        <div className="line">
          <small>
            <Filter size={14} /> {rows.length} results ·{" "}
            {due ? "Next due" : "Highest opportunity first"}
          </small>
          {ids.length > 0 && (
            <button
              disabled={ids.length > 25}
              onClick={() => run("batch", { ids })}
            >
              Generate {ids.length} local demos · max 25
            </button>
          )}
        </div>
        {rows.map((l) => (
          <div className="lead" key={l.id}>
            <input
              type="checkbox"
              aria-label={"Select " + l.profile.name}
              checked={selection.includes(l.id)}
              onChange={(e) =>
                select(
                  e.target.checked
                    ? [...selection, l.id]
                    : selection.filter((id) => id !== l.id),
                )
              }
            />
            <button onClick={() => open(l.id)}>
              <span className="avatar">
                {l.profile.name.slice(0, 2).toUpperCase()}
              </span>
              <span>
                <b>{l.profile.name}</b>
                <small>
                  {[l.profile.industry, l.profile.city]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <span>{l.profile.state}</span>
              <span className="tag">{l.blocked ? "Excluded" : l.stage}</span>
              <span className={l.follow && l.follow <= today() ? "due" : ""}>
                {l.follow || "—"}
              </span>
              <b>{score(l)}/100</b>
              <ArrowUpRight size={17} />
            </button>
          </div>
        ))}
        {!rows.length && (
          <div className="empty">
            <Compass size={38} />
            <h2>{due ? "No follow-ups scheduled" : "No matching leads"}</h2>
            <p>
              {due
                ? "Set a reminder in a business profile."
                : "Discover local businesses, add one manually or import your CSV."}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
function Discover({ run, data }: { run: Run; data: Data }) {
  const [pick, setPick] = useState<Result>();
  const action: Run = (op, input) => {
    setPick(undefined);
    return run(op, input);
  };
  return (
    <>
      <Apify config={data.providers.apify} run={action} />
      <section>
        <h2>Search Google Maps</h2>
        <p>
          Review up to 20 matches. A missing link takes further verification.{" "}
          {data.providers.places
            ? ""
            : "Set GOOGLE_PLACES_KEY to enable search."}
        </p>
        <form
          className="split"
          onSubmit={(e) => {
            const v = fields(e);
            setPick(undefined);
            run("discover", { ...v, missing: !!v.missing });
          }}
        >
          <Field
            label="Industry"
            name="industry"
            required
            placeholder="Dental clinics"
          />
          <Field
            label="City and country"
            name="city"
            required
            placeholder="Houston, USA"
          />
          <Field name="rating" label="Minimum rating" type="number" value={4} />
          <Field
            name="reviews"
            label="Minimum reviews"
            type="number"
            value={30}
          />
          <label className="check">
            <input type="checkbox" name="missing" />
            Without listed website
          </label>
          <button className="primary" disabled={!data.providers.places}>
            Search businesses
          </button>
        </form>
      </section>
      {data.results && (
        <Review
          rows={data.results}
          source={data.source}
          run={action}
          key={JSON.stringify(data.results)}
          review={(i) => setPick(data.results![i])}
        />
      )}
      {pick && (
        <section>
          <h2>Check the business details</h2>
          <p>
            Only retain independently verified information you have rights to
            use.
          </p>
          <ProfileForm key={JSON.stringify(pick)} p={pick} run={run} />
        </section>
      )}
    </>
  );
}
function Import({ run }: { run: Run }) {
  const [source, set] = useState("");
  return (
    <>
      <section>
        <h2>
          <FileUp size={20} /> CSV import
        </h2>
        <p>
          Use a header row and up to 500 records. Duplicate contacts are
          skipped.
        </p>
        <input
          type="file"
          aria-label="CSV file"
          accept=".csv"
          onChange={async (e) => set((await e.target.files?.[0]?.text()) || "")}
        />
        <textarea
          aria-label="CSV data"
          value={source}
          onChange={(e) => set(e.target.value)}
          placeholder={
            'name,industry,city,website,state,phone,email,services\nExample Co,Roofing,Houston,,Unknown,,,"Repairs, Installation"'
          }
        />
        <button
          onClick={() => run("import", { csv: source })}
          disabled={!source}
        >
          Import CSV
        </button>
      </section>
      <section>
        <h2>New business</h2>
        <ProfileForm run={run} />
      </section>
    </>
  );
}
function Upload({ run, kind }: { run: Run; kind: string }) {
  return (
    <label className="upload">
      {kind === "art" ? "Approved cover photo" : "Before · " + kind}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) run("upload", { kind, file });
        }}
      />
    </label>
  );
}
function ShareLink({ url }: { url: string }) {
  const [copied, set] = useState(false);
  return (
    <div className="line">
      <a target="_blank" rel="noreferrer" href={url}>
        Open private preview ↗
      </a>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            set(true);
          } catch {
            window.prompt("Copy link", url);
          }
        }}
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
function Outreach({
  providers,
  l,
  run,
  origin,
  sender,
}: {
  l: Lead;
  run: Run;
  origin: string;
  sender: string;
  providers: Providers;
}) {
  const [channel, set] = useState("Email");
  const msg = draft(l, channel, origin, sender);
  const [working, spin] = useState(false),
    [problem, report] = useState("");
  async function rewrite(e: FormEvent<HTMLFormElement>) {
    const { engine } = fields(e);
    report("");
    if (engine === "local") {
      edit(msg.body);
      title(msg.subject);
      return;
    }
    spin(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "rewrite",
          id: l.id,
          version: l.version,
          engine,
          channel,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Check provider settings");
      title(result.subject);
      const hello =
        "Hi " +
        (l.share!.profile.contact || l.share!.profile.name + " team") +
        ",";
      const end = ["Call", "Video"].includes(channel)
        ? ""
        : "\n\n" +
          origin +
          "/p/" +
          l.share!.token +
          "\n\n" +
          sender +
          "\nIf you prefer no follow-up, just let me know.";
      edit(hello + "\n\n" + result.body + end);
    } catch (err) {
      report(err instanceof Error ? err.message : "Draft failed");
    } finally {
      spin(false);
    }
  }
  const [body, edit] = useState(msg.body);
  const [subject, title] = useState(msg.subject);
  const email = l.profile.email;
  const [now] = useState(Date.now);
  return (
    <section>
      <h2>Prepare a message</h2>
      <p>
        Check every claim, contact permission and local outreach rules. Record
        the send after delivery.
      </p>
      <label>
        Channel
        <select
          disabled={working}
          value={channel}
          onChange={(e) => {
            set(e.target.value);
            const next = draft(l, e.target.value, origin, sender);
            edit(next.body);
            title(next.subject);
          }}
        >
          {channels.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <form className="split" onSubmit={rewrite}>
        <Engine providers={providers} />
        <button disabled={working}>
          {working ? "Drafting…" : "Generate message"}
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <label>
        Subject
        <input value={subject} onChange={(e) => title(e.target.value)} />
      </label>
      <label>
        Message
        <textarea
          className="letter"
          value={body}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <div className="actions">
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(body);
            } catch {
              window.prompt("Copy", body);
            }
          }}
        >
          Copy message
        </button>
        {email && ["Email", "Follow-up"].includes(channel) && (
          <a
            href={
              "mailto:" +
              encodeURIComponent(email) +
              "?subject=" +
              encodeURIComponent(subject) +
              "&body=" +
              encodeURIComponent(body)
            }
          >
            Open mail app ↗
          </a>
        )}
        {channel === "WhatsApp" && l.profile.phone && (
          <a
            target="_blank"
            rel="noreferrer"
            href={
              "https://wa.me/" +
              l.profile.phone.replace(/\D/g, "") +
              "?text=" +
              encodeURIComponent(body)
            }
          >
            Open WhatsApp ↗
          </a>
        )}
      </div>
      <form
        className="split"
        onSubmit={(e) => run("sent", { ...fields(e), channel, body })}
      >
        <Field
          name="follow"
          label="Follow up on"
          type="date"
          value={
            l.follow || new Date(now + 3 * 86400000).toISOString().slice(0, 10)
          }
        />
        <button className="primary">Record as sent</button>
      </form>
    </section>
  );
}
function Business({
  data,
  l,
  run,
  origin,
  back,
}: {
  data: Data;
  l: Lead;
  run: Run;
  origin: string;
  back: () => void;
}) {
  const [now] = useState(Date.now);
  const [tab, setTab] = useState(tabs[0]),
    [mobile, setMobile] = useState(false);
  const p = l.profile,
    a = l.audit,
    d = l.demo,
    s = l.share,
    o = s?.offer,
    url = origin + "/p/" + s?.token,
    active = s && s.expires > now && !l.blocked;
  const src = endpoint + "?id=" + l.id;
  const asset = (id: string) => src + "&asset=" + id;
  const confirmation = (op: string, message: string) => {
    if (window.confirm(message)) run(op);
  };
  return (
    <>
      <button onClick={back}>
        <ArrowLeft size={16} /> Pipeline
      </button>
      <div className="line">
        <div>
          <h1>{p.name}</h1>
          <p>
            {p.industry} · {p.city} · {p.state}
          </p>
        </div>
        <span className="tag">
          {l.blocked ? "Do not contact" : l.stage} · {score(l)}/100
        </span>
      </div>
      <div className="tabs">
        {tabs.map((k) => (
          <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {k}
          </button>
        ))}
      </div>
      {s && (
        <section>
          <small>
            {active
              ? "Private snapshot · expires " +
                new Date(s.expires).toLocaleDateString()
              : "Expired"}{" "}
            ·{" "}
            {s.tracking
              ? l.views + " pitch loads · " + l.opens + " homepage loads"
              : "Tracking off"}
          </small>
          {active && <ShareLink key={s.token} url={url} />}
          <p>Draft edits stay private until you publish again.</p>
          <button
            onClick={() => confirmation("revoke", "Close this client link?")}
          >
            Revoke link
          </button>
        </section>
      )}
      <div key={l.version}>
        {tab === "Profile" && (
          <>
            <section>
              <form className="split" onSubmit={(e) => run("stage", fields(e))}>
                <Select
                  name="stage"
                  label="Deal stage"
                  items={stages}
                  value={l.stage}
                />
                <Field
                  name="follow"
                  label="Next follow-up"
                  type="date"
                  value={l.follow}
                />
                <button>Update pipeline</button>
              </form>
            </section>
            <section>
              <h2>Business profile</h2>
              <ProfileForm p={p} run={run} editing />
            </section>
            <section className="actions">
              {!l.blocked && (
                <button
                  onClick={() =>
                    confirmation(
                      "block",
                      "Stop outreach permanently and close the pitch?",
                    )
                  }
                >
                  Do not contact
                </button>
              )}
              <button
                className="danger"
                onClick={() =>
                  confirmation(
                    "delete",
                    "Permanently delete this lead, history, files and exclusion record?",
                  )
                }
              >
                Delete record
              </button>
            </section>
          </>
        )}
        {tab === "Audit" && (
          <>
            <section>
              <h2>Website review</h2>
              {p.website ? (
                <div className="line">
                  <a target="_blank" rel="noreferrer" href={p.website}>
                    {p.website}
                  </a>
                  <button
                    className="primary"
                    onClick={() => run("audit", { engine: "lighthouse" })}
                  >
                    Run local Lighthouse
                  </button>
                  <button onClick={() => run("audit")}>
                    Run PageSpeed audit
                  </button>
                </div>
              ) : (
                <p>
                  Verify the website in Profile or go directly to Website to
                  create a new concept.
                </p>
              )}
              <p>
                A new run replaces previous findings and screenshots. Only audit
                public pages. Local mode uses sandboxed Chromium for public
                HTTPS pages. PageSpeed sends the URL to Google.
              </p>
              <div className="split">
                {["mobile", "desktop"].map((device) => {
                  const m = a?.metrics.find((v) => v.device === device),
                    img = a?.images[device];
                  return (
                    <div key={device}>
                      {m && (
                        <>
                          <h3>{device}</h3>
                          <p>
                            Performance {m.performance} · SEO {m.seo} ·
                            Accessibility {m.accessibility} · LCP {m.lcp}
                          </p>
                        </>
                      )}
                      {img && (
                        <a target="_blank" href={asset(img)}>
                          View screenshot ↗
                        </a>
                      )}
                      <Upload run={run} kind={device} />
                    </div>
                  );
                })}
              </div>
            </section>
            <section>
              <form onSubmit={(e) => run("findings", fields(e))}>
                <Field
                  name="findings"
                  label="Findings visible in the pitch · one per line"
                  type="area"
                  value={a?.findings.join("\n")}
                />
                <button>Save findings</button>
              </form>
            </section>
          </>
        )}
        {tab === "Website" && (
          <>
            <section>
              <h2>Design direction</h2>
              <p>
                Borrow a palette and composition from the vault. Check copy and
                image rights before sharing.
              </p>
              <form
                className="split"
                onSubmit={(e) => {
                  const v = fields(e);
                  run("generate", v);
                }}
              >
                <label>
                  Reference
                  <select name="reference" defaultValue={d?.reference}>
                    <option value="">Auto-match by business</option>
                    {data.references.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id} · {r.name} ({r.status})
                      </option>
                    ))}
                  </select>
                </label>
                <Select
                  name="style"
                  label="Direction"
                  items={["Auto", "Editorial", "Bold", "Minimal"]}
                  value={d?.style}
                />
                <Engine providers={data.providers} />
                <button className="primary" disabled={l.blocked}>
                  {d ? "Regenerate draft" : "Generate website"}
                </button>
              </form>
              <Upload run={run} kind="art" />
              <div className="line">
                <a href={src + "&codex=1"}>Download Codex brief ZIP</a>
                <small>
                  Includes business contacts and available evidence. Review
                  before sharing.
                </small>
              </div>
            </section>
            {d && (
              <>
                <section>
                  <div className="line">
                    <a href={"/template/" + d.reference} target="_blank">
                      {d.reference} ↗
                    </a>
                    <button onClick={() => setMobile(!mobile)}>
                      {mobile ? "Desktop" : "Mobile"} preview
                    </button>
                  </div>
                  <iframe
                    className={mobile ? "mobile" : ""}
                    src={src + "&page=home&v=" + l.version}
                    title="Draft website"
                  />
                  <div className="actions">
                    <a href={src + "&page=home"} target="_blank">
                      Full preview ↗
                    </a>
                    <a href={src + "&zip=1"}>Download website ZIP</a>
                    <button onClick={() => run("video")}>Export MP4</button>
                  </div>
                </section>
                <section>
                  <form onSubmit={(e) => run("edit", fields(e))}>
                    <Field
                      label="Headline"
                      name="headline"
                      value={d.headline}
                    />
                    <Field
                      label="Intro"
                      name="intro"
                      type="area"
                      value={d.intro}
                    />
                    <div className="split">
                      <Field label="Call to action" name="cta" value={d.cta} />
                      <Field
                        name="accent"
                        type="color"
                        label="Brand color"
                        value={d.accent}
                      />
                    </div>
                    <button>Save design</button>
                  </form>
                </section>
              </>
            )}
          </>
        )}
        {tab === "Pitch" && (
          <section>
            <h2>Private proposal</h2>
            {!d ? (
              <p>Generate a website first.</p>
            ) : (
              <form
                className="split"
                onSubmit={(e) => {
                  const v = fields(e);
                  if (
                    !s ||
                    window.confirm(
                      "Replace the current link? Changed terms require new acceptance.",
                    )
                  )
                    run("publish", { ...v, tracking: !!v.tracking });
                }}
              >
                <Field
                  name="scope"
                  type="area"
                  required
                  label="Scope and terms"
                  value={
                    o?.scope ||
                    "Responsive four-page website with Home, Services, About and Contact. Includes one revision and static site handover."
                  }
                />
                <Field
                  name="price"
                  label="Total USD"
                  type="number"
                  value={o?.price}
                  required
                />
                <Field
                  name="timeline"
                  label="Timeline"
                  value={o?.timeline}
                  required
                />
                <Field
                  name="booking"
                  label="Meeting URL"
                  type="url"
                  value={o?.booking}
                />
                <Field
                  name="payment"
                  label="Hosted invoice / payment URL"
                  type="url"
                  value={o?.payment}
                />
                <Field
                  name="invoice"
                  label="Invoice reference"
                  value={o?.invoice}
                />
                <Field
                  name="days"
                  label="Link lifetime · 1–90 days"
                  type="number"
                  value={14}
                  required
                />
                <input
                  type="hidden"
                  name="delivery"
                  value={o?.delivery || ""}
                />
                <label className="check">
                  <input
                    type="checkbox"
                    name="tracking"
                    defaultChecked={s?.tracking}
                  />
                  Count page loads
                </label>
                <label className="check">
                  <input type="checkbox" required />I reviewed all facts,
                  contact details, terms and image permissions.
                </label>
                <button disabled={l.blocked} className="primary">
                  Publish private link
                </button>
              </form>
            )}
          </section>
        )}
        {tab === "Outreach" &&
          (active ? (
            <Outreach
              providers={data.providers}
              l={l}
              run={run}
              origin={origin}
              sender={data.sender}
            />
          ) : (
            <section>Publish an active pitch to prepare outreach.</section>
          ))}
        {tab === "Project" && (
          <>
            <section>
              <h2>Client workspace</h2>
              <p>
                {s?.accepted
                  ? "Accepted by " + s.accepted
                  : "Awaiting acceptance"}{" "}
                · {s?.approved ? "Approved by " + s.approved : "Design pending"}{" "}
                · {l.paid ? "Payment recorded" : "Payment pending"}
              </p>
              {l.files.map((f) => (
                <div key={f.id}>
                  <a href={asset(f.id)} target="_blank">
                    {f.name} ↗
                  </a>
                </div>
              ))}
              {s?.accepted && (
                <form
                  onSubmit={(e) => {
                    const v = fields(e);
                    run("billing", { ...v, paid: !!v.paid });
                  }}
                >
                  <Field
                    type="url"
                    name="delivery"
                    label="Handover URL visible to client"
                    value={s.offer.delivery}
                  />
                  <label className="check">
                    <input
                      type="checkbox"
                      name="paid"
                      defaultChecked={l.paid}
                    />
                    I verified payment externally
                  </label>
                  <button>Save handover</button>
                </form>
              )}
            </section>
            <section>
              <form onSubmit={(e) => run("note", fields(e))}>
                <Field name="note" label="Private note" type="area" required />
                <button>Add note</button>
              </form>
              <h2>Activity</h2>
              {l.events.map((v, i) => (
                <article key={i}>
                  <small>{new Date(v.date).toLocaleString()}</small>
                  <p>{v.text}</p>
                </article>
              ))}
            </section>
          </>
        )}
      </div>
    </>
  );
}
export default function Studio() {
  const [data, set] = useState<Data>(),
    [id, choose] = useState(""),
    [view, show] = useState(sections[0]),
    [busy, wait] = useState(""),
    [message, notify] = useState(""),
    [origin, base] = useState("");
  async function run(op: string, values: Payload = {}) {
    wait(op);
    notify("");
    try {
      const current = data?.leads.find((l) => l.id === id);
      const payload: Payload = { op, id, version: current?.version, ...values };
      const f = new FormData();
      if (op === "upload")
        Object.entries(payload).forEach(([k, v]) =>
          f.append(k, v instanceof File ? v : String(v)),
        );
      const res = await fetch(
        endpoint,
        op === "load"
          ? { cache: "no-store" }
          : {
              method: "POST",
              headers:
                op === "upload" ? {} : { "Content-Type": "application/json" },
              body: op === "upload" ? f : JSON.stringify(payload),
            },
      );
      if (op === "video" && res.ok) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await res.blob());
        a.download = "walkthrough.mp4";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        return;
      }
      const next = await res.json();
      if (!res.ok) throw Error(next.error || "Refresh and sign in again");
      set(next);
      base(window.location.origin);
      notify(next.message);
      if (
        op === "delete" ||
        op === "import" ||
        op === "apifyImport" ||
        (op === "create" && next.id)
      ) {
        show("Pipeline");
        choose(op === "create" ? next.id : "");
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not save");
    } finally {
      wait("");
    }
  }
  useEffect(() => {
    fetch(endpoint, { cache: "no-store" })
      .then((r) => r.json())
      .then((v) => {
        if (!v.leads) throw Error();
        set(v);
        base(window.location.origin);
      })
      .catch(() => notify("Could not load the studio. Check your sign-in."));
  }, []);
  const lead = data?.leads.find((l) => l.id === id);
  const go = (k: string) => {
    if (k === "API usage") void run("load");
    show(k);
    choose("");
    notify("");
  };
  const icons = [
    Users,
    Search,
    Plus,
    CalendarClock,
    ChartNoAxesCombined,
    Gauge,
  ];
  return (
    <div className="studio">
      <aside>
        <Link href="/">
          <Layers size={24} />
          DesignVault
        </Link>
        <small>Client studio</small>
        {sections.map((k, i) => {
          const Icon = icons[i];
          return (
            <button aria-pressed={view === k} key={k} onClick={() => go(k)}>
              <Icon size={18} />
              {k}
              {i === 3 && (
                <span>
                  {data?.leads.filter(
                    (l) => l.follow && l.follow <= today() && !l.blocked,
                  ).length || 0}
                </span>
              )}
            </button>
          );
        })}
        <Link className="library" href="/">
          Template library ↗
        </Link>
      </aside>
      <main>
        <div className="top">
          <small>Workspace / {view}</small>
          <button disabled={!!busy} onClick={() => run("load")}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
        {(busy || message) && (
          <div className="notice" role="status">
            {busy ? "Working · " + busy + "…" : message}
          </div>
        )}
        <fieldset disabled={!!busy}>
          {data ? (
            lead ? (
              <Business
                key={lead.id}
                data={data}
                l={lead}
                run={run}
                origin={origin}
                back={() => go("Pipeline")}
              />
            ) : (
              <>
                <div className="line">
                  <h1>{view}</h1>
                  {view === "Pipeline" && (
                    <button className="primary" onClick={() => go("Add leads")}>
                      <Plus size={16} />
                      Add business
                    </button>
                  )}
                </div>
                {view === "API usage" ? (
                  <UsagePanel usage={data.usage} providers={data.providers} />
                ) : view === "Analytics" ? (
                  <Analytics leads={data.leads} />
                ) : view === "Add leads" ? (
                  <Import run={run} />
                ) : view === "Discover" ? (
                  <Discover run={run} data={data} />
                ) : (
                  <Inbox
                    key={view}
                    leads={data.leads}
                    open={choose}
                    run={run}
                    due={view === "Follow-ups"}
                  />
                )}
              </>
            )
          ) : (
            <p>Loading workspace…</p>
          )}
        </fieldset>
      </main>
    </div>
  );
}
