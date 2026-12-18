import Materials from "../components/Materials";
import { link } from "../data/site";
import s from "../styles/terraform.module.css";
export default function Matter() {
  return (
    <section id="section-matter" data-section="matter" className={`${s.block} ${s.dark}`}>
      <header className={s.head}>
        <h2>Six surfaces we<br /><em>know well.</em></h2>
        <p>Chosen for how they age, not how they photograph on day one. <a href={link("materials")}>Compare them side by side</a></p>
      </header>
      <Materials />
    </section>
  );
}
