import Image from "next/image";
import { href, projects } from "../data";
import s from "../site.module.css";
export default function Cover({
  index,
  anchor = false,
}: {
  index: number;
  anchor?: boolean;
}) {
  const p = projects[index];
  return (
    <a
      className={s.cover}
      id={anchor ? "component-cover" : undefined}
      href={href("/work/" + p.slug)}
    >
      <div className={s.art}>
        {(anchor ? projects : [p]).map((project) => (
          <Image
            key={project.slug}
            unoptimized
            width={1200}
            height={1080}
            loading={anchor ? "eager" : "lazy"}
            src={project.image}
            alt={project === p ? project.alt : ""}
            aria-hidden={project !== p}
          />
        ))}
      </div>
      <span key={p.slug}>
        {p.name} — {p.channel}
        <span aria-hidden="true">→</span>
      </span>
    </a>
  );
}
