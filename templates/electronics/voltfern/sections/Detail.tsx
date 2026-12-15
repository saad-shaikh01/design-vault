"use client";
import { ArrowRight } from "lucide-react";
import { products, link, photo } from "../data";
import { Save } from "../components/Card";
import { useStore } from "../layouts/Main";
import s from "../site.module.css";
export default function Detail({ index }: { index: number }) {
  const p = products[index],
    { change, state } = useStore(),
    n = state.bag[index];
  return (
    <section data-section="specs" id="section-specs" className={s.split}>
      <div
        className={s.picture}
        role="img"
        aria-label={p.name + " " + p.kind}
        style={{ backgroundImage: "url(" + photo(index) + ")" }}
      />
      <div>
        <a href={link("shop") + "?filter=" + p.category}>← {p.category}</a>
        <h1>{p.name}</h1>
        <small>
          {p.kind} / ${p.price}
        </small>
        <p>{p.description}</p>
        <div className="dv:flex dv:gap-3">
          <button
            className={s.cta}
            disabled={n >= 99}
            onClick={() => change(index, 1)}
          >
            {n >= 99 ? "Bag limit reached" : "Add to bag"} <ArrowRight />
          </button>
          <Save p={p} />
        </div>
        <div aria-live="polite">
          {n > 0 && (
            <a className={s.line} href={link("bag")}>
              {n} in bag · Review <ArrowRight />
            </a>
          )}
        </div>
        <dl>
          <dt>Connection</dt>
          <dd>{p.connection}</dd>
          <dt>{p.category === "Power" ? "Power" : "Typical runtime"}</dt>
          <dd>{p.rating}</dd>
          <dt>Weight</dt>
          <dd>{p.weight}</dd>
        </dl>
        <a href={link("compare") + "?filter=" + p.category}>
          Compare {p.category} ↗
        </a>
      </div>
    </section>
  );
}
