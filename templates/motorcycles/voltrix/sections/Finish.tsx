import { Action, Picture } from "../components/Ui";
import s from "../styles/Voltrix.module.css";
export default function Finish() {
  return (
    <section id="section-finish" data-section="finish" className={s.landscape}>
      <Picture name="rear" alt="Red tail light above a wide rear tire" />
      <div className={s.copy}>
        <div className={s.kicker}>From $24,900 / €26,900</div>
        <h2>Make it yours.</h2>
        <Action to="/configure">Configure VX-01</Action>
      </div>
    </section>
  );
}
