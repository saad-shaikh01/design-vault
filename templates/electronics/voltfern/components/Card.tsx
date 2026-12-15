"use client";
import { Heart } from "lucide-react";
import { link, photo, type Product } from "../data";
import { useStore } from "../layouts/Main";
import s from "../site.module.css";
export function Save({ p }: { p: Product }) {
  const { state, change } = useStore();
  const on = state.saved.includes(p.id);
  return (
    <button
      aria-label={"Save " + p.name}
      aria-pressed={on}
      onClick={() => change(p.id)}
    >
      <Heart size={19} fill={on ? "currentColor" : "none"} />
    </button>
  );
}
export default function Card({ p }: { p: Product }) {
  return (
    <article
      id={p.id === 2 ? "component-product" : undefined}
      className={s.card}
    >
      <a href={link(p.path)}>
        <span
          className={s.picture}
          style={{ backgroundImage: "url(" + photo(p.id) + ")" }}
        />
        <strong className="dv:flex dv:justify-between dv:gap-2">
          {p.name}
          <span>${p.price}</span>
        </strong>
        <small>{p.kind}</small>
      </a>
      <Save p={p} />
    </article>
  );
}
