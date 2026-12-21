"use client";
import { useEffect, useRef } from "react";
import { track } from "../animations/timeline";
import s from "../styles/terraform.module.css";
const stages = [
  ["Walk the ground", "We visit at two times of day. You get a written reading of sun, wind, access and limits."],
  ["One clear idea", "A plan, a model and a cost range. You can stop here and keep all of it."],
  ["Rooms and matter", "Interiors are designed with the structure. Samples are approved by hand."],
  ["Permits and tender", "We work with a local architect of record and price with named builders."],
  ["On site", "Scheduled visits, mock-ups before the real thing and a snag list you sign off."],
];
export default function Process() {
  const root = useRef<HTMLOListElement>(null);
  useEffect(() => track(root.current!, (t) => root.current!.style.setProperty("--p", String(Math.min(1, t * 1.6))), "pass"), []);
  return (
    <section id="section-process" data-section="process" className={s.block}>
      <header className={s.head}>
        <h2>After you write</h2>
        <p>Five stages. Each ends with something you can hold, and a chance to pause.</p>
      </header>
      <ol ref={root} className={s.process} data-motion="process-line">
        {stages.map(([name, text]) => <li key={name}><h3>{name}</h3><p>{text}</p></li>)}
      </ol>
    </section>
  );
}
