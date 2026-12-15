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
      <div>
        <Image
          unoptimized
          width={1200}
          height={1080}
          src={p.image}
          alt={p.alt}
        />
      </div>
      <span>
        {p.name} — {p.channel}
        <span aria-hidden="true">→</span>
      </span>
    </a>
  );
}
