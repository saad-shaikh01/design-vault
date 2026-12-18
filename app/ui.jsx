"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import {
  Layers,
  BriefcaseBusiness,
  Compass,
  ArrowLeft,
  ArrowUpRight,
  Monitor,
  Tablet,
  Smartphone,
  ChevronDown,
} from "lucide-react";
import { url } from "../lib/model";
import { Button } from "./components/ui/button";
import {
  Clipboard,
  Choice,
  ThemeButton,
  usePreference,
} from "./components/controls";
import "@fontsource-variable/geist";
import "./vault.css";

export function Shell({ children }) {
  const explorer = usePathname() === "/explore";
  const [theme, setTheme] = usePreference("vault-theme", "light");
  return (
    <div className="vault" data-theme={theme}>
      <header>
        <div className="wrap bar">
          <Link href="/" className="brand">
            <svg viewBox="0 0 36 36" width="34" height="34" aria-hidden="true">
              <path fill="#3046e8" d="M1 22 18 13l17 9v5l-17 9L1 27z" />
              <path fill="#fff" d="m1 22 17 9 17-9v-3L18 10 1 19z" />
              <path fill="#465cff" d="M1 14 18 5l17 9v5l-17 9-17-9z" />
              <path fill="#fff" d="m1 14 17 9 17-9v-3L18 2 1 11z" />
              <path fill="#4963ff" d="M1 9 18 0l17 9v2l-17 9-17-9z" />
            </svg>
            DesignVault
          </Link>
          <nav aria-label="Main">
            <Link href="/" aria-current={!explorer ? "page" : undefined}>
              <Layers />
              Library
            </Link>
            <Link href="/explore" aria-current={explorer ? "page" : undefined}>
              <Compass />
              Explorer
            </Link>
            <Link href="/studio" prefetch={false}>
              <BriefcaseBusiness />
              Client Studio
            </Link>
          </nav>
          <div className="tools">
            <span className="local">Local library</span>
            <ThemeButton
              dark={theme === "dark"}
              toggle={() => setTheme(theme === "dark" ? "light" : "dark")}
            />
          </div>
        </div>
      </header>
      <main className="wrap">{children}</main>
    </div>
  );
}

/** @param {{item: import("../lib/model").Entry, items: import("../lib/model").Entry[]}} props */
export function Inspector({ item: m, items }) {
  const [path, setPath] = useState("/"),
    [width, setWidth] = useState(1440),
    [secondary, choose] = useState("");
  const ref = useRef(null);
  const [frame, resize] = useState({ width: 0, height: 640 });
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => resize(e.contentRect));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, frame.width / width);
  const src = url(m.id, path);
  const prompt =
    "Use " +
    m.id +
    " (" +
    m.folder +
    ") page " +
    path +
    " as primary reference. Read DESIGN.md, tokens.json, template.json, page source and available screenshots. " +
    (secondary
      ? "Adapt section " + secondary + " to the primary design. "
      : "") +
    "Build in a separate client folder. Preserve the references and verify desktop and mobile. Requires repository access.";
  return (
    <Shell>
      <Link className="back" href={"/?view=" + m.status}>
        <ArrowLeft /> Website library
      </Link>
      <div className="title-row">
        <h1>{m.name}</h1>
        <div className="actions">
          <Clipboard label={m.id} value={m.id} />
          <Clipboard variant="default" value={prompt} label="Copy for AI" />
        </div>
      </div>
      <div className="inspector">
        <div className="preview-toolbar">
          <Choice
            label="Page"
            value={path}
            onChange={setPath}
            options={m.pages.map((p) => ({ value: p.path, label: p.path }))}
          />
          <div className="switcher" role="group" aria-label="Preview width">
            {[Monitor, Tablet, Smartphone].map((Icon, i) => {
              const w = [1440, 768, 390][i];
              return (
                <Button
                  key={w}
                  variant="ghost"
                  aria-pressed={w === width}
                  onClick={() => setWidth(w)}
                >
                  <Icon />
                  {w}
                </Button>
              );
            })}
          </div>
          <Button variant="outline" asChild>
            <a href={src} target="_blank" rel="noreferrer">
              Open <ArrowUpRight />
            </a>
          </Button>
        </div>
        <div className="frame" ref={ref}>
          <iframe
            key={src}
            title={m.name}
            src={src}
            style={{
              width,
              height: scale ? frame.height / scale : 640,
              transform: "scale(" + scale + ")",
            }}
          />
        </div>
      </div>
      <div className="info-grid">
        <section>
          <h2>Design details</h2>
          <div className="row swatches">
            {Object.entries(m.tokens.colors).map(([k, v]) => (
              <span key={k} title={k}>
                <i style={{ background: v }} />
                {v}
              </span>
            ))}
          </div>
          <p>{Object.values(m.tokens.fonts).join(" · ")}</p>
          <p>
            Sections ·{" "}
            {m.pages.find((p) => p.path === path)?.sections.join(", ") ||
              "None"}
          </p>
          <Link className="inline-link" href={"/explore?id=" + m.id}>
            Explore sections and components <ArrowUpRight />
          </Link>
          <details>
            <summary>
              Design tokens <ChevronDown />
            </summary>
            <pre>{JSON.stringify(m.tokens, null, 2)}</pre>
          </details>
        </section>
        <section>
          <h2>AI prompt</h2>
          <Choice
            label="Additional section"
            value={secondary}
            onChange={choose}
            placeholder="Add section to AI prompt"
            allLabel="No additional section"
            options={items.flatMap((t) =>
              t.sections.map((s) => {
                const value = t.id + "/" + s.key;
                return { value, label: value };
              }),
            )}
          />
          <p>{prompt}</p>
          <h3>Project commands</h3>
          <div className="row">
            {["capture", "pack:ai", "export"].map((c) => (
              <Clipboard
                key={c}
                label={"Copy " + c}
                value={"npm run " + c + " -- --id " + m.id}
              />
            ))}
          </div>
        </section>
      </div>
    </Shell>
  );
}
