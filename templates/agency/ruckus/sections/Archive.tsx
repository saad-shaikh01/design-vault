"use client";
import { useState } from "react";
import { cases, pathFor } from "../data";
import Poster from "../components/Poster";
import s from "../site.module.css";
export default function Archive() {
  const [filter, set] = useState("All");
  return (
    <section id="section-archive" data-section="archive" className={s.band}>
      <h2>Campaigns</h2>
      <div className={s.filters}>
        {["All", ...cases.map((c) => c.tag)].map((t) => (
          <button key={t} aria-pressed={filter === t} onClick={() => set(t)}>
            {t}
          </button>
        ))}
      </div>
      {cases.map((c, i) =>
        filter === "All" || filter === c.tag ? (
          <a className={s.strip} key={c.name} href={pathFor(i)}>
            <Poster index={i} />
            <span>{c.name}</span>
            <small>
              {c.tag}{" "}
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
            </small>
          </a>
        ) : null,
      )}
    </section>
  );
}
