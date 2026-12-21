import FloorPlan from "../components/FloorPlan";
import ProjectHead from "../components/ProjectHead";
import Next from "../components/Next";
import s from "../styles/terraform.module.css";
export default function Casa() {
  return (
    <section id="section-casa" data-section="casa">
      <ProjectHead slug="casa-aloe" facts={[["Type", "Private villa"], ["Living floor", "18 by 9 metres"], ["Water", "13.5 metre pool"], ["Status", "Concept study"]]} />
      <div className={s.block}>
        <header className={s.head}><h2>One floor to live on.</h2><p>The upper room is set back and screened in charred timber, so the terrace keeps its sky.</p></header>
        <FloorPlan />
      </div>
      <Next slug="marlow-house" name="Marlow House" />
    </section>
  );
}
