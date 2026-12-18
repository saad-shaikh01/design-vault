"use client";
import { useEffect, useRef, useState } from "react";
import Drawing from "../components/Drawing";
import { sequence } from "../animations/sequence";
import { track } from "../animations/timeline";
import { img, path, pose, walkFrames } from "../data/site";
import s from "../styles/terraform.module.css";

const beats = [
  { at: 0, title: "From the hill", text: "The house sits low. Its roof line follows the ground before anything else does." },
  { at: 0.24, title: "Along the water", text: "Arrival bends toward the pool, so the first sound is water and not a door." },
  { at: 0.43, title: "Across the stones", text: "Four travertine steps cross the pool and set the pace of entry." },
  { at: 0.63, title: "Into the long room", text: "No hall. The sliding glass opens and the terrace floor carries straight in." },
];

export default function Walk() {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const marker = useRef<SVGCircleElement>(null);
  const bar = useRef<HTMLElement>(null);
  const [beat, set] = useState(0);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setStill(reduce.matches);
    sync();
    reduce.addEventListener("change", sync);
    return () => reduce.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (still) return;
    const c = canvas.current!;
    const player = sequence(c, walkFrames, 5);
    let t = 0;
    const size = new ResizeObserver(() => {
      const dpr = Math.min(devicePixelRatio, 1.5);
      c.width = Math.round(c.clientWidth * dpr);
      c.height = Math.round(c.clientHeight * dpr);
      player.seek(t);
    });
    size.observe(c);
    const stop = track(root.current!, (p) => {
      t = p;
      player.seek(p);
      const [x, y] = pose(p);
      marker.current?.setAttribute("cx", String(x));
      marker.current?.setAttribute("cy", String(y));
      bar.current?.style.setProperty("transform", `scaleX(${p})`);
      set(beats.reduce((n, b, i) => (p >= b.at ? i : n), 0));
    });
    return () => {
      stop();
      size.disconnect();
      player.close();
    };
  }, [still]);

  function jump(at: number) {
    const el = root.current!;
    scrollTo({ top: el.offsetTop + (el.offsetHeight - innerHeight) * Math.min(1, at + 0.02), behavior: "smooth" });
  }

  if (still)
    return (
      <section ref={root} id="section-walk" data-section="walk" className={s.walkStill}>
        <h2>Walk through Casa Aloe</h2>
        {beats.map((b, i) => (
          <figure key={b.title}>
            <img src={walkFrames[[0, 12, 22, 35][i]]} alt={"Casa Aloe: " + b.title.toLowerCase()} loading="lazy" />
            <figcaption><strong>{b.title}</strong> {b.text}</figcaption>
          </figure>
        ))}
      </section>
    );

  return (
    <section ref={root} id="section-walk" data-section="walk" className={s.walk} data-motion="walkthrough">
      <div className={s.stage}>
        <canvas ref={canvas} aria-label="Rendered walk from the hillside, over the pool and into the living room of Casa Aloe" role="img" style={{ backgroundImage: `url(${img("walk/f001.webp")})` }} />
        <div className={s.caption} key={beat}>
          <h2>{beats[beat].title}</h2>
          <p>{beats[beat].text}</p>
        </div>
        <div className={s.minimap}>
          <Drawing view="-20 -10 36 38">
            <polyline points={path.map((p) => p.join(",")).join(" ")} className={s.route} />
            <circle ref={marker} cx={path[0][0]} cy={path[0][1]} r="0.9" className={s.you} />
          </Drawing>
        </div>
        <nav className={s.stops} aria-label="Walkthrough stops">
          {beats.map((b, i) => (
            <button key={b.title} type="button" aria-current={i === beat ? "step" : undefined} onClick={() => jump(b.at)}>{b.title}</button>
          ))}
          <i><b ref={bar} /></i>
        </nav>
      </div>
    </section>
  );
}
