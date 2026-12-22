"use client";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";

type Ask = {
  title: string;
  body?: ReactNode;
  confirm?: string;
  tone?: "danger" | "primary";
  /** when set the dialog asks for text and resolves with it */
  input?: { label: string; placeholder?: string; max?: number };
};
type Result = boolean | string;
type Open = (ask: Ask) => Promise<Result>;
const Context = createContext<Open>(async () => false);

/** Styled replacement for window.confirm / window.prompt: focus trap, Escape and outside click cancel. */
export const useAsk = () => {
  const open = useContext(Context);
  return useMemo(
    () => ({
      confirm: async (a: Omit<Ask, "input">) => (await open(a)) === true,
      prompt: async (a: Ask & { input: NonNullable<Ask["input"]> }) => {
        const r = await open(a);
        return typeof r === "string" ? r : null;
      },
    }),
    [open],
  );
};

export function DialogProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask>();
  const [text, setText] = useState("");
  const settle = useRef<(r: Result) => void>(undefined);
  const opener = useRef<Element | null>(null);
  const open = useCallback<Open>((a) => {
    setText("");
    opener.current = document.activeElement;
    setAsk(a);
    return new Promise<Result>((res) => (settle.current = res));
  }, []);
  const done = (r: Result) => {
    settle.current?.(r);
    settle.current = undefined;
    setAsk(undefined);
  };
  return (
    <Context.Provider value={open}>
      {children}
      <Dialog.Root
        open={!!ask}
        onOpenChange={(o) => {
          if (!o) done(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="st-overlay" />
          <Dialog.Content
            className="st-dialog studio-dialog"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              (opener.current as HTMLElement | null)?.focus?.();
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (ask?.input && !text.trim()) return;
                done(ask?.input ? text.trim() : true);
              }}
            >
              <Dialog.Title>{ask?.title}</Dialog.Title>
              <Dialog.Description asChild>
                <div className="st-dialog-body">{ask?.body}</div>
              </Dialog.Description>
              {ask?.input && (
                <label className="st-dialog-input">
                  {ask.input.label}
                  <input
                    autoFocus
                    value={text}
                    maxLength={ask.input.max ?? 60}
                    placeholder={ask.input.placeholder}
                    onChange={(e) => setText(e.target.value)}
                  />
                </label>
              )}
              <div className="st-dialog-actions">
                <button type="button" onClick={() => done(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className={ask?.tone === "danger" ? "danger-fill" : "primary"}
                  disabled={!!ask?.input && !text.trim()}
                >
                  {ask?.confirm ?? "Confirm"}
                </button>
              </div>
            </form>
            <Dialog.Close className="st-dialog-x" aria-label="Close dialog">
              <X size={16} aria-hidden="true" />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Context.Provider>
  );
}
