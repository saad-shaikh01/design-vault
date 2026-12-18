"use client";
import { useEffect, useRef } from "react";
import { track, beat } from "../animations/timeline";
import { link } from "../data/collection";
import { Shot, Action } from "../components/Details";
import s from "../styles/site.module.css";
export default function Movement() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current!;
    return track(el, (t) => {
      el.style.setProperty("--iris", beat(t, 0.12, 0.87) * 112 + "%");
      el.style.setProperty("--caption", String(beat(t, 0.5, 0.85)));
      el.style.setProperty("--travel", String(t));
      el.style.setProperty("--input", t < 0.7 ? "none" : "auto");
    });
  }, []);
  return (
    <section
      ref={ref}
      className={s.reveal}
      id="section-movement"
      data-section="movement"
      data-motion="iris"
    >
      <div className={s.sticky}>
        <div className={s.front}>
          <Shot
            name="moon"
            alt="A close look at the engraved moon and cut rays of the Grenat dial"
          />
        </div>
        <div className={s.back}>
          <Shot
            name="calibre"
            alt="Striped bridges, jeweled pivots and balance of the hand-wound movement"
          />
        </div>
        <div className={s.caption}>
          <p className={s.label}>Behind the dial</p>
          <h2>
            Calibre <em>VM 29</em>
          </h2>
          <p className={s.body}>
            Wind the fluted crown by hand. The mainspring stores enough energy
            for 72 hours, keeping the balance beating six times a second.
          </p>
          <Action href={link("/manufacture") + "#section-finishing"}>
            Study the movement
          </Action>
        </div>
      </div>
    </section>
  );
}
