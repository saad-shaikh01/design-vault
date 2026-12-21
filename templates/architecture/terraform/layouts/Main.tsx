"use client";
import "../styles/tailwind.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { img, link } from "../data/site";
import s from "../styles/terraform.module.css";

const nav = [["work", "Work"], ["materials", "Materials"], ["enquire", "Site brief"]];
const fonts = `@font-face{font-family:TerraSerif;src:url(${img("InstrumentSerif-Regular.ttf")});font-display:swap}
@font-face{font-family:TerraSerif;font-style:italic;src:url(${img("InstrumentSerif-Italic.ttf")});font-display:swap}
@font-face{font-family:TerraSans;src:url(${img("Manrope.ttf")});font-weight:200 800;font-display:swap}`;

export default function Main({ children }: { children: ReactNode }) {
  const [open, set] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const path = usePathname();

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        set(false);
        button.current?.focus();
      }
    };
    const out = (e: PointerEvent) => {
      if (!(e.target as Element).closest("header")) set(false);
    };
    addEventListener("keydown", key);
    addEventListener("pointerdown", out);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", out);
    };
  }, [open]);

  return (
    <div className={`${s.site} dv:box-border dv:min-h-dvh`}>
      <style>{fonts}</style>
      <a className={s.skip} href="#main">Skip to content</a>
      <header className={s.header}>
        <a className={s.mark} href={link()}>Terraform</a>
        <button ref={button} type="button" className={s.menu} aria-expanded={open} aria-controls="terra-nav" onClick={() => set(!open)}>
          {open ? "Close" : "Menu"}
        </button>
        <nav id="terra-nav" data-open={open} aria-label="Main">
          {nav.map(([p, name]) => (
            <a key={p} href={link(p)} aria-current={path.includes("/" + p) ? "page" : undefined} onClick={() => set(false)}>{name}</a>
          ))}
        </nav>
      </header>
      <main id="main" tabIndex={-1}>{children}</main>
      <footer className={s.footer}>
        <strong>Terraform</strong>
        <p>Architecture and interiors. A fictional studio created as a design demonstration. All imagery is original 3D rendering of unbuilt concepts.</p>
        <nav aria-label="Footer">
          {nav.map(([p, name]) => <a key={p} href={link(p)}>{name}</a>)}
        </nav>
      </footer>
    </div>
  );
}
