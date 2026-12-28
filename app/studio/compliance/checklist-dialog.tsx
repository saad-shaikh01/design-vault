"use client";
import { useState } from "react";

/** Body of the pre-send checklist dialog. `ticks` is shared with the caller, which refuses to continue until every item is ticked. */
export function ChecklistBody({ items, ticks }: { items: readonly string[]; ticks: boolean[] }) {
  const [, redraw] = useState(0);
  return (
    <div role="group" aria-label="Pre-send checklist">
      <p>Before the first batch of this sequence goes out, confirm each point. This is your own checklist, not legal advice.</p>
      {items.map((t, i) => (
        <label key={i} className="cp-check">
          <input
            type="checkbox"
            checked={ticks[i]}
            onChange={(e) => {
              ticks[i] = e.target.checked;
              redraw((n) => n + 1);
            }}
          />
          <span>{t}</span>
        </label>
      ))}
    </div>
  );
}
