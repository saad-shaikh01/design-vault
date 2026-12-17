import { readFile } from "node:fs/promises";
import { catalog } from "../../registry/catalog";
import { Shell } from "../ui";
import { Clipboard, ExplorerFilters } from "../components/controls";
import { ChevronDown, CodeXml } from "lucide-react";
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
      <div className="title-row">
        <h1>Explorer</h1>
      </div>
      <ExplorerFilters
        key={JSON.stringify([q, id, kind])}
        templates={catalog.map((t) => ({ value: t.id, label: t.name }))}
        initial={{ q, id, kind }}
      />
      <p>
        {results.length} {results.length === 1 ? "reference" : "references"} ·
        Includes drafts
      </p>
      {!results.length && (
        <a className="inline-link" href="/explore">
          Clear search and filters
        </a>
      )}
      {await Promise.all(
        results.slice(0, 48).map(async ({ t, x }) => {
          const route = t.pages.find((p) => p.sections.includes(x.section));
          const file = t.folder + "/" + x.file;
          const src = await readFile(file, "utf8");
          const ref = t.id + "/" + x.kind.toLowerCase() + "/" + x.key;
          return (
            <details key={ref}>
              <summary>
                <CodeXml />
                <span>
                  {t.name} · {x.kind} / {x.key}
                </span>
                <ChevronDown />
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
                    className="inline-link"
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
