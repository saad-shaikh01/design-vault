"use client";
import { useState } from "react";
import type { Watch } from "../data/collection";
import { Shot } from "./Details";
import s from "../styles/site.module.css";
const points = ["Full dial", "Hands", "Moon", "Crown"];
export default function Loupe({ watch }: { watch: Watch }) {
  const [focus, setFocus] = useState(0);
  return (
    <div className={s.loupe} data-motion="loupe" data-point={focus}>
      <Shot
        name={watch.slug}
        eager
        alt={
          watch.dial +
          " moonphase watch with a fluted crown and " +
          watch.strap.toLowerCase() +
          " strap"
        }
      />
      <div role="group" aria-label="Magnify the watch">
        {points.map((p, i) => (
          <button
            aria-pressed={focus === i}
            key={p}
            onClick={() => setFocus(i)}
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
