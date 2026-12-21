"use client";
import { useState } from "react";
import s from "../styles/terraform.module.css";
// Each site: ground profile, built form, air or sun movement, water or planting, and two labels.
const sites = [
  { name: "Steep slope", move: "Step the floors with the contour and use the cut soil on site.", line: "M20 205L150 185L260 165L380 135L500 100L580 80", house: "M170 181V140H270V163M270 140V108H375V136M375 108V84H465V110M170 140H300M270 108H405M375 84H495", air: "M205 160H245M305 130H345M405 102H440", extra: "M120 190V160M105 172a15 20 0 1 0 30 0a15 20 0 1 0-30 0", sun: 110, labels: [{ x: 172, y: 218, text: "Floors follow the fall" }, { x: 420, y: 62, text: "View level" }] },
  { name: "Strong heat", move: "Deep eaves, heavy walls and water on the sun side. Openings face each other for night air.", line: "M20 190H580", house: "M215 190V100H235V190M385 190V100H405V190M165 98H450M235 104H385", air: "M120 140H212M238 140H382M408 140H500M490 132L500 140L490 148", extra: "M95 190V198H185V190M105 194H175", sun: 80, labels: [{ x: 96, y: 218, text: "Water cools" }, { x: 262, y: 82, text: "Deep eave" }, { x: 430, y: 128, text: "Night air" }] },
  { name: "Cold wind", move: "Turn a solid back to the weather and gather the rooms around a sheltered court.", line: "M20 190C180 180 380 196 580 188", house: "M150 189V105H175V188M175 105L260 130V188M260 150H290M380 150H360M380 188V130L470 118V188M470 118H490", air: "M30 120C90 120 120 70 210 70S330 100 420 85M410 77L422 85L411 94M30 145C80 145 100 132 140 120", extra: "M320 188V160M306 160a14 18 0 1 0 28 0a14 18 0 1 0-28 0", sun: 450, labels: [{ x: 36, y: 104, text: "Wind" }, { x: 262, y: 214, text: "Sheltered court" }] },
  { name: "Close neighbours", move: "Look inward. A walled garden gives light without giving away the room.", line: "M20 190H580", house: "M150 190V92H170V190M170 96H285V190M430 190V110M430 114H345M450 190V92H465V190", air: "M350 56L330 104M385 56L365 104M420 56L400 104", extra: "M360 190V158M344 150a16 18 0 1 0 32 0a16 18 0 1 0-32 0M300 190H420M40 190V120H95V190M500 190V105H560V190", sun: 300, labels: [{ x: 40, y: 108, text: "Neighbour" }, { x: 320, y: 214, text: "Walled garden" }, { x: 500, y: 93, text: "Neighbour" }] },
];
export default function Ground() {
  const [i, set] = useState(1);
  return (
    <section id="section-ground" data-section="ground" className={s.block}>
      <header className={s.head}>
        <h2>Your site decides<br /><em>the first move.</em></h2>
        <div className={s.chips} role="group" aria-label="Site condition">
          {sites.map((x, k) => <button key={x.name} type="button" aria-pressed={k === i} onClick={() => set(k)}>{x.name}</button>)}
        </div>
      </header>
      <svg className={s.section} viewBox="0 0 600 240" aria-hidden="true" key={i}>
        <defs>
          <pattern id="terraform-earth" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" /></pattern>
        </defs>
        <path className={s.earth} d={`${sites[i].line}V232H20Z`} />
        <circle cx={sites[i].sun} cy="42" r="16" />
        <path className={s.profile} d={sites[i].line} />
        <path className={s.built} d={sites[i].house} pathLength={1} />
        <path className={s.air} d={sites[i].air} />
        <path className={s.planting} d={sites[i].extra} />
        {sites[i].labels.map((l, k) => <text key={k} x={l.x} y={l.y}>{l.text}</text>)}
      </svg>
      <p className={s.move} aria-live="polite">{sites[i].move}</p>
    </section>
  );
}
