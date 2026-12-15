"use client";
import { useState } from "react";
export default function Brief() {
  const [draft, set] = useState("");
  return (
    <section id="section-brief" data-section="brief">
      <small>New business / Project planner</small>
      <h1>
        Tell us <em>what’s next.</em>
      </h1>
      <p>
        Prepare a brief to share with your team. This demo keeps your details in
        this tab and sends nothing.
      </p>
      <form
        onChange={() => set("")}
        onSubmit={(e) => {
          e.preventDefault();
          set(
            Array.from(
              new FormData(e.currentTarget),
              ([k, v]) => k + ": " + v,
            ).join("\n"),
          );
        }}
      >
        <label>
          Brand
          <input name="Brand" required pattern=".*\S.*" maxLength={90} />
        </label>
        <label>
          Service
          <select name="Service">
            {[
              "Art direction",
              "Paid media",
              "Email strategy",
              "Integrated campaign",
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Campaign goal
          <textarea name="Goal" required maxLength={1200} rows={4} />
        </label>
        <button>Prepare brief →</button>
      </form>
      <div aria-live="polite">
        {draft && (
          <>
            <h2>Your brief</h2>
            <pre>{draft}</pre>
            <a
              download="folio-brief.txt"
              href={
                "data:text/plain;charset=utf-8," + encodeURIComponent(draft)
              }
            >
              Download brief ↓
            </a>
          </>
        )}
      </div>
    </section>
  );
}
