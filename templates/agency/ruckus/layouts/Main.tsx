import type { ReactNode } from "react";
import { link } from "../data";
import s from "../site.module.css";
export default function Main({ children }: { children: ReactNode }) {
  return (
    <div className={s.site}>
      <header>
        <a className={s.logo} aria-label="Ruckus home" href={link()}>
          <i aria-hidden />
          Ruckus®
        </a>
        <nav>
          {["Work", "Services", "Studio"].map((n) => (
            <a key={n} href={link("/" + n.toLowerCase())}>
              {n}
            </a>
          ))}
        </nav>
        <a className={s.cta} href={link("/brief")}>
          Start a project{" "}
          <svg
            width="0.78em"
            height="0.78em"
            aria-hidden="true"
            viewBox="0 0 20 20"
          >
            <path
              d="M2 18 18 2M2 2h16v16"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            />
          </svg>
        </a>
      </header>
      <main>{children}</main>
      <footer>
        <a href={link()}>© Ruckus Studio 2026</a>
        <a href={link("/brief")}>
          Project brief{" "}
          <svg
            width="0.78em"
            height="0.78em"
            aria-hidden="true"
            viewBox="0 0 20 20"
          >
            <path
              d="M2 18 18 2M2 2h16v16"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            />
          </svg>
        </a>
        <a href="#">Top ↑</a>
      </footer>
    </div>
  );
}
