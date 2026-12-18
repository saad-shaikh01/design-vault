"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, ArrowDown, ArrowLeft, ArrowRight } from "lucide-react";
import { art, flavors, link } from "../data/menu";
import { useBox } from "../layouts/Main";
import { track, assemble, beat } from "../animations/timeline";
import s from "../styles/dunk.module.css";

function Panel({
  id,
  children,
  style,
}: {
  id: string;
  children: ReactNode;
  style: string;
}) {
  return (
    <section data-section={id} id={"section-" + id} className={style}>
      {children}
    </section>
  );
}
function CTA() {
  return (
    <a className={s.cta} href={link("box")}>
      Build your box <ArrowUpRight aria-hidden />
    </a>
  );
}
function Stack() {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stage = node.current!;
    return track(stage, (t) => {
      const layers = stage.querySelectorAll<HTMLElement>("[data-layer]");
      layers.forEach((layer, i) => {
        const { land, pressure } = assemble(t, 3, i);
        layer.style.transform =
          "translateY(" +
          (-195 * (1 - land) + pressure * 2) +
          "%) rotate(" +
          (1 - land) * (i % 2 ? 24 : -28) +
          "deg) scaleY(" +
          (i === 1 ? 1 - 0.26 * beat(t, 0.88, 1) : 1) +
          ")";
        layer.style.opacity = String(beat(land, 0, 0.9));
        if (i === 0)
          layer.style.clipPath =
            "inset(0 0 " + 17 * (1 - beat(t, 0.28, 0.62)) + "% 0)";
      });
      stage.style.setProperty("--progress", String(t));
      stage
        .querySelectorAll<HTMLElement>("li")
        .forEach(
          (el, i) =>
            (el.dataset.active = String(
              i === Math.min(3, Math.floor(t * 3 + 0.24)),
            )),
        );
    });
  }, []);
  return (
    <div ref={node} className={s.run} data-motion="assembly">
      <div className={s.pin}>
        <div>
          <strong>THE OFF-MENU RECIPE</strong>
          <h2>
            Double <br />
            trouble.
          </h2>
          <ol>
            {[
              "Golden Hour base",
              "Dark chocolate slab",
              "Toasted marshmallow",
              "Blackout on top",
            ].map((x, i) => (
              <li key={x}>
                0{i + 1}　{x}
              </li>
            ))}
          </ol>
        </div>
        <div className={s.sandwich} aria-hidden>
          {["gold", "slab", "mallow", "dark"].map((key, i) => (
            <img
              data-layer={i ? key : undefined}
              key={key}
              src={art(key)}
              alt=""
            />
          ))}
        </div>
      </div>
    </div>
  );
}
function Carousel() {
  const [i, select] = useState(0),
    f = flavors[i];
  return (
    <div className={s.carousel} style={{ background: f.color }}>
      <div className={s.copy}>
        <strong>THE LINEUP　/　0{i + 1} OF 03</strong>
        <h2 aria-live="polite">{f.name}</h2>
        <p>{f.note}</p>
        <a className={s.under} href={link(f.key)}>
          Meet the cookie ↗
        </a>
        <div className="dv:flex dv:gap-3">
          <button
            aria-label="Previous flavor"
            onClick={() => select((i + 2) % 3)}
          >
            <ArrowLeft />
          </button>
          <button aria-label="Next flavor" onClick={() => select((i + 1) % 3)}>
            <ArrowRight />
          </button>
        </div>
      </div>
      <img key={i} src={art(f.key)} alt={f.name + " cookie"} />
    </div>
  );
}
export default function Story() {
  const hero = useRef<HTMLDivElement>(null),
    carton = useRef<HTMLDivElement>(null);
  const { update } = useBox();
  useEffect(() => {
    const a = hero.current!,
      b = carton.current!;
    const stop = track(
      a,
      (t) =>
        a.style.setProperty(
          "--travel",
          String(
            Math.max(0, t - innerHeight / (innerHeight + a.offsetHeight)) * 2,
          ),
        ),
      "pass",
    );
    const close = track(
      b,
      (t) => b.style.setProperty("--lid", String(beat(t, 0.12, 0.54))),
      "pass",
    );
    return () => {
      stop();
      close();
    };
  }, []);
  return (
    <>
      <Panel id="oven" style={s.hero}>
        <div ref={hero} className={s.heroBody} data-motion="flight">
          <div className={s.lead}>
            <strong>NEW YORK　✳　COOKIE BAKERY</strong>
            <h1>
              Big dip
              <br />
              energy.
            </h1>
            <p>
              Thick cookies. Molten centers.
              <br />
              Six picks, one box, your call.
            </p>
            <CTA />
          </div>
          <div
            className={s.pile}
            aria-label="Golden Hour, Blackout and Pistachio Pop cookies"
            role="img"
          >
            {["bits", "green", "dark", "gold"].map((x) => (
              <img key={x} src={art(x)} alt="" />
            ))}
            <span className={s.seal}>
              6 FOR
              <br />
              $30
            </span>
          </div>
        </div>
        <a className={s.scroll} href="#section-stack">
          <ArrowDown size={16} /> Scroll to stack
        </a>
      </Panel>
      <Panel id="stack" style={s.stack}>
        <Stack />
      </Panel>
      <Panel id="flavors" style={s.flavors}>
        <Carousel />
      </Panel>
      <Panel id="dip" style={s.dip}>
        <img
          src={art("dunk")}
          alt="A warm chocolate chunk cookie splashing into cold milk"
        />
        <div>
          <strong>CLUB RULE NO. 01</strong>
          <h2>
            Count to
            <br />
            three.
          </h2>
          <p>
            Dip a corner into cold milk. Three seconds for a soft edge and a
            center that still holds together.
          </p>
          <a href={link("guide")} className={s.under}>
            Find your pairing ↗
          </a>
        </div>
      </Panel>
      <Panel id="crumb" style={s.crumb}>
        <div>
          <strong>INSIDE GOLDEN HOUR</strong>
          <h2>
            Chunks,
            <br />
            not chips.
          </h2>
          <p>
            Cut chocolate by hand and you get two things. Tiny flecks that melt
            into the dough and big, uneven pockets that stay soft long after the
            oven cools.
          </p>
        </div>
        <img
          src={art("macro")}
          alt="Flakes of salt on melted chocolate and golden crumb"
        />
      </Panel>
      <Panel id="mix" style={s.mix}>
        <div ref={carton} className={s.carton} data-motion="lid" aria-hidden>
          <div>
            {[...flavors, ...flavors].map((f, i) => (
              <img key={i} src={art(f.key)} alt="" />
            ))}
            <span>DUNK CLUB ✳</span>
          </div>
        </div>
        <div>
          <strong>THE HOUSE SIX　/　$30</strong>
          <h2>
            Two of
            <br />
            each.
          </h2>
          <p>
            Three flavors, twice over. Choose the house mix to replace your
            current box, then swap any cookie you like.
          </p>
          <a
            className={s.cta}
            href={link("box")}
            onClick={() => update([2, 2, 2])}
          >
            Use house mix <ArrowUpRight />
          </a>
        </div>
      </Panel>
      <Panel id="care" style={s.care}>
        <h2>Batch notes.</h2>
        {[
          [
            "Can I mix flavors?",
            "Yes. Pick any six for $30, including six of a single flavor.",
          ],
          [
            "How do I warm them?",
            "Set the oven to 325°F. Place one cookie on a lined tray for 4 minutes and rest for 2 before breaking it open.",
          ],
          [
            "What about allergens?",
            "All three contain wheat, milk, eggs and soy. Pistachio Pop contains tree nuts. All share equipment with nuts.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </Panel>
      <Panel id="last" style={s.last}>
        <h2>Your six?</h2>
        <CTA />
      </Panel>
    </>
  );
}
