import s from "../site.module.css";
import { href } from "../data";
export default function Process() {
  return (
    <section id="section-process" data-section="process" className={s.split}>
      <div>
        <small>04 / Our process</small>
        <h2>
          The first
          <br />
          <em>four weeks.</em>
        </h2>
        <a className={s.line} href={href("/studio")}>
          Meet the studio →
        </a>
      </div>
      <ol>
        {[
          "Interview customers and agree on a cost per order the business can sustain.",
          "Review two creative directions and choose one hypothesis to test.",
          "Produce the campaign, check the landing pages and test purchase tracking.",
          "Launch with a capped budget. Review early orders together before committing more.",
        ].map((text, i) => (
          <li key={i}>
            <small>Week 0{i + 1}</small>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
