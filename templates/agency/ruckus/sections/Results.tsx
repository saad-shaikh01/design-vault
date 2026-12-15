import { cases, pathFor } from "../data";
import s from "../site.module.css";
export default function Results() {
  return (
    <section id="section-results" data-section="results" className={s.hot}>
      <small>Campaign scorecard / illustrative results</small>
      <div className={s.stats}>
        {cases.map((c, i) => (
          <a href={pathFor(i)} key={c.name}>
            <strong>{c.stat}</strong>
            {c.label}{" "}
            <svg
              width="0.78em"
              height="0.78em"
              aria-hidden="true"
              viewBox="0 0 20 20"
            >
              <path
                d="M2 18 18 2M2 2h16v16"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
              />
            </svg>
          </a>
        ))}
      </div>
    </section>
  );
}
