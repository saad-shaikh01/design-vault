"use client";
import { useState, type FormEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type { Lead } from "../../../../lib/studio/model";
import type { Task, TimelineItem } from "../../../../lib/studio/api/workspace";
import { fields } from "../../ui";
import { colourOf, useTagColours } from "../../crm/tag-colours";

type Post = (path: string, body: Record<string, unknown>) => Promise<void>;
const typeLabel: Record<string, string> = {
  note: "Note",
  status: "Status",
  payment: "Payment",
  pitch: "Pitch",
  task: "Task",
  call: "Call",
  meeting: "Meeting",
  message_out: "Sent",
  message_in: "Received",
  contact: "Contact",
  field: "Field",
};
const today = () => new Date().toISOString().slice(0, 10);

export function Tags({ l, save }: { l: Lead; save: (tags: string[]) => Promise<void> }) {
  const tags = l.tags ?? [];
  const [text, setText] = useState("");
  const colours = useTagColours();
  return (
    <section className="ws-panel" aria-labelledby="ws-tags">
      <h2 id="ws-tags">Tags</h2>
      {tags.length > 0 && (
        <ul className="ws-tags">
          {tags.map((t) => (
            <li key={t} className="crm-chip" data-colour={colourOf(colours, t)}>
              {t}
              <button
                type="button"
                aria-label={`Remove tag ${t}`}
                onClick={() => void save(tags.filter((x) => x !== t))}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="ws-inline"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          setText("");
          void save([...tags, t]);
        }}
      >
        <input
          aria-label="New tag"
          placeholder="Add a tag"
          value={text}
          maxLength={30}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" disabled={!text.trim()}>
          <Plus size={14} aria-hidden="true" /> Add
        </button>
      </form>
    </section>
  );
}

export function Tasks({ tasks, post }: { tasks: Task[]; post: Post }) {
  const t = today();
  // the checkbox answers at once; the server state replaces it when the request settles
  const [pending, setPending] = useState<Record<string, boolean>>({});
  return (
    <section className="ws-panel" aria-labelledby="ws-tasks">
      <h2 id="ws-tasks">Tasks</h2>
      {tasks.length === 0 ? (
        <p className="ws-none">No tasks yet. Add the next thing to do for this lead.</p>
      ) : (
        <ul className="ws-tasks">
          {tasks.map((k) => (
            <li key={k.id} data-done={pending[k.id] ?? !!k.done}>
              <label>
                <input
                  type="checkbox"
                  checked={pending[k.id] ?? !!k.done}
                  onChange={(e) => {
                    const done = e.target.checked;
                    setPending((p) => ({ ...p, [k.id]: done }));
                    void post("", { op: "toggleTask", taskId: k.id, done }).finally(
                      () =>
                        setPending((p) => {
                          const { [k.id]: _, ...rest } = p;
                          return rest;
                        }),
                    );
                  }}
                />
                <span>{k.title}</span>
              </label>
              {k.due_at && (
                <small className={!k.done && k.due_at <= t ? "late" : ""}>
                  {k.due_at}
                </small>
              )}
              <button
                type="button"
                aria-label={`Delete task ${k.title}`}
                onClick={() => void post("", { op: "deleteTask", taskId: k.id })}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="ws-inline"
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          const form = e.currentTarget;
          const v = fields(e);
          form.reset();
          void post("", { op: "addTask", title: v.title, due: v.due });
        }}
      >
        <input name="title" aria-label="Task" placeholder="New task" required maxLength={200} />
        <input name="due" type="date" aria-label="Task due date" />
        <button type="submit">
          <Plus size={14} aria-hidden="true" /> Add
        </button>
      </form>
    </section>
  );
}

export function Notes({
  leadId,
  items,
  note,
}: {
  leadId: string;
  items: TimelineItem[];
  note: (text: string) => Promise<void>;
}) {
  return (
    <section className="ws-panel" aria-labelledby="ws-notes">
      <h2 id="ws-notes">Notes and activity</h2>
      <form
        onSubmit={(e) => {
          const form = e.currentTarget;
          const v = fields(e);
          form.reset();
          void note(String(v.note));
        }}
      >
        <label>
          Private note
          <textarea name="note" required maxLength={3000} />
        </label>
        <button>Add note</button>
      </form>
      <p className="ws-none">
        <a href={`/studio/compliance?lead=${encodeURIComponent(leadId)}`}>Consent, data export and erasure…</a>
      </p>
      {items.length === 0 ? (
        <p className="ws-none">Nothing has happened yet.</p>
      ) : (
        <ol className="ws-timeline" aria-label="History">
          {items.map((v, i) => (
            <li key={i} data-type={v.type}>
              <time dateTime={v.ts}>
                {new Date(v.ts).toLocaleString()}
                {typeLabel[v.type] && (
                  <span className="crm-ty" data-dir={v.direction}>
                    {" · "}
                    {typeLabel[v.type]}
                  </span>
                )}
              </time>
              <p>{v.text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
