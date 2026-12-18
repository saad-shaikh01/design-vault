import "../styles/tailwind.css";
import s from "../styles/site.module.css";
import { link } from "../data/collection";
import Menu from "../components/Menu";
import { Mark, Arrow } from "../components/Details";
export default function Main({ children }: { children: React.ReactNode }) {
  return (
    <div className={s.site} id="top">
      <a href="#content" className={s.skip}>
        Skip to content
      </a>
      <header className={s.header}>
        <div className="dv:flex dv:items-center">
          <Menu />
          <a className={s.collectionLink} href={link() + "#section-editions"}>
            Collection
          </a>
        </div>
        <a href={link()} aria-label="Velmont home" className={s.logo}>
          <Mark />
          VELMONT
        </a>
        <a className={s.book} href={link("/appointment")}>
          Private viewing <Arrow diagonal />
        </a>
      </header>
      <main id="content">{children}</main>
      <footer className={s.footer}>
        <a href={link()} className={s.logo}>
          VELMONT
        </a>
        <nav
          aria-label="Footer"
          className="dv:flex dv:flex-wrap dv:justify-center dv:gap-x-8"
        >
          <a href={link() + "#section-editions"}>Collection</a>
          <a href={link("/manufacture")}>Manufacture</a>
          <a href={link() + "#section-ownership"}>Care</a>
          <a href={link("/appointment")}>Private viewing</a>
        </nav>
        <a href="#top">Back to top ↑</a>
      </footer>
    </div>
  );
}
