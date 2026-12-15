import Image from "next/image";
import { projects, href } from "../data";
import s from "../site.module.css";
export default function Story({ index }: { index: number }) {
  const p = projects[index];
  return (
    <section id="section-story" data-section="story">
      <small>
        {p.name} / {p.category} / {p.channel}
      </small>
      <h1>{p.title}</h1>
      <div className={s.grid}>
        <Image
          unoptimized
          width={1200}
          height={1080}
          src={p.image}
          alt={p.alt}
        />
        <div>
          <small>The brief</small>
          <p>{p.problem}</p>
          <small>The campaign</small>
          <p>{p.action}</p>
        </div>
      </div>
      <h2>
        {p.result} {p.metric}
      </h2>
      <small>
        Illustrative · {p.period} · {p.spend} budget
      </small>
      <p>{p.evidence}</p>
      <a className={s.line} href={href("/work/" + projects[1 - index].slug)}>
        Next campaign — {projects[1 - index].name} →
      </a>
    </section>
  );
}
