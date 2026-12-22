"use client";
import { useCallback, useEffect, useState } from "react";
import type { references } from "../../lib/studio/generate";
import type { Profile } from "../../lib/studio/model";
import type { Providers, Usage } from "./integrations";
import { useToast } from "./toast";

export type Result = Profile & { map: string; address: string };
export type StudioState = {
  providers: Providers;
  usage: Usage;
  source: string;
  references: typeof references;
  sender: string;
  results?: Result[];
  message: string;
  id?: string;
};
export type Payload = Record<string, unknown>;
export type Run = (op: string, values?: Payload) => Promise<StudioState | undefined>;
export const endpoint = "/api/studio";

export async function readJson<T>(res: Response): Promise<T> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw Error("Refresh and sign in again");
  }
  if (!res.ok)
    throw Error(
      (body as { error?: string }).error || "Refresh and sign in again",
    );
  return body as T;
}
export async function post<T>(url: string, body: Payload) {
  return readJson<T>(
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

/** State and actions for routes that do not need the lead list (discover, add, settings). */
export function useStudioState(onDone?: (op: string, next: StudioState) => void) {
  const toast = useToast();
  const [data, setData] = useState<StudioState>();
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let live = true;
    fetch(endpoint + "?lean=1", { cache: "no-store" })
      .then((r) => readJson<StudioState>(r))
      .then((v) => live && setData(v))
      .catch(
        () =>
          live &&
          toast("Could not load the studio. Check your sign-in.", {
            tone: "error",
          }),
      );
    return () => {
      live = false;
    };
  }, [toast]);
  const run = useCallback<Run>(
    async (op, values = {}) => {
      setBusy(op);
      try {
        const next = await post<StudioState>(endpoint, {
          op,
          lean: true,
          ...values,
        });
        setData(next);
        if (next.message) toast(next.message);
        onDone?.(op, next);
        return next;
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not save", {
          tone: "error",
        });
      } finally {
        setBusy("");
      }
    },
    [toast, onDone],
  );
  return { data, busy, run, setData };
}
