import Print from "../components/Print";
import s from "../press.module.css";
export default function Poster() {
  return (
    <section id="section-poster" data-section="poster" className={s.poster}>
      <h1>
        Offset Press<sup>®</sup>
      </h1>
      <div>
        Independent design & print studio <span>London, UK</span>
      </div>
      <Print variant={0} />
    </section>
  );
}
