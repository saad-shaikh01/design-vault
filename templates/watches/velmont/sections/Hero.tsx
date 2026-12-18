"use client";
import { useState, useEffect, useRef } from "react";
import { collection, link } from "../data/collection";
import { Action, Arrow, Shot } from "../components/Details";
import { track, beat } from "../animations/timeline";
import s from "../styles/site.module.css";
export default function Hero() {
  const [index, select] = useState(0),
    ref = useRef<HTMLElement>(null);
  const watch = collection[index];
  useEffect(() => {
    const el = ref.current!;
    return track(
      el,
      (t) => el.style.setProperty("--away", String(beat(t, 0.5, 1))),
      "pass",
    );
  }, []);
  return (
    <section
      ref={ref}
      id="section-nocturne"
      data-section="nocturne"
      data-motion="edition"
      aria-label="Nocturne collection"
      className={s.hero}
      data-tone={watch.slug}
    >
      <div className={s.stage}>
        {collection.map((w, i) => (
          <div key={w.slug} className={s.plate} aria-hidden={i !== index}>
            <Shot
              name={w.slug}
              eager={i === index}
              alt={
                w.dial +
                " guilloché dial in " +
                w.case.toLowerCase() +
                " with a gold moon at six"
              }
            />
          </div>
        ))}
      </div>
      <div className={s.lead}>
        <p className={s.eyebrow}>
          <span /> Swiss haute horlogerie
        </p>
        <h1 aria-live="polite">
          Nocturne <em key={index}>{watch.name}</em>
        </h1>
        <Action href={link("/" + watch.slug)}>Discover the watch</Action>
      </div>
      <div className={s.rail}>
        <div className={s.pager}>
          <button
            aria-label="Previous edition"
            onClick={() => select((index + 2) % 3)}
          >
            <Arrow />
          </button>
          <button
            aria-label="Next edition"
            onClick={() => select((index + 1) % 3)}
          >
            <Arrow />
          </button>
          <span>0{index + 1}</span>
          <i>
            <b style={{ transform: "translateX(" + index * 100 + "%)" }} />
          </i>
          03
        </div>
        <a href="#section-lunation" className={s.scroll}>
          Scroll to explore
          <i />
        </a>
        <span className={s.serial}>Ref. VM {watch.ref}</span>
      </div>
    </section>
  );
}
