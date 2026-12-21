"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import s from "../styles/terraform.module.css";

const steps = [
  { key: "building", short: "Building", q: "What are we making?", options: ["Villa", "Private residence", "Guest house or resort", "Interior of an existing building"] },
  { key: "ground", short: "Land", q: "Where is the site in its story?", options: ["I own the land", "I am about to buy", "Still searching", "Existing building"] },
  { key: "budget", short: "Budget", q: "Construction budget you have in mind (USD)", options: ["Under 1 million", "1 to 3 million", "3 to 8 million", "Above 8 million", "Not sure yet"] },
  { key: "start", short: "Timing", q: "When would you like to begin?", options: ["Within 3 months", "Within a year", "Later", "No date yet"] },
];

export default function Enquiry() {
  const [step, go] = useState(0);
  const [data, set] = useState<Record<string, string>>({});
  const [error, warn] = useState("");
  const [done, finish] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (moved.current) title.current?.focus();
  }, [step, done]);
  useEffect(() => () => URL.revokeObjectURL(done), [done]);

  function move(n: number) {
    moved.current = true;
    warn("");
    go(n);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step < steps.length) {
      if (!data[steps[step].key]) return warn("Choose one answer to continue.");
      return move(step + 1);
    }
    if (!data.name?.trim() || !/^\S+@\S+\.\S+$/.test(data.email || ""))
      return warn("Add your name and a valid email address.");
    const lines = [
      "TERRAFORM site brief (demonstration)",
      "",
      ...steps.map((x) => x.q + ": " + data[x.key]),
      "Name: " + data.name.trim(),
      "Email: " + data.email,
      "About the site: " + (data.note?.trim() || "-"),
    ];
    moved.current = true;
    finish(URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain" })));
  }

  return (
    <section id="section-enquiry" data-section="enquiry" className={s.enquiry}>
      <aside>
        <h1>Site brief</h1>
        <p>Five short steps. This is a demonstration: nothing is sent anywhere. You download your answers at the end.</p>
        <ol>
          {steps.map((x, i) => (
            <li key={x.key} aria-current={i === step ? "step" : undefined}>{data[x.key] || x.short}</li>
          ))}
          <li aria-current={step === steps.length ? "step" : undefined}>About you</li>
        </ol>
      </aside>
      {done ? (
        <div className={s.form}>
          <h2 ref={title} tabIndex={-1}>Your brief is ready.</h2>
          <p>Nothing has been sent. Keep the file and share it when you choose.</p>
          <div>
            <a className={s.button} href={done} download="terraform-site-brief.txt">Download brief</a>
            <button type="button" className={s.quiet} onClick={() => { finish(""); move(0); }}>Edit answers</button>
          </div>
        </div>
      ) : (
        <form className={s.form} onSubmit={submit} noValidate key={step}>
          <h2 ref={title} tabIndex={-1}>{step < steps.length ? steps[step].q : "Who should we answer?"}</h2>
          {step < steps.length ? (
            <fieldset className={s.options}>
              <legend>{steps[step].q}</legend>
              {steps[step].options.map((o) => (
                <label key={o}>
                  <input type="radio" name={steps[step].key} checked={data[steps[step].key] === o} onChange={() => { set({ ...data, [steps[step].key]: o }); warn(""); }} />
                  <span>{o}</span>
                </label>
              ))}
            </fieldset>
          ) : (
            <div className={s.fields}>
              <label>Name<input autoComplete="name" value={data.name || ""} onChange={(e) => set({ ...data, name: e.target.value })} /></label>
              <label>Email<input type="email" autoComplete="email" value={data.email || ""} onChange={(e) => set({ ...data, email: e.target.value })} /></label>
              <label>About the site (optional)<textarea rows={3} maxLength={600} value={data.note || ""} onChange={(e) => set({ ...data, note: e.target.value })} /></label>
            </div>
          )}
          <p role="alert" className={s.error}>{error}</p>
          <div>
            {step > 0 && <button type="button" className={s.quiet} onClick={() => move(step - 1)}>Back</button>}
            <button className={s.button}>{step < steps.length ? "Continue" : "Prepare brief"}</button>
          </div>
        </form>
      )}
    </section>
  );
}
