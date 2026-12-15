import { readFile } from "node:fs/promises";
import { catalog } from "../../registry/catalog";
import { Shell, Clipboard } from "../ui";
import { url } from "../../lib/model";
export default async function Explore({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; kind?: string; q?: string }>;
}) {
  const { id, kind, q = "" } = await searchParams;
  const results = catalog
    .filter((t) => !id || t.id === id)
    .flatMap((t) =>
      [
        ...t.sections.map((s) => ({ ...s, section: s.key, kind: "Section" })),
        ...(t.components ?? []).map((c) => ({
          ...c,
          kind: "Component",
          type: "component",
        })),
      ]
        .filter(
          (x) =>
            (!kind || x.kind === kind) &&
            [x.key, x.type, t.name, t.id]
              .join(" ")
              .toLowerCase()
              .includes(q.toLowerCase()),
        )
        .map((x) => ({ t, x })),
    );
  return (
    <Shell>
      <small>REFERENCE LIBRARY</small>
      <h1>Explorer</h1>
      <form className="row">
        <label>
          <input
            name="q"
            defaultValue={q}
            aria-label="Find reference"
            placeholder="Search by name, type or ID"
          />
        </label>
        <select aria-label="Template" name="id" defaultValue={id}>
          <option value="">All templates</option>
          {catalog.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select aria-label="Kind" name="kind" defaultValue={kind}>
          <option value="">All types</option>
          <option>Section</option>
          <option>Component</option>
        </select>
        <button>Search</button>
      </form>
      <p>{results.length} references · Includes drafts</p>
      {await Promise.all(
        results.slice(0, 48).map(async ({ t, x }) => {
          const route = t.pages.find((p) => p.sections.includes(x.section));
          const file = t.folder + "/" + x.file;
          const src = await readFile(file, "utf8");
          const ref = t.id + "/" + x.kind.toLowerCase() + "/" + x.key;
          return (
            <details key={ref}>
              <summary>
                {t.name} · {x.kind} / {x.key}
              </summary>
              <p>{file}</p>
              <div className="row">
                <Clipboard label="Copy code" value={src} />
                <Clipboard
                  label="Copy reference"
                  value={
                    ref + " in " + file + " with " + t.folder + "/tokens.json"
                  }
                />
                {route && (
                  <a
                    target="_blank"
                    href={
                      url(t.id, route.path) +
                      "#" +
                      x.kind.toLowerCase() +
                      "-" +
                      x.key
                    }
                  >
                    View in page ↗
                  </a>
                )}
              </div>
              <pre>{src}</pre>
            </details>
          );
        }),
      )}
      {results.length > 48 && (
        <p>Showing 48 matches. Narrow your search to see more.</p>
      )}
    </Shell>
  );
}
