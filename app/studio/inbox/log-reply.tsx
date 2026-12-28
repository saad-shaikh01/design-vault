"use client";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { Select } from "../select";
import { api, outcomes } from "./shared";

type Found = { id: string; name: string; city: string; stage: string };

/** Manual "Log a reply": which lead, which channel, what they said, and what happens next. */
export function LogReply({ leadId, onClose, onLogged }: { leadId: string; onClose: () => void; onLogged: (id: string) => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Found | null>(leadId ? { id: leadId, name: "this lead", city: "", stage: "" } : null);
  const [channel, setChannel] = useState("email");
  const [text, setText] = useState("");
  const [outcome, setOutcome] = useState("none");
  const [busy, setBusy] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!leadId) return;
    fetch(`/api/studio/leads/${leadId}`, { cache: "no-store" })
      .then((r) => readJson<{ lead?: { profile?: { name?: string; city?: string }; stage?: string } }>(r))
      .then((d) => d.lead?.profile?.name && setPicked({ id: leadId, name: d.lead.profile.name, city: d.lead.profile.city ?? "", stage: d.lead.stage ?? "" }))
      .catch(() => undefined);
  }, [leadId]);
  useEffect(() => {
    if (picked || q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/studio/leads?q=${encodeURIComponent(q.trim())}&size=25`, { cache: "no-store" })
        .then((r) => readJson<{ items: Found[] }>(r))
        .then((d) => live && setFound(d.items.slice(0, 6)))
        .catch(() => live && setFound([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, picked]);

  async function submit() {
    if (!picked) return;
    setBusy(true);
    try {
      const r = await post<{ message: string; id: string }>(api, { op: "log-reply", leadId: picked.id, channel, text, outcome });
      toast(r.message);
      onLogged(r.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not log the reply", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="st-overlay" />
        <Dialog.Content className="st-dialog studio-dialog ib-log" aria-describedby="ib-log-help">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Dialog.Title>Log a reply</Dialog.Title>
            <Dialog.Description id="ib-log-help" className="ib-hint">
              For an answer that came in outside Studio, such as a WhatsApp chat, a call or a mail app. Logging it stops the lead&apos;s running sequences.
            </Dialog.Description>
            <div className="ib-log-field">
              <label htmlFor="ib-lead">Lead</label>
              {picked ? (
                <div className="ib-picked">
                  <strong>{picked.name}</strong>
                  {picked.city && <span>{picked.city}</span>}
                  <button type="button" onClick={() => setPicked(null)}>
                    Change
                  </button>
                </div>
              ) : (
                <>
                  <input id="ib-lead" ref={search} autoFocus autoComplete="off" value={q} placeholder="Search by business name" onChange={(e) => setQ(e.target.value)} />
                  {!picked && q.trim().length >= 2 && found.length > 0 && (
                    <ul className="ib-found" aria-label="Matching leads">
                      {found.map((f) => (
                        <li key={f.id}>
                          <button type="button" onClick={() => setPicked(f)}>
                            <strong>{f.name}</strong> <span>{[f.city, f.stage].filter(Boolean).join(" · ")}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
            <div className="ib-log-row">
              <Select
                label="Channel"
                summary={channel === "email" ? "Email" : "WhatsApp"}
                options={[
                  { value: "email", label: "Email" },
                  { value: "whatsapp", label: "WhatsApp" },
                ]}
                value={[channel]}
                onChange={([v]) => setChannel(v)}
                fixed
              />
              <Select label="Outcome" summary={outcomes.find((o) => o.value === outcome)?.label} options={outcomes} value={[outcome]} onChange={([v]) => setOutcome(v)} fixed />
            </div>
            <div className="ib-log-field">
              <label htmlFor="ib-text">What they said</label>
              <textarea id="ib-text" rows={5} maxLength={5000} value={text} placeholder="Paste or type the reply" onChange={(e) => setText(e.target.value)} />
            </div>
            <div className="st-dialog-actions">
              <button type="button" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="primary" disabled={busy || !picked}>
                Log reply
              </button>
            </div>
          </form>
          <Dialog.Close className="st-dialog-x" aria-label="Close dialog">
            <X size={16} aria-hidden="true" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
