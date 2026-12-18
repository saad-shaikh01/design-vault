"use client";
import { useState } from "react";
import Drawing from "./Drawing";
import { img, views, type View } from "../data/site";
import s from "../styles/terraform.module.css";

export default function FloorPlan() {
  const [view, set] = useState<View>("living");
  const v = views[view];
  return (
    <div className={s.planGrid} id="component-floor-plan">
      <div>
        <div className={s.planSheet}>
          <Drawing view="-15.5 -8 31 28">
            {(Object.keys(views) as View[]).map((k) => {
              const p = views[k];
              return (
                <g key={k} transform={`translate(${p.x} ${p.y})`} className={k === view ? s.eyeOn : s.eye} onClick={() => set(k)}>
                  {k === view && <path d="M0 0L5.5 2.6A6 6 0 0 0 5.5 -2.6Z" transform={`rotate(${p.dir})`} className={s.cone} />}
                  <circle r="1.6" className={s.hit} />
                  <circle r="0.65" />
                </g>
              );
            })}
          </Drawing>
        </div>
        <div className={s.chips} role="group" aria-label="Choose a viewpoint">
          {(Object.keys(views) as View[]).map((k) => (
            <button key={k} type="button" aria-pressed={k === view} onClick={() => set(k)}>{views[k].name}</button>
          ))}
        </div>
      </div>
      <figure className={s.planView} aria-live="polite">
        <img key={view} src={img(v.image)} alt={"Casa Aloe, " + v.name.toLowerCase() + " view"} />
        <figcaption><strong>{v.name}</strong>{v.note}</figcaption>
      </figure>
    </div>
  );
}
