import {
  ArrowRight,
  ShieldCheck,
  Truck,
  RefreshCcw,
  Headphones,
  ArrowUpRight,
} from "lucide-react";
import { link, photo, products, categories } from "../data";
import s from "../site.module.css";
import Card from "../components/Card";
export default function Front() {
  return (
    <>
      <section id="section-hero" data-section="hero" className={s.hero}>
        <div
          className={s.stage}
          style={{ backgroundImage: "url(" + photo("hero") + ")" }}
        />
        <div className={s.copy}>
          <small>WIRELESS AUDIO</small>
          <h1>
            Find Your
            <br />
            Own <em>Rhythm.</em>
          </h1>
          <p>
            Meet Canopy. Adaptive noise cancelling
            <br />
            and 40 hours of uninterrupted sound.
          </p>
          <div className="dv:flex dv:items-center dv:gap-7">
            <a className={s.cta} href={link("canopy")}>
              Shop Canopy <ArrowRight size={20} />
            </a>
            <a className={s.more} href={link("shop")}>
              Explore all <ArrowUpRight size={17} />
            </a>
          </div>
        </div>
      </section>
      <section
        data-section="benefits"
        id="section-benefits"
        className={s.benefits}
      >
        {[ShieldCheck, RefreshCcw, Truck, Headphones].map((Icon, i) => (
          <a key={i} href={link("care") + "#policy" + i}>
            <Icon />
            <span>
              {["One-year", "30-day", "Free shipping", "Setup"][i]}
              <br />
              {["warranty", "returns", "over $50", "guides"][i]}
            </span>
          </a>
        ))}
      </section>
      <section data-section="departments" id="section-departments">
        <div className={s.rule}>
          <h2>Shop by Category</h2>
          <a href={link("shop")}>
            View all <ArrowRight size={16} />
          </a>
        </div>
        <div className="dv:grid dv:grid-cols-2 dv:md:grid-cols-4 dv:gap-4">
          {categories.map((c, i) => (
            <a className={s.tile} key={c} href={link("shop") + "?filter=" + c}>
              <span
                className={s.picture}
                style={{
                  backgroundImage: "url(" + photo([5, 1, 2, 3][i]) + ")",
                }}
              />
              <b>
                {c}
                <ArrowUpRight />
              </b>
            </a>
          ))}
        </div>
      </section>
      <section data-section="launch" id="section-launch" className={s.launch}>
        <div style={{ backgroundImage: "url(" + photo(4) + ")" }} />
        <div>
          <small>JUST LANDED / DEW</small>
          <h2>
            Small buds.
            <br />
            Big <em>sound.</em>
          </h2>
          <p>Three tip sizes. A fit that stays put.</p>
          <a className={s.cta} href={link("dew")}>
            Shop Dew · $99 <ArrowRight />
          </a>
        </div>
      </section>
      <section data-section="under" id="section-under">
        <div className={s.rule}>
          <h2>Under $80</h2>
        </div>
        <div className="dv:grid dv:gap-5 dv:grid-cols-2 dv:md:grid-cols-4">
          {products
            .filter((p) => p.price < 80)
            .map((p) => (
              <Card key={p.id} p={p} />
            ))}
        </div>
      </section>
      <section id="section-pair" data-section="pair" className={s.pair}>
        <div>
          <small>THE RUNNING EDIT</small>
          <h2>
            Road or <em>trail?</em>
          </h2>
          <p>Weigh GPS, battery life and fit before your first mile.</p>
          <a className={s.cta} href={link("compare") + "?filter=Watches"}>
            Compare watches <ArrowRight />
          </a>
        </div>
        <div
          className={s.picture}
          style={{ backgroundImage: "url(" + photo(6) + ")" }}
        />
      </section>
      <section id="section-bundles" data-section="bundles">
        <div className={s.rule}>
          <h2>Pack a kit</h2>
          <a href={link("kits")}>See all kits ↗</a>
        </div>
        {["The overnight bag", "The weekend run", "The late session"].map(
          (k, i) => (
            <a key={k} className={s.line} href={link("kits") + "#kit" + i}>
              <small>0{i + 1}</small>
              {k}
              <ArrowRight />
            </a>
          ),
        )}
      </section>
    </>
  );
}
