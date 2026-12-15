"use client";
import { useState } from "react";
import { href, projects } from "../data";
import Cover from "../components/Cover";
import s from "../site.module.css";
export default function Lead() {
  const [i, set] = useState(0);
  return (
    <section id="section-lead" data-section="lead" className={s.hero}>
      <div>
        <small>
          <b>✳</b> Independent marketing studio
        </small>
        <h1>
          Good taste.
          <br />
          <em>Real growth.</em>
        </h1>
        <p>
          We help independent brands find their audience through art direction,
          paid media and email.
        </p>
        <a className={s.line} href={href("/work")}>
          Explore our work →
        </a>
      </div>
      <div aria-live="polite">
        <Cover index={i} anchor />
        <div className={s.controls}>
          <small>0{i + 1} / 02</small>
          {[-1, 1].map((step) => (
            <button
              key={step}
              aria-label={step === 1 ? "Next project" : "Previous project"}
              onClick={() =>
                set(
                  (current) =>
                    (current + step + projects.length) % projects.length,
                )
              }
            >
              {step === 1 ? "→" : "←"}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
