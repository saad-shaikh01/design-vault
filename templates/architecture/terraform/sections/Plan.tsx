import FloorPlan from "../components/FloorPlan";
import s from "../styles/terraform.module.css";
export default function Plan() {
  return (
    <section id="section-plan" data-section="plan" className={s.block}>
      <header className={s.head}>
        <h2>Read it like a drawing,<br /><em>then stand inside it.</em></h2>
        <p>Pick a point on the plan. The view is rendered from that position.</p>
      </header>
      <FloorPlan />
    </section>
  );
}
