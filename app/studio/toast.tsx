"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";

type Action = { label: string; run: () => void | Promise<void> };
type Toast = {
  id: number;
  text: string;
  tone: "info" | "error";
  action?: Action;
};
type Push = (
  text: string,
  options?: { tone?: "info" | "error"; action?: Action; ms?: number },
) => void;
const Context = createContext<Push>(() => {});
export const useToast = () => useContext(Context);

function Item({ t, close }: { t: Toast; close: (id: number) => void }) {
  // the timer pauses while the pointer or keyboard focus is inside the toast
  const [held, setHeld] = useState(false);
  const ms = useRef(0);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => close(t.id), ms.current || 6000);
    return () => clearTimeout(timer);
  }, [held, t.id, close]);
  return (
    <div
      className="st-toast"
      data-tone={t.tone}
      role={t.tone === "error" ? "alert" : "status"}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span>{t.text}</span>
      {t.action && (
        <button
          type="button"
          className="st-toast-action"
          onClick={async () => {
            close(t.id);
            await t.action!.run();
          }}
        >
          {t.action.label}
        </button>
      )}
      <button
        type="button"
        className="st-toast-x"
        aria-label="Dismiss notification"
        onClick={() => close(t.id)}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(1);
  const close = useCallback(
    (id: number) => setItems((l) => l.filter((t) => t.id !== id)),
    [],
  );
  const push = useCallback<Push>((text, o = {}) => {
    const id = next.current++;
    setItems((l) =>
      [...l, { id, text, tone: o.tone ?? "info", action: o.action }].slice(-4),
    );
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <Context.Provider value={value}>
      {children}
      <div className="st-toasts" role="region" aria-label="Notifications">
        {items.map((t) => (
          <Item key={t.id} t={t} close={close} />
        ))}
      </div>
    </Context.Provider>
  );
}
