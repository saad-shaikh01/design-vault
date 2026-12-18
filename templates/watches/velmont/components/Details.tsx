import { photo } from "../data/collection";
import s from "../styles/site.module.css";
export function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width={diagonal ? 19 : 36}
      height="18"
      viewBox={diagonal ? "0 0 18 18" : "0 0 36 18"}
      fill="none"
      stroke="currentColor"
    >
      <path d={diagonal ? "M3 15 15 3M4 3h11v11" : "M0 9H35M27 2l8 7-8 7"} />
    </svg>
  );
}
export function Mark() {
  return (
    <svg
      aria-hidden="true"
      width="46"
      height="32"
      viewBox="0 0 46 32"
      fill="currentColor"
    >
      <path d="M0 2h14v1c-4 0-4 1-3 3l12 22L35 6q2-3-3-3V2h14v1q-5 0-8 4L23 32 7 7Q5 3 0 3z" />
      <path d="M14 6h3l6 12 6-12h3l-9 16zM23 0l1.2 4L28 5l-3.8 1-1.2 5-1.2-5L18 5l3.8-1z" />
    </svg>
  );
}
export function Action({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a className={s.action} href={href}>
      {children}
      <Arrow />
    </a>
  );
}
export function Shot({
  name,
  alt = "",
  eager = false,
}: {
  name: string;
  alt?: string;
  eager?: boolean;
}) {
  const landscape = ["calibre", "bench", "moon"].includes(name);
  return (
    // Local pre-encoded WebPs must also resolve in the standalone export.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={s.shot}
      src={photo(name)}
      alt={alt}
      width={landscape ? 1536 : 1122}
      height={landscape ? 1024 : 1402}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
    />
  );
}
