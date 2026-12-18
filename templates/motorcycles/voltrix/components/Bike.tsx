"use client";
import { useState } from "react";
import { Picture, Arrow } from "./Ui";
import s from "../styles/Voltrix.module.css";
const parts = [
  [
    36,
    49,
    "Rear suspension",
    "An angled monoshock leaves space above the rear wheel. Adjust spring preload for the weight of your kit.",
  ],
  [
    56,
    54,
    "Battery pack",
    "18 kWh sits between the frame rails. A low, central pack keeps the heaviest part of the bike close to the ground.",
  ],
  [
    75,
    32,
    "Inverted fork",
    "The wider outer tubes clamp to the steering head. The narrower sliders travel with the wheel over broken pavement.",
  ],
  [
    82,
    66,
    "Front brakes",
    "Twin 320 mm discs share braking heat. Radial four-piston calipers grip each rotor.",
  ],
] as const;
export function Elevation({
  color = "transparent",
  alt = "Silver VX-01 in profile",
}: {
  color?: string;
  alt?: string;
}) {
  return (
    <div className={s.elevation}>
      <Picture name="profile" alt={alt} eager />
      <svg viewBox="0 0 1536 1024" aria-hidden="true" fill={color}>
        <path d="M654 310Q780 133 930 215Q1045 269 1077 346L1072 356 1010 383 970 441 913 431 924 385 879 356 805 335 783 336 669 387 644 380 692 334Z M209 247L362 268 386 288 373 300 456 375 332 342 276 279Z" />
      </svg>
    </div>
  );
}
export default function Bike() {
  const [active, set] = useState(1);
  return (
    <div
      className={s.viewer}
      id="component-bike-viewer"
      data-motion="inspection"
    >
      <div className={s.diagram}>
        <Elevation />
        {parts.map(([x, y, name], i) => (
          <button
            className={s.point}
            key={name}
            aria-label={name}
            aria-pressed={active === i}
            style={{ left: x + "%", top: y + "%" }}
            onClick={() => set(i)}
          >
            <span>{active === i ? "−" : "+"}</span>
          </button>
        ))}
      </div>
      <div className={s.detail} aria-live="polite">
        <div className={s.kicker}>0{active + 1} / 04</div>
        <div key={active} className={s.change}>
          <h3>{parts[active][2]}</h3>
          <p>{parts[active][3]}</p>
        </div>
        <button
          className={s.circle}
          aria-label="Next component"
          onClick={() => set((active + 1) % parts.length)}
        >
          <Arrow />
        </button>
      </div>
    </div>
  );
}
