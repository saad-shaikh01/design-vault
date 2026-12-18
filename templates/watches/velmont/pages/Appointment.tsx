"use client";
import { useState, useEffect, useRef } from "react";
import { collection, link } from "../data/collection";
import { Shot, Arrow } from "../components/Details";
import s from "../styles/site.module.css";
export default function Appointment() {
  const [selected, setSelected] = useState(0),
    [video, setVideo] = useState(false),
    [summary, setSummary] = useState("");
  const review = useRef<HTMLHeadingElement>(null),
    form = useRef<HTMLFormElement>(null);
  const w = collection[selected];
  useEffect(() => {
    const slug = new URLSearchParams(location.search).get("edition");
    if (slug)
      form.current
        ?.querySelector<HTMLInputElement>("#edition-" + CSS.escape(slug))
        ?.click();
  }, []);
  useEffect(() => {
    if (summary) review.current?.focus();
  }, [summary]);
  return (
    <section
      className={s.booking}
      id="section-request"
      data-section="request"
      data-motion="request"
    >
      <div key={w.slug} className={s.portrait}>
        <Shot name={w.slug} eager alt={"Nocturne " + w.name} />
      </div>
      <div>
        <p className={s.label}>Velmont · Genève</p>
        <h1>
          A private <em>viewing</em>
        </h1>
        <p className={s.body}>
          Prepare a 45-minute consultation. This is a demonstration. Your
          details stay on this page and no booking is sent.
        </p>
        <form
          ref={form}
          hidden={!!summary}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            setSummary(
              [
                "VELMONT · Private viewing request",
                "Nocturne " + w.name + " · VM " + w.ref,
                "CHF " + w.price + " before tax",
                video ? "Video consultation" : "Geneva salon",
                data.get("name"),
                data.get("email"),
                data.get("time"),
                "Draft only · No appointment confirmed",
              ].join("\n"),
            );
          }}
        >
          <fieldset>
            <legend>Timepiece</legend>
            {collection.map((ed, i) => (
              <label key={ed.slug}>
                <input
                  id={"edition-" + ed.slug}
                  type="radio"
                  checked={selected === i}
                  onChange={() => setSelected(i)}
                  name="edition"
                />
                {ed.name}
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Location</legend>
            {["Geneva salon", "Video call"].map((place, i) => (
              <label key={place}>
                <input
                  type="radio"
                  checked={video === !!i}
                  onChange={() => setVideo(!!i)}
                  name="place"
                />
                {place}
              </label>
            ))}
          </fieldset>
          <label>
            Full name
            <input
              type="text"
              name="name"
              autoComplete="name"
              required
              pattern=".*\S.*"
              maxLength={90}
            />
          </label>
          <label>
            Email address
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              maxLength={160}
            />
          </label>
          <label>
            Preferred time and time zone
            <input
              type="text"
              name="time"
              placeholder="Friday afternoon, Geneva time"
              required
              pattern=".*\S.*"
              maxLength={100}
            />
          </label>
          <button className={s.action}>
            Review request <Arrow />
          </button>
        </form>
        {summary && (
          <div>
            <h2 ref={review} tabIndex={-1}>
              Your request
            </h2>
            <p className={s.summary}>{summary}</p>
            <button
              className={s.edit}
              onClick={() => {
                setSummary("");
                requestAnimationFrame(() =>
                  form.current
                    ?.querySelector<HTMLInputElement>("input:checked")
                    ?.focus(),
                );
              }}
            >
              Edit details
            </button>
            <a
              className={s.action}
              download="Velmont-viewing.txt"
              href={
                "data:text/plain;charset=utf-8," + encodeURIComponent(summary)
              }
            >
              Download request <Arrow />
            </a>
          </div>
        )}
        <a className={s.return} href={link("/" + w.slug)}>
          ← Nocturne {w.name}
        </a>
      </div>
    </section>
  );
}
