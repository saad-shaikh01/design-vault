import Materials from "../components/Materials";
import s from "../styles/terraform.module.css";
export default function Library() {
  return (
    <section id="section-library" data-section="library" className={`${s.block} ${s.dark} ${s.page}`}>
      <header className={s.head}><h1>Material room</h1><p>Set any two samples beside each other. Rendered studies only: real stone and timber vary, and we approve physical samples before ordering.</p></header>
      <div className={s.pair}>
        <Materials name="first" />
        <Materials name="second" start={1} />
      </div>
    </section>
  );
}
