import { collection, type Watch, viewing, link } from "../data/collection";
import { Action, Shot } from "../components/Details";
import Loupe from "../components/Loupe";
import s from "../styles/site.module.css";
export default function Reference({ watch: w }: { watch: Watch }) {
  const specs = [
    ["Reference", "VM " + w.ref],
    ["Case", "18 ct " + w.case.toLowerCase() + " · 38 × 9.4 mm"],
    ["Dial", w.dial + " · radial guilloché"],
    ["Strap", w.strap + " alligator · pin buckle"],
    ["Crystal", "Domed sapphire · sapphire back"],
    ["Water resistance", "3 bar"],
    ["Movement", "VM 29 · manual winding · 3 Hz"],
    ["Power reserve", "72 hours"],
  ];
  return (
    <>
      <section
        id="section-portrait"
        data-section="portrait"
        className={s.product}
        data-tone={w.slug}
      >
        <Loupe watch={w} />
        <div>
          <p className={s.label}>Nocturne &nbsp; / &nbsp; VM {w.ref}</p>
          <h1>{w.name}</h1>
          <p className={s.body}>{w.copy}</p>
          <p className={s.price}>
            CHF {w.price} <small>Before tax</small>
          </p>
          <Action href={viewing(w)}>Request a viewing</Action>
          <nav className={s.swatches} aria-label="Dial selection">
            {collection.map((ed) => (
              <a
                key={ed.slug}
                data-tone={ed.slug}
                aria-current={w.slug === ed.slug ? "page" : undefined}
                href={link("/" + ed.slug)}
              >
                {ed.name}
              </a>
            ))}
          </nav>
        </div>
      </section>
      <section
        className={s.care}
        id="section-specifications"
        data-section="specifications"
      >
        <div>
          <p className={s.label}>Nocturne {w.name}</p>
          <h2>
            Technical <em>details</em>
          </h2>
        </div>
        <dl className={s.specs}>
          {specs.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className={s.scene} id="section-closeup" data-section="closeup">
        <Shot
          name="calibre"
          alt="Balance and striped bridges of the VM 29 family"
        />
        <div>
          <h2>
            The hand-wound <em>VM 29</em>
          </h2>
          <Action href={link("/manufacture")}>Explore the craft</Action>
        </div>
      </section>
    </>
  );
}
