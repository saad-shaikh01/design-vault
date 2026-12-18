import Aperture from "../components/Aperture";
import { img, link, projects } from "../data/site";
import s from "../styles/terraform.module.css";
const shapes = ["door", "slot", "arch"] as const;
export default function Works() {
  return (
    <section id="section-works" data-section="works" className={s.works}>
      <h2>Three ways in</h2>
      {projects.map((p, i) => (
        <article key={p.slug} className={s["work" + i]}>
          <a href={link("work/" + p.slug)} tabIndex={-1} aria-hidden="true">
            <Aperture shape={shapes[i]}><img src={img(p.image)} alt="" loading="lazy" /></Aperture>
          </a>
          <div>
            <p>{p.type} · {p.place}</p>
            <h3>{p.name}</h3>
            <p>{p.line}</p>
            <a className={s.quiet} href={link("work/" + p.slug)}>Enter {p.name}</a>
          </div>
        </article>
      ))}
      <small>Concept studies for a fictional studio. Renderings, not photographs of built work.</small>
    </section>
  );
}
