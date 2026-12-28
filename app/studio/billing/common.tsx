"use client";
import { useId, useState } from "react";
import { Select } from "../select";
import { parseMoney, toDecimal } from "../../../lib/studio/billing/money";

export const api = "/api/studio/billing";
export async function load<T>(qs: string): Promise<T> {
  const r = await fetch(`${api}?${qs}`, { cache: "no-store" });
  let body: unknown;
  try {
    body = await r.json();
  } catch {
    throw Error("Refresh and sign in again");
  }
  if (!r.ok)
    throw Error((body as { error?: string }).error || "Could not load");
  return body as T;
}
export const changed = () => window.dispatchEvent(new Event("studio:changed"));
export const day = (iso: string | null | undefined) =>
  iso ? iso.slice(0, 10) : "—";

const labels: Record<string, string> = {
  draft: "Draft",
  sent: "Sent",
  viewed: "Viewed",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
  revoked: "Withdrawn",
  issued: "Issued",
  partial: "Part paid",
  paid: "Paid",
  credited: "Credited",
  void: "Void",
};
export function Status({
  value,
  overdue,
}: {
  value: string;
  overdue?: boolean;
}) {
  return (
    <span className="bl-status" data-status={overdue ? "overdue" : value}>
      {overdue ? "Overdue" : (labels[value] ?? value)}
    </span>
  );
}

/** A money input: the person types "1,250.50"; the parent receives integer minor units (or undefined while invalid). */
export function MoneyField({
  label,
  minor,
  currency,
  onChange,
  disabled = false,
  hideLabel = false,
}: {
  label: string;
  minor: number;
  currency: string;
  onChange: (minor: number) => void;
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  const [text, setText] = useState(toDecimal(minor, currency));
  const [error, setError] = useState("");
  const err = useId();
  // follow outside changes (another line, a reload) but never fight what is being typed
  const shown = (() => {
    try {
      return parseMoney(text, currency) === minor
        ? text
        : toDecimal(minor, currency);
    } catch {
      return error ? text : toDecimal(minor, currency);
    }
  })();
  return (
    <div className="bl-money">
      <label>
        <span className={hideLabel ? "sr-only" : ""}>{label}</span>
        <input
          inputMode="decimal"
          value={shown}
          disabled={disabled}
          aria-invalid={!!error}
          aria-describedby={error ? err : undefined}
          onChange={(e) => {
            setText(e.target.value);
            try {
              onChange(parseMoney(e.target.value, currency));
              setError("");
            } catch (x) {
              setError(x instanceof Error ? x.message : "Enter an amount");
            }
          }}
          onBlur={() => !error && setText(toDecimal(minor, currency))}
        />
      </label>
      {error && (
        <small id={err} role="alert" className="bl-err">
          {error}
        </small>
      )}
    </div>
  );
}

/** Percent input in basis points ("8.25" ↔ 825). */
export function PercentField({
  label,
  bps,
  onChange,
  disabled = false,
}: {
  label: string;
  bps: number;
  onChange: (bps: number) => void;
  disabled?: boolean;
}) {
  const toText = (b: number) =>
    b % 100 ? (b / 100).toFixed(2).replace(/0$/, "") : String(b / 100);
  const [text, setText] = useState(toText(bps));
  const [bad, setBad] = useState(false);
  const parse = (s: string) => {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(s.trim())) throw Error("bad");
    const [w, f = ""] = s.trim().split(".");
    const v = Number(w) * 100 + Number(f.padEnd(2, "0"));
    if (v > 10000) throw Error("bad");
    return v;
  };
  const shown = (() => {
    try {
      return parse(text) === bps ? text : toText(bps);
    } catch {
      return bad ? text : toText(bps);
    }
  })();
  return (
    <div className="bl-money">
      <label>
        <span>{label}</span>
        <input
          inputMode="decimal"
          value={shown}
          disabled={disabled}
          aria-invalid={bad}
          onChange={(e) => {
            setText(e.target.value);
            try {
              onChange(parse(e.target.value));
              setBad(false);
            } catch {
              setBad(true);
            }
          }}
        />
      </label>
      {bad && (
        <small role="alert" className="bl-err">
          Use a percentage such as 12.5
        </small>
      )}
    </div>
  );
}

export function Pick<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className="bl-pick">
      <span className="bl-pick-label">{label}</span>
      <Select
        label={label}
        valueInName
        className={className}
        disabled={disabled}
        fixed
        options={options}
        value={[value]}
        onChange={([v]) => onChange(v as T)}
      />
    </div>
  );
}
