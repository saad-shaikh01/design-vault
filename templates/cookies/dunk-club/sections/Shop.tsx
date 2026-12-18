"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import { art, link, flavors } from "../data/menu";
import { useBox } from "../layouts/Main";
import s from "../styles/dunk.module.css";

export default function Shop({ slug }: { slug: string }) {
  const { items, total, update } = useBox();
  const [message, set] = useState("");
  function adjust(i: number, d: number) {
    update(items.map((x, j) => (i === j ? x + d : x)));
    set(d > 0 ? flavors[i].name + " added" : "One removed");
  }
  if (slug === "box") {
    const note = flavors.map((f, i) => items[i] + " × " + f.name).join("\n");
    return (
      <section data-section="box" id="section-box" className={s.shop}>
        <strong>YOUR MIX　/　SIX FOR $30</strong>
        <h1>My box ({total}/6)</h1>
        {flavors.map((f, i) => (
          <div className={s.row} key={f.key}>
            <img src={art(f.key)} alt="" />
            <a href={link(f.key)}>{f.name}</a>
            <button
              disabled={!items[i]}
              aria-label={"Remove " + f.name}
              onClick={() => adjust(i, -1)}
            >
              −
            </button>
            <b>{items[i]}</b>
            <button
              disabled={total === 6}
              aria-label={"Add " + f.name}
              onClick={() => adjust(i, 1)}
            >
              +
            </button>
          </div>
        ))}
        <p aria-live="polite">
          {message} ·{" "}
          {total === 6 ? "Box complete. $30 total." : 6 - total + " slots left"}
        </p>
        {total === 6 ? (
          <a
            className={s.cta}
            download="dunk-club.txt"
            href={
              "data:text/plain;charset=utf-8," +
              encodeURIComponent("Dunk Club · demo mix · $30\n" + note)
            }
          >
            Download my mix ↓
          </a>
        ) : (
          <button
            className={s.cta}
            onClick={() => {
              update([2, 2, 2]);
              set("House mix selected");
            }}
          >
            Replace with house mix
          </button>
        )}
        <p>
          <small>
            Local demo only. Downloading saves a list and places no order.
          </small>
        </p>
      </section>
    );
  }
  if (slug === "guide")
    return (
      <section data-section="guide" id="section-guide" className={s.shop}>
        <strong>THE DUNK GUIDE</strong>
        <h1>Better together.</h1>
        {flavors.map((f) => (
          <div key={f.key} className={s.pair}>
            <a href={link(f.key)}>{f.name} ↗</a>
            <span>{f.pair}</span>
          </div>
        ))}
        <h2>Before you bite</h2>
        <p>
          Store airtight. Warm at 325°F for four minutes and let the chocolate
          settle for two. All flavors contain wheat, milk, eggs and soy.
          Pistachio Pop contains pistachios. Shared equipment with tree nuts.
        </p>
      </section>
    );
  const i = flavors.findIndex((f) => f.key === slug),
    f = flavors[i];
  return (
    <section
      id="section-flavor"
      data-section="flavor"
      className={s.carousel}
      style={{ background: f.color }}
    >
      <div className={s.copy}>
        <strong>{f.note}</strong>
        <h1>{f.name}</h1>
        <p>{f.text}</p>
        <p>
          Pair with {f.pair.toLowerCase()}.{" "}
          <a href={link("guide")}>Allergens</a>
        </p>
        <button
          disabled={total === 6}
          className={s.cta}
          onClick={() => adjust(i, 1)}
        >
          {total === 6 ? "Box full" : "Add to box"}
        </button>
        <p role="status">
          {message} · <a href={link("box")}>My box ({total}/6) ↗</a>
        </p>
      </div>
      <img src={art(f.key)} alt={f.name} />
    </section>
  );
}
