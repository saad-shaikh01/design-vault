"use client";
import { useEffect, useRef, useState } from "react";
import { track } from "../animations/timeline";
import { Arrow, Action, Picture } from "../components/Ui";
import s from "../styles/Voltrix.module.css";
const views = [
  ["hero", "Titanium VX-01 at dusk"],
  ["nose", "Front view and split LED headlight"],
  ["rear", "Rear view and floating tail"],
];
export default function Reveal() {
  const [index, set] = useState(0);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current!;
    return track(
      el,
      (t) => el.style.setProperty("--push", String(Math.max(0, 2 * t - 1))),
      "pass",
    );
  }, []);
  return (
    <section
      id="section-reveal"
      ref={root}
      className={s.hero}
      data-section="reveal"
      data-motion="approach"
    >
      <div className={s.horizon} data-shot={index}>
        {views.map(([name, alt], i) => (
          <div key={name} aria-hidden={i !== index}>
            <Picture name={name} alt={alt} eager={i === 0} />
          </div>
        ))}
      </div>
      <div className={s.intro}>
        <div className={s.kicker}>All-electric streetfighter</div>
        <h1 aria-label="VX-01">
          <svg aria-hidden="true" viewBox="0 0 436 90" fill="currentColor">
            <g transform="translate(17 1) skewX(-11)" fillRule="evenodd">
              <path d="M0 0h30l23 63L83 0h31L68 88H33zM110 0h34l21 25L190 0h35l-45 43 36 45h-35l-21-27-27 27H97l48-46z" />
              <path d="M218 38h43v15h-43z" fill="var(--colors-signal)" />
              <path d="M297 0h52q20 0 20 19v50q0 19-20 19h-52q-22 0-22-19V19q0-19 22-19m12 20q-7 0-7 7v34q0 7 7 7h26q7 0 7-7V27q0-7-7-7zM378 16l20-16h20v88h-27V26l-13 8z" />
            </g>
          </svg>
        </h1>
        <dl className={s.stats}>
          {[
            ["2.8", "s", "0–60 mph"],
            ["150", "hp", "Peak power"],
            ["180", "mi", "City range"],
          ].map(([v, u, l]) => (
            <div key={l}>
              <dt>{l}</dt>
              <dd>
                {v}
                <span>{u}</span>
              </dd>
            </div>
          ))}
        </dl>
        <Action to="#section-launch">Explore VX-01</Action>
      </div>
      <div className={s.rail}>
        <a className={s.scroll} href="#section-launch">
          <Arrow angle={90} />
          <span>Scroll to ride</span>
        </a>
        <div
          className="dv:flex dv:items-center dv:gap-3"
          role="group"
          aria-label="Motorcycle views"
        >
          <span
            className={s.counter}
            aria-live="polite"
            aria-label={views[index][1]}
          >
            0{index + 1}
            <i
              style={{ backgroundSize: ((index + 1) * 100) / 3 + "% 100%" }}
            />{" "}
            <span>03</span>
          </span>
          {[-1, 1].map((d) => (
            <button
              key={d}
              className={s.circle}
              aria-label={d === 1 ? "Next view" : "Previous view"}
              onClick={() => set((i) => (i + d + 3) % 3)}
            >
              <Arrow angle={d === 1 ? 0 : 180} />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
