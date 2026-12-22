"use client";
import Link from "next/link";
import styles from "./page.module.css";
import Counter from "./Counter";
import { fmt, type Money } from "./util";

export const metadata = { title: "Fixture" };

export default function Page() {
  const label: Money = 5;
  return (
    <>
      <header>
        <Link href="/a" className={styles.nav}>
          Home
        </Link>
      </header>
      <main aria-label={String(label)}>
        <section id="section-hero" className={styles.hero}>
          <h1>Hello</h1>
          <p>{fmt(5)}</p>
        </section>
        <section data-section="tally">
          <Counter />
          <p>{fmt(6)}</p>
        </section>
      </main>
      <footer>
        <small>{fmt(7)} end</small>
      </footer>
    </>
  );
}
