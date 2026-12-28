"use client";
import Link from "next/link";
import type { ReadonlyURLSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { GitMerge, Users } from "lucide-react";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Empty } from "../ui";
import { act, load, type DuplicatesData } from "./api";

type Group = DuplicatesData["groups"][number];
const fields = [
  ["name", "Name"],
  ["industry", "Industry"],
  ["city", "City"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["website", "Website"],
] as const;
type Field = (typeof fields)[number][0];

function Card({ group, onDone }: { group: Group; onDone: () => void }) {
  const toast = useToast();
  const ask = useAsk();
  const [keep, setKeep] = useState(group.leads[0].id);
  const [pick, setPick] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const others = group.leads.filter((l) => l.id !== keep);
  const kept = group.leads.find((l) => l.id === keep)!;
  const label = (id: string) => group.leads.find((l) => l.id === id)!.name;

  const merge = async () => {
    const ok = await ask.confirm({
      title: `Merge ${group.leads.length} leads into “${kept.name}”?`,
      body: (
        <>
          {others.map((o) => o.name).join(", ")} will be deleted after their timeline, tags, messages, tasks and sequences move to “{kept.name}”. Queued messages of the
          deleted {others.length === 1 ? "lead are" : "leads are"} cancelled so the business is not contacted twice. This cannot be undone.
        </>
      ),
      confirm: "Merge leads",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      for (const o of others) {
        // per-field choices only exist for a pair; larger groups keep the chosen lead's values and fill blanks
        const choose = Object.fromEntries(Object.entries(pick).map(([k, v]) => [k, v === o.id ? "drop" : "keep"]));
        await act({ op: "mergeDuplicates", keep, drop: o.id, pick: others.length === 1 ? choose : {} });
      }
      toast(`Merged into ${kept.name}`);
      window.dispatchEvent(new Event("studio:changed"));
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not merge", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const dismiss = async () => {
    setBusy(true);
    try {
      await act({ op: "dismissDuplicates", ids: group.leads.map((l) => l.id) });
      toast("Marked as different businesses");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const radio = `sr-keep-${group.id.slice(0, 8)}`;
  return (
    <li className="mg-card sr-dup">
      <div className="mg-head">
        <Users size={16} aria-hidden="true" />
        <strong className="mg-name">{group.leads.length} leads look like the same business</strong>
        {group.reasons.map((r) => (
          <span key={r} className="mg-chip">
            {r}
          </span>
        ))}
      </div>
      <fieldset className="sr-keepset">
        <legend>Keep which lead?</legend>
        <div className="sr-cols" style={{ gridTemplateColumns: `repeat(${group.leads.length}, minmax(0, 1fr))` }}>
          {group.leads.map((l) => (
            <label key={l.id} className="sr-col" data-on={keep === l.id}>
              <input type="radio" name={radio} checked={keep === l.id} onChange={() => setKeep(l.id)} aria-label={`Keep ${l.name}`} />
              <strong>{l.name}</strong>
              <span>{[l.industry, l.city].filter(Boolean).join(" · ") || "—"}</span>
              <span>
                {l.stage} · {l.sent} sent
              </span>
              <Link href={"/studio/leads/" + l.id} onClick={(e) => e.stopPropagation()} aria-label={`Open ${l.name}`}>
                Open
              </Link>
            </label>
          ))}
        </div>
      </fieldset>
      {others.length === 1 && (
        <table className="mg-table sr-fields">
          <caption>Choose the value to keep for each field that differs</caption>
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">{kept.name}</th>
              <th scope="col">{others[0].name}</th>
            </tr>
          </thead>
          <tbody>
            {fields
              .filter(([k]) => kept[k] !== others[0][k])
              .map(([k, name]) => (
                <tr key={k}>
                  <th scope="row">{name}</th>
                  {[kept, others[0]].map((l) => (
                    <td key={l.id}>
                      <label>
                        <input
                          type="radio"
                          name={`${radio}-${k}`}
                          checked={(pick[k] ?? keep) === l.id}
                          disabled={!l[k]}
                          onChange={() => setPick({ ...pick, [k]: l.id })}
                          aria-label={`${name} from ${label(l.id)}`}
                        />{" "}
                        {l[k] || <em>empty</em>}
                      </label>
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      )}
      <div className="mg-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void merge()}>
          <GitMerge size={15} aria-hidden="true" /> Merge into “{kept.name}”
        </button>
        <button type="button" disabled={busy} onClick={() => void dismiss()}>
          These are different businesses
        </button>
      </div>
    </li>
  );
}

export function Duplicates({ params, go }: { params: ReadonlyURLSearchParams; go: (p: Record<string, string>) => void }) {
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [data, setData] = useState<DuplicatesData>();
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    const ctl = new AbortController();
    load<DuplicatesData>("duplicates", { page }, ctl.signal)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => !ctl.signal.aborted && setError(e instanceof Error ? e.message : "Could not look for duplicates"));
    return () => ctl.abort();
  }, [page, tick]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  return (
    <section aria-labelledby="sr-dups-title" aria-busy={!data && !error}>
      <h2 id="sr-dups-title" className="sr-h" tabIndex={-1}>
        Duplicate leads
      </h2>
      <p className="st-sub">Leads that share a phone number, email, website, Google place or name and city. Merging keeps the history of both.</p>
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not look for duplicates</strong>
          <span>{error}</span>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="mg-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      ) : data.groups.length === 0 ? (
        <Empty icon={<GitMerge size={22} aria-hidden="true" />} title="No duplicates found">
          Every lead looks like a different business.
        </Empty>
      ) : (
        <>
          <p role="status">
            {data.total} {data.total === 1 ? "group" : "groups"} to check
          </p>
          <ul className="mg-list">
            {data.groups.map((g) => (
              <Card key={g.id} group={g} onDone={reload} />
            ))}
          </ul>
          {pages > 1 && (
            <div className="mg-pager">
              <button type="button" disabled={page <= 1} onClick={() => go({ page: String(page - 1) })}>
                Previous
              </button>
              <span>
                Page {page} of {pages}
              </span>
              <button type="button" disabled={page >= pages} onClick={() => go({ page: String(page + 1) })}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
