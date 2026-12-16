"use client";
import "../styles/tailwind.css";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { ShoppingBag, Menu, X } from "lucide-react";
import { asset } from "../../../../lib/model";
import { link } from "../data";
import s from "../site.module.css";
type Cart = { items: number[]; change: (i: number, d: number) => void };
const Context = createContext<Cart | null>(null);
export function useBag() {
  const bag = useContext(Context);
  if (!bag) throw Error("Missing Morrow layout");
  return bag;
}
const key = "morrow-coffee-v1";
export default function Main({ children }: { children: ReactNode }) {
  const [items, set] = useState([0, 0, 0]),
    [error, warn] = useState(false);
  useEffect(() => {
    function restore() {
      try {
        const saved: unknown = JSON.parse(
          localStorage.getItem(key) || "[0,0,0]",
        );
        if (
          Array.isArray(saved) &&
          saved.length === 3 &&
          saved.every((n) => Number.isInteger(n) && n >= 0 && n <= 99)
        )
          set(saved);
      } catch {
        warn(true);
      }
    }
    restore();
    window.addEventListener("storage", restore);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("storage", restore);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  function change(i: number, d: number) {
    const next = items.map((n, j) =>
      i === j ? Math.max(0, Math.min(99, n + d)) : n,
    );
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      warn(true);
    }
  }
  const count = items.reduce((a, b) => a + b, 0);
  const nav = (
    <>
      <a href={link("shop")}>Shop coffee</a>
      <a href={link("brew")}>Brew guide</a>
      <a href={link("finder")}>Find my roast</a>
    </>
  );
  return (
    <Context.Provider value={{ items, change }}>
      <div className={s.site}>
        <style>
          {'@font-face{font-family:Morrow;src:url("' +
            asset("COF-001", "fraunces.ttf") +
            '");font-weight:100 900;font-display:swap}'}
        </style>
        <header className={s.head}>
          <a className={s.logo} href={link()}>
            <span className={s.sun} />
            Morrow
          </a>
          <nav>{nav}</nav>
          <a className={s.bag} href={link("bag")}>
            <ShoppingBag size={16} />
            Bag{" "}
            <span aria-live="polite" key={count}>
              ({count})
            </span>
          </a>
          <button
            className={s.mobile}
            popoverTarget="morrow-menu"
            aria-label="Open navigation"
          >
            <Menu />
          </button>
          <nav id="morrow-menu" popover="auto" className={s.menu}>
            <button aria-label="Close navigation" popoverTarget="morrow-menu">
              <X />
            </button>
            {nav}
          </nav>
        </header>
        {error && (
          <p role="alert">
            Storage unavailable. Your bag may clear on navigation.
          </p>
        )}
        <main>{children}</main>
        <footer className="dv:flex dv:flex-wrap dv:items-center dv:justify-between dv:gap-6">
          <a className={s.logo} href={link()}>
            Morrow
          </a>
          {nav}
          <small>© Morrow Coffee Roasters</small>
        </footer>
      </div>
    </Context.Provider>
  );
}
