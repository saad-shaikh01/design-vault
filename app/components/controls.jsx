"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Copy, Search, X, Moon, Sun } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

function subscribe(callback) {
  window.addEventListener("storage", callback);
  window.addEventListener("vault-change", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("vault-change", callback);
  };
}
export function usePreference(key, fallback = "") {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key) ?? fallback;
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
  return [
    value,
    (next) => {
      try {
        localStorage.setItem(key, next);
        window.dispatchEvent(new Event("vault-change"));
      } catch {
        window.alert("Allow browser storage to save this preference.");
      }
    },
  ];
}

export function ThemeButton({ dark, toggle }) {
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

export function Clipboard({ value, label, ...props }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Button
      variant="outline"
      type="button"
      {...props}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1500);
        } catch {
          window.prompt("Copy this text", value);
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}

export function Choice({
  label,
  value = "",
  onChange,
  options,
  placeholder,
  name,
  allLabel,
}) {
  // Radix reserves the empty string for clearing a selection.
  const current = options.find((item) => item.value === value);
  return (
    <>
      {name && <input type="hidden" name={name} value={current?.value ?? ""} />}
      <Select
        value={current?.value ?? ""}
        onValueChange={(next) => onChange(next === "__all" ? "" : next)}
      >
        <SelectTrigger
          aria-label={label}
          title={current?.label || placeholder}
          data-active={!!current}
        >
          <SelectValue placeholder={placeholder}>{current?.label}</SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" collisionPadding={10}>
          {placeholder && (
            <SelectItem value="__all">{allLabel || placeholder}</SelectItem>
          )}
          {options.map(({ value, label }) => (
            <SelectItem value={value} key={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}

export function SearchBox({ label = "Search", value, onChange }) {
  const input = useRef(null);
  useEffect(() => {
    const focusSearch = (event) => {
      if (
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.target.closest(
          "input,textarea,[contenteditable], [role=dialog],[role=listbox],[role=menu]",
        )
      )
        return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);
  return (
    <div className="search-box">
      <Search aria-hidden />
      <Input
        ref={input}
        name="q"
        type="text"
        value={value}
        aria-label={label}
        placeholder={
          label === "Search"
            ? "Search name, ID or niche…"
            : "Search by name, type or ID…"
        }
        onChange={(e) => onChange(e.target.value)}
      />
      {value ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          <X />
        </Button>
      ) : (
        <kbd>/</kbd>
      )}
    </div>
  );
}

export function ExplorerFilters({ templates, initial }) {
  const [query, setQuery] = useState(initial.q);
  const [id, setId] = useState(initial.id);
  const [kind, setKind] = useState(initial.kind);
  return (
    <form className="explore-filters">
      <SearchBox label="Find reference" value={query} onChange={setQuery} />
      <Choice
        label="Template"
        name="id"
        value={id}
        onChange={setId}
        options={templates}
        placeholder="All templates"
      />
      <Choice
        label="Kind"
        name="kind"
        value={kind}
        onChange={setKind}
        options={["Section", "Component"].map((value) => ({
          value,
          label: value,
        }))}
        placeholder="All types"
      />
      <Button type="submit">Search</Button>
    </form>
  );
}
