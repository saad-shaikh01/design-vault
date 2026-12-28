"use client";
import { useState } from "react";
import { stages, type Lead } from "../../../../lib/studio/model";
import type { references } from "../../../../lib/studio/generate";
import { Engine, type Providers } from "../../integrations";
import { endpoint, type Run } from "../../client";
import { useAsk } from "../../dialog";
import { ProfileForm } from "../../profile-form";
import { Empty, Field, FormSelect, fields } from "../../ui";
import { Outreach } from "./outreach";
import { PitchControls } from "./pitch-controls";
import { LeadMessages, type LeadMessaging } from "./messages";
import { statusLabel } from "../../outbox/message-card";
import { LeadInsight } from "../../sourcing/insight";

export type Ctx = {
  l: Lead;
  run: Run;
  origin: string;
  providers: Providers;
  sender: string;
  references: typeof references;
  active: boolean;
  go: (tab: string) => void;
  outbox: LeadMessaging;
  reload: () => void;
};
const channelName: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", instagram: "Instagram", linkedin: "LinkedIn" };
const asset = (l: Lead, id: string) => endpoint + "?id=" + l.id + "&asset=" + id;

function Upload({ run, kind }: { run: Run; kind: string }) {
  return (
    <label className="upload">
      {kind === "art" ? "Approved cover photo" : "Before · " + kind}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void run("upload", { kind, file });
        }}
      />
    </label>
  );
}

function PipelineForm({ l, run }: { l: Lead; run: Run }) {
  return (
    <form className="split" onSubmit={(e) => void run("stage", fields(e))}>
      <FormSelect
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
  );
}

