import { link, type Watch } from "../data/collection";
import { Arrow, Shot } from "./Details";
import s from "../styles/site.module.css";
export function Edition({ w, first }: { w: Watch; first: boolean }) {
  return (
    <a
      className={s.row}
      id={first ? "component-edition" : undefined}
      href={link("/" + w.slug)}
    >
      <div>
        <Shot name={w.slug} />
      </div>
      <h3>{w.name}</h3>
      <span>
        {w.dial} · {w.case}
      </span>
      <span>CHF {w.price}</span>
      <Arrow diagonal />
    </a>
  );
}
