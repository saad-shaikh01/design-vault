"use client";
import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { link, art } from "../data";
import { direct } from "../animations/direct";
import s from "../site.module.css";
const scenes = [
  [
    "Grind",
    "Bright",
    "Small-batch coffee, roasted for the first good moment of your day.",
  ],
  ["Crack", "Open", "A clean grind lets every bean give up its sweetness."],
  ["Pour", "Slow", "Wet the grounds. Give them 30 seconds to bloom."],
  [
    "Sip",
    "Deep",
    "Take a second sip as it cools. Notice how the fruit comes through.",
  ],
  ["Meet", "Yours", "Three roasts. One morning ritual."],
];
export default function Ritual() {
  const root = useRef<HTMLElement>(null);
  useEffect(() => direct(root.current!), []);
  return (
    <section id="ritual" data-section="ritual" ref={root} className={s.track}>
      <div className={s.stage}>
        {scenes.map(([a, b, copy], i) => (
          <div
            key={a}
            data-chapter={i}
            inert={i !== 0}
            className={s.scene}
            aria-hidden={i !== 0}
          >
            <div className={s.title}>
              {i === 0 ? (
                <h1>
                  {a} <em>{b}</em>
                </h1>
              ) : (
                <h2>
                  {a} <em>{b}</em>
                </h2>
              )}
            </div>
            <div className={s.copy}>
              <small>
                0{i + 1} / 05　 ✳　{" "}
                {
                  [
                    "The ritual",
                    "The grind",
                    "The bloom",
                    "The cup",
                    "The collection",
                  ][i]
                }
              </small>
              <p>{copy}</p>
              <a className={s.cta} href={link(i === 2 ? "brew" : "shop")}>
                {i === 2 ? "Brew guide" : "Shop coffee"}{" "}
                <ArrowUpRight size={19} />
              </a>
            </div>
          </div>
        ))}
        <div
          className={s.poster}
          style={{
            backgroundImage: ["left", "right", "mill"]
              .map((k) => "url(" + art(k) + ")")
              .join(","),
          }}
        />
        <canvas aria-hidden="true" />
        <div className={s.seal}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <defs>
              <path
                id="morrow-ring"
                d="M60 60m-45 0a45 45 0 1 1 90 0a45 45 0 1 1 -90 0"
              />
            </defs>
            <text>
              <textPath href="#morrow-ring" textLength="282">
                FRESHLY ROASTED • SPECIALTY COFFEE •{" "}
              </textPath>
            </text>
          </svg>
          <span className={s.sun} />
        </div>
        <div className={s.progress}>
          <ArrowDown size={17} /> Scroll to brew <i />
        </div>
      </div>
    </section>
  );
}
