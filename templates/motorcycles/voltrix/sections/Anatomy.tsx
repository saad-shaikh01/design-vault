import Bike from "../components/Bike";
import s from "../styles/Voltrix.module.css";
export default function Anatomy() {
  return (
    <section id="section-anatomy" data-section="anatomy" className={s.light}>
      <div className={s.kicker}>Explore the chassis</div>
      <h2>Under the skin.</h2>
      <Bike />
    </section>
  );
}
