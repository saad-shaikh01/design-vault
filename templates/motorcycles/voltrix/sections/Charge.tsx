"use client";
import { useRef, useEffect } from "react";
import { track, beat } from "../animations/timeline";
import { Picture, Action } from "../components/Ui";
import s from "../styles/Voltrix.module.css";
export default function Charge() {
  const root = useRef<HTMLElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      track(
        root.current!,
        (progress) => {
          const elapsed = beat(progress, 0.15, 0.65);
          fill.current!.style.transform =
            "scaleX(" + (0.2 + 0.6 * elapsed) + ")";
          clock.current!.textContent = Math.round(18 * elapsed) + " min";
        },
        "pass",
      ),
    [],
  );
  return (
    <section
      id="section-charge"
      data-section="charge"
      data-motion="charging-stop"
      ref={root}
      className={s.split}
    >
      <div className={s.photo}>
        <Picture name="plug" alt="CCS plug in the top-mounted charging port" />
      </div>
      <div className={s.copy}>
        <div className={s.kicker}>Charging</div>
        <h2>20 to 80%.</h2>
        <div aria-hidden="true" className={s.chargeTime}>
          DC fast charge <span ref={clock}>18 min</span>
        </div>
        <div aria-hidden="true" className={s.battery}>
          <div ref={fill} />
        </div>
        <p>
          On the road, a 50 kW DC stop takes about 18 minutes. Back in the
          garage, a 7.2 kW wall unit covers the same stretch in around 100
          minutes.
        </p>
        <Action to="/range#section-charging">Compare chargers</Action>
      </div>
    </section>
  );
}
