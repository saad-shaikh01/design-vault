"use client";
import "../styles/tailwind.css";
import s from "../styles/Voltrix.module.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { route, Arrow } from "../components/Ui";
const links = [
  ["/", "Overview"],
  ["/engineering", "Engineering"],
  ["/range", "Range"],
  ["/specifications", "Specifications"],
];
function Brand() {
  return (
    <a href={route()} className={s.brand} aria-label="Voltrix home">
      <svg width="45" height="32" viewBox="0 0 48 32" aria-hidden="true">
        <path
          fill="var(--colors-signal)"
          d="M0 1h11l8 18L34 1h13L21 31h-7zM16 1h12l-8 10z"
        />
      </svg>
      <span>VOLTRIX</span>
    </a>
  );
}
export default function Main({ children }: { children: ReactNode }) {
  const [open, set] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const h = header.current!;
    for (const a of h.querySelectorAll("a"))
      if (a.pathname === location.pathname && !a.hasAttribute("aria-label"))
        a.setAttribute("aria-current", "page");
    function dismiss(e: Event) {
      if (!h.contains(e.target as Node)) set(false);
    }
    function escape(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        trigger.current?.getAttribute("aria-expanded") === "true"
      ) {
        set(false);
        trigger.current.focus();
      }
    }
    const wide = matchMedia("(min-width: 801px)");
    const close = () => set(false);
    wide.addEventListener("change", close);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    window.addEventListener("pageshow", close);
    return () => {
      wide.removeEventListener("change", close);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("pageshow", close);
    };
  }, []);
  return (
    <div className={s.site} id="top">
      <header className={s.header} ref={header}>
        <Brand />
        <button
          ref={trigger}
          className={s.menu}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="model-nav"
          onClick={() => set(!open)}
        >
          <i />
          <i />
        </button>
        <nav id="model-nav" data-open={open} aria-label="Motorcycle">
          {links.map(([path, title]) => (
            <a key={path} href={route(path)} onClick={() => set(false)}>
              {title}
            </a>
          ))}
        </nav>
        <a className={s.build} href={route("/configure")}>
          Configure <Arrow angle={-45} />
        </a>
      </header>
      <main>{children}</main>
      <footer className={s.footer}>
        <Brand />
        <nav aria-label="Footer">
          {[...links, ["/configure", "Configure"]].map(([path, title]) => (
            <a key={path} href={route(path)}>
              {title}
            </a>
          ))}
        </nav>
        <a href="#top" aria-label="Back to top" className={s.circle}>
          <Arrow angle={-90} />
        </a>
        <small>
          © VOLTRIX Motorcycles · Fictional design study. All specifications and
          prices are illustrative.
        </small>
      </footer>
    </div>
  );
}
