"use client";
import { useState, useEffect, useRef } from "react";
import { track, beat } from "../animations/timeline";
import s from "../styles/site.module.css";
const phases = [
  "New moon",
  "Waxing crescent",
  "First quarter",
  "Waxing gibbous",
  "Full moon",
  "Waning gibbous",
  "Last quarter",
  "Waning crescent",
  "New moon",
];
export default function Lunation() {
  const [day, setDay] = useState(15);
  const instrument = useRef<HTMLDivElement>(null);
  const manual = useRef(false);
  useEffect(
    () =>
      track(
        instrument.current!,
        (t) => {
          if (!manual.current) setDay(Math.round(30 * beat(t, 0.08, 0.51)) / 2);
        },
        "pass",
      ),
    [],
  );
  const angle = (day / 29.5) * Math.PI * 2,
    c = Math.cos(angle);
  const phase = phases[Math.round((day * 8) / 29.5)];
  return (
    <section
      className={s.lunar}
      data-motion="lunar-calendar"
      id="section-lunation"
      data-section="lunation"
    >
      <div>
        <p className={s.label}>The complication</p>
        <h2>
          A month <em>in gold</em>
        </h2>
        <p className={s.body}>
          At six o’clock, a gold moon waxes and wanes against a field of stars.
          Each night, a finger on the hour train advances a 59-tooth wheel by
          one step. Two moons share the disc.
        </p>
      </div>
      <div className={s.instrument} ref={instrument}>
        <svg viewBox="0 0 240 240" aria-hidden="true">
          <circle
            cx="120"
            cy="120"
            r="114"
            fill="none"
            stroke="currentColor"
            opacity=".5"
          />
          {Array.from({ length: 60 }, (_, i) => (
            <path
              key={i}
              transform={"rotate(" + i * 6 + " 120 120)"}
              d={i % 5 ? "M120 12v4" : "M120 12v11"}
              stroke="currentColor"
              opacity={i % 5 ? 0.4 : 1}
            />
          ))}
          <circle
            cx="120"
            cy="120"
            r="80"
            stroke="currentColor"
            strokeWidth=".6"
            fill="#160e11"
          />
          <path
            fill="currentColor"
            transform={day > 14.75 ? "translate(240) scale(-1 1)" : undefined}
            d={
              "M120 40 A80 80 0 0 1 120 200 A" +
              Math.abs(80 * c) +
              " 80 0 0 " +
              (c > 0 ? 0 : 1) +
              " 120 40"
            }
          />
          <circle
            cx="120"
            cy="6"
            r="5"
            fill="currentColor"
            transform={"rotate(" + (day / 29.5) * 360 + " 120 120)"}
          />
        </svg>
        <label className={s.label} htmlFor="phase">
          Day {day} · {phase}
        </label>
        <input
          type="range"
          id="phase"
          min={0}
          max={29.5}
          step={0.5}
          value={day}
          aria-valuetext={day + " days, " + phase}
          onFocus={() => {
            manual.current = true;
          }}
          onChange={(e) => {
            manual.current = true;
            setDay(+e.target.value);
          }}
        />
        <span>Trace the lunar cycle</span>
      </div>
    </section>
  );
}