export function Overview({ l, run, active, go, outbox, reload }: Ctx) {
  const a = l.audit;
  const s = l.share;
  return (
    <>
      <section>
        <h2>Pipeline</h2>
        <PipelineForm l={l} run={run} />
      </section>
      <div className="ws-cards">
        <LeadInsight l={l} reload={reload} />
        <section>
          <h3>Website review</h3>
          {a ? (
            <p>
              {a.findings.length} finding{a.findings.length === 1 ? "" : "s"} ·{" "}
              {a.metrics
                .map((m) => `${m.device} ${m.performance}`)
                .join(" · ") || "no scores"}
            </p>
          ) : (
            <p>No audit recorded yet.</p>
          )}
          <button type="button" onClick={() => go("Audit")}>
            Open audit
          </button>
        </section>
        <section>
          <h3>Website draft</h3>
          <p>
            {l.demo
              ? `${l.demo.reference} · “${l.demo.headline}”`
              : "No draft yet. Generate one from the vault references."}
          </p>
          <button type="button" onClick={() => go("Website")}>
            {l.demo ? "Open draft" : "Build draft"}
          </button>
        </section>
        <section>
          <h3>Pitch link</h3>
          <p>
            {s
              ? active
                ? `Active until ${new Date(s.expires).toLocaleDateString()} · ${l.views} loads`
                : "Expired or closed."
              : "No private link published."}
          </p>
          <button type="button" onClick={() => go("Pitch")}>
            {s ? "Manage pitch" : "Publish pitch"}
          </button>
        </section>
        <section>
          <h3>Messages</h3>
          {outbox.messages.length ? (
            <ul className="ws-msgs">
              {outbox.messages.slice(0, 3).map((m) => (
                <li key={m.id}>
                  <span className="mg-status" data-status={m.status}>
                    {statusLabel[m.status] ?? m.status}
                  </span>{" "}
                  {channelName[m.channel] ?? m.channel} · {m.subject || m.body.slice(0, 50)}
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No messages yet">
              {l.sent
                ? `${l.sent} recorded as sent manually. Drafts you create here keep their approval and send history.`
                : "Create a draft from a template, approve it and send it from the Outreach tab."}
            </Empty>
          )}
          <button type="button" onClick={() => go("Outreach")}>
            {outbox.messages.length ? "Open messages" : "Prepare a message"}
          </button>
        </section>
      </div>
    </>
  );
}

export function ProfileTab({ l, run }: Ctx) {
  const ask = useAsk();
  return (
    <>
      <section>
        <h2>Business profile</h2>
        <ProfileForm p={l.profile} run={run} editing />
      </section>
      <section className="actions">
        {!l.blocked && (
          <button
            onClick={async () => {
              if (
                await ask.confirm({
                  title: "Do not contact this business?",
                  body: "Stop outreach permanently and close the pitch link.",
                  confirm: "Do not contact",
                  tone: "danger",
                })
              )
                void run("block");
            }}
          >
            Do not contact
          </button>
        )}
        <button
          className="danger"
          onClick={async () => {
            if (
              await ask.confirm({
                title: "Delete this lead?",
                body: "Permanently delete this lead, history, files and exclusion record.",
                confirm: "Delete record",
                tone: "danger",
              })
            )
              void run("delete");
          }}
        >
          Delete record
        </button>
      </section>
    </>
  );
}

export function AuditTab({ l, run }: Ctx) {
  const p = l.profile,
    a = l.audit;
  return (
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
              onClick={() => void run("audit", { engine: "lighthouse" })}
            >
              Run local Lighthouse
            </button>
            <button onClick={() => void run("audit")}>
              Run PageSpeed audit
            </button>
          </div>
        ) : (
          <p>
            Verify the website in Profile or go directly to Website to create a
            new concept.
          </p>
        )}
        <p>
          A new run replaces previous findings and screenshots. Only audit
          public pages. Local mode uses sandboxed Chromium for public HTTPS
          pages. PageSpeed sends the URL to Google.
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
                      Performance {m.performance} · SEO {m.seo} · Accessibility{" "}
                      {m.accessibility} · LCP {m.lcp}
                    </p>
                  </>
                )}
                {img && (
                  <a target="_blank" href={asset(l, img)}>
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
        <form onSubmit={(e) => void run("findings", fields(e))}>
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
  );
}

export function WebsiteTab({ l, run, providers, references }: Ctx) {
  const d = l.demo;
  const [mobile, setMobile] = useState(false);
  const src = endpoint + "?id=" + l.id;
  return (
    <>
      <section>
        <h2>Design direction</h2>
        <p>
          Borrow a palette and composition from the vault. Check copy and image
          rights before sharing.
        </p>
        <form
          className="split"
          onSubmit={(e) => void run("generate", fields(e))}
        >
          <FormSelect
            name="reference"
            label="Reference"
            value={d?.reference ?? ""}
            items={[
              { value: "", label: "Auto-match by business" },
              ...references.map((r) => ({
                value: r.id,
                label: `${r.id} · ${r.name} (${r.status})`,
              })),
            ]}
          />
          <FormSelect
            name="style"
            label="Direction"
            items={["Auto", "Editorial", "Bold", "Minimal"]}
            value={d?.style}
          />
          <Engine providers={providers} />
          <button className="primary" disabled={l.blocked}>
            {d ? "Regenerate draft" : "Generate website"}
          </button>
        </form>
        <Upload run={run} kind="art" />
        <div className="line">
          <a href={src + "&codex=1"}>Download Codex brief ZIP</a>
          <small>
            Includes business contacts and available evidence. Review before
            sharing.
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
              <button onClick={() => void run("video")}>Export MP4</button>
            </div>
          </section>
          <section>
            <form onSubmit={(e) => void run("edit", fields(e))}>
              <Field label="Headline" name="headline" value={d.headline} />
              <Field label="Intro" name="intro" type="area" value={d.intro} />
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
  );
}

export function PitchTab({ l, run, active, reload }: Ctx) {
  const ask = useAsk();
  const d = l.demo,
    s = l.share,
    o = s?.offer;
  return (
    <>
      <section>
        <h2>Private proposal</h2>
        {!d ? (
          <p>Generate a website first.</p>
        ) : (
          <form
            className="split"
            onSubmit={async (e) => {
              const v = fields(e);
              if (
                s &&
                !(await ask.confirm({
                  title: "Replace the current link?",
                  body: "Changed terms require new acceptance.",
                  confirm: "Replace link",
                }))
              )
                return;
              void run("publish", { ...v, tracking: !!v.tracking });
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
            <input type="hidden" name="delivery" value={o?.delivery || ""} />
            <label className="check">
              <input
                type="checkbox"
                name="tracking"
                defaultChecked={s?.tracking}
              />
              Count opens, sections viewed and time on page
            </label>
            <label className="check">
              <input type="checkbox" required />I reviewed all facts, contact
              details, terms and image permissions.
            </label>
            <button disabled={l.blocked} className="primary">
              Publish private link
            </button>
          </form>
        )}
        {!active && s && <p>The current link is closed or expired.</p>}
      </section>
      <PitchControls l={l} reload={reload} />
    </>
  );
}

export function OutreachTab(c: Ctx) {
  return (
    <>
      <LeadMessages
        leadId={c.l.id}
        data={c.outbox}
        reload={c.reload}
        canDraft={!c.l.blocked}
        optIn={c.l.optIn}
      />
      {c.active ? (
        <Outreach
          providers={c.providers}
          l={c.l}
          run={c.run}
          origin={c.origin}
          sender={c.sender}
        />
      ) : (
        <section>Publish an active pitch to prepare other channels.</section>
      )}
    </>
  );
}

export function ProjectTab({ l, run }: Ctx) {
  const s = l.share;
  return (
    <section>
      <h2>Client workspace</h2>
      <p>
        {s?.accepted ? "Accepted by " + s.accepted : "Awaiting acceptance"} ·{" "}
        {s?.approved ? "Approved by " + s.approved : "Design pending"} ·{" "}
        {l.paid ? "Payment recorded" : "Payment pending"}
      </p>
      {l.files.map((f) => (
        <div key={f.id}>
          <a href={asset(l, f.id)} target="_blank">
            {f.name} ↗
          </a>
        </div>
      ))}
      {s?.accepted && (
        <form
          onSubmit={(e) => {
            const v = fields(e);
            void run("billing", { ...v, paid: !!v.paid });
          }}
        >
          <Field
            type="url"
            name="delivery"
            label="Handover URL visible to client"
            value={s.offer.delivery}
          />
          <label className="check">
            <input type="checkbox" name="paid" defaultChecked={l.paid} />I
            verified payment externally
          </label>
          <button>Save handover</button>
        </form>
      )}
    </section>
  );
}

export const tabDefs = [
  "Overview",
  "Profile",
  "Audit",
  "Website",
  "Pitch",
  "Outreach",
  "Assist",
  "CRM",
  "Project",
] as const;
