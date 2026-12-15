"use client";
import { products, link, photo } from "../data";
import { useStore } from "../layouts/Main";
import s from "../site.module.css";
export default function Bag() {
  const {
    state: { bag },
    change,
  } = useStore();
  const sum = products.reduce((total, p) => total + p.price * bag[p.id], 0);
  const fee = sum > 50 ? 0 : 5;
  return (
    <section data-section="order" id="section-order">
      <h1>
        Your <em>bag.</em>
      </h1>
      {sum ? (
        <div className={s.split}>
          <div>
            {products
              .filter((p) => bag[p.id])
              .map((p) => (
                <article className={s.row} key={p.id}>
                  <a href={link(p.path)}>
                    <span
                      className={s.picture}
                      style={{ backgroundImage: "url(" + photo(p.id) + ")" }}
                    />
                    {p.name}
                  </a>
                  <div>
                    <button
                      aria-label={"Decrease " + p.name}
                      onClick={() => change(p.id, -1)}
                    >
                      −
                    </button>{" "}
                    {bag[p.id]}{" "}
                    <button
                      disabled={bag[p.id] >= 99}
                      aria-label={"Increase " + p.name}
                      onClick={() => change(p.id, 1)}
                    >
                      +
                    </button>
                  </div>
                  <strong>${p.price * bag[p.id]}</strong>
                </article>
              ))}
          </div>
          <div>
            <small>ORDER SUMMARY</small>
            <p>
              Gear · ${sum}
              <br />
              US ground · {fee ? "$5" : "Free"}
            </p>
            <h2 aria-live="polite">${sum + fee} before tax</h2>
            <p>Demo bag only. No payment is taken or order placed.</p>
            <a
              className={s.cta}
              download="voltfern.txt"
              href={
                "data:text/plain;charset=utf-8," +
                encodeURIComponent(
                  [
                    "Voltfern shopping list",
                    ...products
                      .filter((p) => bag[p.id])
                      .map(
                        (p) =>
                          bag[p.id] +
                          " × " +
                          p.name +
                          " $" +
                          bag[p.id] * p.price,
                      ),
                    "Shipping $" + fee,
                    "Total before tax $" + (sum + fee),
                  ].join("\n"),
                )
              }
            >
              Download list ↓
            </a>
          </div>
        </div>
      ) : (
        <p>
          Your bag is empty. <a href={link("shop")}>Find your gear ↗</a>
        </p>
      )}
    </section>
  );
}
