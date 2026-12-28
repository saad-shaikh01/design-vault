"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";

export const shortcuts: { keys: string; does: string }[] = [
  { keys: "g then l", does: "Go to leads" },
  { keys: "g then d", does: "Go to the dashboard" },
  { keys: "g then t", does: "Go to Today (phone queue)" },
  { keys: "g then i", does: "Go to the inbox" },
  { keys: "g then o", does: "Go to the outbox" },
  { keys: "/", does: "Search leads" },
  { keys: "a", does: "Approve the open draft in the outbox" },
  { keys: "Ctrl/⌘ K", does: "Open the command palette" },
  { keys: "?", does: "Show this list" },
];
const goTo: Record<string, string> = { l: "/studio/leads", d: "/studio", t: "/studio/today", i: "/studio/inbox", o: "/studio/outbox" };
const typing = (el: EventTarget | null) => {
  const n = el as HTMLElement | null;
  return !!n && (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) || n.isContentEditable || n.getAttribute?.("role") === "combobox" || n.getAttribute?.("role") === "listbox");
};

/** Single-key shortcuts. They never fire while typing, with a modifier held, or while a dialog is open. */
export function Shortcuts({ help, setHelp, openPalette }: { help: boolean; setHelp: (v: boolean) => void; openPalette: () => void }) {
  const router = useRouter();
  const pending = useRef<number | undefined>(undefined);
  const chord = useRef(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const k = e.key;
      if (chord.current) {
        chord.current = false;
        window.clearTimeout(pending.current);
        const to = goTo[k.toLowerCase()];
        if (to) {
          e.preventDefault();
          router.push(to);
        }
        return;
      }
      if (k === "g") {
        chord.current = true;
        pending.current = window.setTimeout(() => (chord.current = false), 1200);
      } else if (k === "/") {
        e.preventDefault();
        const box = document.querySelector<HTMLInputElement>('main input[type="search"]');
        if (box) box.focus();
        else router.push("/studio/leads?focus=search");
      } else if (k === "?") {
        e.preventDefault();
        setHelp(true);
      } else if (k === "a") {
        const here = (document.activeElement as HTMLElement | null)?.closest?.(".mg-card");
        const target = (here ?? document).querySelector<HTMLButtonElement>('[data-shortcut="approve"]:not(:disabled)');
        if (target) {
          e.preventDefault();
          target.click();
        }
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [router, openPalette, setHelp]);

  // arriving from "/" on another page: put the cursor in the search box once it exists
  useEffect(() => {
    if (new URLSearchParams(location.search).get("focus") !== "search") return;
    const t = window.setTimeout(() => document.querySelector<HTMLInputElement>('main input[type="search"]')?.focus(), 400);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <Dialog.Root open={help} onOpenChange={setHelp}>
      <Dialog.Portal>
        <Dialog.Overlay className="st-overlay" />
        <Dialog.Content className="st-dialog studio-dialog pl-help">
          <Dialog.Title>Keyboard shortcuts</Dialog.Title>
          <Dialog.Description className="st-sub">Shortcuts are off while you type in a field.</Dialog.Description>
          <dl>
            {shortcuts.map((s) => (
              <div key={s.keys}>
                <dt>
                  {s.keys.split(" ").map((p, i) => (p === "then" ? <span key={i}> then </span> : <kbd key={i}>{p}</kbd>))}
                </dt>
                <dd>{s.does}</dd>
              </div>
            ))}
          </dl>
          <Dialog.Close className="st-dialog-x" aria-label="Close dialog">
            <X size={16} aria-hidden="true" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
