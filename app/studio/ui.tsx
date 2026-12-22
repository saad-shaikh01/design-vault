"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { Select, type Option } from "./select";

export const fields = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};

export function Field({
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

/**
 * Styled dropdown that takes part in a form: the chosen value is posted through a
 * hidden input, so FormData and onSubmit handlers keep working.
 */
export function FormSelect({
  name,
  label,
  items,
  value = "",
  disabled,
  onChange,
}: {
  name: string;
  label: string;
  items: readonly (string | Option)[];
  value?: string;
  disabled?: boolean;
  onChange?: (v: string) => void;
}) {
  const options: Option[] = items.map((i) =>
    typeof i === "string" ? { value: i, label: i } : i,
  );
  const [chosen, setChosen] = useState(
    value && options.some((o) => o.value === value)
      ? value
      : (options.find((o) => o.value === "")?.value ?? options[0]?.value ?? ""),
  );
  return (
    <div className="fs-field">
      <span className="fs-label">{label}</span>
      <Select
        label={label}
        valueInName
        className="fs-select"
        disabled={disabled}
        options={options}
        value={[chosen]}
        onChange={([v]) => {
          setChosen(v);
          onChange?.(v);
        }}
      />
      <input type="hidden" name={name} value={chosen} />
    </div>
  );
}

export function PageHead({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="st-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="st-sub">{sub}</p>}
      </div>
      {children && <div className="st-head-actions">{children}</div>}
    </header>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="st-empty">
      {icon}
      <strong>{title}</strong>
      {children && <span>{children}</span>}
    </div>
  );
}
