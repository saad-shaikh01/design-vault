import s from "../site.module.css";
import { href } from "../data";
export default function Studio() {
  return (
    <section id="section-studio" data-section="studio">
      <small>About Folio / London</small>
      <h1>
        One table.
        <br />
        <em>Three disciplines.</em>
      </h1>
      <div className={s.grid}>
        <p>
          Our art director, media buyer and copywriter sit down with the same
          brief. Together we choose the question a campaign needs to answer.
        </p>
        <p>
          We work directly with founders and small marketing teams. Every Friday
          we share what changed, what we spent and which decision comes next.
        </p>
      </div>
      <h2>A typical first month</h2>
      <p>
        Week 1 — Customer interviews and a margin review.
        <br />
        Week 2 — Two creative routes and a test plan.
        <br />
        Week 3 — Production and campaign setup.
        <br />
        Week 4 — Launch and a first read on the results.
      </p>
      <a className={s.line} href={href("/services")}>
        See our services →
      </a>
    </section>
  );
}
