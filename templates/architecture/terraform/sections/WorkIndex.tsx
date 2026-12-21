"use client";
import { useState } from "react";
import { img, link, projects } from "../data/site";
import s from "../styles/terraform.module.css";
const filters = ["All", "Villa", "Residence", "Hospitality"] as const;
export default function WorkIndex() {
  const [f, set] = useState<(typeof filters)[number]>("All");
  const [over, look] = useState(0);
  const shown = projects.filter((p) => f === "All" || p.type === f);
  const active = shown[Math.min(over, shown.length - 1)];
  return (
    <section id="section-index" data-section="index" className={s.index}>
      <h1>Work</h1>
      <p>Three concept studies, one per building type.</p>
      <div className={s.chips} role="group" aria-label="Filter by building type">
        {filters.map((x) => <button key={x} type="button" aria-pressed={x === f} onClick={() => { set(x); look(0); }}>{x}</button>)}
      </div>
      <div className={s.indexGrid}>
        <ul key={f}>
          {shown.map((p, i) => (
            <li key={p.slug}>
              <a href={link("work/" + p.slug)} onMouseEnter={() => look(i)} onFocus={() => look(i)}>
                <img src={img(p.image)} alt="" />
                <span>{p.name}</span>
                <small>{p.type} · {p.place}</small>
              </a>
            </li>
          ))}
        </ul>
        <figure key={active.slug} aria-hidden="true"><img src={img(active.image)} alt="" /><figcaption>{active.line}</figcaption></figure>
      </div>
    </section>
  );
}
