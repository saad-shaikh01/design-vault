"use client";
import { useState, useSyncExternalStore } from "react";
import { categories, products, link } from "../data";
import Card from "../components/Card";
import { useStore } from "../layouts/Main";
import s from "../site.module.css";
function subscribe(update: () => void) {
  window.addEventListener("voltfilter", update);
  return () => window.removeEventListener("voltfilter", update);
}
export function useFilter(options: string[]) {
  const value = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(location.search).get("filter"),
    () => null,
  );
  const filter = value && options.includes(value) ? value : options[0];
  return {
    filter,
    tabs: (
      <div className={s.tabs}>
        {options.map((c) => (
          <button
            key={c}
            aria-pressed={filter === c}
            onClick={() => {
              history.replaceState(null, "", "?filter=" + c);
              window.dispatchEvent(new Event("voltfilter"));
            }}
          >
            {c}
          </button>
        ))}
      </div>
    ),
  };
}
export default function Shop() {
  const { state } = useStore();
  const [query, search] = useState("");
  const [order, sort] = useState("Featured");
  const { filter, tabs } = useFilter(["All", ...categories, "Saved"]);
  const list = products.filter(
    (p) =>
      (filter === "All" ||
        filter === p.category ||
        (filter === "Saved" && state.saved.includes(p.id))) &&
      [p.name, p.kind, p.category, p.connection, p.use]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (order !== "Featured")
    list.sort(
      (a, b) => (a.price - b.price) * (order === "Lowest price" ? 1 : -1),
    );
  return (
    <section data-section="catalog" id="section-catalog">
      <small>VOLTFERN / SHOP</small>
      <h1>
        Gear <em>finder.</em>
      </h1>
      <div className="dv:flex dv:flex-wrap dv:gap-4 dv:justify-between">
        <input
          id="search"
          type="search"
          aria-label="Search gear"
          placeholder="Search name, device or use"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Sort"
          value={order}
          onChange={(e) => sort(e.target.value)}
        >
          {["Featured", "Lowest price", "Highest price"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      {tabs}
      <div className={s.grid}>
        {list.map((p) => (
          <Card key={p.id} p={p} />
        ))}
      </div>
      {!list.length && (
        <p role="status">
          {filter === "Saved" && !state.saved.length
            ? "Tap a heart to keep gear here."
            : "No matches. Try a shorter search."}{" "}
          <a href={link("shop")}>Browse everything ↗</a>
        </p>
      )}
    </section>
  );
}
