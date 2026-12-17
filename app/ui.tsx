"use client";
import Link from "next/link";
import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  Layers,
  Search,
  Copy,
  Check,
  ArrowUpRight,
  Monitor,
  Tablet,
  Smartphone,
  FolderOpen,
  Terminal,
  ArrowLeft,
} from "lucide-react";
import { url, type Entry } from "../lib/model";
import "./vault.css";
export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="vault">
      <header>
        <Link href="/">
          <Layers size={27} />
          DesignVault
        </Link>
        <Link href="/explore">Explorer</Link>
        <Link href="/studio">Client Studio</Link>
        <span>
          <i /> Local library
        </span>
      </header>
      <main>{children}</main>
    </div>
  );
}
export function Clipboard({ value, label }: { value: string; label: string }) {
  const [state, set] = useState("");
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          window.prompt("Copy this text", value);
        }
        setTimeout(() => set(""), 1500);
      }}
    >
      {state ? <Check /> : <Copy />}
      {state || label}
    </button>
  );
}
const fields = ["industry", "niche", "theme", "style", "section"] as const;
const values = (m: Entry, k: (typeof fields)[number]) =>
  k === "style"
    ? m.styles
    : k === "section"
      ? m.sections.map((s) => s.type)
      : [m[k]];
export function Gallery({
  items,
  initial,
}: {
  items: Entry[];
  initial: Record<string, string>;
}) {
  const [filters, set] = useState(initial);
  function update(key: string, value: string) {
    const next = { ...filters, [key]: value };
    if (!value) delete next[key];
    if (key !== "page") delete next.page;
    set(next);
    window.history.replaceState(null, "", "/?" + new URLSearchParams(next));
  }
  const drafts = filters.view === "draft";
  const all = items.filter(
    (t) => t.status === (drafts ? "draft" : "published"),
  );
  const results = all.filter(
    (t) =>
      [t.id, t.name, t.industry, t.niche, ...t.styles]
        .join(" ")
        .toLowerCase()
        .includes((filters.q || "").trim().toLowerCase()) &&
      fields.every((k) => !filters[k] || values(t, k).includes(filters[k])),
  );
  const page = Math.max(1, Math.floor(Number(filters.page) || 1));
  const cmd = "npm run create -- --industry real-estate --slug aurelia";
  return (
    <Shell>
      <small>WORKSPACE / 01</small>
      <h1>Website library</h1>
      <div className="row tabs">
        {["Published", "Drafts"].map((s, i) => (
          <button
            key={s}
            aria-pressed={drafts === Boolean(i)}
            onClick={() => update("view", i ? "draft" : "")}
          >
            {s}{" "}
            <b>
              {
                items.filter((t) => t.status === (i ? "draft" : "published"))
                  .length
              }
            </b>
          </button>
        ))}
      </div>
      <div className="row filters">
        <label>
          <Search />
          <input
            aria-label="Search"
            placeholder="Search by name, ID or niche"
            value={filters.q || ""}
            onChange={(e) => update("q", e.target.value)}
          />
        </label>
        {fields.map((k) => (
          <select
            key={k}
            aria-label={k}
            value={filters[k] || ""}
            onChange={(e) => update(k, e.target.value)}
          >
            <option value="">{k[0].toUpperCase() + k.slice(1)}</option>
            {[...new Set(items.flatMap((t) => values(t, k)))]
              .sort()
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        ))}
      </div>
      {!items.length ? (
        <section className="empty">
          <div className="art" aria-hidden>
            <div />
            <div />
            <div>
              <em />
              <em />
              <em />
            </div>
          </div>
          <div>
            <small>GETTING STARTED</small>
            <h2>Create your first draft</h2>
            <p>
              Run this command in the project folder. Refresh the library and
              open Drafts to preview your site.
            </p>
            <div className="cmd">
              <Terminal />
              <code>{cmd}</code>
              <Clipboard label="Copy" value={cmd} />
            </div>
          </div>
        </section>
      ) : !results.length ? (
        <section className="none">
          <FolderOpen />
          <h2>No matching {drafts ? "drafts" : "websites"}</h2>
          <a href={drafts ? "/" : "/?view=draft"}>
            Browse {drafts ? "published websites" : "drafts"}
          </a>
        </section>
      ) : (
        <>
          <div className="grid">
            {results.slice((page - 1) * 12, page * 12).map((t) => (
              <a href={"/template/" + t.id} key={t.id}>
                <div
                  className="thumb"
                  style={{
                    backgroundImage: t.thumbnail
                      ? "url(" + t.thumbnail + ")"
                      : undefined,
                  }}
                >
                  {!t.thumbnail && <span>{t.id}</span>}
                </div>
                <h3>
                  {t.name} <ArrowUpRight />
                </h3>
                {t.industry} · {t.pages.length} pages
              </a>
            ))}
          </div>
          <div className="row">
            {page > 1 && (
              <button onClick={() => update("page", String(page - 1))}>
                Previous
              </button>
            )}
            {page * 12 < results.length && (
              <button onClick={() => update("page", String(page + 1))}>
                Next
              </button>
            )}
          </div>
        </>
      )}
    </Shell>
  );
}
export function Inspector({ item: m, items }: { item: Entry; items: Entry[] }) {
  const [path, setPath] = useState("/"),
    [width, setWidth] = useState(1440),
    [secondary, choose] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const [available, resize] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => resize(e.contentRect.width));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, available / width);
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
      <a href={m.status === "draft" ? "/?view=draft" : "/"}>
        <ArrowLeft /> Library
      </a>
      <h1>{m.name}</h1>
      <div className="row">
        <Clipboard label={m.id} value={m.id} />
        <select
          aria-label="Page"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        >
          {m.pages.map((p) => (
            <option key={p.path}>{p.path}</option>
          ))}
        </select>
        {[Monitor, Tablet, Smartphone].map((Icon, i) => {
          const w = [1440, 768, 390][i];
          return (
            <button
              key={w}
              aria-pressed={w === width}
              onClick={() => setWidth(w)}
            >
              <Icon />
              {w}
            </button>
          );
        })}
        <a href={src} target="_blank">
          Open <ArrowUpRight />
        </a>
        <Clipboard value={prompt} label="Copy for AI" />
      </div>
      <div className="frame" ref={ref}>
        <iframe
          key={src}
          title={m.name}
          src={src}
          style={{
            width,
            height: scale ? 640 / scale : 640,
            transform: "scale(" + scale + ")",
          }}
        />
      </div>
      <div className="row">
        {Object.entries(m.tokens.colors).map(([k, v]) => (
          <span key={k}>
            <i style={{ background: v }} />
            {v}
          </span>
        ))}
        {Object.values(m.tokens.fonts).join(" · ")}
        <select
          aria-label="Additional section"
          value={secondary}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Add section to AI prompt</option>
          {items.flatMap((t) =>
            t.sections.map((s) => (
              <option key={t.id + s.key}>
                {t.id}/{s.key}
              </option>
            )),
          )}
        </select>
      </div>
      <p>
        Sections ·{" "}
        {m.pages.find((p) => p.path === path)?.sections.join(", ") || "None"}
      </p>
      <p>{prompt}</p>
      <a href={"/explore?id=" + m.id}>
        Explore sections and components <ArrowUpRight />
      </a>
      <details>
        <summary>Design tokens</summary>
        <pre>{JSON.stringify(m.tokens, null, 2)}</pre>
      </details>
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
    </Shell>
  );
}
