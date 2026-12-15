import s from "../site.module.css";
import { href } from "../data";
const disciplines = [
  [
    "Art direction",
    "What makes the product recognisable without its logo? We build the visual language, then plan the shoot.",
    "Concept boards · Photography · Film",
  ],
  [
    "Paid media",
    "We test different reasons to buy against the same audience before increasing the budget.",
    "Creative testing · Social · Search",
  ],
  [
    "Email strategy",
    "We turn the questions customers ask before and after an order into useful email sequences.",
    "Welcome flows · Launches · Retention",
  ],
];
export default function Capabilities() {
  return (
    <section id="section-capabilities" data-section="capabilities">
      <small>03 / Services</small>
      <h2>
        What we <em>do.</em>
      </h2>
      <div className={s.disciplines}>
        {disciplines.map(([title, body, list], i) => (
          <div key={title}>
            <svg
              aria-hidden="true"
              viewBox="0 0 120 84"
              width="120"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              {Array.from({ length: 10 }, (_, j) =>
                i === 0 ? (
                  <ellipse
                    key={j}
                    cx="60"
                    cy="42"
                    rx="40"
                    ry="15"
                    transform={"rotate(" + 18 * j + " 60 42)"}
                  />
                ) : i === 1 ? (
                  <circle
                    key={j}
                    cx={27 + j * 7}
                    cy={55 - j * 3}
                    r={16 + j * 1.1}
                  />
                ) : (
                  <rect
                    key={j}
                    x={4 + j * 5}
                    y={5 + j * 3}
                    width="62"
                    height="45"
                    transform={"rotate(-12 60 42)"}
                  />
                ),
              )}
            </svg>
            <h3>{title}</h3>
            <p>{body}</p>
            <small>{list}</small>
          </div>
        ))}
      </div>
      <a className={s.line} href={href("/services")}>
        Explore the services →
      </a>
    </section>
  );
}
