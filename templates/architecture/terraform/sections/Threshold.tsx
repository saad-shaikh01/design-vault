import { img, link } from "../data/site";
import s from "../styles/terraform.module.css";

export default function Threshold() {
  return (
    <section id="section-threshold" data-section="threshold" className={s.hero}>
      <div className={s.heroArt} data-motion="doorway">
        <img src={img("villa-hero.webp")} alt="Casa Aloe: a low limestone villa and long pool in evening sun" fetchPriority="high" />
      </div>
      <div className={s.heroText}>
        <p>Architecture and interiors · villas, residences, places to stay</p>
        <h1>Houses that begin<br /><em>with the ground.</em></h1>
        <div>
          <a className={s.button} href="#section-walk">Walk into one</a>
          <a className={s.quiet} href={link("enquire")}>Send a site brief</a>
        </div>
      </div>
    </section>
  );
}
