"use client";
import { useState } from "react";
import s from "../styles/Voltrix.module.css";
import { Picture, Choices, Action } from "../components/Ui";
export const miles = [180, 126, 92];
export const conditions = ["City", "Mixed", "Highway"];
export default function Distance() {
  const [i, set] = useState(1);
  return (
    <section
      id="section-distance"
      data-section="distance"
      data-motion="range"
      className={s.landscape}
    >
      <Picture
        name="road"
        alt="A winding pass through volcanic hills at dusk"
      />
      <div className={s.copy}>
        <div className={s.kicker}>Estimated range</div>
        <h2 aria-live="polite" key={i} className={s.change}>
          {miles[i]} mi <small>/ {Math.round(miles[i] * 1.60934)} km</small>
        </h2>
        <Choices
          label="Riding conditions"
          items={conditions}
          index={i}
          choose={set}
        />
        <p>
          {
            [
              "Short blocks and frequent stops give regenerative braking more chances to recover energy.",
              "A full charge split between city streets and open roads.",
              "Sustained speed increases air resistance and shortens the distance between stops.",
            ][i]
          }
        </p>
        <Action to="/range">Estimate your ride</Action>
      </div>
    </section>
  );
}
