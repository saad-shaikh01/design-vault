"use client";
import { useState } from "react";
import { Action, Choices, Picture } from "../components/Ui";
import s from "../styles/Voltrix.module.css";
export default function Engineering() {
  const [mode, set] = useState(1),
    [twist, turn] = useState(45);
  const torque = (x: number) =>
    205 * [0.65 * x * x, x, 1.6 * x - 0.6 * x * x][mode];
  const curve = Array.from(
    { length: 51 },
    (_, i) => i * 8 + "," + (202 - (190 * torque(i / 50)) / 205),
  ).join(" ");
  return (
    <>
      <section
        data-section="systems"
        id="section-systems"
        className={s.landscape}
      >
        <Picture name="motor" alt="Machined aluminum motor casing" eager />
        <div className={s.copy}>
          <div className={s.kicker}>VX-01 / Engineering</div>
          <h1>One gear.</h1>
          <p>
            A permanent magnet motor spins through a fixed reduction. A belt
            takes that rotation to the rear wheel. Roll off the throttle and the
            motor becomes a generator, feeding energy back into the pack.
          </p>
          <Action to="#section-response">Test ride modes</Action>
        </div>
      </section>
      <section
        data-section="response"
        data-motion="torque"
        id="section-response"
        className={s.split}
      >
        <div className={s.copy}>
          <div className={s.kicker}>Throttle simulator</div>
          <h2>Dial it in.</h2>
          <Choices
            items={["Rain", "Road", "Sport"]}
            label="Ride mode"
            index={mode}
            choose={set}
          />
          <p>
            {
              [
                "A softer opening and a lower torque ceiling make small inputs easier to meter.",
                "A linear map gives you half the available torque at half throttle.",
                "A steeper initial curve brings more torque into the first half of the twist.",
              ][mode]
            }
          </p>
          <label>
            Throttle · {twist}% / {Math.round(torque(twist / 100))} Nm
            <input
              type="range"
              value={twist}
              onChange={(e) => turn(+e.target.value)}
            />
          </label>
          <Action to="/specifications">Motor specifications</Action>
        </div>
        <div className={s.graph}>
          <div className={s.kicker}>Requested torque</div>
          <h2 aria-live="polite">{Math.round(torque(twist / 100))} Nm</h2>
          <svg viewBox="-10 0 420 215" aria-hidden="true">
            <path
              stroke="#555"
              fill="none"
              d="M0 12H400M0 107H400M0 202H400M0 12V202M200 12V202M400 12V202"
            />
            <polyline
              points={curve}
              stroke="var(--colors-signal)"
              fill="none"
              strokeWidth="4"
            />
            <circle
              cx={twist * 4}
              cy={202 - (190 * torque(twist / 100)) / 205}
              r="7"
              fill="white"
            />
          </svg>
          <small>
            0 to 100% throttle · Illustrative low-speed demand before traction
            limits.
          </small>
        </div>
      </section>
    </>
  );
}
