import Cover from "../components/Cover";
import s from "../site.module.css";
export default function Gallery() {
  return (
    <section id="section-gallery" data-section="gallery">
      <small>Portfolio / 02 campaigns</small>
      <h1>
        Selected <em>work.</em>
      </h1>
      <div className={s.grid}>
        <Cover index={0} />
        <Cover index={1} />
      </div>
    </section>
  );
}
