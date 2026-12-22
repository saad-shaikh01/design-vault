"use client";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Check, ChevronDown } from "lucide-react";

export type Option = {
  value: string;
  label: string;
  count?: number;
  disabled?: boolean;
};

/**
 * Styled listbox dropdown (single or multiple). Keyboard: Enter/Space/ArrowDown open,
 * arrows/Home/End move, Space/Enter select, Escape closes and restores focus, Tab closes.
 */
export function Select({
  label,
  options,
  value,
  onChange,
  multiple = false,
  summary,
  disabled = false,
  fixed = false,
  valueInName = false,
  className,
}: {
  label: string;
  options: Option[];
  value: string[];
  onChange: (next: string[]) => void;
  multiple?: boolean;
  summary?: string;
  disabled?: boolean;
  /** Position the menu against the viewport so scrolling ancestors cannot clip it. */
  fixed?: boolean;
  /** Include the chosen value in the accessible name (form fields). */
  valueInName?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [box, setBox] = useState<{ top: number; left: number }>();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const place = useCallback(() => {
    if (!trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    const height = Math.min(320, options.length * 38 + 12);
    const below = r.bottom + 6;
    setBox({
      left: Math.max(8, Math.min(r.left, window.innerWidth - 240)),
      top:
        below + height > window.innerHeight
          ? Math.max(8, r.top - 6 - height)
          : below,
    });
  }, [options.length]);
  // a fixed menu follows its trigger while the page scrolls or resizes
  useEffect(() => {
    if (!open || !fixed) return;
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, fixed, place]);

  const show = () => {
    if (disabled) return;
    if (fixed) place();
    const first = options.findIndex((o) => value.includes(o.value));
    setActive(Math.max(0, first));
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  };
  const pick = (o: Option) => {
    if (o.disabled) return;
    if (multiple)
      onChange(
        value.includes(o.value)
          ? value.filter((v) => v !== o.value)
          : [...value, o.value],
      );
    else {
      onChange([o.value]);
      close();
    }
  };
  const key = (e: KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    const n = options.length;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % n);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a - 1 + n) % n);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(n - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (options[active]) pick(options[active]);
    }
  };
  const chosen = options.filter((o) => value.includes(o.value));
  const text =
    summary ??
    (multiple
      ? chosen.length
        ? `${label} · ${chosen.length}`
        : label
      : chosen[0]?.label || label);
  return (
    <div
      className={"lv-select" + (className ? " " + className : "")}
      ref={root}
      onKeyDown={key}
    >
      <button
        type="button"
        ref={trigger}
        className="lv-trigger"
        data-active={multiple ? chosen.length > 0 : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={valueInName ? `${label}: ${text}` : label}
        disabled={disabled}
        onClick={() => (open ? close(false) : show())}
      >
        <span>{text}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <ul
          id={id}
          className="lv-menu"
          role="listbox"
          aria-label={label}
          aria-multiselectable={multiple || undefined}
          aria-activedescendant={`${id}-${active}`}
          tabIndex={-1}
          style={fixed && box ? { position: "fixed", ...box } : undefined}
          ref={(el) => el?.focus({ preventScroll: true })}
        >
          {options.length === 0 && <li className="lv-none">No options</li>}
          {options.map((o, i) => {
            const on = value.includes(o.value);
            return (
              <li
                key={o.value}
                id={`${id}-${i}`}
                role="option"
                aria-selected={on}
                aria-disabled={o.disabled || undefined}
                data-active={i === active}
                onPointerEnter={() => setActive(i)}
                onClick={() => pick(o)}
              >
                <span className="lv-check" aria-hidden="true">
                  {on && <Check size={13} />}
                </span>
                <span className="lv-label">{o.label}</span>
                {o.count !== undefined && (
                  <span className="lv-count">{o.count}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
