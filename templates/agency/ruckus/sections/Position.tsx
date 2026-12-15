import { link } from "../data";
import s from "../site.module.css";
export default function Position() {
  return (
    <section id="section-position" data-section="position" className={s.split}>
      <small>London, UK / Est. 2018</small>
      <div>
        <p>
          We put filmmakers, strategists and media buyers at the same table. The
          person buying the first six seconds helps write them.
        </p>
        <a className={s.text} href={link("/studio")}>
          Inside the studio{" "}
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
      </div>
    </section>
  );
}
