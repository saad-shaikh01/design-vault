"use client";
import { useState } from "react";
import s from "../site.module.css";
const steps = [
  [
    "Listen",
    "Bring a sales report, three customer complaints and your best-performing ad. We leave day one with a single question to test.",
  ],
  [
    "Make",
    "We pitch two routes with rough cuts. Your team picks one before we book talent, locations or media.",
  ],
  [
    "Learn",
    "After launch we review holdout data with your team. The winning hook, failed cuts and next test go into a shared playbook.",
  ],
];
export default function Method() {
  const [i, set] = useState(0);
  return (
    <section id="section-method" data-section="method" className={s.split}>
      <small>Our process / 0{i + 1}</small>
      <div>
        <div className={s.filters}>
          {steps.map(([n], j) => (
            <button key={n} aria-pressed={i === j} onClick={() => set(j)}>
              {n}
            </button>
          ))}
        </div>
        <p aria-live="polite">{steps[i][1]}</p>
      </div>
    </section>
  );
}
