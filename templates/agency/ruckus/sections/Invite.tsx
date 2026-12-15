import { link } from "../data";
import s from "../site.module.css";
export default function Invite() {
  return (
    <section id="section-invite" data-section="invite" className={s.dark}>
      <a className={s.big} href={link("/brief")}>
        Brief us{" "}
        <svg
          width="0.78em"
          height="0.78em"
          aria-hidden="true"
          viewBox="0 0 20 20"
        >
          <path
            d="M2 18 18 2M2 2h16v16"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
          />
        </svg>
      </a>
    </section>
  );
}
