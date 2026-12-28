"use client";
import { useCallback, useEffect, useState } from "react";
import { Package, Plus } from "lucide-react";
import type { Pkg } from "../../../lib/studio/billing/packages";
import { formatMoney } from "../../../lib/studio/billing/money";
import { post } from "../client";
import { useToast } from "../toast";
import { Empty } from "../ui";
import { api, changed, load, MoneyField, Pick } from "./common";

type Draft = { id?: string; kind: Pkg["kind"]; name: string; summary: string; scope: string; timeline: string; price_minor: number; currency: string; active: boolean };
const blank = (currency: string): Draft => ({ kind: "package", name: "", summary: "", scope: "", timeline: "", price_minor: 0, currency, active: true });
const kinds = [
  { value: "package", label: "Package (Starter, Business, Premium…)" },
  { value: "addon", label: "Add-on" },
  { value: "maintenance", label: "Monthly maintenance" },
] as const;

export function Packages() {
  const toast = useToast();
  const [list, setList] = useState<Pkg[]>();
  const [currencies, setCurrencies] = useState<string[]>(["USD"]);
  const [home, setHome] = useState("USD");
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    load<{ packages: Pkg[]; currencies: string[]; settings: { currency: string } }>("view=packages")
      .then((d) => (setList(d.packages), setCurrencies(d.currencies), setHome(d.settings.currency), setError("")))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  useEffect(reload, [reload]);
  const act = async (body: Record<string, unknown>, after?: () => void) => {
    setBusy(true);
    try {
      const r = await post<{ message: string }>(api, body);
      toast(r.message);
      changed();
      after?.();
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  if (error) return <div className="st-error" role="alert"><strong>Could not load packages</strong><span>{error}</span><button type="button" onClick={reload}>Try again</button></div>;
  if (!list) return <div className="mg-skeleton" aria-hidden="true"><span /><span /></div>;
  return (
    <div className="bl-stack">
      <div className="mg-bar">
        <p className="bl-note" style={{ margin: 0 }}>Packages are templates for proposals. Editing one never changes a proposal that already used it.</p>
        <span className="mg-grow" />
        <button type="button" className="lv-button" onClick={() => setDraft(blank(home))}><Plus size={15} aria-hidden="true" /> New package</button>
      </div>
      {draft && (
        <form className="mg-form bl-new" aria-label={draft.id ? "Edit package" : "New package"} onSubmit={(e) => (e.preventDefault(), void act({ op: "package-save", package: draft }, () => setDraft(undefined)))}>
          <div className="mg-row">
            <Pick label="Type" value={draft.kind} options={kinds.map((k) => ({ ...k }))} onChange={(kind) => setDraft({ ...draft, kind })} />
            <label>Name<input required maxLength={80} value={draft.name} placeholder="Starter" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          </div>
          <div className="mg-row">
            <MoneyField label={draft.kind === "maintenance" ? "Price per month" : "Price"} minor={draft.price_minor} currency={draft.currency} onChange={(m) => setDraft({ ...draft, price_minor: m })} />
            <Pick label="Currency" value={draft.currency} options={currencies.map((c) => ({ value: c, label: c }))} onChange={(c) => setDraft({ ...draft, currency: c, price_minor: 0 })} />
          </div>
          <label>Short summary<input maxLength={300} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} /></label>
          <label>Scope shown in the proposal<textarea maxLength={1600} rows={5} value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })} /></label>
          <label>Timeline<input maxLength={100} value={draft.timeline} placeholder="2 weeks from content" onChange={(e) => setDraft({ ...draft, timeline: e.target.value })} /></label>
          <div className="mg-actions">
            <button type="submit" className="primary" disabled={busy}>Save package</button>
            <button type="button" onClick={() => setDraft(undefined)}>Cancel</button>
          </div>
        </form>
      )}
      {list.length === 0 ? (
        <Empty icon={<Package size={20} aria-hidden="true" />} title="No packages yet">Create your Starter, Business and Premium packages, add-ons and a monthly maintenance plan. Prices are yours to set.</Empty>
      ) : (
        <ul className="bl-packages" aria-label="Packages">
          {list.map((p) => (
            <li key={p.id} data-inactive={!p.active}>
              <div>
                <strong>{p.name}</strong> <small className="bl-kind">{p.kind === "package" ? "Package" : p.kind === "addon" ? "Add-on" : "Maintenance"}{!p.active && " · retired"}</small>
                <p>{p.summary || p.scope.split("\n")[0] || "No description"}</p>
                <span className="bl-price">{formatMoney(p.price_minor, p.currency)}{p.interval ? " / month" : ""}</span>
                {p.timeline && <small> · {p.timeline}</small>}
              </div>
              <div className="mg-actions">
                <button type="button" onClick={() => setDraft({ id: p.id, kind: p.kind, name: p.name, summary: p.summary, scope: p.scope, timeline: p.timeline, price_minor: p.price_minor, currency: p.currency, active: p.active })}>Edit</button>
                <button type="button" disabled={busy} onClick={() => void act({ op: "package-active", id: p.id, active: !p.active })}>{p.active ? "Retire" : "Restore"}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
