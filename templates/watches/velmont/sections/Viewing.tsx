import { link } from "../data/collection";
import { Action, Mark } from "../components/Details";
import s from "../styles/site.module.css";
export default function Viewing() {
  return (
    <section id="section-viewing" data-section="viewing" className={s.invite}>
      <Mark />
      <h2>
        A private <em>viewing</em>
      </h2>
      <p className={s.body}>
        Try on the collection in Geneva or join a watchmaker at the bench by
        video.
      </p>
      <Action href={link("/appointment")}>Arrange a viewing</Action>
    </section>
  );
}
