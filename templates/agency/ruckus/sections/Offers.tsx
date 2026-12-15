import { offers } from "../data";
import s from "../site.module.css";
export default function Offers() {
  return (
    <section id="section-offers" data-section="offers" className={s.dark}>
      <h2>What we do</h2>
      {offers.map(([name, title, text, list, time], i) => (
        <details key={name}>
          <summary>
            0{i + 1} / {name}
          </summary>
          <h3>{title}</h3>
          <p>{text}</p>
          <p>{list}</p>
          <small>{time}</small>
        </details>
      ))}
    </section>
  );
}
