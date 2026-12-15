import type { ReactNode } from "react";
import { url } from "../../../../lib/model";
import s from "../press.module.css";
export default function Main({ children }: { children: ReactNode }) {
  return (
    <div className={s.paper}>
      <header>
        <a href={url("AGE-001")}>◐ Offset Press</a>
        <nav>
          <a href={url("AGE-001", "/work")}>Work</a>
          <a href={url("AGE-001", "/studio")}>Studio</a>
        </nav>
      </header>
      <main>{children}</main>
      <footer>
        © Offset Press <a href="mailto:studio@example.com">Email studio ↗</a>
      </footer>
    </div>
  );
}
