import { Picture, Action } from "../components/Ui";
import s from "../styles/Voltrix.module.css";
export default function Fit() {
  return (
    <section
      id="section-fit"
      data-section="fit"
      className={s.split + " " + s.reverse}
    >
      <div className={s.photo}>
        <Picture
          name="saddle"
          alt="Contoured saddle meeting the silver bodywork"
        />
      </div>
      <div className={s.copy}>
        <div className={s.kicker}>Rider position</div>
        <h2>At the bars.</h2>
        <p>
          The saddle narrows at the tank so you can bring your knees in. A
          slight forward lean puts your weight over the front end.
        </p>
        <dl className={s.rows}>
          <dt>Seat height</dt>
          <dd>815 mm</dd>
          <dt>Ready to ride</dt>
          <dd>218 kg</dd>
          <dt>Wheelbase</dt>
          <dd>1,460 mm</dd>
        </dl>
        <Action to="/specifications">Full specifications</Action>
      </div>
    </section>
  );
}
