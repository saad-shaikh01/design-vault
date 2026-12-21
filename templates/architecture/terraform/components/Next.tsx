import { link } from "../data/site";
import s from "../styles/terraform.module.css";
export default function Next({ slug, name }: { slug: string; name: string }) {
  return (
    <nav className={s.next} aria-label="More work">
      <a href={link("work/" + slug)}>Next: {name}</a>
      <a className={s.button} href={link("enquire")}>Start a site brief</a>
    </nav>
  );
}
