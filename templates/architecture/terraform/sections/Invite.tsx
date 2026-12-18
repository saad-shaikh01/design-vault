import { img, link } from "../data/site";
import s from "../styles/terraform.module.css";
export default function Invite() {
  return (
    <section id="section-invite" data-section="invite" className={s.invite}>
      <img src={img("res-living.webp")} alt="Warm oak-floored living room looking out into blue dusk" loading="lazy" />
      <div>
        <h2>Tell us about<br /><em>your ground.</em></h2>
        <a className={s.button} href={link("enquire")}>Start a site brief</a>
      </div>
    </section>
  );
}
