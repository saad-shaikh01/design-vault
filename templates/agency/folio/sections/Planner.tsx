"use client";
import { useState } from "react";
import s from "../site.module.css";
export default function Planner() {
  const [budget, setBudget] = useState(10000);
  const [cost, setCost] = useState(40);
  return (
    <section id="section-planner" data-section="planner" className={s.planner}>
      <div>
        <small>05 / Media planner</small>
        <h2>What could your budget buy?</h2>
        <p>
          Divide monthly ad spend by your target cost per first order. This
          scenario excludes studio fees and production costs.
        </p>
      </div>
      <div>
        <label>
          Monthly ad spend <strong>£{budget.toLocaleString("en-GB")}</strong>
          <input
            type="range"
            min="1000"
            max="50000"
            step="500"
            value={budget}
            aria-valuetext={budget + " pounds"}
            onChange={(e) => setBudget(e.target.valueAsNumber)}
          />
        </label>
        <label>
          Target cost per order <strong>£{cost}</strong>
          <input
            type="range"
            min="10"
            max="150"
            step="5"
            value={cost}
            aria-valuetext={cost + " pounds"}
            onChange={(e) => setCost(e.target.valueAsNumber)}
          />
        </label>
        <output aria-live="polite">
          {Math.floor(budget / cost).toLocaleString("en-GB")} first orders
        </output>
        <small>Illustrative monthly target</small>
      </div>
    </section>
  );
}
