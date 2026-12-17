"use client";
import { useState } from "react";
import Link from "next/link";
import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  Ellipsis,
  Files,
  FolderOpen,
  LayoutGrid,
  List,
  Plus,
  SlidersHorizontal,
  X,
  ScanEye,
  Blocks,
} from "lucide-react";
import { Shell } from "./ui";
import { url } from "../lib/model";
import {
  Clipboard,
  Choice,
  SearchBox,
  usePreference,
} from "./components/controls";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "./components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "./components/ui/dropdown-menu";

const fields = ["industry", "niche", "theme", "style", "section"];
const values = (item, key) =>
  key === "style"
    ? item.styles
    : key === "section"
      ? item.sections.map((s) => s.type)
      : [item[key]];
const title = (value) =>
  value[0].toUpperCase() + value.slice(1).replaceAll("-", " ");
const views = { draft: "Drafts", published: "Published", saved: "Saved" };
const sorts = {
  default: "Library order",
  name: "Name A–Z",
  pages: "Most pages",
};
const pageSize = 12;

function DraftDialog() {
  const [industry, setIndustry] = useState("");
  const [slug, setSlug] = useState("");
  const valid = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  const ready =
    valid.test(industry) &&
    valid.test(slug) &&
    /^[a-z]{3}/.test(industry.replaceAll("-", ""));
  const command =
    "npm run create -- --industry " + industry + " --slug " + slug;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className="new-draft">
          <Plus />
          New draft
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>New draft</DialogTitle>
        <DialogDescription>
          Generate a command to run in your DesignVault project folder. Refresh
          the library after it finishes.
        </DialogDescription>
        <label>
          Industry
          <Input
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="real-estate"
          />
        </label>
        <label>
          Project slug
          <Input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="aurelia"
          />
        </label>
        {ready ? (
          <>
            <code>{command}</code>
            <Clipboard label="Copy command" variant="default" value={command} />
          </>
        ) : (
          <p>
            Use lowercase words separated by hyphens. Start the industry with at
            least three letters.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Website({ item, saved, toggle }) {
  const href = "/template/" + item.id;
  return (
    <article className="website">
      <Link href={href}>
        <span className="sr-only">Inspect </span>
        <div
          className="thumb"
          aria-hidden="true"
          style={{
            backgroundImage: item.thumbnail
              ? "url(" + item.thumbnail + ")"
              : undefined,
          }}
        >
          {!item.thumbnail && <span>{item.id}</span>}
        </div>
        <div className="caption">
          <h2>{item.name}</h2>
          <div className="meta">
            <span>{title(item.industry)}</span>
            <span>
              <Files />
              {item.pages.length} {item.pages.length === 1 ? "page" : "pages"}
            </span>
            <code>{item.id}</code>
          </div>
        </div>
      </Link>
      <div className="card-tools">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={saved}
          aria-label={"Save " + item.name}
          title={saved ? "Remove from saved" : "Save website"}
          onClick={toggle}
        >
          <Bookmark fill={saved ? "currentColor" : "none"} />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={item.name + " actions"}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={href}>
                <ScanEye />
                Inspect design
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href={"/explore?id=" + item.id}>
                <Blocks />
                Explore sections
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={url(item.id)} target="_blank" rel="noreferrer">
                <ArrowUpRight />
                Open preview
              </a>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  );
}

/** @param {{items: import("../lib/model").Entry[], initial: Record<string,string>}} props */
export function Gallery({ items, initial }) {
  const [savedIds, setSaved] = usePreference("vault-saved");
  const saved = new Set(savedIds.split(",").filter(Boolean));
  const [layout, setLayout] = usePreference("vault-layout", "grid");
  const [expanded, setExpanded] = useState(false);
  const [filters, setFilters] = useState(initial);
  const collections = {
    draft: items.filter((t) => t.status === "draft"),
    published: items.filter((t) => t.status === "published"),
    saved: items.filter((t) => saved.has(t.id)),
  };
  const active = fields.filter((k) => filters[k]);
  // A fresh, unpublished library opens on Drafts. Unscoped searches stay published-only.
  const view = Object.hasOwn(views, filters.view)
    ? filters.view
    : collections.published.length || filters.q || active.length
      ? "published"
      : "draft";
  const sort = Object.hasOwn(sorts, filters.sort) ? filters.sort : "default";
  function update(changes) {
    const next = { ...filters, view, page: "", ...changes };
    for (const key of Object.keys(next)) if (!next[key]) delete next[key];
    setFilters(next);
    window.history.replaceState(null, "", "/?" + new URLSearchParams(next));
  }
  const filtered = active.length > 0 || !!filters.q;
  function reset() {
    update(Object.fromEntries([...fields, "q"].map((key) => [key, ""])));
  }
  const results = collections[view].filter(
    (item) =>
      [item.id, item.name, item.industry, item.niche, ...item.styles]
        .join(" ")
        .toLowerCase()
        .replaceAll("-", " ")
        .includes(
          (filters.q || "").trim().toLowerCase().replaceAll("-", " "),
        ) && active.every((key) => values(item, key).includes(filters[key])),
  );
  if (sort === "name") results.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === "pages")
    results.sort((a, b) => b.pages.length - a.pages.length);
  else results.reverse();
  const pages = Math.ceil(results.length / pageSize);
  const page = Math.max(
    1,
    Math.min(pages, Math.floor(Number(filters.page) || 1)),
  );
  return (
    <Shell>
      <div className="title-row">
        <h1>Website library</h1>
        <DraftDialog />
      </div>
      <div className="toolbar">
        <div className="tabs">
          {Object.entries(views).map(([key, label]) => (
            <button
              key={key}
              aria-pressed={view === key}
              onClick={() => update({ view: key })}
            >
              {key === "saved" && <Bookmark />}
              {label}
              <b>{collections[key].length}</b>
            </button>
          ))}
        </div>
        <div className="display-options">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" aria-label="Sort by" className="sort">
                <ArrowDownWideNarrow />
                <span>{sort === "default" ? "Sort by" : sorts[sort]}</span>
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={sort}
                onValueChange={(key) => update({ sort: key })}
              >
                {Object.entries(sorts).map(([key, label]) => (
                  <DropdownMenuRadioItem value={key} key={key}>
                    {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            className="mobile-layout"
            size="icon-sm"
            variant="ghost"
            aria-label={layout === "grid" ? "List view" : "Grid view"}
            onClick={() => setLayout(layout === "grid" ? "list" : "grid")}
          >
            {layout === "grid" ? <List /> : <LayoutGrid />}
          </Button>
          <div className="switcher">
            {[
              ["grid", LayoutGrid],
              ["list", List],
            ].map(([name, Icon]) => (
              <Button
                key={name}
                size="icon-sm"
                variant="ghost"
                aria-pressed={layout === name}
                aria-label={title(name) + " view"}
                onClick={() => setLayout(name)}
              >
                <Icon />
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className="filters">
        <SearchBox value={filters.q || ""} onChange={(q) => update({ q })} />
        <Button
          className="filter-toggle"
          variant="outline"
          aria-expanded={expanded}
          aria-controls="choices"
          onClick={() => setExpanded(!expanded)}
        >
          <SlidersHorizontal />
          Filters {active.length || ""}
        </Button>
        <div id="choices" data-expanded={expanded}>
          {fields.map((key) => (
            <Choice
              key={key}
              label={title(key)}
              placeholder={title(key)}
              allLabel={"Any " + key}
              value={filters[key]}
              onChange={(val) => update({ [key]: val })}
              options={[...new Set(items.flatMap((t) => values(t, key)))]
                .sort()
                .map((value) => ({ value, label: title(value) }))}
            />
          ))}
        </div>
      </div>
      {filtered && (
        <div className="result-count">
          <span role="status">
            {results.length} {results.length === 1 ? "match" : "matches"}
          </span>
          {active.map((key) => (
            <Button
              key={key}
              size="sm"
              variant="outline"
              onClick={() => update({ [key]: "" })}
            >
              {title(filters[key])}
              <X />
            </Button>
          ))}
          <Button variant="ghost" size="sm" onClick={reset}>
            Clear all
          </Button>
        </div>
      )}
      {results.length ? (
        <div
          className={"websites " + layout + "-view"}
          key={JSON.stringify(filters)}
        >
          {results.slice((page - 1) * pageSize, page * pageSize).map((item) => (
            <Website
              key={item.id}
              item={item}
              saved={saved.has(item.id)}
              toggle={() => {
                if (saved.has(item.id)) saved.delete(item.id);
                else saved.add(item.id);
                setSaved([...saved].join(","));
              }}
            />
          ))}
        </div>
      ) : (
        <section className="empty">
          {view === "saved" ? <Bookmark /> : <FolderOpen />}
          <h2>
            {filtered
              ? "No matching websites"
              : view === "saved"
                ? "No saved websites yet"
                : view === "published"
                  ? "No published websites yet"
                  : "Create your first draft"}
          </h2>
          {filtered ? (
            <Button variant="outline" onClick={reset}>
              Clear filters
            </Button>
          ) : view === "draft" ? (
            <p>Choose New draft to generate the command for your project.</p>
          ) : (
            <>
              {view === "saved" && (
                <p>Use the bookmark on a website to save it in this browser.</p>
              )}
              <Button
                variant="outline"
                onClick={() =>
                  update({
                    view:
                      view === "saved" && collections.published.length
                        ? "published"
                        : "draft",
                  })
                }
              >
                Browse library
              </Button>
            </>
          )}
        </section>
      )}
      {pages > 1 && (
        <div className="row">
          <Button
            disabled={page <= 1}
            onClick={() => update({ page: String(page - 1) })}
          >
            Previous
          </Button>
          {page} / {pages}
          <Button
            disabled={page >= pages}
            onClick={() => update({ page: String(page + 1) })}
          >
            Next
          </Button>
        </div>
      )}
    </Shell>
  );
}
