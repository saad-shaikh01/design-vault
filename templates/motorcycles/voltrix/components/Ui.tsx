import { url, asset } from "../../../../lib/model";
import s from "../styles/Voltrix.module.css";
export const route = (path = "/") => url("MOT-001", path);
export const photo = (name: string) => asset("MOT-001", name + ".webp");
export function Arrow({ angle = 0 }: { angle?: number }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      style={{ transform: "rotate(" + angle + "deg)" }}
    >
      <path d="M3 12h17m-7-7 7 7-7 7" />
    </svg>
  );
}
export function Action({ to, children }: { to: string; children: string }) {
  return (
    <a className={s.action} href={to.startsWith("#") ? to : route(to)}>
      {children}
      <Arrow angle={to.startsWith("#") ? 90 : -45} />
    </a>
  );
}
export function Choices({
  items,
  index,
  choose,
  label,
}: {
  items: string[];
  index: number;
  choose: (i: number) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className={s.choices}>
      {items.map((x, i) => (
        <button
          type="button"
          key={x}
          aria-pressed={index === i}
          onClick={() => choose(i)}
        >
          {x}
        </button>
      ))}
    </div>
  );
}
export function Picture({
  name,
  alt = "",
  eager = false,
}: {
  name: string;
  alt?: string;
  eager?: boolean;
}) {
  // Local, pre-encoded campaign plates must resolve identically in both exports.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={photo(name)}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
    />
  );
}
