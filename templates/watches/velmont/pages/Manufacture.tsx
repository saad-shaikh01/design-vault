import { Shot, Action } from "../components/Details";
import Viewing from "../sections/Viewing";
import { link } from "../data/collection";
import s from "../styles/site.module.css";
export default function Manufacture() {
  return (
    <>
      <section
        id="section-workshop"
        data-section="workshop"
        className={s.scene}
        data-motion="workshop"
      >
        <Shot
          name="bench"
          eager
          alt="A watchmaker working in raking window light"
        />
        <div>
          <p className={s.label}>Velmont · Genève</p>
          <h1>
            At the <em>bench</em>
          </h1>
          <p className={s.body}>
            One watchmaker takes the Nocturne from its first dry assembly to the
            final turn of the casing screws.
          </p>
        </div>
      </section>
      <section
        className={s.split}
        id="section-finishing"
        data-section="finishing"
        data-motion="bridges"
      >
        <div className={s.window}>
          <Shot
            name="calibre"
            alt="Fine Geneva stripes across bridges with polished bevels"
          />
        </div>
        <div>
          <p className={s.label}>01 &nbsp; / &nbsp; Calibre VM 29</p>
          <h2>
            A line of <em>light</em>
          </h2>
          <p className={s.body}>
            Follow the rim of a striped bridge. The bright thread at its edge
            begins with a file. The finisher eases each corner, then polishes
            the bevel with a sliver of wood and diamond paste.
          </p>
          <p className={s.body}>
            After cleaning, the watchmaker seats the train between the bridges
            and checks the play of each wheel before fitting the balance.
          </p>
        </div>
      </section>
      <section
        className={s.split + " " + s.reverse}
        id="section-assembly"
        data-section="assembly"
        data-motion="dial"
      >
        <div className={s.window}>
          <Shot
            name="moon"
            alt="Gold moon framed by rows of radial engraving"
          />
        </div>
        <div>
          <p className={s.label}>02 &nbsp; / &nbsp; Dial and assembly</p>
          <h2>
            Cut by <em>hand</em>
          </h2>
          <p className={s.body}>
            The dial maker turns a rose engine by hand, guiding the cutter
            outwards from the centre. A small change in pressure would show up
            as a break in the fan of light.
          </p>
          <p className={s.body}>
            Once the dial and hands are fitted, the watchmaker advances the time
            through midnight to check the moon disc, then tests the cased watch
            in six positions.
          </p>
          <Action href={link() + "#section-editions"}>
            See the collection
          </Action>
        </div>
      </section>
      <Viewing />
    </>
  );
}
