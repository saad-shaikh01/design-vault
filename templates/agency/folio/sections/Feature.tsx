import Image from "next/image";
import { href, projects } from "../data";
import s from "../site.module.css";
export default function Feature() {
  const tone = projects[1];
  return (
    <section id="section-feature" data-section="feature" className={s.feature}>
      <Image
        src={tone.image}
        unoptimized
        width={1200}
        height={1080}
        alt={tone.alt}
      />
      <div>
        <small>02 / Inside the campaign</small>
        <h2>
          How does it sound <em>in my room?</em>
        </h2>
        <p>
          That was the question missing from Tone’s speaker specs. We built
          three email stories around a desk, a bookshelf and a living room, each
          with a placement guide.
        </p>
        <a className={s.line} href={href("/work/tone")}>
          Read the Tone case study →
        </a>
      </div>
    </section>
  );
}
