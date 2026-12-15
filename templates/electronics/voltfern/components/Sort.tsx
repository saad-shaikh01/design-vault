"use client";
import { Check, ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import s from "../site.module.css";

const choices = ["Featured", "Lowest price", "Highest price"];
export default function Sort({
  value,
  onChange,
}: {
  value: string;
  onChange: (choice: string) => void;
}) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const selected = choices.indexOf(value);
  const open = active !== null;
  function choose(index: number) {
    onChange(choices[index]);
    setActive(null);
  }
  return (
    <div className={s.sort}>
      <button
        type="button"
        role="combobox"
        aria-label={"Sort by " + value}
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open ? id + active : undefined}
        onBlur={() => setActive(null)}
        onClick={(event) => {
          event.currentTarget.focus();
          setActive(open ? null : selected);
        }}
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowDown":
            case "ArrowUp": {
              const delta = event.key === "ArrowDown" ? 1 : -1;
              setActive(
                Math.max(
                  0,
                  Math.min(choices.length - 1, (active ?? selected) + delta),
                ),
              );
              break;
            }
            case "Home":
              setActive(0);
              break;
            case "End":
              setActive(choices.length - 1);
              break;
            case "Escape":
              setActive(null);
              break;
            case "Enter":
            case " ":
              if (open) choose(active);
              else setActive(selected);
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      >
        {value}
        <ChevronDown size={18} />
      </button>
      <div id={id} role="listbox" aria-label="Price order" hidden={!open}>
        {choices.map((option, i) => (
          <div
            key={option}
            role="option"
            id={id + i}
            aria-selected={value === option}
            data-active={i === active}
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => setActive(i)}
            onClick={() => choose(i)}
          >
            {option}
            {value === option && <Check size={18} />}
          </div>
        ))}
      </div>
    </div>
  );
}
