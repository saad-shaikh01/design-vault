"use client";
import { useRef } from "react";
import { collection, link } from "../data/collection";
import { Arrow, Mark } from "./Details";
import s from "../styles/site.module.css";
export default function Menu() {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className={s.menuButton}
        aria-label="Open menu"
        aria-haspopup="dialog"
        onClick={() => ref.current?.showModal()}
      >
        <i />
        <span>Menu</span>
      </button>
      <dialog
        className={s.drawer}
        aria-label="Velmont navigation"
        ref={ref}
        onClick={(e) => {
          if (
            e.target === e.currentTarget ||
            (e.target as Element).closest("a")
          )
            ref.current?.close();
        }}
      >
        <nav>
          <button className={s.dismiss} onClick={() => ref.current?.close()}>
            Close <span aria-hidden="true">×</span>
          </button>
          <Mark />
          <p className={s.label}>The Nocturne collection</p>
          {collection.map((w) => (
            <a href={link("/" + w.slug)} key={w.slug}>
              {w.name} <small>VM {w.ref}</small>
            </a>
          ))}
          <hr />
          <a href={link() + "#section-movement"}>Calibre VM 29</a>
          <a href={link("/manufacture")}>Manufacture</a>
          <a href={link() + "#section-ownership"}>Ownership</a>
          <a href={link("/appointment")}>
            Private viewing <Arrow diagonal />
          </a>
        </nav>
      </dialog>
    </>
  );
}
