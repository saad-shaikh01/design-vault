"use client";
import { Plus, Trash2 } from "lucide-react";
import { formatMoney } from "../../../lib/studio/billing/money";
import type { ProposalLine } from "../../../lib/studio/billing/lines";
import type { Pkg } from "../../../lib/studio/billing/packages";
import { MoneyField, Pick } from "./common";

const uid = () => crypto.randomUUID();
export function LinesEditor({
  lines, currency, onChange, disabled = false, packages = [], monthly = false,
}: {
  lines: ProposalLine[];
  currency: string;
  onChange: (l: ProposalLine[]) => void;
  disabled?: boolean;
  packages?: Pkg[];
  /** allow monthly (maintenance) lines */
  monthly?: boolean;
}) {
  const set = (i: number, patch: Partial<ProposalLine>) => onChange(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const usable = packages.filter((p) => p.currency === currency && (monthly || !p.interval));
  return (
    <div className="bl-lines">
      <ol aria-label="Line items">
        {lines.map((l, i) => (
          <li key={l.id} className="bl-line">
            <label className="bl-desc">
              <span className="sr-only">Line {i + 1} description</span>
              <input value={l.description} maxLength={200} disabled={disabled} placeholder="Description" onChange={(e) => set(i, { description: e.target.value })} />
            </label>
            <label className="bl-qty">
              <span className="sr-only">Line {i + 1} quantity</span>
              <input type="number" min={1} max={10000} step={1} value={l.qty} disabled={disabled} onChange={(e) => set(i, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} />
            </label>
            <MoneyField label={`Line ${i + 1} unit price`} hideLabel minor={l.unit_minor} currency={currency} disabled={disabled} onChange={(m) => set(i, { unit_minor: m })} />
            {monthly && (
              <Pick
                label={`Line ${i + 1} billing`}
                value={l.interval}
                disabled={disabled}
                options={[{ value: "", label: "One-off" }, { value: "month", label: "Monthly" }]}
                onChange={(v) => set(i, { interval: v, kind: v === "month" ? "maintenance" : l.kind === "maintenance" ? "custom" : l.kind })}
              />
            )}
            <output className="bl-amt" aria-label={`Line ${i + 1} amount`}>{formatMoney(l.qty * l.unit_minor, currency)}</output>
            {!disabled && (
              <button type="button" className="bl-icon" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(lines.filter((_, k) => k !== i))}>
                <Trash2 size={15} aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ol>
      {!disabled && (
        <div className="bl-add">
          <button type="button" onClick={() => onChange([...lines, { id: uid(), kind: "custom", description: "", qty: 1, unit_minor: 0, interval: "" }])}>
            <Plus size={14} aria-hidden="true" /> Add a line
          </button>
          {usable.length > 0 && (
            <Pick
              label="Add from a package"
              value=""
              options={[{ value: "", label: "Choose…" }, ...usable.map((p) => ({ value: p.id, label: `${p.name} · ${formatMoney(p.price_minor, p.currency)}${p.interval ? "/mo" : ""}` }))]}
              onChange={(v) => {
                const p = usable.find((x) => x.id === v);
                if (p) onChange([...lines, { id: uid(), kind: p.kind, package_id: p.id, description: p.name, qty: 1, unit_minor: p.price_minor, interval: p.interval }]);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
