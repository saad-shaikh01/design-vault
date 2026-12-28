"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { FieldDef } from "../../../lib/studio/crm/fields";
import type { DuplicateGroup, MergePreview, MergeRow } from "../../../lib/studio/crm/merge";
import { post, readJson } from "../client";
import { useAsk } from "../dialog";
import { useToast } from "../toast";
import { Empty, Field, FormSelect, PageHead, fields } from "../ui";
import { palette, refreshTagColours, type Colour } from "./tag-colours";
import "./crm.css";

type Tag = { name: string; colour: Colour; count: number };
const tabs = ["Tags", "Fields", "Duplicates", "Merges"] as const;
const kinds = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "select", label: "Choice list" },
];
const api = "/api/studio/crm";
const announce = () => window.dispatchEvent(new Event("studio:changed"));

export function CrmSetup() {
  const toast = useToast();
  const ask = useAsk();
  const [tab, setTab] = useState<(typeof tabs)[number]>("Tags");
  const [setup, setSetup] = useState<{ tags: Tag[]; fields: FieldDef[] }>();
  const [groups, setGroups] = useState<DuplicateGroup[]>();
  const [merges, setMerges] = useState<MergeRow[]>();
  const [keep, setKeep] = useState<Record<number, string>>({});
  const [pending, setPending] = useState<{ primary: string; secondary: string; preview: MergePreview }>();
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [s, d, m] = await Promise.all([
        fetch(api + "?part=setup", { cache: "no-store" }).then((r) => readJson<{ tags: Tag[]; fields: FieldDef[] }>(r)),
        fetch(api + "?part=duplicates", { cache: "no-store" }).then((r) => readJson<{ groups: DuplicateGroup[] }>(r)),
        fetch(api + "?part=merges", { cache: "no-store" }).then((r) => readJson<{ merges: MergeRow[] }>(r)),
      ]);
      setSetup(s);
      setGroups(d.groups);
      setMerges(m.merges);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const act = async (body: Record<string, unknown>, done: string) => {
    try {
      const r = await post<Record<string, unknown>>(api, body);
      toast(done);
      await Promise.all([load(), refreshTagColours()]);
      announce();
      return r;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    }
  };

  const previewMerge = async (primary: string, secondary: string) => {
    const r = await act({ op: "merge.preview", primaryId: primary, secondaryId: secondary }, "Preview ready");
    if (r) setPending({ primary, secondary, preview: r.preview as MergePreview });
  };

  return (
    <div className="st-page">
      <PageHead title="CRM" sub="Tag colours, custom fields, duplicate leads and merge history." />
      <div className="mg-tabs" role="group" aria-label="CRM sections">
        {tabs.map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
            {t === "Duplicates" && groups ? <em> {groups.length}</em> : null}
          </button>
        ))}
      </div>
      {error && (
        <div className="st-error" role="alert">
          <strong>Could not load CRM settings</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {!error && !setup && (
        <div className="mg-skeleton" aria-busy="true" aria-label="Loading">
          <span />
          <span />
        </div>
      )}

      {setup && tab === "Tags" && (
        <section aria-labelledby="crm-t">
          <h2 id="crm-t">Tag colours</h2>
          {setup.tags.length === 0 ? (
            <Empty title="No tags yet">Add tags from the leads list or a lead&apos;s workspace. They appear here to colour.</Empty>
          ) : (
            <ul className="crm-tags" aria-label="Tags">
              {setup.tags.map((t) => (
                <li key={t.name}>
                  <span className="crm-name">
                    <span className="crm-chip" data-colour={t.colour}>
                      {t.name}
                    </span>{" "}
                    <small>
                      {t.count} {t.count === 1 ? "lead" : "leads"}
                    </small>
                  </span>
                  <div className="crm-swatches" role="group" aria-label={`Colour for ${t.name}`}>
                    {palette.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className="crm-chip"
                        data-colour={c}
                        aria-pressed={t.colour === c}
                        aria-label={`${t.name}: ${c}`}
                        title={c}
                        onClick={() => void act({ op: "tag.colour", name: t.name, colour: c }, `${t.name} is now ${c}`)}
                      />
                    ))}
                  </div>
                  {t.count === 0 && (
                    <button type="button" onClick={() => void act({ op: "tag.forget", name: t.name }, "Tag removed")}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="crm-note">
            Filter the <Link href="/studio/leads">leads list</Link> by tag from its Tag menu.
          </p>
        </section>
      )}

      {setup && tab === "Fields" && (
        <section aria-labelledby="crm-f">
          <h2 id="crm-f">Custom fields</h2>
          {setup.fields.length > 0 && (
            <ul className="crm-tags" aria-label="Custom fields">
              {setup.fields.map((f) => (
                <li key={f.id}>
                  <span className="crm-name">
                    <strong>{f.name}</strong> <small>{kinds.find((k) => k.value === f.kind)?.label}{f.kind === "select" ? ": " + f.options.join(", ") : ""}</small>
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete field ${f.name}`}
                    onClick={async () => {
                      if (await ask.confirm({ title: `Delete “${f.name}”?`, body: "The field and every value saved in it are removed from all leads.", confirm: "Delete field", tone: "danger" }))
                        void act({ op: "field.delete", fieldId: f.id }, "Field deleted");
                    }}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
          <FieldForm
            onAdd={(v) => act({ op: "field.add", ...v }, "Field added")}
          />
        </section>
      )}

      {setup && tab === "Duplicates" && (
        <section aria-labelledby="crm-d">
          <h2 id="crm-d">Possible duplicates</h2>
          <p className="crm-note">Leads sharing an email, a phone number, or a name and city. Nothing merges until you preview and confirm, and every merge can be undone.</p>
          {pending && (
            <div className="crm-preview" role="region" aria-label="Merge preview">
              <strong>
                Merge {pending.preview.secondary.name} into {pending.preview.primary.name}
              </strong>
              <ul>
                {Object.entries(pending.preview.counts).map(([k, n]) => (
                  <li key={k}>
                    {n} {k.replaceAll("_", " ")} move to the kept lead
                  </li>
                ))}
                {pending.preview.filled.length > 0 && <li>Empty details filled in: {pending.preview.filled.join(", ")}</li>}
                <li>
                  Resulting stage: {pending.preview.stage}. Tags: {pending.preview.tags.join(", ") || "none"}.
                </li>
                {pending.preview.suppressed && <li>The kept lead will be do not contact, because one of the two was suppressed.</li>}
                {pending.preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
                <li>Notes, messages, send history and files are kept. This can be undone from Merges.</li>
              </ul>
              <div className="crm-actions">
                <button
                  className="primary"
                  type="button"
                  onClick={async () => {
                    if (await act({ op: "merge.apply", primaryId: pending.primary, secondaryId: pending.secondary, confirm: true }, "Leads merged")) setPending(undefined);
                  }}
                >
                  Merge leads
                </button>
                <button type="button" onClick={() => setPending(undefined)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {!groups || groups.length === 0 ? (
            <Empty title="No duplicates found">Leads that share an email, phone number or name and city show up here.</Empty>
          ) : (
            groups.map((g, i) => {
              const kept = keep[i] ?? g.leads[0].id;
              return (
                <div className="crm-dup" key={g.leads.map((l) => l.id).join()}>
                  <strong>{g.reason}</strong>
                  <FormSelect
                    name={"keep" + i}
                    label="Keep this lead"
                    value={kept}
                    items={g.leads.map((l) => ({ value: l.id, label: `${l.name}${l.city ? " · " + l.city : ""}` }))}
                    onChange={(v) => {
                      setKeep((k) => ({ ...k, [i]: v }));
                      setPending(undefined);
                    }}
                  />
                  <ul>
                    {g.leads
                      .filter((l) => l.id !== kept)
                      .map((l) => (
                        <li key={l.id}>
                          <span>
                            <Link href={"/studio/leads/" + l.id}>{l.name}</Link> · {l.stage} · {l.email || l.phone || "no contact"}
                          </span>
                          <button type="button" onClick={() => void previewMerge(kept, l.id)}>
                            Preview merge into kept lead
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              );
            })
          )}
        </section>
      )}

      {setup && tab === "Merges" && (
        <section aria-labelledby="crm-m">
          <h2 id="crm-m">Merge history</h2>
          {!merges || merges.length === 0 ? (
            <Empty title="No merges yet">Merged leads and contacts are listed here and can be undone.</Empty>
          ) : (
            <ul className="crm-log" aria-label="Merges">
              {merges.map((m) => (
                <li key={m.id}>
                  <span>
                    <strong>{m.kind === "lead" ? "Leads" : "Contacts"}</strong> · {m.summary}
                    {m.undone_at ? " · undone" : ""}
                  </span>
                  <time dateTime={m.ts} className="crm-ty">
                    {new Date(m.ts).toLocaleString()}
                  </time>
                  {m.undoable && (
                    <button
                      type="button"
                      aria-label={`Undo merge ${m.summary}`}
                      onClick={async () => {
                        if (await ask.confirm({ title: "Undo this merge?", body: "The removed record comes back with everything that moved from it.", confirm: "Undo merge" }))
                          void act({ op: "merge.undo", mergeId: m.id }, "Merge undone");
                      }}
                    >
                      Undo
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function FieldForm({ onAdd }: { onAdd: (v: Record<string, unknown>) => Promise<unknown> }) {
  const [kind, setKind] = useState("text");
  return (
    <form
      className="crm-form"
      aria-label="Add a custom field"
      onSubmit={(e) => {
        const form = e.currentTarget;
        const v = fields(e);
        void onAdd({
          name: v.name,
          kind,
          options: String(v.options ?? "")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
        }).then((r) => r && form.reset());
      }}
    >
      <Field name="name" label="Field name" required />
      <FormSelect name="kind" label="Type" items={kinds} value={kind} onChange={setKind} />
      {kind === "select" && <Field name="options" label="Choices, one per line" type="area" />}
      <div className="crm-actions">
        <button className="primary">Add field</button>
      </div>
    </form>
  );
}
