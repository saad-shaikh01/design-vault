import s from "../site.module.css";
import { href } from "../data";
export default function Enquiry() {
  return (
    <section id="section-enquiry" data-section="enquiry" className={s.enquiry}>
      <small>07 / New business</small>
      <h2>
        What are you <em>launching?</em>
      </h2>
      <p>
        Choose a service, describe your goal and download a project brief to
        share with your team.
      </p>
      <a className={s.button} href={href("/contact")}>
        Build a project brief →
      </a>
    </section>
  );
}
