"use client";
import { categories, products, link } from "../data";
import { useFilter } from "./Shop";
import Card from "../components/Card";
import s from "../site.module.css";
export default function Compare() {
  const { filter, tabs } = useFilter(categories);
  return (
    <section data-section="comparison" id="section-comparison">
      <h1>
        Side by <em>side.</em>
      </h1>
      {tabs}
      <div className={s.grid}>
        {products
          .filter((p) => p.category === filter)
          .map((p) => (
            <div key={p.id}>
              <Card p={p} />
              <dl>
                {Object.entries({
                  "Best for": p.use,
                  [filter === "Power" ? "Peak power" : "Rated runtime"]:
                    p.rating,
                  Connection: p.connection,
                  Weight: p.weight,
                }).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <a className={s.more} href={link(p.path)}>
                Explore {p.name} ↗
              </a>
            </div>
          ))}
      </div>
      <p>
        Runtime varies with volume, GPS and connection mode. Power figures
        assume a compatible USB-C cable and device.
      </p>
    </section>
  );
}
