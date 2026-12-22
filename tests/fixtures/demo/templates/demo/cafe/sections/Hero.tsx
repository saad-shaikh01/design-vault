import { art, brand, lines } from "../data";
export function Hero() {
  return (
    <section style={{ background: "#f8edda", color: "var(--color-ink)", fontFamily: "Georgia, serif" }}>
      <h1>{brand}</h1>
      <p>{lines.headline}</p>
      <p>{lines.price}</p>
      <p>{lines.review}</p>
      <p>{lines.award}</p>
      <p>{lines.address}</p>
      <img src={art("hero")} alt="Cups on a counter" />
    </section>
  );
}
