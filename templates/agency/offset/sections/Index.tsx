import Print from "../components/Print";
import s from "../press.module.css";
export default function Index() {
  return (
    <section id="section-index" data-section="index">
      <h2>Selected work</h2>
      <div className={s.grid}>
        {["Frequency — Record sleeve", "Phase shift — Exhibition poster"].map(
          (title, i) => (
            <figure key={title}>
              <Print variant={i + 1} />
              <figcaption>
                0{i + 1} / {title}
              </figcaption>
            </figure>
          ),
        )}
      </div>
    </section>
  );
}
