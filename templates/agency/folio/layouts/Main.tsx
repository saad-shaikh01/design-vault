import type { ReactNode } from "react";
import { href } from "../data";
import s from "../site.module.css";
export default function Main({ children }: { children: ReactNode }) {
  return (
    <div className={s.site}>
      <header>
        <a className={s.logo} href={href()}>
          <svg viewBox="0 0 60 60" width="36" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <ellipse
                key={i}
                cx="30"
                cy="16"
                rx="5"
                ry="14"
                fill="currentColor"
                transform={"rotate(" + i * 30 + " 30 30)"}
              />
            ))}
          </svg>
          Folio
        </a>
        <nav aria-label="Main">
          {["Work", "Services", "Studio"].map((x) => (
            <a key={x} href={href("/" + x.toLowerCase())}>
              {x}
            </a>
          ))}
        </nav>
        <a className={s.button} href={href("/contact")}>
          Start a project →
        </a>
      </header>
      <main>{children}</main>
      <footer>
        <div>
          <small>Folio • London, UK</small>
          <h2>Have a brief?</h2>
        </div>
        <a href={href("/contact")}>Talk to the studio →</a>
        <small>Concept agency · Illustrative results</small>
      </footer>
    </div>
  );
}
