"use client";
import { useState, useRef } from "react";
import { cases, pathFor } from "../data";
import Poster from "../components/Poster";
import s from "../site.module.css";
export default function Billboard() {
  const [i, set] = useState(0),
    start = useRef(0);
  const shift = (d: number) =>
    set((v) => (v + d + cases.length) % cases.length);
  return (
    <section data-section="billboard" id="section-billboard">
      <div className={s.mast}>
        <h1>Ruckus</h1>
        <div>
          <span className={s.star} aria-hidden>
            <svg width="1em" height="1em" viewBox="0 0 100 100">
              {Array.from({ length: 6 }, (_, i) => (
                <rect
                  key={i}
                  x="44"
                  width="12"
                  height="100"
                  fill="currentColor"
                  transform={"rotate(" + 30 * i + " 50 50)"}
                />
              ))}
            </svg>
          </span>
          <p>
            Independent creative agency.
            <br />
            Building brands through culture, content & paid media.
          </p>
        </div>
      </div>
      <div
        className={s.stage}
        onTouchStart={(e) => (start.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const d = start.current - e.changedTouches[0].clientX;
          if (Math.abs(d) > 60) shift(Math.sign(d));
        }}
      >
        <Poster index={i} />
        <a href={pathFor(i)} aria-live="polite">
          <small>Featured work &nbsp; / &nbsp; 0{i + 1} — 03</small>
          {cases[i].name}{" "}
          <svg
            width="0.78em"
            height="0.78em"
            aria-hidden="true"
            viewBox="0 0 20 20"
          >
            <path
              d="M2 18 18 2M2 2h16v16"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            />
          </svg>
        </a>
        <div>
          <button aria-label="Previous campaign" onClick={() => shift(-1)}>
            ←
          </button>
          <button aria-label="Next campaign" onClick={() => shift(1)}>
            →
          </button>
        </div>
      </div>
    </section>
  );
}
