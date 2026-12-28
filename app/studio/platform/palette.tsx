"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Dialog } from "radix-ui";
import { Download, LogOut, Moon, Rows3, Search, Sun } from "lucide-react";
import { usePlatform } from "./provider";

type Cmd = { id: string; label: string; hint?: string; icon?: ComponentType<{ size?: number; "aria-hidden"?: boolean }>; run: () => void };
const pages: [string, string, ("owner" | "sales" | "viewer")[]][] = [
  ["Dashboard", "/studio", ["owner", "sales", "viewer"]],
  ["Today (phone queue)", "/studio/today", ["owner", "sales", "viewer"]],
  ["Leads", "/studio/leads", ["owner", "sales", "viewer"]],
  ["Follow-ups due", "/studio/leads?due=overdue,today&sort=next:asc", ["owner", "sales", "viewer"]],
  ["Inbox", "/studio/inbox", ["owner", "sales", "viewer"]],
  ["Outbox", "/studio/outbox", ["owner", "sales", "viewer"]],
  ["Sequences", "/studio/sequences", ["owner", "sales", "viewer"]],
  ["Templates", "/studio/templates", ["owner", "sales", "viewer"]],
  ["Analytics", "/studio/analytics", ["owner", "sales", "viewer"]],
  ["Add leads", "/studio/add", ["owner", "sales"]],
  ["Discover", "/studio/discover", ["owner", "sales"]],
  ["Settings", "/studio/settings", ["owner"]],
  ["Team and audit log", "/studio/team", ["owner"]],
  ["Integrations", "/studio/integrations", ["owner"]],
];

/** Ctrl/⌘ K: jump to a page, search leads, switch theme or density. A combobox with a listbox; Escape and outside click close it. */
export function Palette({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const router = useRouter();
  const { me, prefs, setPrefs, install, signOut, openHelp } = usePlatform();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const close = (v: boolean) => {
    setOpen(v);
    if (!v) {
      setQ("");
      setActive(0);
    }
  };
  const go = (href: string) => () => router.push(href);
  const commands = useMemo<Cmd[]>(() => {
    const role = me?.role ?? "owner";
    const c: Cmd[] = pages.filter((p) => p[2].includes(role)).map(([label, href]) => ({ id: href, label: "Go to " + label, run: go(href) }));
    c.push(
      { id: "theme", label: prefs.theme === "dark" ? "Switch to light theme" : "Switch to dark theme", icon: prefs.theme === "dark" ? Sun : Moon, run: () => setPrefs({ theme: prefs.theme === "dark" ? "light" : "dark" }) },
      { id: "density", label: prefs.density === "compact" ? "Use comfortable table density" : "Use compact table density", icon: Rows3, run: () => setPrefs({ density: prefs.density === "compact" ? "comfortable" : "compact" }) },
      { id: "help", label: "Show keyboard shortcuts", hint: "?", run: openHelp },
    );
    if (install) c.push({ id: "install", label: "Install Studio on this device", icon: Download, run: () => void install() });
    if (me?.via === "session") c.push({ id: "out", label: "Sign out", icon: LogOut, run: () => void signOut() });
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, prefs, install]);
  const text = q.trim();
  const shown = useMemo(() => {
    const f = text.toLowerCase();
    const base = f ? commands.filter((c) => c.label.toLowerCase().includes(f)) : commands;
    return text ? [...base, { id: "search", label: `Search leads for “${text}”`, icon: Search, run: go("/studio/leads?q=" + encodeURIComponent(text)) } as Cmd] : base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commands, text]);
  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const choose = (c?: Cmd) => {
    if (!c) return;
    close(false);
    c.run();
  };
  return (
    <Dialog.Root open={open} onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="st-overlay" />
        <Dialog.Content className="st-dialog studio-dialog pl-palette" aria-describedby={undefined}>
          <Dialog.Title className="pl-sr">Command palette</Dialog.Title>
          <div className="pl-search">
            <Search size={16} aria-hidden="true" />
            <input
              autoFocus
              role="combobox"
              aria-expanded="true"
              aria-controls="pl-cmd-list"
              aria-activedescendant={shown[active] ? "pl-cmd-" + active : undefined}
              aria-label="Type a command or search leads"
              placeholder="Type a command or search leads"
              value={q}
              maxLength={120}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(shown.length - 1, a + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(0, a - 1));
                } else if (e.key === "Home") {
                  e.preventDefault();
                  setActive(0);
                } else if (e.key === "End") {
                  e.preventDefault();
                  setActive(shown.length - 1);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  choose(shown[active]);
                }
              }}
            />
          </div>
          <ul id="pl-cmd-list" role="listbox" aria-label="Commands" ref={list}>
            {shown.length === 0 && <li className="pl-none">Nothing matches. Press Enter to search leads.</li>}
            {shown.map((c, i) => (
              <li
                key={c.id}
                id={"pl-cmd-" + i}
                role="option"
                aria-selected={i === active}
                data-active={i === active}
                onPointerMove={() => setActive(i)}
                onClick={() => choose(c)}
              >
                {c.icon ? <c.icon size={15} aria-hidden={true} /> : <span className="pl-dot" />}
                <span>{c.label}</span>
                {c.hint && <kbd>{c.hint}</kbd>}
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
