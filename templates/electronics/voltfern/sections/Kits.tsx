import { products } from "../data";
import Card from "../components/Card";
import s from "../site.module.css";
export default function Kits() {
  return (
    <section data-section="edits" id="section-edits">
      <small>CURATED PAIRINGS</small>
      <h1>
        Travel <em>light.</em>
      </h1>
      {[
        [0, 2],
        [1, 4],
        [3, 8],
      ].map(([a, b], i) => (
        <div className={s.kit} key={a} id={"kit" + i}>
          <div>
            <small>
              0{i + 1} / ${products[a].price + products[b].price} TOGETHER
            </small>
            <h2>
              {["The overnight bag", "The weekend run", "The late session"][i]}
            </h2>
            <p>
              {
                [
                  "Block out the train on the way there. Keep a top-up handy for the ride back. Pack a USB-C cable for your phone.",
                  "Track your route from your wrist and stream your playlist from your phone. Pick the ear tips that hold a seal at a jog.",
                  "Switch between racing and strategy on a Windows PC. Use Bluetooth for Drift and leave the USB-A port for Flick.",
                ][i]
              }
            </p>
            Items sold separately
          </div>
          <Card p={products[a]} />
          <Card p={products[b]} />
        </div>
      ))}
    </section>
  );
}
