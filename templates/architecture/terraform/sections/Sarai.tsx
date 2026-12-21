import ProjectHead from "../components/ProjectHead";
import Aperture from "../components/Aperture";
import Next from "../components/Next";
import { img } from "../data/site";
import s from "../styles/terraform.module.css";
const arrival = [
  ["sarai-terrace.webp", "The court", "Guests arrive beside water with the arcade holding the low sun."],
  ["sarai-dining.webp", "The shared room", "One long table for a house of few guests."],
  ["sarai-hero.webp", "The pool side", "Rooms above keep the terrace below in shade through the morning."],
];
export default function Sarai() {
  return (
    <section id="section-sarai" data-section="sarai">
      <ProjectHead slug="sarai" facts={[["Type", "Guest house"], ["Walls", "Rammed earth"], ["Shade", "Arcade and deep roof"], ["Status", "Concept study"]]} />
      <ol className={s.arrival}>
        {arrival.map(([file, title, text]) => (
          <li key={file}>
            <Aperture shape="arch"><img src={img(file)} alt={"Sarai: " + title.toLowerCase()} loading="lazy" /></Aperture>
            <div><h2>{title}</h2><p>{text}</p></div>
          </li>
        ))}
      </ol>
      <Next slug="casa-aloe" name="Casa Aloe" />
    </section>
  );
}
