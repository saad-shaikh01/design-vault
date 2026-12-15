import { href, projects } from "../data";
import s from "../site.module.css";
export default function Results() {
  return (
    <section id="section-results" data-section="results">
      <small>01 / Campaign ledger · Sample data</small>
      <h2>Behind the numbers.</h2>
      {projects.map((p) => (
        <a className={s.row} key={p.slug} href={href("/work/" + p.slug)}>
          <strong>{p.name}</strong>
          <span>
            {p.result} {p.metric}
          </span>
          <span>
            {p.period} · {p.spend} budget
          </span>
          <span aria-hidden="true">→</span>
        </a>
      ))}
    </section>
  );
}
