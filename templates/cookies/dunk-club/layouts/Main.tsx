"use client";
import "../styles/tailwind.css";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { ShoppingBag } from "lucide-react";
import { asset } from "../../../../lib/model";
import { link } from "../data/menu";
import s from "../styles/dunk.module.css";
type Basket = {
  items: number[];
  total: number;
  update: (next: number[]) => void;
};
const Box = createContext<Basket | null>(null);
export function useBox() {
  const value = useContext(Box);
  if (!value) throw Error("Missing box");
  return value;
}
const key = "dunk-club-six-v1";
function valid(a: unknown): a is number[] {
  return (
    Array.isArray(a) &&
    a.length === 3 &&
    a.every((x) => Number.isInteger(x) && x >= 0) &&
    a.reduce((n, x) => n + x, 0) <= 6
  );
}
export default function Main({ children }: { children: ReactNode }) {
  const [items, set] = useState([0, 0, 0]),
    [blocked, warn] = useState(false);
  useEffect(() => {
    function load() {
      try {
        const a: unknown = JSON.parse(localStorage.getItem(key) || "[0,0,0]");
        if (valid(a)) set(a);
      } catch {
        warn(true);
      }
    }
    load();
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage", load);
  }, []);
  function update(next: number[]) {
    if (!valid(next)) return;
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      warn(true);
    }
  }
  const total = items.reduce((a, b) => a + b, 0);
  return (
    <Box.Provider value={{ items, total, update }}>
      <div className={s.site}>
        <style>
          {"@font-face{font-family:DunkAnton;src:url(" +
            asset("COO-001", "anton.ttf") +
            ') format("truetype");font-display:swap}'}
        </style>
        <header className={s.header}>
          <a className={s.logo} href={link()}>
            Dunk Club<sup>✳</sup>
          </a>
          <nav className="dv:flex dv:items-center dv:gap-6">
            <a href={link() + "#section-flavors"}>Flavors</a>
            <a href={link("guide")}>Dunk guide</a>
          </nav>
          <a className={s.bag} href={link("box")}>
            <ShoppingBag size={17} aria-hidden /> My box ({total})
          </a>
        </header>
        {blocked && (
          <p role="status">
            Storage unavailable. Your mix may reset on navigation.
          </p>
        )}
        <main>{children}</main>
        <footer className={s.footer}>
          <a className={s.logo} href={link()}>
            Dunk Club<sup>✳</sup>
          </a>
          <a href={link("guide")}>Care & allergens</a>
          <a href={link("box")}>Build a box ↗</a>
          <small>Concept bakery · No live orders</small>
        </footer>
      </div>
    </Box.Provider>
  );
}
