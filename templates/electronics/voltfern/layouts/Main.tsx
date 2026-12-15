"use client";
import "../styles/tailwind.css";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { Heart, ShoppingBag, Search, House } from "lucide-react";
import { link, products } from "../data";
import s from "../site.module.css";
type State = { bag: number[]; saved: number[] };
const Store = createContext<{
  state: State;
  change: (id: number, delta?: number) => void;
} | null>(null);
export function useStore() {
  const value = useContext(Store);
  if (!value) throw Error("Missing shop layout");
  return value;
}
const key = "voltfern-v1";
export default function Main({ children }: { children: ReactNode }) {
  const [state, set] = useState<State>({
    bag: products.map(() => 0),
    saved: [],
  });
  const [path, route] = useState("");
  const [error, warn] = useState(false);
  useEffect(() => {
    function restore() {
      route(location.pathname);
      try {
        const v = JSON.parse(localStorage.getItem(key) || "null");
        if (
          v &&
          Array.isArray(v.saved) &&
          Array.isArray(v.bag) &&
          v.bag.length === products.length &&
          v.bag.every((n: number) => Number.isInteger(n) && n >= 0 && n <= 99)
        )
          set(v);
      } catch {
        warn(true);
      }
    }
    restore();
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("storage", restore);
    };
  }, []);
  function change(id: number, delta?: number) {
    const { bag, saved } = state;
    const next =
      delta === undefined
        ? {
            bag,
            saved: saved.includes(id)
              ? saved.filter((i) => i !== id)
              : [...saved, id],
          }
        : {
            saved,
            bag: bag.map((n, i) =>
              i === id ? Math.max(0, Math.min(99, n + delta)) : n,
            ),
          };
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      warn(true);
    }
  }
  const count = state.bag.reduce((a, b) => a + b, 0);
  return (
    <Store.Provider value={{ state, change }}>
      <link
        rel="icon"
        href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 32 32%22%3E%3Cpath fill=%22%23ccfa64%22 d=%22M0 0h9l7 20L23 0h9L20 32h-8Z%22/%3E%3C/svg%3E"
      />
      <div className={s.site}>
        <header className={s.header}>
          <a className={s.logo} href={link()}>
            VOLTFERN
          </a>
          <nav>
            {Object.entries({
              "": "Home",
              shop: "Shop",
              compare: "Compare",
              kits: "Kits",
              care: "Care",
            }).map(([p, label]) => (
              <a
                key={p}
                aria-current={path === link(p) ? "page" : undefined}
                href={link(p)}
              >
                {!p && <House size={15} />}
                {label}
              </a>
            ))}
          </nav>
          <div className="dv:flex dv:items-center dv:gap-5">
            <a aria-label="Search products" href={link("shop") + "#search"}>
              <Search />
            </a>
            <a aria-label="Saved items" href={link("shop") + "?filter=Saved"}>
              <Heart
                fill={state.saved.length ? "var(--colors-lime)" : "none"}
              />
            </a>
            <a
              aria-label={"Bag, " + count + " items"}
              href={link("bag")}
              className="dv:relative"
            >
              <ShoppingBag />
              <sup>{count}</sup>
            </a>
          </div>
        </header>
        {error && (
          <p role="alert">
            Browser storage unavailable. Changes may be lost on navigation.
          </p>
        )}
        <main>{children}</main>
        <footer className="dv:flex dv:flex-wrap dv:justify-between dv:items-center dv:gap-6">
          <a href={link()} className={s.logo}>
            VOLTFERN
          </a>
          <a href={link("shop")}>All gear ↗</a>
          <a href={link("care")}>Shipping, returns & repair ↗</a>
          <small>US / USD · Demo store</small>
        </footer>
      </div>
    </Store.Provider>
  );
}
