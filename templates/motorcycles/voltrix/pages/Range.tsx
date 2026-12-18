"use client";
import { useState } from "react";
import { Action, Picture, Choices } from "../components/Ui";
import { conditions, miles } from "../sections/Distance";
import s from "../styles/Voltrix.module.css";
export default function Range() {
  const [mix, select] = useState(1),
    [charge, adjust] = useState(80),
    [units, change] = useState(0),
    [dc, switchCharger] = useState(1);
  return (
    <>
      <section
        data-section="estimator"
        id="section-estimator"
        data-motion="estimator"
        className={s.landscape}
      >
        <Picture name="road" alt="" eager />
        <div className={s.copy}>
          <div className={s.kicker}>Range estimator</div>
          <h1 key={mix + "-" + units} aria-live="polite" className={s.change}>
            {Math.round(((miles[mix] * charge) / 100) * (units ? 1.60934 : 1))}{" "}
            {units ? "km" : "mi"}
          </h1>
          <div className="dv:flex dv:flex-wrap dv:gap-4">
            <Choices
              index={mix}
              choose={select}
              label="Route type"
              items={conditions}
            />
            <Choices
              index={units}
              choose={change}
              label="Distance units"
              items={["mi", "km"]}
            />
          </div>
          <label>
            Starting charge · {charge}%
            <input
              type="range"
              value={charge}
              onChange={(e) => adjust(+e.target.value)}
            />
          </label>
          <p>
            Distance to empty at this charge. The estimate scales with battery
            percentage. Cold weather, climbing and a headwind can reduce it.
            Leave a reserve.
          </p>
          <Action to="#section-charging">Plan a stop</Action>
        </div>
      </section>
      <section
        id="section-charging"
        data-section="charging"
        data-motion="charging"
        className={s.split}
      >
        <div className={s.photo}>
          <Picture name="plug" alt="Charge lead connected to the VX-01" />
        </div>
        <div className={s.copy}>
          <div className={s.kicker}>20–80% charge</div>
          <h2 key={dc} aria-live="polite" className={s.change}>
            {dc ? 18 : 100} min
          </h2>
          <Choices
            items={["AC · 7.2 kW", "DC · 50 kW"]}
            index={dc}
            choose={switchCharger}
            label="Charger"
          />
          <p>
            {dc
              ? "Look for CCS1 in the US or CCS2 in Europe. The pack accepts up to 50 kW. Charging slows near full."
              : "Use a compatible wall unit with a J1772 plug in the US or Type 2 in Europe. The onboard converter accepts up to 7.2 kW."}{" "}
            Times assume a warm pack and full station output.
          </p>
          <Action to="/configure">Choose your market</Action>
        </div>
      </section>
    </>
  );
}
