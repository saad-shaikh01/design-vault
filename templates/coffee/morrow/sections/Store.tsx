"use client";
import { useState } from "react";
import { ArrowUpRight, Check, ChevronDown, Minus, Plus } from "lucide-react";
import { art, coffees, link } from "../data";
import { useBag } from "../layouts/Main";
import s from "../site.module.css";
function Pack({ i }: { i: number }) {
  return (
    <div
      className={s.pack}
      role="img"
      aria-label={coffees[i].name + " coffee pouch"}
      style={{ backgroundImage: "url(" + art(coffees[i].key) + ")" }}
    />
  );
}
export function Card({ i }: { i: number }) {
  const item = coffees[i];
  return (
    <a
      className={s.card}
      id={i === 0 ? "product" : undefined}
      href={link(item.key)}
    >
      <Pack i={i} />
      <small>
        {item.roast} roast · {item.origin}
      </small>
      <h2>
        {item.name} <span>${item.price}</span>
      </h2>
      {item.notes} <ArrowUpRight size={18} />
    </a>
  );
}
export function Shop() {
  const [filter, set] = useState("All roasts");
  return (
    <section id="collection" data-section="collection" className={s.page}>
      <small>Whole bean　/　250 g</small>
      <h1>Shop coffee</h1>
      <div className={s.filters} aria-label="Roast level" role="group">
        {["All roasts", ...coffees.map((c) => c.roast)].map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => set(f)}>
            {f}
          </button>
        ))}
      </div>
      <div className={s.cards} key={filter} aria-live="polite">
        {coffees.map((c, i) =>
          filter === c.roast || filter === "All roasts" ? (
            <Card key={i} i={i} />
          ) : null,
        )}
      </div>
    </section>
  );
}
export function Detail({ i }: { i: number }) {
  const item = coffees[i],
    { items, change } = useBag();
  return (
    <section id="roast" data-section="roast" className={s.page}>
      <div className={s.split}>
        <Pack i={i} />
        <article>
          <a href={link("shop")}>← All coffee</a>
          <h1>{item.name}</h1>
          <small>
            {item.origin}　/　{item.roast} roast
          </small>
          <h2>{item.notes}</h2>
          <p>{item.story}</p>
          <p>
            {item.process} process · Best for {item.brew.toLowerCase()}
          </p>
          <button
            className={s.cta}
            disabled={items[i] >= 99}
            onClick={() => change(i, 1)}
          >
            Add 250 g · ${item.price} <Plus size={16} />
          </button>{" "}
          <a className={s.view} aria-live="polite" href={link("bag")}>
            {items[i] ? items[i] + " in bag →" : "View bag"}
          </a>
          <details>
            <summary>
              Delivery & freshness <ChevronDown />
            </summary>
            <p>
              US delivery is $5, free from $40. Allow 3–5 business days. Seal
              tightly and use within four weeks of roasting.
            </p>
          </details>
        </article>
      </div>
    </section>
  );
}
export function Finder() {
  const [pick, set] = useState(-1);
  return (
    <section id="taste" data-section="taste" className={s.page}>
      <div className={s.split}>
        <article>
          <small>The roast finder</small>
          <h1>First sip.</h1>
          <h2>Which sounds best?</h2>
          {[
            "Fresh fruit and flowers",
            "A sweet, balanced cup",
            "Dark, rich chocolate",
          ].map((a, i) => (
            <button
              key={i}
              className={s.choice}
              aria-pressed={pick === i}
              onClick={() => set(i)}
            >
              {a}
              {pick === i ? <Check /> : <ArrowUpRight />}
            </button>
          ))}
        </article>
        <div aria-live="polite">
          {pick < 0 ? (
            <div
              style={{ backgroundImage: "url(" + art("cup") + ")" }}
              className={s.pack}
            />
          ) : (
            <Card key={pick} i={pick} />
          )}
        </div>
      </div>
    </section>
  );
}
export function Brew() {
  const [cups, set] = useState(1);
  return (
    <section id="recipe" data-section="recipe" className={s.page}>
      <div className={s.split}>
        <div
          style={{ backgroundImage: "url(" + art("cone") + ")" }}
          className={s.pack}
        />
        <article>
          <small>Kitchen notes　/　01</small>
          <h1>Pour-over</h1>
          <div className={s.filters}>
            {[1, 2, 3].map((n) => (
              <button key={n} aria-pressed={n === cups} onClick={() => set(n)}>
                {n} cup{n === 1 ? "" : "s"}
              </button>
            ))}
          </div>
          <h2 aria-live="polite">
            {cups * 15} g coffee · {cups * 250} g water
          </h2>
          <ol>
            <li>
              Rinse the paper with hot water. Empty the server. Add medium-fine
              grounds.
            </li>
            <li>At 94°C, pour {cups * 45} g in a spiral. Wait 30 seconds.</li>
            <li>
              Pour steadily to {cups * 150} g, pause for 15 seconds, then finish
              at {cups * 250} g. Let the bed drain.
            </li>
          </ol>
          <a className={s.cta} href={link("dawn")}>
            Try Dawn <ArrowUpRight />
          </a>
        </article>
      </div>
    </section>
  );
}
export function Bag() {
  const { items, change } = useBag(),
    total = items.reduce((a, q, i) => a + q * coffees[i].price, 0),
    delivery = total >= 40 ? 0 : 5;
  const list = coffees
    .flatMap((c, i) =>
      items[i]
        ? [items[i] + " × " + c.name + " 250 g — $" + items[i] * c.price]
        : [],
    )
    .concat("Delivery $" + delivery, "Total USD $" + (total + delivery))
    .join("\n");
  return (
    <section className={s.page} id="order" data-section="order">
      <small>Morrow / US</small>
      <h1>Your bag</h1>
      {total ? (
        <>
          {coffees.map((c, i) =>
            items[i] ? (
              <div key={i} className={s.row}>
                <Pack i={i} />
                <a href={link(c.key)}>{c.name} · 250 g</a>
                <button
                  aria-label={"Remove one " + c.name}
                  onClick={() => change(i, -1)}
                >
                  <Minus />
                </button>
                {items[i]}
                <button
                  disabled={items[i] >= 99}
                  aria-label={"Add one " + c.name}
                  onClick={() => change(i, 1)}
                >
                  <Plus />
                </button>
                <b>${items[i] * c.price}</b>
              </div>
            ) : null,
          )}
          <p>Delivery · {delivery ? "$5" : "Free"}</p>
          <h2 aria-live="polite">Total　${total + delivery}</h2>
          <p>
            Demo shop. Save your selection locally. No payment or order is
            processed.
          </p>
          <a
            className={s.cta}
            download="morrow-bag.txt"
            href={"data:text/plain;charset=utf-8," + encodeURIComponent(list)}
          >
            Save bag ↓
          </a>
        </>
      ) : (
        <>
          <p>Your bag is empty.</p>
          <a className={s.cta} href={link("shop")}>
            Explore coffee <ArrowUpRight />
          </a>
        </>
      )}
    </section>
  );
}
