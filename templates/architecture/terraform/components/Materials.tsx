"use client";
import { useState } from "react";
import { img, materials } from "../data/site";
import s from "../styles/terraform.module.css";

export default function Materials({ name = "matter", start = 0 }: { name?: string; start?: number }) {
  const [i, set] = useState(start);
  const m = materials[i];
  return (
    <div className={s.matterGrid} id={"component-" + name}>
      <figure className={s.slab}>
        <img key={m.key} src={img("m-" + m.key + ".webp")} alt={m.name + " sample under low raking light"} />
      </figure>
      <div>
        <fieldset className={s.samples}>
          <legend>Choose a sample</legend>
          {materials.map((x, k) => (
            <label key={x.key}>
              <input type="radio" name={name} checked={k === i} onChange={() => set(k)} />
              <img src={img("m-" + x.key + ".webp")} alt="" loading="lazy" />
              <span>{x.name}</span>
            </label>
          ))}
        </fieldset>
        <dl className={s.spec} key={m.key} aria-live="polite">
          <div><dt>Where we use it</dt><dd>{m.role}</dd></div>
          <div><dt>How it feels</dt><dd>{m.feel}</dd></div>
          <div><dt>What it asks of you</dt><dd>{m.care}</dd></div>
        </dl>
      </div>
    </div>
  );
}
