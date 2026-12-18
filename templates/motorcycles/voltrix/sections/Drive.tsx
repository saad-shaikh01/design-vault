import s from "../styles/Voltrix.module.css";
import { Action, Picture } from "../components/Ui";
export default function Drive() {
  return (
    <section id="section-drive" data-section="drive" className={s.split}>
      <div className={s.photo}>
        <Picture
          name="motor"
          alt="Machined motor case with orange trim between the frame and cooling fins"
        />
      </div>
      <div className={s.copy}>
        <div className={s.kicker}>Direct drive</div>
        <h2>
          205 Nm.
          <br />
          One twist.
        </h2>
        <p>
          Peak torque meets the rear wheel through a single reduction. No clutch
          to feather, no shift to time. Three throttle maps shape the first few
          degrees of your wrist.
        </p>
        <Action to="/engineering#section-response">Try the throttle</Action>
      </div>
    </section>
  );
}
