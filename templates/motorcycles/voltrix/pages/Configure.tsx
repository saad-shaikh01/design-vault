"use client";
import { useState } from "react";
import { Choices, Arrow } from "../components/Ui";
import { Elevation } from "../components/Bike";
import s from "../styles/Voltrix.module.css";
const paints = ["Titanium", "Ember", "Atlantic"];
const colors = ["transparent", "#ff541d", "#3970b4"];
export default function Configure() {
  const [paint, set] = useState(0),
    [market, select] = useState(0),
    [kit, add] = useState(false),
    [saved, save] = useState("");
  const price = (value: number) =>
    (market ? "€" : "$") + value.toLocaleString("en-US");
  const total = price(
    (market ? 26900 : 24900) + (paint ? 650 : 0) + (kit ? 900 : 0),
  );
  const summary = [
    "VOLTRIX VX-01",
    market ? "EU · CCS2" : "US · CCS1",
    paints[paint],
    kit ? "Touring kit" : "Standard equipment",
    total,
    "Fictional concept estimate only. Excludes delivery and local fees. No order placed.",
  ].join("\n");
  return (
    <section
      data-section="studio"
      id="section-studio"
      data-motion="paint"
      className={s.config}
    >
      <div className={s.showroom}>
        <Elevation color={colors[paint]} alt={paints[paint] + " VX-01"} />
      </div>
      <div className={s.options}>
        <div className={s.kicker}>Build your bike</div>
        <h1>VX-01</h1>
        <Choices
          label="Market"
          items={["US · CCS1", "EU · CCS2"]}
          index={market}
          choose={select}
        />
        <h3>Body finish</h3>
        <div className={s.swatches}>
          {paints.map((x, i) => (
            <button key={x} onClick={() => set(i)} aria-pressed={paint === i}>
              <span style={{ backgroundColor: i ? colors[i] : "#c8c8cc" }} />
              {x}
            </button>
          ))}
        </div>
        <p>
          {paints[paint]} · {paint ? "+" + price(650) : "Included"}
        </p>
        <label className={s.kit}>
          <input
            type="checkbox"
            checked={kit}
            onChange={(e) => add(e.target.checked)}
          />
          Touring kit <span>+{price(900)}</span>
        </label>
        <p>
          Heated grips and a removable 18 L tail bag. Shown without accessories.
        </p>
        <h3 aria-live="polite">Estimate · {total}</h3>
        <p>
          Excludes delivery and local fees. Download a copy to your device. No
          order will be placed.
        </p>
        <a
          className={s.action}
          onClick={() => save(summary)}
          download="voltrix-vx01.txt"
          href={"data:text/plain;charset=utf-8," + encodeURIComponent(summary)}
        >
          Download build <Arrow angle={90} />
        </a>
        <div role="status">
          {saved === summary ? "Build file prepared." : ""}
        </div>
      </div>
    </section>
  );
}
