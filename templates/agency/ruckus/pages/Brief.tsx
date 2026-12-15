"use client";
import { useState } from "react";
import { offers } from "../data";
import s from "../site.module.css";
export default function Brief() {
  const [saved, set] = useState(false);
  return (
    <div className={s.top}>
      <h1>Brief us</h1>
      <div className={s.pair}>
        <p>
          Build a one-page project brief for your team. This demo downloads a
          text file locally. Nothing is sent to the studio.
        </p>
        <form
          onChange={() => set(false)}
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const file = new Blob(
              [
                "RUCKUS / PROJECT BRIEF\n\n",
                ...Array.from(
                  fields,
                  ([k, v]) => k + ": " + String(v).trim() + "\n\n",
                ),
              ],
              { type: "text/plain;charset=utf-8" },
            );
            const a = document.createElement("a");
            a.href = URL.createObjectURL(file);
            a.download = "ruckus-brief.txt";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            set(true);
          }}
        >
          <label>
            Brand
            <input name="Brand" required pattern=".*\S.*" maxLength={100} />
          </label>
          <label>
            Scope
            <select name="Scope">
              {["Full launch", ...offers.map((o) => o[0])].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            Studio budget
            <select name="Budget">
              {["To discuss", "£5–15k", "£15–30k", "£30k+"].map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
          <label>
            What should change after launch?
            <textarea
              name="Objective"
              required
              rows={4}
              maxLength={1500}
              onChange={(e) =>
                e.target.setCustomValidity(
                  e.target.value.trim() ? "" : "Enter a project objective.",
                )
              }
            />
          </label>
          <button className={s.cta}>Download brief ↓</button>
          <p role="status">
            {saved ? "Brief prepared. Check your downloads." : ""}
          </p>
        </form>
      </div>
    </div>
  );
}
