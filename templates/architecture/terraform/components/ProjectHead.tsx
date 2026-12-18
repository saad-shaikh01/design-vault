import { img, projects } from "../data/site";
import s from "../styles/terraform.module.css";
export default function ProjectHead({ slug, facts }: { slug: string; facts: [string, string][] }) {
  const p = projects.find((x) => x.slug === slug)!;
  return (
    <header className={s.projectHead}>
      <img src={img(p.image)} alt={p.alt} fetchPriority="high" />
      <div>
        <h1>{p.name}</h1>
        <p>{p.line}</p>
      </div>
      <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </header>
  );
}
