"use client";
import { useState } from "react";
import ProjectHead from "../components/ProjectHead";
import Aperture from "../components/Aperture";
import Next from "../components/Next";
import { img } from "../data/site";
import s from "../styles/terraform.module.css";
export default function Marlow() {
  const [x, set] = useState(50);
  return (
    <section id="section-marlow" data-section="marlow">
      <ProjectHead slug="marlow-house" facts={[["Type", "Private residence"], ["Structure", "Board-marked concrete"], ["Inside", "Oiled oak"], ["Status", "Concept study"]]} />
      <div className={s.block}>
        <header className={s.head}><h2>Cold outside,<br /><em>warm one step in.</em></h2><p>Drag the line to move between the gravel plain and the room behind the glass.</p></header>
        <div className={s.compare} id="component-threshold-slider">
          <img src={img("res-hero.webp")} alt="Marlow House seen from outside at dusk" />
          <img src={img("res-living.webp")} alt="The living room inside Marlow House at dusk" style={{ clipPath: `inset(0 0 0 ${x}%)` }} />
          <i style={{ left: x + "%" }} />
          <input type="range" min="0" max="100" value={x} onChange={(e) => set(+e.target.value)} aria-label="Outside to inside" aria-valuetext={x + "% outside"} />
        </div>
      </div>
      <div className={s.block}>
        <Aperture shape="slot" className={s.wide}><img src={img("res-living.webp")} alt="Oak floor and low seating facing the evening landscape" loading="lazy" /></Aperture>
        <p className={s.move}>Lamps sit low and out of the glass, so the hills stay visible after dark.</p>
      </div>
      <Next slug="sarai" name="Sarai" />
    </section>
  );
}
