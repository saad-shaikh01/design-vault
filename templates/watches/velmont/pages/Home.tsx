import Hero from "../sections/Hero";
import Lunation from "../sections/Lunation";
import Movement from "../sections/Movement";
import Viewing from "../sections/Viewing";
import { Edition } from "../components/Edition";
import { Shot, Action } from "../components/Details";
import { collection, link } from "../data/collection";
import s from "../styles/site.module.css";
const care = [
  [
    "Winding the Nocturne",
    "Turn the crown gently clockwise until you feel resistance. A full wind lasts three days. At your viewing, a watchmaker will show you how to reset the moon after the watch has stopped.",
  ],
  [
    "Delivery and fitting",
    "Collect your watch in Geneva or arrange insured delivery with your adviser. We confirm local duties, delivery timing and strap length before you commit.",
  ],
  [
    "Service and guarantee",
    "Your five-year guarantee covers the movement against manufacturing defects. We recommend a workshop inspection every five years. Bring your numbered certificate or contact the atelier through a private viewing.",
  ],
];
export default function Home() {
  return (
    <>
      <Hero />
      <Lunation />
      <Movement />
      <section
        className={s.split}
        id="section-proportions"
        data-section="proportions"
        data-motion="wrist"
      >
        <div className={s.window}>
          <Shot
            name="wrist"
            alt="Nocturne Grenat worn just below a shirt cuff"
          />
        </div>
        <div>
          <p className={s.label}>On the wrist</p>
          <h2>
            Under <em>the cuff</em>
          </h2>
          <p className={s.body}>
            The stepped bezel narrows the profile of the case. Short lugs curve
            down to meet the leather, keeping the watch close to the wrist.
          </p>
          <dl className={s.measures}>
            <div>
              <dt>Diameter</dt>
              <dd>38 mm</dd>
            </div>
            <div>
              <dt>Thickness</dt>
              <dd>9.4 mm</dd>
            </div>
          </dl>
        </div>
      </section>
      <section
        id="section-editions"
        data-section="editions"
        className={s.ledger}
      >
        <p className={s.label}>The collection</p>
        <h2>
          Three <em>Nocturnes</em>
        </h2>
        {collection.map((w, i) => (
          <Edition w={w} first={i === 0} key={w.slug} />
        ))}
        <p className={s.note}>
          Swiss list prices before local taxes and duties.
        </p>
      </section>
      <section
        className={s.scene}
        id="section-atelier"
        data-section="atelier"
        data-motion="bench"
      >
        <Shot name="bench" alt="A Geneva watchmaker at the assembly bench" />
        <div>
          <p className={s.label}>Geneva, Switzerland</p>
          <h2>
            The <em>manufacture</em>
          </h2>
          <Action href={link("/manufacture")}>Inside the atelier</Action>
        </div>
      </section>
      <section
        className={s.care}
        id="section-ownership"
        data-section="ownership"
      >
        <h2>Ownership</h2>
        <div>
          {care.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p className={s.body}>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <Viewing />
    </>
  );
}
