"use client";
import { Fragment, useState } from "react";
import { Action, Choices, Picture } from "../components/Ui";
import s from "../styles/Voltrix.module.css";
const groups = [
  [
    "Performance",
    ["Peak power", "150 hp", "112 kW"],
    ["Peak motor torque", "151 lb-ft", "205 Nm"],
    ["Acceleration", "0–60 mph in 2.8 s", "0–97 km/h in 2.8 s"],
    ["Top speed", "145 mph", "233 km/h"],
    ["Transmission", "Single speed · belt"],
  ],
  [
    "Energy",
    ["Usable capacity", "18 kWh"],
    ["City / mixed / highway", "180 / 126 / 92 mi", "290 / 203 / 148 km"],
    ["AC / DC limit", "7.2 / 50 kW"],
    ["DC charge · 20–80%", "18 min"],
  ],
  [
    "Chassis",
    ["Frame", "Steel trellis"],
    ["Seat height", "32.1 in", "815 mm"],
    ["Wheelbase", "57.5 in", "1,460 mm"],
    ["Curb weight", "481 lb", "218 kg"],
    ["Front discs", "2 × 12.6 in", "2 × 320 mm"],
    ["Tires", "120/70 ZR17 · 190/55 ZR17"],
  ],
] as const;
export default function Specifications() {
  const [unit, set] = useState(0);
  return (
    <section
      id="section-figures"
      data-section="figures"
      className={s.specs}
      data-motion="conversion"
    >
      <div>
        <div className={s.kicker}>VX-01</div>
        <h1>Specifications</h1>
        <Choices
          label="Unit system"
          index={unit}
          choose={set}
          items={["US", "Metric"]}
        />
        <div className={s.specPhoto}>
          <Picture name="nose" alt="Front stance" eager />
        </div>
      </div>
      <div key={unit} className={s.change}>
        {groups.map(([title, ...specs]) => (
          <div key={title}>
            <h3>{title}</h3>
            <dl className={s.rows}>
              {specs.map(([key, us, metric]) => (
                <Fragment key={key}>
                  <dt>{key}</dt>
                  <dd>{unit && metric ? metric : us}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
        ))}
        <p>
          Illustrative targets for the standard build. Range varies with speed,
          weather and load.
        </p>
        <Action to="/configure">Configure VX-01</Action>
      </div>
    </section>
  );
}
