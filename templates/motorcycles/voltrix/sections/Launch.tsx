"use client";
import { useEffect, useRef } from "react";
import { track, beat, clamp } from "../animations/timeline";
import { Picture, Arrow } from "../components/Ui";
import s from "../styles/Voltrix.module.css";
// A fresh instrument frame per seek. Integrate speed to advance the distance ticks.
function render(canvas: HTMLCanvasElement, t: number) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const v = 1.25 * t - 0.25 * t * t;
  const metres = 26.8224 * 2.8 * (0.625 * t * t - (t * t * t) / 12);
  c.clearRect(0, 0, 1600, 120);
  for (let i = 0; i < 100; i++) {
    const x = i * 16;
    c.fillStyle = i < v * 100 ? "#ff581e" : "#ffffff65";
    c.beginPath();
    const h = 10 + (56 * i) / 100;
    c.moveTo(x, 70);
    c.lineTo(x + 9, 70);
    c.lineTo(x + 9 + 0.35 * h, 70 - h);
    c.lineTo(x + 0.35 * h, 70 - h);
    c.fill();
  }
  for (let i = 0; i < 45; i++) {
    const x = 800 + (i - metres) * 44;
    c.fillStyle = i % 5 ? "#ffffff70" : "#ffffff";
    c.fillRect(x, 92, 2, i % 5 ? 8 : 24);
  }
  c.fillStyle = "#ff581e";
  c.fillRect(797, 86, 6, 34);
}
export default function Launch() {
  const stage = useRef<HTMLElement>(null),
    gauge = useRef<HTMLCanvasElement>(null),
    speed = useRef<HTMLSpanElement>(null),
    clock = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = stage.current!;
    return track(el, (p) => {
      const t = clamp((p - 0.04) / 0.86);
      el.style.setProperty("--travel", String(beat(p, 0, 1)));
      speed.current!.textContent = String(
        Math.round(60 * (1.25 * t - 0.25 * t * t)),
      ).padStart(2, "0");
      clock.current!.textContent = (2.8 * t).toFixed(2);
      render(gauge.current!, t);
    });
  }, []);
  return (
    <section
      id="section-launch"
      data-section="launch"
      data-motion="launch"
      className={s.launch}
      ref={stage}
    >
      <div className={s.pin}>
        <Picture
          name="run"
          alt="Rider tucked over the VX-01 on a closed track at sunset"
        />
        <div className={s.instrument}>
          <h2 className={s.kicker}>0–60 mph in 2.8 seconds</h2>
          <div aria-hidden="true" className={s.speed}>
            <b>
              <span ref={speed}>60</span> <small>mph</small>
            </b>
            <span>
              <span ref={clock}>2.80</span> s
            </span>
          </div>
          <canvas ref={gauge} width="1600" height="120" aria-hidden="true" />
        </div>
        <a className={s.skip} href="#section-drive">
          Skip launch <Arrow angle={90} />
        </a>
      </div>
    </section>
  );
}
